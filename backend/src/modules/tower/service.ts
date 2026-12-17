/**
 * 通天塔。进度、赐福和护持都只写在这座塔上，不改玩家的灵石、修为和战力。
 */
import { and, eq, sql } from "drizzle-orm";
import {
  contentRealms,
  mailCampaigns,
  mailDeliveries,
  mailTargets,
  playerItems,
  playerSkills,
  playerStates,
  playerTowers,
  players,
  towerWeekSettlements,
} from "../../db/schema.js";
import type { Tx } from "../../db/tx.js";
import { AppError } from "../../shared/errors.js";
import type { ContentSnapshot } from "../content/validate.js";
import { simulateBattle } from "../combat/battle.js";
import { requireNoCombat } from "../combat/journal-guard.js";
import { runtimeConfigOf } from "../combat/runtime-config.js";
import { shanghaiDayKey } from "../dongfu/array-daily.js";
import { beastFight } from "../beast/service.js";
import { foldBeastStats } from "../beast/fold.js";
import { battleConfigOf, battleSkillsOf, combatStats } from "../loop/actions.js";
import {
  BLESSING_BP,
  BLESSING_CAP,
  CHAPTERS,
  COIN_INSTEAD,
  FLOORS_PER_CHAPTER,
  GUARD_BP,
  GUARD_COST,
  SWEEP_BUY_MAX,
  SWEEP_FREE,
  TOWER_FLOORS,
  UNLOCK_SORT_ORDER,
  blessSide,
  blessingChoices,
  buyCost,
  firstClearCoins,
  floorOf,
  rankCoins,
  shanghaiWeekKey,
  sweepCoins,
  weekEnd,
  type BlessingOption,
  type BlessingStat,
} from "./catalog.js";

type World = ContentSnapshot & { version: number };
type TowerRow = typeof playerTowers.$inferSelect;
type Stacks = Record<BlessingStat, number>;

const MAIL_MS = 14 * 86_400_000;

export async function readTower(tx: Tx, playerId: string, now: Date) {
  await settleDue(tx, now);
  const gate = await gateOf(tx, playerId);
  if (!gate.open) return closedView(gate.needRealm);
  const row = await lockTower(tx, playerId);
  return present(tx, playerId, row ? await normalize(tx, row, now) : null, gate.needRealm, null);
}

export async function fightTower(tx: Tx, world: World, playerId: string, now: Date) {
  await settleDue(tx, now);
  const gate = await openGate(tx, playerId);
  await requireNoCombat(tx, playerId);
  const row = await normalize(tx, await ensure(tx, playerId, now), now);
  if (row.pendingFloor) throw new AppError("INVALID_INPUT", "先选这一层的赐福");
  const next = row.highestFloor + 1;
  if (next > TOWER_FLOORS) throw new AppError("INVALID_INPUT", "通天塔已经到顶");
  const floor = floorOf(next);
  const fighter = await fighterOf(tx, world, playerId, now);
  if (fighter.side.hp <= 0 || fighter.side.interval <= 0) throw new AppError("INVALID_INPUT", "气血不足，先把状态养好");
  const stacks = stacksOf(row);
  const playerSide = blessSide(fighter.side, stacks, row.guardReady);
  const runtime = runtimeConfigOf(world.globals.tuning?.battle);
  const battle = simulateBattle(
    playerSide,
    { attack: floor.attack, defense: floor.defense, hp: floor.hp, interval: floor.interval },
    { ...battleConfigOf(world), rage: runtime.rage, companions: fighter.companions },
    fighter.skills,
  );
  const seconds = Math.max(1, Math.round(battle.durationSeconds));
  const end = battle.log[battle.log.length - 1];
  const baseFight = {
    floor: next,
    name: floor.name,
    win: battle.win,
    reason: battle.reason,
    seconds,
    coins: 0,
    playerHp: Math.max(0, Math.round(end?.playerHpAfter ?? playerSide.hp)),
    bossHp: Math.max(0, Math.round(end?.bossHpAfter ?? floor.hp)),
  };
  if (!battle.win) {
    const saved = await save(tx, row.playerId, { guardReady: false, lastFight: baseFight });
    return present(tx, playerId, saved, gate.needRealm, `${floor.name}没有挡住，这一层还在`);
  }
  const coins = firstClearCoins(next);
  const pending = next % FLOORS_PER_CHAPTER === 0;
  const saved = await save(tx, row.playerId, {
    highestFloor: next,
    reachedAt: now,
    climbSeconds: row.climbSeconds + seconds,
    coins: row.coins + coins,
    guardReady: false,
    pendingFloor: pending ? next : null,
    pendingOptions: pending ? blessingChoices(playerId, next, stacks) : [],
    weekKey: shanghaiWeekKey(now),
    weekGain: row.weekGain + 1,
    weekAt: now,
    lastFight: { ...baseFight, coins },
  });
  const notice = pending ? `过了${floor.name}，塔币 +${coins}。先选赐福，再往上。` : `过了${floor.name}，塔币 +${coins}`;
  return present(tx, playerId, saved, gate.needRealm, notice);
}

export async function pickBlessing(tx: Tx, playerId: string, optionId: string, now: Date) {
  await settleDue(tx, now);
  const gate = await openGate(tx, playerId);
  const row = await normalize(tx, await ensure(tx, playerId, now), now);
  if (!row.pendingFloor) throw new AppError("INVALID_INPUT", "现在没有赐福要选");
  const picked = optionsOf(row.pendingOptions).find((option) => option.id === optionId);
  if (!picked) throw new AppError("INVALID_INPUT", "没有这个赐福");
  const stacks = stacksOf(row);
  let coins = row.coins;
  let notice = "";
  if (picked.stat === "coins") {
    coins += picked.coins;
    notice = `领了 ${picked.coins} 塔币`;
  } else {
    if (stacks[picked.stat] >= BLESSING_CAP) throw new AppError("INVALID_INPUT", "这一项已经满了");
    stacks[picked.stat] += 1;
    notice = `${picked.name}记在这座塔上`;
  }
  const saved = await save(tx, row.playerId, {
    coins,
    attackStacks: stacks.attack,
    defenseStacks: stacks.defense,
    hpStacks: stacks.hp,
    pendingFloor: null,
    pendingOptions: [],
  });
  return present(tx, playerId, saved, gate.needRealm, notice);
}

export async function sweepTower(tx: Tx, playerId: string, now: Date) {
  await settleDue(tx, now);
  const gate = await openGate(tx, playerId);
  const row = await normalize(tx, await ensure(tx, playerId, now), now);
  if (row.highestFloor <= 0) throw new AppError("INVALID_INPUT", "还没有可以扫的层");
  if (sweepLeft(row) <= 0) throw new AppError("INVALID_INPUT", "今天的扫荡次数用完了");
  const gain = sweepCoins(row.highestFloor);
  const saved = await save(tx, row.playerId, {
    coins: row.coins + gain,
    sweepDay: shanghaiDayKey(now),
    sweepCount: row.sweepCount + 1,
  });
  return present(tx, playerId, saved, gate.needRealm, `扫了 1 到 ${row.highestFloor} 层，塔币 +${gain}`);
}

export async function buySweep(tx: Tx, playerId: string, now: Date) {
  await settleDue(tx, now);
  const gate = await openGate(tx, playerId);
  const row = await normalize(tx, await ensure(tx, playerId, now), now);
  const cost = buyCost(row.sweepsBought);
  if (cost == null) throw new AppError("INVALID_INPUT", "今天不能再买扫荡");
  if (row.coins < cost) throw new AppError("MATERIAL_SHORT", "塔币不够");
  const saved = await save(tx, row.playerId, {
    coins: row.coins - cost,
    sweepDay: shanghaiDayKey(now),
    sweepsBought: row.sweepsBought + 1,
  });
  return present(tx, playerId, saved, gate.needRealm, `花 ${cost} 塔币，多了一次扫荡`);
}

export async function buyGuard(tx: Tx, playerId: string, now: Date) {
  await settleDue(tx, now);
  const gate = await openGate(tx, playerId);
  const row = await normalize(tx, await ensure(tx, playerId, now), now);
  if (row.guardReady) throw new AppError("INVALID_INPUT", "已经有一次护持");
  if (row.pendingFloor) throw new AppError("INVALID_INPUT", "先选赐福，再买护持");
  if (row.highestFloor >= TOWER_FLOORS) throw new AppError("INVALID_INPUT", "通天塔已经到顶");
  if (row.coins < GUARD_COST) throw new AppError("MATERIAL_SHORT", "塔币不够");
  const saved = await save(tx, row.playerId, { coins: row.coins - GUARD_COST, guardReady: true });
  return present(tx, playerId, saved, gate.needRealm, `花 ${GUARD_COST} 塔币，下一战有护持`);
}

async function openGate(tx: Tx, playerId: string) {
  const gate = await gateOf(tx, playerId);
  if (!gate.open) throw new AppError("REALM_TOO_LOW", `到${gate.needRealm}后才能进通天塔`);
  return gate;
}

async function gateOf(tx: Tx, playerId: string): Promise<{ open: boolean; needRealm: string }> {
  const [state] = await tx.select().from(playerStates).where(eq(playerStates.playerId, playerId)).for("update").limit(1);
  if (!state) throw new AppError("NOT_FOUND", "角色不存在");
  const realms = await tx.select().from(contentRealms);
  const gate = realms
    .filter((row) => (row.sortOrder ?? 0) >= UNLOCK_SORT_ORDER)
    .sort((left, right) => (left.sortOrder ?? 0) - (right.sortOrder ?? 0))[0];
  const mine = realms.find((row) => row.slug === state.realmSlug);
  return { open: (mine?.sortOrder ?? 0) >= UNLOCK_SORT_ORDER, needRealm: gate?.displayName ?? "筑基" };
}

async function fighterOf(tx: Tx, world: World, playerId: string, now: Date) {
  const [state] = await tx.select().from(playerStates).where(eq(playerStates.playerId, playerId)).limit(1);
  if (!state) throw new AppError("NOT_FOUND", "角色不存在");
  const items = await tx.select().from(playerItems).where(eq(playerItems.playerId, playerId));
  const skills = await tx.select().from(playerSkills).where(eq(playerSkills.playerId, playerId));
  const equipped = items.filter((row) => row.equippedSlot).map((row) => ({ slug: row.itemSlug, enhanceLevel: row.enhanceLevel }));
  const running = skills.filter((row) => row.runningSlot).map((row) => ({ slug: row.skillSlug, level: row.level }));
  const beast = await beastFight(tx, playerId, now);
  const stats = foldBeastStats(world, state.realmSlug, combatStats(world, state.realmSlug, equipped, running), beast.bonus);
  return {
    side: { attack: stats.attack, defense: stats.defense, hp: stats.hp, interval: stats.interval },
    skills: battleSkillsOf(
      world,
      state.realmSlug,
      skills.map((row) => ({ skillSlug: row.skillSlug, runningSlot: row.runningSlot, mastery: row.mastery })),
    ),
    companions: beast.companions,
    power: stats.power,
  };
}

async function ensure(tx: Tx, playerId: string, now: Date): Promise<TowerRow> {
  await tx.insert(playerTowers).values({ playerId, createdAt: now }).onConflictDoNothing();
  const row = await lockTower(tx, playerId);
  if (!row) throw new AppError("INTERNAL");
  return row;
}

async function lockTower(tx: Tx, playerId: string): Promise<TowerRow | null> {
  const [row] = await tx.select().from(playerTowers).where(eq(playerTowers.playerId, playerId)).for("update").limit(1);
  return row ?? null;
}

async function normalize(tx: Tx, row: TowerRow, now: Date): Promise<TowerRow> {
  const week = shanghaiWeekKey(now);
  const day = shanghaiDayKey(now);
  const patch: Partial<TowerRow> = {};
  if (row.weekKey !== week) {
    patch.weekKey = week;
    patch.weekGain = 0;
    patch.weekAt = null;
  }
  if (row.sweepDay !== day) {
    patch.sweepDay = day;
    patch.sweepCount = 0;
    patch.sweepsBought = 0;
  }
  if (Object.keys(patch).length === 0) return row;
  return save(tx, row.playerId, patch);
}

async function save(tx: Tx, playerId: string, patch: Partial<TowerRow>): Promise<TowerRow> {
  const [saved] = await tx.update(playerTowers).set(patch).where(eq(playerTowers.playerId, playerId)).returning();
  if (!saved) throw new AppError("INTERNAL");
  return saved;
}

async function settleDue(tx: Tx, now: Date): Promise<void> {
  const rows = await tx.select({ weekKey: playerTowers.weekKey }).from(playerTowers);
  const due = [...new Set(rows.map((row) => row.weekKey).filter((key): key is string => Boolean(key)))]
    .filter((key) => now.getTime() >= weekEnd(key).getTime())
    .sort();
  for (const weekKey of due) await settleWeek(tx, weekKey, now);
}

async function settleWeek(tx: Tx, weekKey: string, now: Date): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`tower:${weekKey}`}))`);
  const [done] = await tx.select({ weekKey: towerWeekSettlements.weekKey }).from(towerWeekSettlements).where(eq(towerWeekSettlements.weekKey, weekKey));
  if (done) return;
  const climbed = await tx
    .select()
    .from(playerTowers)
    .where(and(eq(playerTowers.weekKey, weekKey), sql`${playerTowers.weekGain} > 0`))
    .for("update");
  const board = [...climbed].sort((left, right) => right.weekGain - left.weekGain || stamp(left.weekAt) - stamp(right.weekAt) || left.playerId.localeCompare(right.playerId));
  for (const [index, row] of board.entries()) {
    const rank = index + 1;
    const coins = rankCoins(rank);
    await tx
      .update(playerTowers)
      .set({ lastWeekGain: row.weekGain, lastWeekRank: rank, lastWeekCoins: coins, coins: row.coins + coins })
      .where(eq(playerTowers.playerId, row.playerId));
    if (coins > 0) await sendRankMail(tx, row.playerId, weekKey, row.weekGain, rank, coins, now);
  }
  await tx.insert(towerWeekSettlements).values({ weekKey, settledAt: now });
}

async function sendRankMail(tx: Tx, playerId: string, weekKey: string, gain: number, rank: number, coins: number, now: Date): Promise<void> {
  const [campaign] = await tx
    .insert(mailCampaigns)
    .values({
      category: "system",
      title: "通天塔本周名次",
      body: `${weekKey} 你新过了 ${gain} 层，名次第 ${rank}。${coins} 塔币已经记在通天塔里，这封传书没有附件。`,
      attachments: [],
      audience: "players",
      expireAt: new Date(now.getTime() + MAIL_MS),
      status: "sent",
      sentAt: now,
      reason: "活动奖励",
      note: "通天塔先比本周新过的层数，再比到达时间",
      operator: "通天塔",
      requestId: `tower-week:${weekKey}:${playerId}`,
    })
    .returning({ id: mailCampaigns.id });
  if (!campaign) throw new AppError("INTERNAL");
  await tx.insert(mailTargets).values({ campaignId: campaign.id, playerId });
  await tx.insert(mailDeliveries).values({ campaignId: campaign.id, playerId, deliveredAt: now });
}

async function present(tx: Tx, playerId: string, row: TowerRow | null, needRealm: string, notice: string | null) {
  const highest = row?.highestFloor ?? 0;
  const stacks = stacksOf(row);
  const pending = row?.pendingFloor ? optionsOf(row.pendingOptions) : [];
  const nextFloor = !row || row.pendingFloor || highest >= TOWER_FLOORS ? null : floorOf(highest + 1);
  const shownNext = row ? nextFloor : floorOf(1);
  const focus = row?.pendingFloor ?? (highest >= TOWER_FLOORS ? TOWER_FLOORS : Math.max(1, highest + (row ? 1 : 1)));
  const chapterIndex = Math.floor((focus - 1) / FLOORS_PER_CHAPTER);
  const chapter = CHAPTERS[chapterIndex] ?? CHAPTERS[0]!;
  const from = chapterIndex * FLOORS_PER_CHAPTER + 1;
  const board = await boardOf(tx, playerId);
  return {
    unlocked: true,
    needRealm,
    coins: row?.coins ?? 0,
    highest,
    cap: TOWER_FLOORS,
    pendingFloor: row?.pendingFloor ?? null,
    pending,
    guardReady: row?.guardReady ?? false,
    sweepLeft: row ? sweepLeft(row) : SWEEP_FREE,
    sweepGain: sweepCoins(highest),
    buyLeft: row ? Math.max(0, SWEEP_BUY_MAX - row.sweepsBought) : SWEEP_BUY_MAX,
    buyCost: buyCost(row?.sweepsBought ?? 0),
    blessings: { attack: stacks.attack, defense: stacks.defense, hp: stacks.hp, cap: BLESSING_CAP, percent: BLESSING_BP / 100 },
    weekGain: row?.weekGain ?? 0,
    lastWeek: weekText(row),
    lastFight: fightOf(row?.lastFight),
    next: shownNext && (!row || !row.pendingFloor) && highest < TOWER_FLOORS
      ? { floor: shownNext.floor, name: shownNext.name, chapter: shownNext.chapter, blurb: shownNext.blurb, lord: shownNext.lord, attack: shownNext.attack, defense: shownNext.defense, hp: shownNext.hp, interval: shownNext.interval }
      : null,
    ribbon: Array.from({ length: FLOORS_PER_CHAPTER }, (_, offset) => {
      const floor = from + offset;
      const info = floorOf(floor);
      let state = "ahead";
      if (floor <= highest) state = "cleared";
      else if (floor === highest + 1) state = "next";
      return { floor, name: info.name, state };
    }),
    chapter: {
      name: chapter.name,
      lord: chapter.lord,
      from,
      to: from + FLOORS_PER_CHAPTER - 1,
      cleared: Math.max(0, Math.min(FLOORS_PER_CHAPTER, highest - from + 1)),
    },
    chapters: CHAPTERS.map((item, index) => {
      const start = index * FLOORS_PER_CHAPTER + 1;
      return {
        name: item.name,
        lord: item.lord,
        from: start,
        to: start + FLOORS_PER_CHAPTER - 1,
        cleared: Math.max(0, Math.min(FLOORS_PER_CHAPTER, highest - start + 1)),
      };
    }),
    board: board.board,
    self: board.self,
    rules: publicRules(),
    notice,
  };
}

function closedView(needRealm: string) {
  return { unlocked: false, needRealm, notice: null, rules: publicRules() };
}

function publicRules() {
  return {
    floors: TOWER_FLOORS,
    perChapter: FLOORS_PER_CHAPTER,
    sweepFree: SWEEP_FREE,
    sweepBuyMax: SWEEP_BUY_MAX,
    blessingPercent: BLESSING_BP / 100,
    blessingCap: BLESSING_CAP,
    guardCost: GUARD_COST,
    guardPercent: GUARD_BP / 100,
    coinInstead: COIN_INSTEAD,
  };
}

function sweepLeft(row: TowerRow): number {
  return Math.max(0, SWEEP_FREE + row.sweepsBought - row.sweepCount);
}

function stacksOf(row: TowerRow | null): Stacks {
  return { attack: row?.attackStacks ?? 0, defense: row?.defenseStacks ?? 0, hp: row?.hpStacks ?? 0 };
}

function optionsOf(value: unknown): BlessingOption[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const row = item as BlessingOption;
    if (typeof row.id !== "string" || typeof row.name !== "string" || typeof row.stat !== "string") return [];
    return [row];
  });
}

function fightOf(value: unknown): { floor: number; name: string; win: boolean; reason: string; seconds: number; coins: number; playerHp: number; bossHp: number } | null {
  if (!value || typeof value !== "object") return null;
  const row = value as { floor?: unknown; name?: unknown; win?: unknown; reason?: unknown; seconds?: unknown; coins?: unknown; playerHp?: unknown; bossHp?: unknown };
  if (typeof row.floor !== "number" || typeof row.name !== "string") return null;
  return {
    floor: row.floor,
    name: row.name,
    win: Boolean(row.win),
    reason: typeof row.reason === "string" ? row.reason : "",
    seconds: typeof row.seconds === "number" ? row.seconds : 0,
    coins: typeof row.coins === "number" ? row.coins : 0,
    playerHp: typeof row.playerHp === "number" ? row.playerHp : 0,
    bossHp: typeof row.bossHp === "number" ? row.bossHp : 0,
  };
}

function weekText(row: TowerRow | null): string {
  if (!row || row.lastWeekGain <= 0 || row.lastWeekRank == null) return "";
  if (row.lastWeekCoins > 0) return `上周新过 ${row.lastWeekGain} 层，名次第 ${row.lastWeekRank}，塔币 +${row.lastWeekCoins}`;
  return `上周新过 ${row.lastWeekGain} 层，名次第 ${row.lastWeekRank}`;
}

async function boardOf(tx: Tx, playerId: string) {
  const rows = await tx
    .select({
      playerId: playerTowers.playerId,
      name: players.username,
      floor: playerTowers.highestFloor,
      seconds: playerTowers.climbSeconds,
      reachedAt: playerTowers.reachedAt,
    })
    .from(playerTowers)
    .innerJoin(players, eq(players.id, playerTowers.playerId))
    .where(sql`${playerTowers.highestFloor} > 0`);
  const ranked = rows.sort((left, right) => right.floor - left.floor || left.seconds - right.seconds || stamp(left.reachedAt) - stamp(right.reachedAt) || left.playerId.localeCompare(right.playerId));
  const index = ranked.findIndex((row) => row.playerId === playerId);
  return {
    board: ranked.slice(0, 10).map((row, place) => ({ rank: place + 1, name: row.name, floor: row.floor, seconds: row.seconds })),
    self: index >= 0 ? { rank: index + 1, floor: ranked[index]!.floor, seconds: ranked[index]!.seconds } : null,
  };
}

function stamp(value: Date | null): number {
  return value ? value.getTime() : Number.MAX_SAFE_INTEGER;
}
