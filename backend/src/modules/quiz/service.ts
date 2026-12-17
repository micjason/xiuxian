/**
 * 午时论道。上海时间每天 12:00 到 12:30 开放。
 * 所有人同一天答同一份十题，每题 20 秒。
 * 当场奖励按答对题数发。名次在散场后算，先比答对，再比用时，灵石进传书。
 */
import { and, eq, isNull, sql } from "drizzle-orm";
import { mailCampaigns, mailDeliveries, mailTargets, playerQuizDays, playerStates, players, quizDaySettlements, contentRealms } from "../../db/schema.js";
import type { Tx } from "../../db/tx.js";
import { AppError } from "../../shared/errors.js";
import { BANK, PAPER_SIZE, QUESTION_SECONDS, paperFor, type QuizQuestion } from "./bank.js";

const OPEN_MS = 12 * 3_600_000;
const WINDOW_MS = 30 * 60_000;
const QUESTION_MS = QUESTION_SECONDS * 1000;
const RANK_MAIL_MS = 14 * 86_400_000;

export const QUIZ_RULES = {
  stonesEach: 30,
  minutes: [
    { correct: 5, minutes: 5 },
    { correct: 8, minutes: 10 },
    { correct: 10, minutes: 20 },
  ],
  rank: [
    { through: 1, stones: 200 },
    { through: 3, stones: 100 },
    { through: 10, stones: 50 },
  ],
  streak: [
    { days: 3, stones: 30 },
    { days: 7, stones: 80 },
  ],
} as const;

type QuizRow = typeof playerQuizDays.$inferSelect;

export type QuizReward = {
  stones: number;
  cultivation: number;
  minutes: number;
  streak: number;
  streakStones: number;
  rank: number | null;
  rankStones: number;
};

export type QuizReview = { prompt: string; choice: string; answer: string; right: boolean; explain: string };
export type QuizBoardRow = { rank: number; name: string; correct: number; seconds: number; self: boolean };

export type QuizView = {
  phase: "before" | "open" | "after";
  dayKey: string;
  opensAt: string;
  closesAt: string;
  total: number;
  seconds: number;
  started: boolean;
  finished: boolean;
  answered: number;
  correct: number;
  question: { index: number; prompt: string; options: string[]; deadlineMs: number } | null;
  reward: QuizReward | null;
  review: QuizReview[];
  board: QuizBoardRow[];
  yesterday: { dayKey: string; correct: number; total: number; rank: number | null; rankStones: number; streak: number } | null;
  rules: typeof QUIZ_RULES;
  notice?: string;
  detail?: string;
};

export function quizWindow(now: Date): { phase: "before" | "open" | "after"; dayKey: string; opensAt: Date; closesAt: Date } {
  const shifted = new Date(now.getTime() + 8 * 3_600_000);
  const dayStartUtc = Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate()) - 8 * 3_600_000;
  const opensAt = new Date(dayStartUtc + OPEN_MS);
  const closesAt = new Date(opensAt.getTime() + WINDOW_MS);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  const d = String(shifted.getUTCDate()).padStart(2, "0");
  const phase = now < opensAt ? "before" : now >= closesAt ? "after" : "open";
  return { phase, dayKey: `${y}-${m}-${d}`, opensAt, closesAt };
}

export function rewardFor(correct: number, perSecond: number): { stones: number; cultivation: number; minutes: number } {
  const stones = correct * QUIZ_RULES.stonesEach;
  const minutes = [...QUIZ_RULES.minutes].reverse().find((tier) => correct >= tier.correct)?.minutes ?? 0;
  const cultivation = minutes > 0 && perSecond > 0 ? Math.round(perSecond * minutes * 60) : 0;
  return { stones, cultivation, minutes };
}

export function streakStoneFor(streak: number): number {
  return QUIZ_RULES.streak.find((tier) => tier.days === streak)?.stones ?? 0;
}

export function rankStoneFor(rank: number): number {
  return QUIZ_RULES.rank.find((tier) => rank <= tier.through)?.stones ?? 0;
}

function correctCount(paper: QuizQuestion[], choices: number[]): number {
  return choices.reduce((sum, choice, index) => sum + (choice === paper[index]?.answer ? 1 : 0), 0);
}

function asNumbers(value: unknown): number[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item) => typeof item === "number" && Number.isFinite(item));
}

function elapsedTotal(value: unknown): number {
  return asNumbers(value).reduce((sum, item) => sum + item, 0);
}

function previousDay(dayKey: string): string {
  const [year, month, day] = dayKey.split("-").map(Number);
  const date = new Date(Date.UTC(year ?? 1970, (month ?? 1) - 1, day ?? 1));
  date.setUTCDate(date.getUTCDate() - 1);
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function windowEnd(dayKey: string): Date {
  const [year, month, day] = dayKey.split("-").map(Number);
  return new Date(Date.UTC(year ?? 1970, (month ?? 1) - 1, day ?? 1) - 8 * 3_600_000 + OPEN_MS + WINDOW_MS);
}

type Progress = { choices: number[]; elapsed: number[]; startedAt: Date | null; finished: boolean; changed: boolean };

/** 超时只作废当前这一题。散场则把没答的都算未答。 */
function advance(row: QuizRow, now: Date, closeAll: boolean): Progress {
  const paper = paperFor(row.dayKey);
  const choices = asNumbers(row.choices);
  const elapsed = asNumbers(row.elapsedMs);
  while (elapsed.length < choices.length) elapsed.push(QUESTION_MS);
  if (row.finishedAt || choices.length >= paper.length) {
    return { choices, elapsed, startedAt: null, finished: true, changed: !row.finishedAt };
  }
  if (closeAll) {
    while (choices.length < paper.length) {
      choices.push(-1);
      elapsed.push(QUESTION_MS);
    }
    return { choices, elapsed, startedAt: null, finished: true, changed: true };
  }
  if (row.questionStartedAt && now.getTime() >= row.questionStartedAt.getTime() + QUESTION_MS) {
    choices.push(-1);
    elapsed.push(QUESTION_MS);
    const finished = choices.length >= paper.length;
    return { choices, elapsed, startedAt: finished ? null : now, finished, changed: true };
  }
  return { choices, elapsed, startedAt: row.questionStartedAt, finished: false, changed: false };
}

async function loadRow(tx: Tx, playerId: string, dayKey: string): Promise<QuizRow | undefined> {
  const [row] = await tx
    .select()
    .from(playerQuizDays)
    .where(and(eq(playerQuizDays.playerId, playerId), eq(playerQuizDays.dayKey, dayKey)))
    .for("update");
  return row;
}

async function streakFor(tx: Tx, playerId: string, dayKey: string): Promise<number> {
  const [yesterday] = await tx
    .select({ finishedAt: playerQuizDays.finishedAt, streak: playerQuizDays.streak })
    .from(playerQuizDays)
    .where(and(eq(playerQuizDays.playerId, playerId), eq(playerQuizDays.dayKey, previousDay(dayKey))));
  if (!yesterday?.finishedAt) return 1;
  return Math.max(1, yesterday.streak) + 1;
}

async function grant(tx: Tx, playerId: string, dayKey: string, correct: number): Promise<{ reward: { stones: number; cultivation: number; minutes: number }; streak: number; streakStones: number }> {
  const [state] = await tx.select().from(playerStates).where(eq(playerStates.playerId, playerId)).for("update");
  if (!state) throw new AppError("NOT_FOUND", "没有这个修士");
  const [realm] = await tx.select().from(contentRealms).where(eq(contentRealms.slug, state.realmSlug));
  const tick = realm?.tickSeconds ?? 1;
  const perSecond = tick > 0 ? (realm?.gainPerTick ?? 0) / tick : 0;
  const reward = rewardFor(correct, perSecond);
  const streak = await streakFor(tx, playerId, dayKey);
  const streakStones = streakStoneFor(streak);
  await tx
    .update(playerStates)
    .set({ spiritStones: state.spiritStones + reward.stones + streakStones, cultivation: state.cultivation + reward.cultivation })
    .where(eq(playerStates.playerId, playerId));
  return { reward, streak, streakStones };
}

async function save(tx: Tx, playerId: string, dayKey: string, choices: number[], elapsed: number[], startedAt: Date | null, finished: boolean, now: Date): Promise<QuizRow> {
  const paper = paperFor(dayKey);
  const correct = correctCount(paper, choices);
  const granted = finished ? await grant(tx, playerId, dayKey, correct) : null;
  const [row] = await tx
    .update(playerQuizDays)
    .set({
      choices,
      elapsedMs: elapsed,
      questionStartedAt: startedAt,
      ...(granted
        ? {
            finishedAt: now,
            stonesGranted: granted.reward.stones,
            cultivationGranted: granted.reward.cultivation,
            streak: granted.streak,
            streakStones: granted.streakStones,
          }
        : {}),
    })
    .where(and(eq(playerQuizDays.playerId, playerId), eq(playerQuizDays.dayKey, dayKey)))
    .returning();
  return row!;
}

type Standing = { playerId: string; name: string; correct: number; elapsedMs: number; finishedAt: Date };

function compareStandings(left: Standing, right: Standing): number {
  if (right.correct !== left.correct) return right.correct - left.correct;
  if (left.elapsedMs !== right.elapsedMs) return left.elapsedMs - right.elapsedMs;
  const time = left.finishedAt.getTime() - right.finishedAt.getTime();
  if (time !== 0) return time;
  return left.playerId.localeCompare(right.playerId);
}

async function standingsOf(tx: Tx, dayKey: string): Promise<Standing[]> {
  const rows = await tx
    .select({
      playerId: playerQuizDays.playerId,
      choices: playerQuizDays.choices,
      elapsedMs: playerQuizDays.elapsedMs,
      finishedAt: playerQuizDays.finishedAt,
      username: players.username,
    })
    .from(playerQuizDays)
    .innerJoin(players, eq(players.id, playerQuizDays.playerId))
    .where(eq(playerQuizDays.dayKey, dayKey));
  const paper = paperFor(dayKey);
  return rows
    .flatMap((row) => {
      if (!row.finishedAt) return [];
      const correct = correctCount(paper, asNumbers(row.choices));
      if (correct <= 0) return [];
      return [{ playerId: row.playerId, name: row.username, correct, elapsedMs: elapsedTotal(row.elapsedMs), finishedAt: row.finishedAt }];
    })
    .sort(compareStandings);
}

async function sendRankMail(tx: Tx, playerId: string, dayKey: string, correct: number, seconds: number, rank: number, stones: number, now: Date): Promise<void> {
  const [campaign] = await tx
    .insert(mailCampaigns)
    .values({
      category: "activity",
      title: "午时论道名次",
      body: `${dayKey} 的午时论道，你答对 ${correct} 题，用时 ${seconds} 秒，名次第 ${rank}。名次灵石在这封传书里。`,
      attachments: [{ kind: "spirit_stone", quantity: stones }],
      audience: "players",
      expireAt: new Date(now.getTime() + RANK_MAIL_MS),
      status: "sent",
      sentAt: now,
      reason: "活动奖励",
      note: "午时论道先比答对题数，再比用时",
      operator: "午时论道",
      requestId: `quiz-rank:${dayKey}:${playerId}`,
    })
    .returning({ id: mailCampaigns.id });
  if (!campaign) throw new AppError("INTERNAL");
  await tx.insert(mailTargets).values({ campaignId: campaign.id, playerId });
  await tx.insert(mailDeliveries).values({ campaignId: campaign.id, playerId, deliveredAt: now });
}

/** 散场后的那一天：先收卷，再排名，名次灵石各写一封传书。 */
async function settleDay(tx: Tx, dayKey: string, now: Date): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`quiz:${dayKey}`}))`);
  const [done] = await tx.select({ dayKey: quizDaySettlements.dayKey }).from(quizDaySettlements).where(eq(quizDaySettlements.dayKey, dayKey));
  if (done) return;
  const unfinished = await tx
    .select()
    .from(playerQuizDays)
    .where(and(eq(playerQuizDays.dayKey, dayKey), isNull(playerQuizDays.finishedAt)))
    .for("update");
  for (const row of unfinished) {
    const next = advance(row, now, true);
    if (next.changed) await save(tx, row.playerId, dayKey, next.choices, next.elapsed, next.startedAt, next.finished, now);
  }
  const board = await standingsOf(tx, dayKey);
  for (const [index, row] of board.entries()) {
    const rank = index + 1;
    const stones = rankStoneFor(rank);
    await tx
      .update(playerQuizDays)
      .set({ rank, rankStones: stones })
      .where(and(eq(playerQuizDays.playerId, row.playerId), eq(playerQuizDays.dayKey, dayKey)));
    if (stones > 0) await sendRankMail(tx, row.playerId, dayKey, row.correct, Math.round(row.elapsedMs / 1000), rank, stones, now);
  }
  await tx.insert(quizDaySettlements).values({ dayKey, settledAt: now });
}

async function settleDue(tx: Tx, now: Date): Promise<void> {
  const rows = await tx.select({ dayKey: playerQuizDays.dayKey }).from(playerQuizDays);
  const due = [...new Set(rows.map((row) => row.dayKey))].filter((dayKey) => now.getTime() >= windowEnd(dayKey).getTime()).sort();
  for (const dayKey of due) await settleDay(tx, dayKey, now);
}

async function closeMine(tx: Tx, playerId: string, now: Date): Promise<void> {
  const rows = await tx.select().from(playerQuizDays).where(eq(playerQuizDays.playerId, playerId)).for("update");
  const ordered = [...rows].sort((left, right) => left.dayKey.localeCompare(right.dayKey));
  for (const row of ordered) {
    if (row.finishedAt) continue;
    const closed = now.getTime() >= windowEnd(row.dayKey).getTime();
    const next = advance(row, now, closed);
    if (next.changed) await save(tx, playerId, row.dayKey, next.choices, next.elapsed, next.startedAt, next.finished, now);
  }
}

function reviewOf(dayKey: string, choices: number[]): QuizReview[] {
  const paper = paperFor(dayKey);
  if (choices.length < paper.length) return [];
  return paper.map((question, index) => {
    const picked = choices[index] ?? -1;
    return {
      prompt: question.prompt,
      choice: picked >= 0 ? (question.options[picked] ?? "未作答") : "未作答",
      answer: question.options[question.answer] ?? "",
      right: picked === question.answer,
      explain: question.explain,
    };
  });
}

function boardOf(rows: Standing[], playerId: string): QuizBoardRow[] {
  const ranked = rows.map((row, index) => ({
    rank: index + 1,
    name: row.name,
    correct: row.correct,
    seconds: Math.round(row.elapsedMs / 1000),
    self: row.playerId === playerId,
  }));
  const top = ranked.slice(0, 10);
  const mine = ranked.find((row) => row.self);
  if (mine && mine.rank > 10) top.push(mine);
  return top;
}

async function viewOf(tx: Tx, playerId: string, now: Date, row: QuizRow | undefined, notice?: string, detail?: string): Promise<QuizView> {
  const window = quizWindow(now);
  const paper = paperFor(window.dayKey);
  const choices = asNumbers(row?.choices);
  const finished = Boolean(row?.finishedAt);
  const index = choices.length;
  const current = !finished && row?.questionStartedAt && index < paper.length ? paper[index] : undefined;
  const minutes = finished && row && row.cultivationGranted > 0 ? rewardFor(correctCount(paper, choices), 1).minutes : 0;
  const reward = finished && row
    ? {
        stones: row.stonesGranted,
        cultivation: row.cultivationGranted,
        minutes,
        streak: row.streak,
        streakStones: row.streakStones,
        rank: row.rank,
        rankStones: row.rankStones,
      }
    : null;
  const board = await standingsOf(tx, window.dayKey);
  let yesterday: QuizView["yesterday"] = null;
  if (!current && !finished) {
    const [prev] = await tx
      .select()
      .from(playerQuizDays)
      .where(and(eq(playerQuizDays.playerId, playerId), eq(playerQuizDays.dayKey, previousDay(window.dayKey))));
    if (prev?.finishedAt) {
      const prevChoices = asNumbers(prev.choices);
      yesterday = {
        dayKey: prev.dayKey,
        correct: correctCount(paperFor(prev.dayKey), prevChoices),
        total: PAPER_SIZE,
        rank: prev.rank,
        rankStones: prev.rankStones,
        streak: prev.streak,
      };
    }
  }
  return {
    phase: window.phase,
    dayKey: window.dayKey,
    opensAt: window.opensAt.toISOString(),
    closesAt: window.closesAt.toISOString(),
    total: PAPER_SIZE,
    seconds: QUESTION_SECONDS,
    started: Boolean(row),
    finished,
    answered: choices.filter((choice) => choice >= 0).length,
    correct: correctCount(paper, choices),
    question: current
      ? { index, prompt: current.prompt, options: [...current.options], deadlineMs: row!.questionStartedAt!.getTime() + QUESTION_MS }
      : null,
    reward,
    review: finished && row?.dayKey === window.dayKey ? reviewOf(window.dayKey, choices) : [],
    board: boardOf(board, playerId),
    yesterday,
    rules: QUIZ_RULES,
    ...(notice ? { notice } : {}),
    ...(detail ? { detail } : {}),
  };
}

async function sync(tx: Tx, playerId: string, now: Date, notice?: string, detail?: string): Promise<QuizView> {
  await closeMine(tx, playerId, now);
  await settleDue(tx, now);
  const window = quizWindow(now);
  return viewOf(tx, playerId, now, await loadRow(tx, playerId, window.dayKey), notice, detail);
}

export async function readQuiz(tx: Tx, playerId: string, now: Date): Promise<QuizView> {
  return sync(tx, playerId, now);
}

export async function startQuiz(tx: Tx, playerId: string, now: Date): Promise<QuizView> {
  const window = quizWindow(now);
  if (window.phase === "before") throw new AppError("INVALID_INPUT", "午时论道每天 12:00 才开");
  if (window.phase === "after") throw new AppError("INVALID_INPUT", "今天的午时论道已经结束");
  const existing = await loadRow(tx, playerId, window.dayKey);
  if (existing) return sync(tx, playerId, now);
  await tx.insert(playerQuizDays).values({
    playerId,
    dayKey: window.dayKey,
    choices: [],
    elapsedMs: [],
    questionStartedAt: now,
  });
  return sync(tx, playerId, now, "开始答题");
}

export async function answerQuiz(tx: Tx, playerId: string, choice: number, timeout: boolean, now: Date): Promise<QuizView> {
  const window = quizWindow(now);
  if (window.phase === "before") throw new AppError("INVALID_INPUT", "午时论道还没开始");
  const row = await loadRow(tx, playerId, window.dayKey);
  if (!row) throw new AppError("INVALID_INPUT", "先开始答题");
  if (row.finishedAt || window.phase === "after") return sync(tx, playerId, now);
  const paper = paperFor(window.dayKey);
  const choices = asNumbers(row.choices);
  const elapsed = asNumbers(row.elapsedMs);
  if (choices.length >= paper.length) return sync(tx, playerId, now);
  const expired = !row.questionStartedAt || now.getTime() >= row.questionStartedAt.getTime() + QUESTION_MS;
  if (timeout && !expired) throw new AppError("INVALID_INPUT", "这题还没超时");
  if (!timeout && !expired && (!Number.isInteger(choice) || choice < 0 || choice > 3)) {
    throw new AppError("INVALID_INPUT", "请选择一个答案");
  }
  const picked = expired || timeout ? -1 : choice;
  const question = paper[choices.length]!;
  const spent = row.questionStartedAt ? Math.min(QUESTION_MS, Math.max(0, now.getTime() - row.questionStartedAt.getTime())) : QUESTION_MS;
  choices.push(picked);
  elapsed.push(expired || timeout ? QUESTION_MS : spent);
  const finished = choices.length >= paper.length;
  await settleDue(tx, now);
  const saved = await save(tx, playerId, window.dayKey, choices, elapsed, finished ? null : now, finished, now);
  const right = picked === question.answer;
  const notice = expired || timeout ? `这题超时了。答案是${question.options[question.answer]}` : right ? "答对了" : `答错了。答案是${question.options[question.answer]}`;
  const fresh = await loadRow(tx, playerId, window.dayKey);
  return viewOf(tx, playerId, now, fresh ?? saved, notice, question.explain);
}

export const bankSize = BANK.length;
