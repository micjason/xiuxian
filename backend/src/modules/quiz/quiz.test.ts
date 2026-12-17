import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { mailCampaigns, mailDeliveries, playerStates } from "../../db/schema.js";
import { withTransaction } from "../../db/tx.js";
import { AppError } from "../../shared/errors.js";
import { insertStartingRealm, withDb } from "../../test/db.js";
import { registerPlayer } from "../auth/service.js";
import { BANK, paperFor } from "./bank.js";
import type { Db } from "../operations/record.js";
import { answerQuiz, quizWindow, readQuiz, rewardFor, startQuiz } from "./service.js";

const OPEN = new Date("2026-12-17T04:05:00.000Z");

describe("quiz window and paper", () => {
  it("opens at Shanghai noon and closes after 30 minutes", () => {
    expect(quizWindow(new Date("2026-12-17T03:59:00.000Z")).phase).toBe("before");
    expect(quizWindow(OPEN).phase).toBe("open");
    expect(quizWindow(OPEN).dayKey).toBe("2026-12-17");
    expect(quizWindow(new Date("2026-12-17T04:30:00.000Z")).phase).toBe("after");
  });

  it("gives every player the same ten questions on a day", () => {
    const first = paperFor("2026-12-17").map((question) => question.id);
    const second = paperFor("2026-12-17").map((question) => question.id);
    expect(first).toEqual(second);
    expect(new Set(first).size).toBe(10);
  });

  it("pays stones for each correct answer and cultivation from five upward", () => {
    expect(rewardFor(4, 1)).toEqual({ stones: 120, cultivation: 0, minutes: 0 });
    expect(rewardFor(5, 1)).toEqual({ stones: 150, cultivation: 300, minutes: 5 });
    expect(rewardFor(8, 1)).toEqual({ stones: 240, cultivation: 600, minutes: 10 });
    expect(rewardFor(10, 1)).toEqual({ stones: 300, cultivation: 1200, minutes: 20 });
  });

  it("keeps a correct option and an explanation on every question", () => {
    expect(BANK.length).toBeGreaterThanOrEqual(60);
    expect(BANK.some((question) => question.answer !== 0)).toBe(true);
    for (const question of BANK) {
      expect(new Set(question.options).size).toBe(4);
      expect(question.explain.length).toBeGreaterThan(0);
    }
  });
});

async function finishPaper(db: Db, playerId: string, start: Date, gapMs: number): Promise<void> {
  const started = await withTransaction(db, (tx) => startQuiz(tx, playerId, start));
  const paper = paperFor(started.dayKey);
  let cursor = start;
  for (let index = 0; index < paper.length; index += 1) {
    cursor = new Date(cursor.getTime() + gapMs);
    await withTransaction(db, (tx) => answerQuiz(tx, playerId, paper[index]!.answer, false, cursor));
  }
}

describe("quiz session", () => {
  it("scores a full paper, rejects a late answer, and settles leftovers after close", async () => {
    await withDb(async (db) => {
      await insertStartingRealm(db);
      const player = await registerPlayer(db, { username: "quiz_noon", password: "correct-horse", now: OPEN });
      await expect(withTransaction(db, (tx) => startQuiz(tx, player.playerId, new Date("2026-12-17T03:59:00.000Z")))).rejects.toBeInstanceOf(AppError);

      const started = await withTransaction(db, (tx) => startQuiz(tx, player.playerId, OPEN));
      const paper = paperFor(started.dayKey);
      expect(started.question?.prompt).toBe(paper[0]?.prompt);
      expect(started.question).not.toHaveProperty("explain");
      expect(started.review).toEqual([]);

      let cursor = OPEN;
      for (let index = 0; index < paper.length; index += 1) {
        cursor = new Date(cursor.getTime() + 1000);
        const view = await withTransaction(db, (tx) => answerQuiz(tx, player.playerId, paper[index]!.answer, false, cursor));
        expect(view.notice).toBe("答对了");
      }
      const done = await withTransaction(db, (tx) => readQuiz(tx, player.playerId, cursor));
      expect(done.finished).toBe(true);
      expect(done.correct).toBe(10);
      expect(done.reward).toMatchObject({ stones: 300, cultivation: 1200, minutes: 20, streak: 1, streakStones: 0, rank: null });
      expect(done.review).toHaveLength(10);
      expect(done.review.every((item) => item.right && item.explain.length > 0)).toBe(true);
      const [state] = await db.select().from(playerStates).where(eq(playerStates.playerId, player.playerId));
      expect(state?.spiritStones).toBe(300);

      const late = await registerPlayer(db, { username: "quiz_late", password: "correct-horse", now: OPEN });
      await withTransaction(db, (tx) => startQuiz(tx, late.playerId, OPEN));
      const missed = await withTransaction(db, (tx) => answerQuiz(tx, late.playerId, 0, false, new Date(OPEN.getTime() + 21_000)));
      expect(missed.correct).toBe(0);
      expect(missed.notice).toContain("超时");

      const partial = await registerPlayer(db, { username: "quiz_partial", password: "correct-horse", now: OPEN });
      await withTransaction(db, (tx) => startQuiz(tx, partial.playerId, OPEN));
      await withTransaction(db, (tx) => answerQuiz(tx, partial.playerId, paper[0]!.answer, false, new Date(OPEN.getTime() + 1000)));
      const closed = await withTransaction(db, (tx) => readQuiz(tx, partial.playerId, new Date("2026-12-17T04:31:00.000Z")));
      expect(closed.finished).toBe(true);
      expect(closed.correct).toBe(1);
      expect(closed.reward?.stones).toBe(30);
      const missedBoard = await withTransaction(db, (tx) => readQuiz(tx, late.playerId, new Date("2026-12-17T04:31:00.000Z")));
      expect(missedBoard.reward?.rank).toBeNull();
      expect(missedBoard.board.map((row) => row.name)).not.toContain("quiz_late");
      expect(missedBoard.board.map((row) => row.name)).toContain("quiz_noon");
    });
  });

  it("puts the faster perfect paper first and mails that bonus once", async () => {
    await withDb(async (db) => {
      await insertStartingRealm(db);
      const fast = await registerPlayer(db, { username: "quiz_fast", password: "correct-horse", now: OPEN });
      const slow = await registerPlayer(db, { username: "quiz_slow", password: "correct-horse", now: OPEN });
      await finishPaper(db, fast.playerId, OPEN, 1000);
      await finishPaper(db, slow.playerId, OPEN, 2000);
      const closed = new Date("2026-12-17T04:31:00.000Z");
      const first = await withTransaction(db, (tx) => readQuiz(tx, fast.playerId, closed));
      const second = await withTransaction(db, (tx) => readQuiz(tx, slow.playerId, closed));
      const again = await withTransaction(db, (tx) => readQuiz(tx, fast.playerId, closed));
      expect(first.reward).toMatchObject({ rank: 1, rankStones: 200 });
      expect(second.reward).toMatchObject({ rank: 2, rankStones: 100 });
      expect(again.reward?.rank).toBe(1);
      expect(first.board[0]).toMatchObject({ name: "quiz_fast", self: true });
      const mails = await db.select().from(mailDeliveries).where(eq(mailDeliveries.playerId, fast.playerId));
      expect(mails).toHaveLength(1);
      const [campaign] = await db.select().from(mailCampaigns).where(eq(mailCampaigns.id, mails[0]!.campaignId));
      expect(campaign?.attachments).toEqual([{ kind: "spirit_stone", quantity: 200 }]);
      const [state] = await db.select().from(playerStates).where(eq(playerStates.playerId, fast.playerId));
      expect(state?.spiritStones).toBe(300);
    });
  });

  it("pays a streak on the third consecutive day and resets after a skip", async () => {
    await withDb(async (db) => {
      await insertStartingRealm(db);
      const player = await registerPlayer(db, { username: "quiz_streak", password: "correct-horse", now: OPEN });
      for (const day of ["2026-12-15", "2026-12-16", "2026-12-17"]) {
        await finishPaper(db, player.playerId, new Date(`${day}T04:05:00.000Z`), 1000);
      }
      const third = await withTransaction(db, (tx) => readQuiz(tx, player.playerId, new Date("2026-12-17T04:20:00.000Z")));
      expect(third.reward).toMatchObject({ streak: 3, streakStones: 30, stones: 300 });
      const [state] = await db.select().from(playerStates).where(eq(playerStates.playerId, player.playerId));
      expect(state?.spiritStones).toBe(930);

      const skipped = await registerPlayer(db, { username: "quiz_skip", password: "correct-horse", now: OPEN });
      await finishPaper(db, skipped.playerId, new Date("2026-12-15T04:05:00.000Z"), 1000);
      await finishPaper(db, skipped.playerId, new Date("2026-12-17T04:05:00.000Z"), 1000);
      const broken = await withTransaction(db, (tx) => readQuiz(tx, skipped.playerId, new Date("2026-12-17T04:20:00.000Z")));
      expect(broken.reward).toMatchObject({ streak: 1, streakStones: 0 });
      expect(broken.yesterday).toBeNull();
    });
  });
});
