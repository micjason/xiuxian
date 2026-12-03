/**
 * 藏经阁：只能研修已经学会的功法。消耗重复技能书和时间，和炼丹共用队列长度。
 * 入门是学会时的效果；小成加强；大成改规则。取消未完成的研修退还技能书。
 */
import { and, eq, isNull } from "drizzle-orm";
import { playerDongfu, playerDongfuAlchemy, playerDongfuScripture, playerItems, playerSkills } from "../../db/schema.js";
import type { Tx } from "../../db/tx.js";
import { AppError } from "../../shared/errors.js";
import type { ContentSnapshot } from "../content/validate.js";
import { requireDongfu } from "./config.js";
import { durationFactor, facilitySize } from "./pace.js";
import { addStack, stackCount, takeStack } from "../loop/bag.js";
import { MASTERY_NAMES, masteryNote } from "../combat/mastery.js";

const RANK_SECONDS: Record<string, number> = { yellow: 20 * 60, xuan: 40 * 60, earth: 60 * 60, heaven: 90 * 60 };

export function scriptureBookCost(targetMastery: number): number {
  return targetMastery >= 2 ? 2 : 1;
}

export function scriptureSeconds(rank: string | null | undefined, targetMastery: number): number {
  const base = RANK_SECONDS[rank ?? ""] ?? RANK_SECONDS.yellow!;
  return Math.round(base * (targetMastery >= 2 ? 1.5 : 1));
}

async function loadStacks(tx: Tx, playerId: string) {
  return tx.select({ id: playerItems.id, itemSlug: playerItems.itemSlug, isStack: playerItems.isStack, quantity: playerItems.quantity }).from(playerItems).where(eq(playerItems.playerId, playerId));
}

export async function openCraftCount(tx: Tx, playerId: string): Promise<number> {
  const alchemy = await tx
    .select({ id: playerDongfuAlchemy.id })
    .from(playerDongfuAlchemy)
    .where(and(eq(playerDongfuAlchemy.playerId, playerId), isNull(playerDongfuAlchemy.claimedAt)));
  const scripture = await tx
    .select({ id: playerDongfuScripture.id })
    .from(playerDongfuScripture)
    .where(and(eq(playerDongfuScripture.playerId, playerId), isNull(playerDongfuScripture.claimedAt)));
  return alchemy.length + scripture.length;
}

function bookSlugFor(world: ContentSnapshot, skillSlug: string): string | null {
  return world.items.find((item) => item.kind === "skill_book" && item.skillSlug === skillSlug && item.enabled)?.slug ?? null;
}

function queueLengthOf(world: ContentSnapshot, alchemyLevel: number): number {
  const config = requireDongfu(world.globals.dongfu);
  return facilitySize(config.alchemyQueueLength, alchemyLevel, config.alchemyUpgrades, config.maxAlchemyQueue);
}

export async function scriptureView(tx: Tx, world: ContentSnapshot, playerId: string, now: Date) {
  const [dongfu] = await tx.select().from(playerDongfu).where(eq(playerDongfu.playerId, playerId)).limit(1);
  const jobs = await tx
    .select()
    .from(playerDongfuScripture)
    .where(and(eq(playerDongfuScripture.playerId, playerId), isNull(playerDongfuScripture.claimedAt)));
  const learned = await tx.select().from(playerSkills).where(eq(playerSkills.playerId, playerId));
  const items = await loadStacks(tx, playerId);
  const queueLength = queueLengthOf(world, dongfu?.alchemyLevel ?? 1);
  const skills = learned
    .map((row) => {
      const definition = world.skills.find((skill) => skill.slug === row.skillSlug);
      if (!definition) return null;
      const mastery = row.mastery ?? 0;
      const bookSlug = bookSlugFor(world, row.skillSlug);
      const job = jobs.find((item) => item.skillSlug === row.skillSlug);
      const next = mastery >= 2 ? null : mastery + 1;
      return {
        skillSlug: row.skillSlug,
        name: definition.displayName ?? row.skillSlug,
        mastery,
        masteryName: MASTERY_NAMES[Math.max(0, Math.min(2, mastery))] ?? "入门",
        nextMastery: next,
        nextName: next == null ? "" : (MASTERY_NAMES[next] ?? ""),
        booksHave: bookSlug ? stackCount(items, bookSlug) : 0,
        booksNeed: next == null ? 0 : scriptureBookCost(next),
        bookSlug: bookSlug ?? "",
        seconds: next == null ? 0 : scriptureSeconds(definition.rank, next),
        note: masteryNote(mastery, definition.effects, definition.cultivateBonusBp ?? 0),
        job: job
          ? {
              id: job.id,
              readyAt: job.readyAt.toISOString(),
              status: job.readyAt.getTime() <= now.getTime() ? "ready" : "crafting",
              targetMastery: job.targetMastery,
              books: job.books,
            }
          : null,
      };
    })
    .filter((row): row is NonNullable<typeof row> => row !== null)
    .sort((a, b) => a.mastery - b.mastery || a.name.localeCompare(b.name, "zh"));
  return {
    queueLength,
    open: jobs.length,
    claimable: jobs.filter((job) => job.readyAt.getTime() <= now.getTime()).length,
    skills,
  };
}

export async function startScripture(tx: Tx, world: ContentSnapshot, playerId: string, skillSlug: string, now: Date) {
  const learned = await tx.select().from(playerSkills).where(and(eq(playerSkills.playerId, playerId), eq(playerSkills.skillSlug, skillSlug)));
  const row = learned[0];
  if (!row) throw new AppError("SKILL_NOT_LEARNED", "还没学会这门功法，不能研修");
  const mastery = row.mastery ?? 0;
  if (mastery >= 2) throw new AppError("INVALID_INPUT", "这门功法已经大成");
  const definition = world.skills.find((skill) => skill.slug === skillSlug && skill.enabled);
  if (!definition) throw new AppError("NOT_FOUND", "这门功法已经不存在");
  const bookSlug = bookSlugFor(world, skillSlug);
  if (!bookSlug) throw new AppError("INVALID_INPUT", "这门功法没有技能书，无法研修");
  const openJob = await tx
    .select({ id: playerDongfuScripture.id })
    .from(playerDongfuScripture)
    .where(and(eq(playerDongfuScripture.playerId, playerId), eq(playerDongfuScripture.skillSlug, skillSlug), isNull(playerDongfuScripture.claimedAt)));
  if (openJob.length > 0) throw new AppError("INVALID_INPUT", "这门功法正在研修");
  const config = requireDongfu(world.globals.dongfu);
  const [dongfu] = await tx.select().from(playerDongfu).where(eq(playerDongfu.playerId, playerId)).limit(1);
  const queueLength = queueLengthOf(world, dongfu?.alchemyLevel ?? 1);
  if ((await openCraftCount(tx, playerId)) >= queueLength) throw new AppError("QUEUE_FULL");
  const target = mastery + 1;
  const books = scriptureBookCost(target);
  const items = await loadStacks(tx, playerId);
  if (stackCount(items, bookSlug) < books) throw new AppError("MATERIAL_SHORT", `技能书不足，需要 ${books} 本`);
  await takeStack(tx, items, bookSlug, books);
  const seconds = scriptureSeconds(definition.rank, target) * durationFactor(dongfu?.alchemyAllocation ?? 0, config.alchemyReducePercent, config.minDurationPercent);
  await tx.insert(playerDongfuScripture).values({
    playerId,
    skillSlug,
    books,
    targetMastery: target,
    startedAt: now,
    readyAt: new Date(now.getTime() + seconds * 1000),
  });
}

export async function cancelScripture(tx: Tx, world: ContentSnapshot, playerId: string, jobId: string, now: Date) {
  const [job] = await tx.select().from(playerDongfuScripture).where(and(eq(playerDongfuScripture.id, jobId), eq(playerDongfuScripture.playerId, playerId))).limit(1);
  if (!job || job.claimedAt) throw new AppError("NOT_FOUND", "没有这场研修");
  if (job.readyAt.getTime() <= now.getTime()) throw new AppError("INVALID_INPUT", "已经研修完成，请领取");
  const bookSlug = bookSlugFor(world, job.skillSlug);
  if (bookSlug) await addStack(tx, playerId, bookSlug, job.books, "scripture_cancel", now);
  await tx.delete(playerDongfuScripture).where(eq(playerDongfuScripture.id, job.id));
}

export async function claimScripture(tx: Tx, world: ContentSnapshot, playerId: string, jobId: string | undefined, now: Date) {
  const jobs = await tx
    .select()
    .from(playerDongfuScripture)
    .where(and(eq(playerDongfuScripture.playerId, playerId), isNull(playerDongfuScripture.claimedAt)));
  const ready = jobs.filter((job) => job.readyAt.getTime() <= now.getTime() && (jobId === undefined || job.id === jobId));
  if (ready.length === 0) throw new AppError("INVALID_INPUT", jobId ? "这场研修还没完成" : "没有可以领取的研修");
  const names: string[] = [];
  for (const job of ready) {
    await tx.update(playerSkills).set({ mastery: job.targetMastery }).where(and(eq(playerSkills.playerId, playerId), eq(playerSkills.skillSlug, job.skillSlug)));
    await tx.update(playerDongfuScripture).set({ claimedAt: now }).where(eq(playerDongfuScripture.id, job.id));
    const definition = world.skills.find((skill) => skill.slug === job.skillSlug);
    names.push(`${definition?.displayName ?? job.skillSlug}·${MASTERY_NAMES[job.targetMastery] ?? "小成"}`);
  }
  return names;
}
