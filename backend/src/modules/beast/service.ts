/**
 * 灵宠。筑基后开启。
 * 每天收一次魂火，用来注灵。寻宠拿新的或碎片。阴气和碎片用来塑魂，塑魂不退。
 * 灵棺里放一只，按棺的等级慢慢涨境界。上阵最多三只，战斗里每 6 次普攻轮到一只放技能。
 */
import { and, eq, sql } from "drizzle-orm";
import { contentItems, contentRealms, contentSkills, playerBeastFragments, playerBeastHalls, playerBeasts, playerItems, playerSkills, playerStates } from "../../db/schema.js";
import type { Tx } from "../../db/tx.js";
import type { CombatSkill } from "../combat/battle.js";
import { AppError } from "../../shared/errors.js";
import {
  BEASTS,
  BENCH_BP,
  COFFIN_MAX,
  COFFIN_XP_PER_HOUR,
  DEPLOY_LIMIT,
  EMPTY_STATS,
  MAX_STAR,
  QUALITY_NAME,
  SEEK_COST,
  SEEK_DAILY,
  SOUL_XP,
  STARTER_SLUG,
  UNLOCK_SORT_ORDER,
  YIN_DAILY,
  YIN_PRICE,
  addStats,
  beastDef,
  extraSkillOpen,
  grownStats,
  innateSkill,
  pourSoul,
  pourXp,
  shareStats,
  starCost,
  xpNeed,
  type BeastStats,
} from "./catalog.js";

type Hall = typeof playerBeastHalls.$inferSelect;
type BeastRow = typeof playerBeasts.$inferSelect;

export type BeastFight = { bonus: BeastStats; companions: CombatSkill[] };

function dayKey(now: Date): string {
  const shifted = new Date(now.getTime() + 8 * 3_600_000);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  const d = String(shifted.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

async function owner(tx: Tx, playerId: string): Promise<{ sortOrder: number; realmName: string; spiritStones: number }> {
  const [state] = await tx.select().from(playerStates).where(eq(playerStates.playerId, playerId)).for("update");
  if (!state) throw new AppError("NOT_FOUND", "没有这个修士");
  const [realm] = await tx.select().from(contentRealms).where(eq(contentRealms.slug, state.realmSlug));
  return { sortOrder: realm?.sortOrder ?? 0, realmName: realm?.displayName ?? state.realmSlug, spiritStones: state.spiritStones };
}

async function gateName(tx: Tx): Promise<string> {
  const [realm] = await tx.select({ displayName: contentRealms.displayName }).from(contentRealms).where(eq(contentRealms.sortOrder, UNLOCK_SORT_ORDER)).limit(1);
  return realm?.displayName ?? "筑基";
}

async function ensureHall(tx: Tx, playerId: string): Promise<Hall> {
  const [existing] = await tx.select().from(playerBeastHalls).where(eq(playerBeastHalls.playerId, playerId)).for("update");
  if (existing) return existing;
  const [created] = await tx.insert(playerBeastHalls).values({ playerId }).returning();
  return created!;
}

async function fragmentsOf(tx: Tx, playerId: string): Promise<Map<string, number>> {
  const rows = await tx.select().from(playerBeastFragments).where(eq(playerBeastFragments.playerId, playerId));
  return new Map(rows.map((row) => [row.slug, row.count]));
}

async function addFragments(tx: Tx, playerId: string, slug: string, count: number): Promise<void> {
  await tx
    .insert(playerBeastFragments)
    .values({ playerId, slug, count })
    .onConflictDoUpdate({
      target: [playerBeastFragments.playerId, playerBeastFragments.slug],
      set: { count: sql`${playerBeastFragments.count} + ${count}` },
    });
}

async function spendFragments(tx: Tx, playerId: string, slug: string, count: number): Promise<void> {
  const [row] = await tx
    .select()
    .from(playerBeastFragments)
    .where(and(eq(playerBeastFragments.playerId, playerId), eq(playerBeastFragments.slug, slug)))
    .for("update");
  if (!row || row.count < count) throw new AppError("INVALID_INPUT", "本体碎片不够");
  await tx
    .update(playerBeastFragments)
    .set({ count: row.count - count })
    .where(and(eq(playerBeastFragments.playerId, playerId), eq(playerBeastFragments.slug, slug)));
}

function itemStats(item: { attack: number | null; defense: number | null; hp: number | null; speed: number | null } | undefined): BeastStats {
  return { attack: item?.attack ?? 0, defense: item?.defense ?? 0, hp: item?.hp ?? 0, speed: item?.speed ?? 0 };
}

async function gearStats(tx: Tx, row: BeastRow): Promise<BeastStats> {
  let total = { ...EMPTY_STATS };
  for (const itemId of [row.weaponItemId, row.clothesItemId]) {
    if (!itemId) continue;
    const [owned] = await tx.select().from(playerItems).where(eq(playerItems.id, itemId));
    if (!owned) continue;
    const [def] = await tx.select().from(contentItems).where(eq(contentItems.slug, owned.itemSlug));
    total = addStats(total, itemStats(def));
  }
  return total;
}

async function syncCoffin(tx: Tx, playerId: string, now: Date, cap: number): Promise<void> {
  const [hall] = await tx.select().from(playerBeastHalls).where(eq(playerBeastHalls.playerId, playerId)).for("update");
  if (!hall) return;
  const [row] = await tx.select().from(playerBeasts).where(and(eq(playerBeasts.playerId, playerId), eq(playerBeasts.inCoffin, true))).for("update");
  if (!row?.coffinSince) return;
  const hours = Math.max(0, (now.getTime() - row.coffinSince.getTime()) / 3_600_000);
  const gain = hours * hall.coffinLevel * COFFIN_XP_PER_HOUR;
  const next = pourXp(row.realmOrder, row.realmXp, gain, cap);
  await tx.update(playerBeasts).set({ realmOrder: next.realmOrder, realmXp: next.realmXp, coffinSince: now }).where(eq(playerBeasts.id, row.id));
}

async function requireOpen(tx: Tx, playerId: string, now: Date): Promise<{ cap: number; hall: Hall }> {
  const who = await owner(tx, playerId);
  if (who.sortOrder < UNLOCK_SORT_ORDER) throw new AppError("INVALID_INPUT", `${await gateName(tx)}后才能收灵宠`);
  const hall = await ensureHall(tx, playerId);
  await syncCoffin(tx, playerId, now, who.sortOrder);
  return { cap: who.sortOrder, hall: (await tx.select().from(playerBeastHalls).where(eq(playerBeastHalls.playerId, playerId)))[0] ?? hall };
}

async function grantStarter(tx: Tx, playerId: string): Promise<void> {
  const rows = await tx.select({ id: playerBeasts.id }).from(playerBeasts).where(eq(playerBeasts.playerId, playerId));
  if (rows.length > 0) return;
  await tx.insert(playerBeasts).values({ playerId, slug: STARTER_SLUG, deploySlot: 1 });
}

function dayCount(storedDay: string | null, count: number, today: string): number {
  return storedDay === today ? count : 0;
}

export async function readBeasts(tx: Tx, playerId: string, now: Date) {
  const who = await owner(tx, playerId);
  const need = await gateName(tx);
  const rules = {
    deploy: DEPLOY_LIMIT,
    benchPercent: BENCH_BP / 100,
    maxStar: MAX_STAR,
    soulXp: SOUL_XP,
    seekCost: SEEK_COST,
    seekDaily: SEEK_DAILY,
    yinPrice: YIN_PRICE,
    yinDaily: YIN_DAILY,
    coffinMax: COFFIN_MAX,
    coffinXpPerHour: COFFIN_XP_PER_HOUR,
    castEveryAttacks: 6,
  };
  if (who.sortOrder < UNLOCK_SORT_ORDER) {
    return { unlocked: false, needRealm: need, rules, soulFire: 0, yinQi: 0, coffinLevel: 1, seekLeft: 0, yinLeft: 0, soulClaimed: false, beasts: [], gear: [], skills: [], catalog: catalogView() };
  }
  await ensureHall(tx, playerId);
  await grantStarter(tx, playerId);
  await syncCoffin(tx, playerId, now, who.sortOrder);
  return viewOf(tx, playerId, now, who.sortOrder);
}

async function viewOf(tx: Tx, playerId: string, now: Date, cap: number, notice?: string) {
  const today = dayKey(now);
  const [hall] = await tx.select().from(playerBeastHalls).where(eq(playerBeastHalls.playerId, playerId));
  const rows = await tx.select().from(playerBeasts).where(eq(playerBeasts.playerId, playerId));
  const fragments = await fragmentsOf(tx, playerId);
  const gear = await freeGear(tx, playerId);
  const learned = await tx.select().from(playerSkills).where(eq(playerSkills.playerId, playerId));
  const skillNames = new Map((await tx.select({ slug: contentSkills.slug, displayName: contentSkills.displayName }).from(contentSkills)).map((row) => [row.slug, row.displayName ?? row.slug]));
  const beasts = [];
  for (const row of rows.sort((left, right) => (left.deploySlot ?? 99) - (right.deploySlot ?? 99) || left.slug.localeCompare(right.slug))) {
    const def = beastDef(row.slug);
    if (!def) continue;
    const grown = grownStats(def, row.star, row.realmOrder);
    const worn = await gearStats(tx, row);
    const full = addStats(grown, worn);
    const shared = shareStats(full, row.deploySlot != null);
    const next = row.star >= MAX_STAR ? null : starCost(row.star + 1);
    beasts.push({
      id: row.id,
      slug: row.slug,
      name: def.name,
      quality: def.quality,
      qualityName: QUALITY_NAME[def.quality],
      role: def.role === "guard" ? "护卫" : "出力",
      blurb: def.blurb,
      star: row.star,
      maxStar: MAX_STAR,
      realmOrder: row.realmOrder,
      realmCap: cap,
      realmXp: Math.floor(row.realmXp),
      realmNeed: row.realmOrder >= cap ? 0 : xpNeed(row.realmOrder),
      deployed: row.deploySlot,
      inCoffin: row.inCoffin,
      attack: shared.attack,
      defense: shared.defense,
      hp: shared.hp,
      speed: shared.speed,
      fullAttack: full.attack,
      share: row.deploySlot != null ? "上阵" : "随行",
      skillName: def.skillName,
      skillText: def.skillText,
      extraSkill: row.extraSkillSlug,
      extraSkillName: row.extraSkillSlug ? skillNames.get(row.extraSkillSlug) ?? row.extraSkillSlug : "",
      extraOpen: extraSkillOpen(def, row.star),
      fragments: fragments.get(row.slug) ?? 0,
      starCost: next,
      weaponItemId: row.weaponItemId,
      clothesItemId: row.clothesItemId,
    });
  }
  const seekUsed = dayCount(hall?.seekDay ?? null, hall?.seekCount ?? 0, today);
  const yinUsed = dayCount(hall?.yinBuyDay ?? null, hall?.yinBought ?? 0, today);
  return {
    unlocked: true,
    needRealm: await gateName(tx),
    rules: {
      deploy: DEPLOY_LIMIT,
      benchPercent: BENCH_BP / 100,
      maxStar: MAX_STAR,
      soulXp: SOUL_XP,
      seekCost: SEEK_COST,
      seekDaily: SEEK_DAILY,
      yinPrice: YIN_PRICE,
      yinDaily: YIN_DAILY,
      coffinMax: COFFIN_MAX,
      coffinXpPerHour: COFFIN_XP_PER_HOUR,
      castEveryAttacks: 6,
    },
    soulFire: hall?.soulFire ?? 0,
    yinQi: hall?.yinQi ?? 0,
    coffinLevel: hall?.coffinLevel ?? 1,
    seekLeft: Math.max(0, SEEK_DAILY - seekUsed),
    yinLeft: Math.max(0, YIN_DAILY - yinUsed),
    soulClaimed: hall?.soulClaimDay === today,
    beasts,
    gear,
    skills: learned.map((row) => ({ slug: row.skillSlug, name: skillNames.get(row.skillSlug) ?? row.skillSlug })),
    catalog: catalogView(),
    ...(notice ? { notice } : {}),
  };
}

function catalogView() {
  return BEASTS.map((def) => ({ slug: def.slug, name: def.name, quality: def.quality, qualityName: QUALITY_NAME[def.quality], role: def.role === "guard" ? "护卫" : "出力", blurb: def.blurb, skillName: def.skillName }));
}

async function freeGear(tx: Tx, playerId: string) {
  const items = await tx.select().from(playerItems).where(eq(playerItems.playerId, playerId));
  const worn = new Set(
    (await tx.select({ weapon: playerBeasts.weaponItemId, clothes: playerBeasts.clothesItemId }).from(playerBeasts).where(eq(playerBeasts.playerId, playerId))).flatMap((row) => [row.weapon, row.clothes].filter((id): id is string => Boolean(id))),
  );
  const defs = await tx.select().from(contentItems);
  const bySlug = new Map(defs.map((row) => [row.slug, row]));
  return items
    .filter((item) => !item.equippedSlot && !item.isStack && !worn.has(item.id))
    .flatMap((item) => {
      const def = bySlug.get(item.itemSlug);
      if (!def || (def.slot !== "weapon" && def.slot !== "clothes")) return [];
      return [{ id: item.id, name: def.displayName ?? def.slug, slot: def.slot, attack: def.attack ?? 0, defense: def.defense ?? 0, hp: def.hp ?? 0, speed: def.speed ?? 0 }];
    })
    .sort((left, right) => right.attack + right.defense + right.hp - (left.attack + left.defense + left.hp))
    .slice(0, 8);
}

export async function claimSoul(tx: Tx, playerId: string, now: Date) {
  const { cap } = await requireOpen(tx, playerId, now);
  const today = dayKey(now);
  const [hall] = await tx.select().from(playerBeastHalls).where(eq(playerBeastHalls.playerId, playerId)).for("update");
  if (!hall) throw new AppError("INTERNAL");
  if (hall.soulClaimDay === today) throw new AppError("INVALID_INPUT", "今天的魂火已经收过了");
  const gain = 8 + cap * 2;
  await tx.update(playerBeastHalls).set({ soulFire: hall.soulFire + gain, soulClaimDay: today }).where(eq(playerBeastHalls.playerId, playerId));
  return viewOf(tx, playerId, now, cap, `收得魂火 ${gain}`);
}

export async function seekBeast(tx: Tx, playerId: string, now: Date, randomInt: (min: number, max: number) => number) {
  const who = await owner(tx, playerId);
  const { cap } = await requireOpen(tx, playerId, now);
  if (who.spiritStones < SEEK_COST) throw new AppError("INVALID_INPUT", "灵石不够，寻一次要 40 灵石");
  const today = dayKey(now);
  const [hall] = await tx.select().from(playerBeastHalls).where(eq(playerBeastHalls.playerId, playerId)).for("update");
  if (!hall) throw new AppError("INTERNAL");
  const used = dayCount(hall.seekDay, hall.seekCount, today);
  if (used >= SEEK_DAILY) throw new AppError("INVALID_INPUT", "今天的寻宠次数用完了");
  await tx.update(playerStates).set({ spiritStones: who.spiritStones - SEEK_COST }).where(eq(playerStates.playerId, playerId));
  await tx.update(playerBeastHalls).set({ seekDay: today, seekCount: used + 1 }).where(eq(playerBeastHalls.playerId, playerId));
  const roll = randomInt(1, 101);
  const owned = new Set((await tx.select({ slug: playerBeasts.slug }).from(playerBeasts).where(eq(playerBeasts.playerId, playerId))).map((row) => row.slug));
  let notice: string;
  if (roll >= 96) {
    await tx.update(playerBeastHalls).set({ yinQi: hall.yinQi + 2 }).where(eq(playerBeastHalls.playerId, playerId));
    notice = "寻到阴气 2";
  } else if (roll >= 71) {
    const missing = BEASTS.find((def) => !owned.has(def.slug));
    if (missing) {
      await tx.insert(playerBeasts).values({ playerId, slug: missing.slug });
      notice = `收服了${missing.name}`;
    } else {
      const def = BEASTS[randomInt(0, BEASTS.length)] ?? BEASTS[0]!;
      await addFragments(tx, playerId, def.slug, 4);
      notice = `寻到${def.name}的碎片 4`;
    }
  } else {
    const def = BEASTS[randomInt(0, BEASTS.length)] ?? BEASTS[0]!;
    const count = 3 + randomInt(0, 4);
    await addFragments(tx, playerId, def.slug, count);
    notice = `寻到${def.name}的碎片 ${count}`;
  }
  return viewOf(tx, playerId, now, cap, notice);
}

export async function buyYin(tx: Tx, playerId: string, now: Date) {
  const who = await owner(tx, playerId);
  const { cap } = await requireOpen(tx, playerId, now);
  if (who.spiritStones < YIN_PRICE) throw new AppError("INVALID_INPUT", "灵石不够");
  const today = dayKey(now);
  const [hall] = await tx.select().from(playerBeastHalls).where(eq(playerBeastHalls.playerId, playerId)).for("update");
  if (!hall) throw new AppError("INTERNAL");
  const used = dayCount(hall.yinBuyDay, hall.yinBought, today);
  if (used >= YIN_DAILY) throw new AppError("INVALID_INPUT", "今天的阴气换完了");
  await tx.update(playerStates).set({ spiritStones: who.spiritStones - YIN_PRICE }).where(eq(playerStates.playerId, playerId));
  await tx.update(playerBeastHalls).set({ yinQi: hall.yinQi + 1, yinBuyDay: today, yinBought: used + 1 }).where(eq(playerBeastHalls.playerId, playerId));
  return viewOf(tx, playerId, now, cap, "换到阴气 1");
}

export async function upgradeCoffin(tx: Tx, playerId: string, now: Date) {
  const who = await owner(tx, playerId);
  const { cap } = await requireOpen(tx, playerId, now);
  const [hall] = await tx.select().from(playerBeastHalls).where(eq(playerBeastHalls.playerId, playerId)).for("update");
  if (!hall) throw new AppError("INTERNAL");
  if (hall.coffinLevel >= COFFIN_MAX) throw new AppError("INVALID_INPUT", "灵棺已经满级");
  const cost = hall.coffinLevel * 80;
  if (who.spiritStones < cost) throw new AppError("INVALID_INPUT", `灵石不够，升级要 ${cost}`);
  await tx.update(playerStates).set({ spiritStones: who.spiritStones - cost }).where(eq(playerStates.playerId, playerId));
  await tx.update(playerBeastHalls).set({ coffinLevel: hall.coffinLevel + 1 }).where(eq(playerBeastHalls.playerId, playerId));
  return viewOf(tx, playerId, now, cap, `灵棺升到 ${hall.coffinLevel + 1} 级`);
}

async function beastRow(tx: Tx, playerId: string, beastId: string): Promise<BeastRow> {
  const [row] = await tx.select().from(playerBeasts).where(and(eq(playerBeasts.id, beastId), eq(playerBeasts.playerId, playerId))).for("update");
  if (!row || !beastDef(row.slug)) throw new AppError("NOT_FOUND", "没有这只灵宠");
  return row;
}

export async function feedBeast(tx: Tx, playerId: string, beastId: string, count: number, now: Date) {
  const { cap } = await requireOpen(tx, playerId, now);
  const row = await beastRow(tx, playerId, beastId);
  const [hall] = await tx.select().from(playerBeastHalls).where(eq(playerBeastHalls.playerId, playerId)).for("update");
  if (!hall) throw new AppError("INTERNAL");
  const want = Math.max(1, Math.min(100, Math.floor(count) || 1));
  if (row.realmOrder >= cap) throw new AppError("INVALID_INPUT", "灵宠境界不能超过你");
  if (hall.soulFire <= 0) throw new AppError("INVALID_INPUT", "没有魂火");
  const poured = pourSoul(row.realmOrder, row.realmXp, Math.min(want, hall.soulFire), cap);
  if (poured.spent <= 0) throw new AppError("INVALID_INPUT", "灵宠境界不能超过你");
  await tx.update(playerBeastHalls).set({ soulFire: hall.soulFire - poured.spent }).where(eq(playerBeastHalls.playerId, playerId));
  await tx.update(playerBeasts).set({ realmOrder: poured.realmOrder, realmXp: poured.realmXp }).where(eq(playerBeasts.id, row.id));
  return viewOf(tx, playerId, now, cap, `注灵用了魂火 ${poured.spent}`);
}

export async function starBeast(tx: Tx, playerId: string, beastId: string, now: Date) {
  const { cap } = await requireOpen(tx, playerId, now);
  const row = await beastRow(tx, playerId, beastId);
  const def = beastDef(row.slug)!;
  if (row.star >= MAX_STAR) throw new AppError("INVALID_INPUT", "已经满星，塑魂不能再退");
  const cost = starCost(row.star + 1);
  const [hall] = await tx.select().from(playerBeastHalls).where(eq(playerBeastHalls.playerId, playerId)).for("update");
  if (!hall || hall.yinQi < cost.yin) throw new AppError("INVALID_INPUT", "阴气不够");
  await spendFragments(tx, playerId, row.slug, cost.fragments);
  await tx.update(playerBeastHalls).set({ yinQi: hall.yinQi - cost.yin }).where(eq(playerBeastHalls.playerId, playerId));
  await tx.update(playerBeasts).set({ star: row.star + 1 }).where(eq(playerBeasts.id, row.id));
  return viewOf(tx, playerId, now, cap, `${def.name}塑魂到 ${row.star + 1} 星`);
}

export async function deployBeast(tx: Tx, playerId: string, beastId: string, slot: number, now: Date) {
  const { cap } = await requireOpen(tx, playerId, now);
  const row = await beastRow(tx, playerId, beastId);
  const next = Math.floor(slot);
  if (next !== 0 && (next < 1 || next > DEPLOY_LIMIT)) throw new AppError("INVALID_INPUT", "上阵位置是 1 到 3");
  if (next === 0) {
    await tx.update(playerBeasts).set({ deploySlot: null }).where(eq(playerBeasts.id, row.id));
    return viewOf(tx, playerId, now, cap, "已撤下");
  }
  await tx.update(playerBeasts).set({ deploySlot: null }).where(and(eq(playerBeasts.playerId, playerId), eq(playerBeasts.deploySlot, next)));
  await tx.update(playerBeasts).set({ deploySlot: next }).where(eq(playerBeasts.id, row.id));
  return viewOf(tx, playerId, now, cap, `上阵到第 ${next} 位`);
}

export async function coffinBeast(tx: Tx, playerId: string, beastId: string, now: Date) {
  const { cap } = await requireOpen(tx, playerId, now);
  const row = await beastRow(tx, playerId, beastId);
  if (row.inCoffin) {
    await tx.update(playerBeasts).set({ inCoffin: false, coffinSince: null }).where(eq(playerBeasts.id, row.id));
    return viewOf(tx, playerId, now, cap, "已从灵棺取出");
  }
  await tx.update(playerBeasts).set({ inCoffin: false, coffinSince: null }).where(and(eq(playerBeasts.playerId, playerId), eq(playerBeasts.inCoffin, true)));
  await tx.update(playerBeasts).set({ inCoffin: true, coffinSince: now }).where(eq(playerBeasts.id, row.id));
  return viewOf(tx, playerId, now, cap, "放入灵棺，会自己修炼");
}

export async function equipBeast(tx: Tx, playerId: string, beastId: string, slot: string, itemId: string | null, now: Date) {
  const { cap } = await requireOpen(tx, playerId, now);
  const row = await beastRow(tx, playerId, beastId);
  if (slot !== "weapon" && slot !== "clothes") throw new AppError("INVALID_INPUT", "灵宠只能穿武器和衣服");
  const column = slot === "weapon" ? "weaponItemId" : "clothesItemId";
  if (!itemId) {
    await tx.update(playerBeasts).set({ [column]: null }).where(eq(playerBeasts.id, row.id));
    return viewOf(tx, playerId, now, cap, "已卸下");
  }
  const [item] = await tx.select().from(playerItems).where(and(eq(playerItems.id, itemId), eq(playerItems.playerId, playerId)));
  if (!item || item.isStack) throw new AppError("INVALID_INPUT", "没有这件装备");
  if (item.equippedSlot) throw new AppError("INVALID_INPUT", "先从自己身上脱下来");
  const [def] = await tx.select().from(contentItems).where(eq(contentItems.slug, item.itemSlug));
  if (def?.slot !== slot) throw new AppError("INVALID_INPUT", slot === "weapon" ? "这件不是武器" : "这件不是衣服");
  const others = await tx.select().from(playerBeasts).where(eq(playerBeasts.playerId, playerId));
  if (others.some((other) => other.id !== row.id && (other.weaponItemId === itemId || other.clothesItemId === itemId))) {
    throw new AppError("INVALID_INPUT", "这件已经穿在别的灵宠身上");
  }
  await tx.update(playerBeasts).set({ [column]: itemId }).where(eq(playerBeasts.id, row.id));
  return viewOf(tx, playerId, now, cap, "穿上了");
}

export async function skillBeast(tx: Tx, playerId: string, beastId: string, skillSlug: string, now: Date) {
  const { cap } = await requireOpen(tx, playerId, now);
  const row = await beastRow(tx, playerId, beastId);
  const def = beastDef(row.slug)!;
  if (!skillSlug) {
    await tx.update(playerBeasts).set({ extraSkillSlug: null }).where(eq(playerBeasts.id, row.id));
    return viewOf(tx, playerId, now, cap, "卸下了附加功法");
  }
  if (!extraSkillOpen(def, row.star)) throw new AppError("INVALID_INPUT", "橙色或红色灵宠满星后才能带一门功法");
  const [learned] = await tx.select().from(playerSkills).where(and(eq(playerSkills.playerId, playerId), eq(playerSkills.skillSlug, skillSlug)));
  if (!learned) throw new AppError("INVALID_INPUT", "还没学会这门功法");
  await tx.update(playerBeasts).set({ extraSkillSlug: skillSlug }).where(eq(playerBeasts.id, row.id));
  return viewOf(tx, playerId, now, cap, "带上了功法");
}

/** 战斗用。没开灵宠时不加属性、不放技能。会把灵棺里已经过去的时间结算掉。 */
export async function beastFight(tx: Tx, playerId: string, now: Date): Promise<BeastFight> {
  const who = await owner(tx, playerId);
  if (who.sortOrder < UNLOCK_SORT_ORDER) return { bonus: { ...EMPTY_STATS }, companions: [] };
  const [hall] = await tx.select().from(playerBeastHalls).where(eq(playerBeastHalls.playerId, playerId));
  if (!hall) return { bonus: { ...EMPTY_STATS }, companions: [] };
  await syncCoffin(tx, playerId, now, who.sortOrder);
  const rows = await tx.select().from(playerBeasts).where(eq(playerBeasts.playerId, playerId));
  let bonus = { ...EMPTY_STATS };
  const companions: CombatSkill[] = [];
  const deployed = rows.filter((row) => row.deploySlot != null).sort((left, right) => (left.deploySlot ?? 0) - (right.deploySlot ?? 0));
  for (const row of rows) {
    const def = beastDef(row.slug);
    if (!def) continue;
    const full = addStats(grownStats(def, row.star, row.realmOrder), await gearStats(tx, row));
    bonus = addStats(bonus, shareStats(full, row.deploySlot != null));
  }
  const skillNames = new Map((await tx.select({ slug: contentSkills.slug, displayName: contentSkills.displayName, damageMultBp: contentSkills.damageMultBp }).from(contentSkills)).map((row) => [row.slug, row]));
  for (const row of deployed) {
    const def = beastDef(row.slug);
    if (!def) continue;
    companions.push(innateSkill(def));
    if (row.extraSkillSlug && extraSkillOpen(def, row.star)) {
      const skill = skillNames.get(row.extraSkillSlug);
      companions.push({
        slug: `beast-skill:${row.extraSkillSlug}`,
        name: skill?.displayName ?? row.extraSkillSlug,
        castMode: "auto",
        castEveryAttacks: 6,
        damageMultBp: skill?.damageMultBp ?? 10000,
      });
    }
  }
  return { bonus, companions };
}
