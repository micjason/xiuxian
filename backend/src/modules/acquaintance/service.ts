/**
 * 逢识。服务器记账。
 * 路上的选项一人只能答一次，人一直在，可以回来看当时怎么说的。
 * 闻舟的赠礼、切磋、索取每天各一次，闲谈能重复，四件事共用每天 4 次。
 * 上门和伴修另算，不占这 4 次。
 * 嘱托对 player_stage_progress：关卡早就打过的，打开就能回去领。
 */
import { and, eq } from "drizzle-orm";
import { contentRealms, playerAcquaintances, playerErrands, playerRoadChoices, playerStageProgress, playerStates } from "../../db/schema.js";
import type { Tx } from "../../db/tx.js";
import { AppError } from "../../shared/errors.js";
import { ERRANDS, PERSON, RULES, VISITORS, acquaintanceDay, bandName, type ErrandDef, type RewardBits } from "./catalog.js";

type Bond = typeof playerAcquaintances.$inferSelect;
type Choice = typeof playerRoadChoices.$inferSelect;
type ErrandRow = typeof playerErrands.$inferSelect;
type Progress = typeof playerStageProgress.$inferSelect;
type Wallet = typeof playerStates.$inferSelect;

export type AcquaintanceAct = {
  kind: string;
  visitorId?: string;
  optionId?: string;
  errandId?: string;
};

type Pay = { stones: number; minutes: number; affinity: number };

export type AcquaintanceView = {
  title: "逢识";
  person: {
    name: string;
    title: string;
    met: boolean;
    affinity: number;
    band: string;
    staying: boolean;
    actionsLeft: number;
    actionsMax: number;
    line: string;
  };
  actions: { id: string; label: string; detail: string; enabled: boolean; reason: string }[];
  visit: { ready: boolean; label: string; line: string };
  company: { ready: boolean; paused: boolean; label: string; line: string };
  errands: { id: string; title: string; detail: string; state: "locked" | "open" | "ready" | "claimed"; stateLabel: string; rewardText: string; claimLabel: string }[];
  visitors: {
    id: string;
    name: string;
    place: string;
    prompt: string;
    chosen: boolean;
    line: string;
    options: { id: string; label: string }[];
    reply: { errandId: string; label: string } | null;
  }[];
  notice?: string;
};

const STATE_LABEL = { locked: "还没交代", open: "还没办完", ready: "可以回去领", claimed: "已经领过" } as const;

export async function readAcquaintance(tx: Tx, playerId: string, now: Date): Promise<AcquaintanceView> {
  const bond = await loadBond(tx, playerId);
  if (bond) await syncBond(tx, playerId, bond, now);
  const choices = await tx.select().from(playerRoadChoices).where(eq(playerRoadChoices.playerId, playerId));
  const errands = await tx.select().from(playerErrands).where(eq(playerErrands.playerId, playerId));
  const progress = await tx.select().from(playerStageProgress).where(eq(playerStageProgress.playerId, playerId));
  const [wallet] = await tx.select({ spiritStones: playerStates.spiritStones }).from(playerStates).where(eq(playerStates.playerId, playerId));
  return buildView(bond, choices, errands, progress, wallet?.spiritStones ?? 0, now);
}

export async function actAcquaintance(tx: Tx, playerId: string, input: AcquaintanceAct, now: Date): Promise<AcquaintanceView> {
  const wallet = await lockWallet(tx, playerId);
  const day = acquaintanceDay(now);
  let notice = "";
  switch (input.kind) {
    case "choose":
      notice = await choose(tx, playerId, input.visitorId ?? "", input.optionId ?? "", wallet, now);
      break;
    case "gift":
    case "spar":
    case "demand":
    case "talk":
      notice = await spend(tx, playerId, wallet, day, input.kind);
      break;
    case "visit":
      notice = await claimVisit(tx, playerId, wallet, day);
      break;
    case "company":
      notice = await claimCompany(tx, playerId, wallet, day);
      break;
    case "claim":
      notice = await claimErrand(tx, playerId, input.errandId ?? "", wallet, now);
      break;
    default:
      throw new AppError("INVALID_INPUT", "没有这个做法");
  }
  const view = await readAcquaintance(tx, playerId, now);
  return { ...view, notice };
}

async function choose(tx: Tx, playerId: string, visitorId: string, optionId: string, wallet: Wallet, now: Date): Promise<string> {
  const visitor = VISITORS.find((item) => item.id === visitorId);
  if (!visitor) throw new AppError("INVALID_INPUT", "这里没有这个人");
  const option = visitor.options.find((item) => item.id === optionId);
  if (!option) throw new AppError("INVALID_INPUT", "没有这个回答");
  await tx.insert(playerAcquaintances).values({ playerId }).onConflictDoNothing();
  const bond = await lockBond(tx, playerId);
  const inserted = await tx
    .insert(playerRoadChoices)
    .values({ playerId, visitorId, optionId, chosenAt: now })
    .onConflictDoNothing()
    .returning();
  if (inserted.length === 0) return "这句话已经答过了";
  const affinity = bond.affinity + (option.reward.affinity ?? 0);
  await tx
    .update(playerAcquaintances)
    .set({ met: true, affinity, staying: bond.staying || affinity >= RULES.stay })
    .where(eq(playerAcquaintances.playerId, playerId));
  await grant(tx, playerId, wallet, option.reward.stones ?? 0, option.reward.minutes ?? 0);
  return option.line;
}

async function spend(tx: Tx, playerId: string, wallet: Wallet, day: string, kind: "gift" | "spar" | "demand" | "talk"): Promise<string> {
  const bond = await requireMet(tx, playerId);
  const once = kind === "gift" ? bond.giftDay : kind === "spar" ? bond.sparDay : kind === "demand" ? bond.demandDay : null;
  if (once === day) throw new AppError("ALREADY_LEARNED", "今天做过了");
  const used = bond.actionsDay === day ? bond.actionsUsed : 0;
  if (used >= RULES.actions) throw new AppError("QUEUE_FULL", "今天的次数用完了");
  if (kind === "gift" && wallet.spiritStones < RULES.gift.stones) throw new AppError("MATERIAL_SHORT", "灵石不够");

  let stones = 0;
  let minutes = 0;
  let affinityDelta = 0;
  let notice = "";
  if (kind === "gift") {
    stones = -RULES.gift.stones;
    affinityDelta = RULES.gift.affinity;
    notice = `闻舟收下了。交情加了 ${RULES.gift.affinity}。`;
  } else if (kind === "spar") {
    stones = RULES.spar.stones;
    minutes = RULES.spar.minutes;
    affinityDelta = RULES.spar.affinity;
    notice = `比划完了。交情加了 ${RULES.spar.affinity}，灵石和修为都落进账上。`;
  } else if (kind === "demand") {
    if (bond.affinity >= RULES.demand.need) {
      stones = RULES.demand.stones;
      notice = `他给了你 ${RULES.demand.stones} 灵石。`;
    } else {
      affinityDelta = -RULES.demand.failAffinity;
    }
  } else {
    affinityDelta = RULES.talk.affinity;
    notice = `闲谈了一阵。交情加了 ${RULES.talk.affinity}。`;
  }
  const affinity = Math.max(0, bond.affinity + affinityDelta);
  if (kind === "demand" && affinityDelta < 0) {
    const dropped = bond.affinity - affinity;
    notice = dropped > 0 ? `他摇头。交情掉了 ${dropped}。` : "他摇头。交情已经在底上。";
  }
  await tx
    .update(playerAcquaintances)
    .set({
      affinity,
      staying: bond.staying || affinity >= RULES.stay,
      actionsDay: day,
      actionsUsed: used + 1,
      ...(kind === "gift" ? { giftDay: day } : {}),
      ...(kind === "spar" ? { sparDay: day } : {}),
      ...(kind === "demand" ? { demandDay: day } : {}),
    })
    .where(eq(playerAcquaintances.playerId, playerId));
  await grant(tx, playerId, wallet, stones, minutes);
  return notice;
}

async function claimVisit(tx: Tx, playerId: string, wallet: Wallet, day: string): Promise<string> {
  const bond = await requireMet(tx, playerId);
  if (bond.affinity < RULES.visit.need) throw new AppError("INVALID_INPUT", "交情还没到，他不会上门");
  if (bond.visitDay === day) throw new AppError("ALREADY_LEARNED", "他今天已经来过了");
  await grant(tx, playerId, wallet, RULES.visit.stones, 0);
  await tx.update(playerAcquaintances).set({ visitDay: day }).where(eq(playerAcquaintances.playerId, playerId));
  return `他在门口放下 ${RULES.visit.stones} 灵石，又走了。`;
}

async function claimCompany(tx: Tx, playerId: string, wallet: Wallet, day: string): Promise<string> {
  const bond = await requireMet(tx, playerId);
  const staying = bond.staying || bond.affinity >= RULES.stay;
  if (!staying) throw new AppError("INVALID_INPUT", "他还没有留下");
  if (bond.affinity < RULES.companyPause) throw new AppError("INVALID_INPUT", "交情淡了，伴修先停一停");
  if (bond.companyDay === day) throw new AppError("ALREADY_LEARNED", "今天已经伴修过了");
  await grant(tx, playerId, wallet, 0, RULES.companyMinutes);
  await tx.update(playerAcquaintances).set({ staying: true, companyDay: day }).where(eq(playerAcquaintances.playerId, playerId));
  return `伴修了一阵，修为往前走了 ${RULES.companyMinutes} 分钟。`;
}

async function claimErrand(tx: Tx, playerId: string, errandId: string, wallet: Wallet, now: Date): Promise<string> {
  const errand = ERRANDS.find((item) => item.id === errandId);
  if (!errand) throw new AppError("INVALID_INPUT", "没有这件事");
  const bond = await requireMet(tx, playerId);
  await syncBond(tx, playerId, bond, now);
  const index = ERRANDS.findIndex((item) => item.id === errandId);
  if (index > 0) {
    const [previous] = await tx
      .select()
      .from(playerErrands)
      .where(and(eq(playerErrands.playerId, playerId), eq(playerErrands.errandId, ERRANDS[index - 1]!.id)));
    if (!previous?.claimedAt) throw new AppError("STAGE_REQUIRED", "先把上一件办完");
  }
  const [row] = await tx
    .select()
    .from(playerErrands)
    .where(and(eq(playerErrands.playerId, playerId), eq(playerErrands.errandId, errandId)))
    .for("update");
  if (!row) throw new AppError("STAGE_REQUIRED", "他还没把这件事交给你");
  if (row.claimedAt) throw new AppError("ALREADY_LEARNED", "已经领过了");
  if (errand.stageSlug && !(await stageCleared(tx, playerId, errand.stageSlug))) {
    throw new AppError("STAGE_NOT_CLEARED", "这件事还没办完，办完再回来");
  }
  const choices = await tx.select().from(playerRoadChoices).where(eq(playerRoadChoices.playerId, playerId));
  const pay = payout(errand, choices);
  await grant(tx, playerId, wallet, pay.stones, pay.minutes);
  if (pay.affinity > 0) {
    const affinity = bond.affinity + pay.affinity;
    await tx
      .update(playerAcquaintances)
      .set({ affinity, staying: bond.staying || affinity >= RULES.stay })
      .where(eq(playerAcquaintances.playerId, playerId));
  }
  await tx
    .update(playerErrands)
    .set({ claimedAt: now })
    .where(and(eq(playerErrands.playerId, playerId), eq(playerErrands.errandId, errandId)));
  const parts = [`${errand.title}结了`];
  if (pay.stones > 0) parts.push(`${pay.stones} 灵石入账`);
  if (pay.minutes > 0) parts.push(`修为走了 ${pay.minutes} 分钟`);
  if (pay.affinity > 0) parts.push(`交情加了 ${pay.affinity}`);
  return `${parts.join("，")}。`;
}

async function syncBond(tx: Tx, playerId: string, bond: Bond, now: Date): Promise<void> {
  if (!bond.met) return;
  if (bond.affinity >= RULES.stay && !bond.staying) {
    await tx.update(playerAcquaintances).set({ staying: true }).where(eq(playerAcquaintances.playerId, playerId));
    bond.staying = true;
  }
  const existing = await tx.select().from(playerErrands).where(eq(playerErrands.playerId, playerId));
  const byId = new Map(existing.map((row) => [row.errandId, row]));
  if (!byId.has(ERRANDS[0]!.id) && bond.affinity < RULES.errandNeed) return;
  for (let index = 0; index < ERRANDS.length; index += 1) {
    const errand = ERRANDS[index]!;
    if (byId.has(errand.id)) continue;
    if (index > 0 && !byId.get(ERRANDS[index - 1]!.id)?.claimedAt) break;
    await tx.insert(playerErrands).values({ playerId, errandId: errand.id, openedAt: now }).onConflictDoNothing();
    byId.set(errand.id, { playerId, errandId: errand.id, openedAt: now, claimedAt: null });
  }
}

function buildView(bond: Bond | null, choices: Choice[], errands: ErrandRow[], progress: Progress[], stones: number, now: Date): AcquaintanceView {
  const day = acquaintanceDay(now);
  const met = Boolean(bond?.met);
  const affinity = bond?.affinity ?? 0;
  const staying = Boolean(bond?.staying);
  const left = met ? actionsLeft(bond, day) : 0;
  const pending = VISITORS.filter((visitor) => !choices.some((choice) => choice.visitorId === visitor.id)).map((visitor) => visitor.name);
  const line = !met
    ? "渡口的芦生、井边的陶姑姑还站着。答过一句，闻舟才会记下你。"
    : `交情 ${affinity}，${bandName(affinity)}。今天还能做 ${left} 件事。${pending.length > 0 ? `${pending.join("、")}还没问。` : ""}`;
  const bring = errandState(ERRANDS[2]!, errands, choices, progress);
  return {
    title: "逢识",
    person: {
      name: PERSON.name,
      title: PERSON.title,
      met,
      affinity,
      band: bandName(affinity),
      staying,
      actionsLeft: left,
      actionsMax: RULES.actions,
      line,
    },
    actions: [
      actionView("gift", "赠礼", `送出 ${RULES.gift.stones} 灵石，交情 +${RULES.gift.affinity}`, met, bond?.giftDay === day, left, stones < RULES.gift.stones),
      actionView("spar", "切磋", `比划一回。交情 +${RULES.spar.affinity}，${RULES.spar.stones} 灵石，${RULES.spar.minutes} 分钟修为`, met, bond?.sparDay === day, left, false),
      actionView("demand", "索取", `交情满 ${RULES.demand.need} 给 ${RULES.demand.stones} 灵石。不满就掉 ${RULES.demand.failAffinity} 点交情`, met, bond?.demandDay === day, left, false),
      actionView("talk", "闲谈", `说两句，交情 +${RULES.talk.affinity}。这次数也能留给赠礼和切磋`, met, false, left, false),
    ],
    visit: {
      ready: met && affinity >= RULES.visit.need && bond?.visitDay !== day,
      label: "他来了",
      line: visitLine(met, affinity, bond?.visitDay === day),
    },
    company: {
      ready: staying && affinity >= RULES.companyPause && bond?.companyDay !== day,
      paused: staying && affinity < RULES.companyPause,
      label: "伴修",
      line: companyLine(staying, affinity, bond?.companyDay === day),
    },
    errands: ERRANDS.map((errand, index) => {
      const state = errandState(errand, errands, choices, progress);
      return {
        id: errand.id,
        title: errand.title,
        detail: state === "locked" ? (index === 0 ? "交情到相熟，他才会交代这件事。" : "先把上一件办完。") : errand.detail,
        state,
        stateLabel: STATE_LABEL[state],
        rewardText: rewardText(payout(errand, choices)),
        claimLabel: errand.id === "bring_back" ? "回话" : "回去领",
      };
    }),
    visitors: VISITORS.map((visitor) => {
      const choice = choices.find((item) => item.visitorId === visitor.id);
      const option = visitor.options.find((item) => item.id === choice?.optionId);
      return {
        id: visitor.id,
        name: visitor.name,
        place: visitor.place,
        prompt: visitor.prompt,
        chosen: Boolean(choice),
        line: option ? `你当时说：${option.label}。${option.line}` : "",
        options: choice ? [] : visitor.options.map((item) => ({ id: item.id, label: item.label })),
        reply: visitor.id === "lusheng" && bring === "ready" ? { errandId: "bring_back", label: "回话" } : null,
      };
    }),
  };
}

function actionView(id: string, label: string, detail: string, met: boolean, already: boolean, left: number, short: boolean) {
  let reason = "";
  if (!met) reason = "他还没记下你";
  else if (already) reason = "今天做过了";
  else if (left <= 0) reason = "今天的次数用完了";
  else if (short) reason = "灵石不够";
  return { id, label, detail, enabled: reason === "", reason };
}

function visitLine(met: boolean, affinity: number, claimed: boolean): string {
  if (!met || affinity < RULES.visit.need) return `交情到 ${RULES.visit.need}，他会自己找上门。上门不占次数。`;
  if (claimed) return "他今天已经来过了。";
  return "他在门口。领走这份灵石，不占今天的次数。";
}

function companyLine(staying: boolean, affinity: number, claimed: boolean): string {
  if (!staying) return `交情到 ${RULES.stay} 他会留下。留下之后每天伴修 ${RULES.companyMinutes} 分钟，不占次数。交情掉到 ${RULES.companyPause} 以下就先停。`;
  if (affinity < RULES.companyPause) return "交情淡了，伴修先停一停。";
  if (claimed) return "今天已经伴修过了。";
  return `他留在这里。伴修 ${RULES.companyMinutes} 分钟修为，不占次数。`;
}

function errandState(errand: ErrandDef, rows: ErrandRow[], choices: Choice[], progress: Progress[]): "locked" | "open" | "ready" | "claimed" {
  const row = rows.find((item) => item.errandId === errand.id);
  if (!row) return "locked";
  if (row.claimedAt) return "claimed";
  if (errand.stageSlug && !cleared(progress, errand.stageSlug)) return "open";
  return "ready";
}

function cleared(progress: Progress[], stageSlug: string): boolean {
  const row = progress.find((item) => item.stageSlug === stageSlug);
  return Boolean(row && (row.clearCount >= 1 || row.firstClearedAt));
}

function payout(errand: ErrandDef, choices: Choice[]): Pay {
  const pay = bits(errand.reward);
  if (errand.bonus && choices.some((choice) => choice.visitorId === errand.bonus?.visitorId && choice.optionId === errand.bonus?.optionId)) {
    pay.stones += errand.bonus.stones;
  }
  return pay;
}

function bits(reward: RewardBits): Pay {
  return { stones: reward.stones ?? 0, minutes: reward.minutes ?? 0, affinity: reward.affinity ?? 0 };
}

function rewardText(pay: Pay): string {
  const parts: string[] = [];
  if (pay.stones > 0) parts.push(`${pay.stones} 灵石`);
  if (pay.minutes > 0) parts.push(`${pay.minutes} 分钟修为`);
  if (pay.affinity > 0) parts.push(`交情 +${pay.affinity}`);
  return parts.join("，");
}

function actionsLeft(bond: Bond | null, day: string): number {
  const used = bond?.actionsDay === day ? bond.actionsUsed : 0;
  return Math.max(0, RULES.actions - used);
}

async function stageCleared(tx: Tx, playerId: string, stageSlug: string): Promise<boolean> {
  const [row] = await tx
    .select()
    .from(playerStageProgress)
    .where(and(eq(playerStageProgress.playerId, playerId), eq(playerStageProgress.stageSlug, stageSlug)));
  return Boolean(row && (row.clearCount >= 1 || row.firstClearedAt));
}

async function loadBond(tx: Tx, playerId: string): Promise<Bond | null> {
  const [row] = await tx.select().from(playerAcquaintances).where(eq(playerAcquaintances.playerId, playerId));
  return row ?? null;
}

async function lockBond(tx: Tx, playerId: string): Promise<Bond> {
  const [row] = await tx.select().from(playerAcquaintances).where(eq(playerAcquaintances.playerId, playerId)).for("update");
  if (!row) throw new AppError("NOT_FOUND", "没有这个修士");
  return row;
}

async function requireMet(tx: Tx, playerId: string): Promise<Bond> {
  const [row] = await tx.select().from(playerAcquaintances).where(eq(playerAcquaintances.playerId, playerId)).for("update");
  if (!row?.met) throw new AppError("INVALID_INPUT", "路上还没有人把你记下");
  return row;
}

async function lockWallet(tx: Tx, playerId: string): Promise<Wallet> {
  const [state] = await tx.select().from(playerStates).where(eq(playerStates.playerId, playerId)).for("update");
  if (!state) throw new AppError("NOT_FOUND", "没有这个修士");
  return state;
}

async function grant(tx: Tx, playerId: string, wallet: Wallet, stones: number, minutes: number): Promise<void> {
  if (stones === 0 && minutes <= 0) return;
  if (stones < 0 && wallet.spiritStones + stones < 0) throw new AppError("MATERIAL_SHORT", "灵石不够");
  let cultivation = 0;
  if (minutes > 0) {
    const [realm] = await tx.select().from(contentRealms).where(eq(contentRealms.slug, wallet.realmSlug));
    const tick = realm?.tickSeconds ?? 1;
    const perSecond = tick > 0 ? (realm?.gainPerTick ?? 0) / tick : 0;
    cultivation = Math.floor(minutes * 60 * perSecond);
  }
  wallet.spiritStones += stones;
  wallet.cultivation += cultivation;
  await tx
    .update(playerStates)
    .set({ spiritStones: wallet.spiritStones, cultivation: wallet.cultivation })
    .where(eq(playerStates.playerId, playerId));
}
