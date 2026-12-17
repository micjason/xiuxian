import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { contentRealms, mailCampaigns, playerStates, playerTowers } from "../../db/schema.js";
import { withTransaction } from "../../db/tx.js";
import { AppError } from "../../shared/errors.js";
import { insertStartingRealm, withDb } from "../../test/db.js";
import { registerPlayer } from "../auth/service.js";
import { loadCurrentWorld } from "../content/snapshot.js";
import { withIdempotency } from "../loop/actions.js";
import {
  CHAPTERS,
  TOWER_FLOORS,
  blessSide,
  blessingChoices,
  firstClearCoins,
  floorOf,
  floorReward,
  shanghaiWeekKey,
  sweepCoins,
  weekEnd,
} from "./catalog.js";
import { buyGuard, buySweep, fightTower, pickBlessing, readTower, sweepTower } from "./service.js";

const NOW = new Date("2026-12-17T04:00:00.000Z");

describe("tower formulas", () => {
  it("builds 120 floors, keeps blessings inside the tower, and ends a week on Monday", () => {
    expect(CHAPTERS.length * 10).toBe(TOWER_FLOORS);
    expect(floorOf(1).name).toBe("石阶1守");
    expect(floorOf(1).lord).toBe(false);
    expect(floorOf(10).name).toBe("石关主");
    expect(floorOf(10).lord).toBe(true);
    expect(floorOf(10).hp).toBeGreaterThan(floorOf(9).hp);
    expect(floorOf(10).interval).toBeLessThan(floorOf(9).interval);
    expect(floorOf(120).name).toBe("天门主");
    expect(floorOf(120).attack).toBeGreaterThan(floorOf(1).attack);
    expect(sweepCoins(10)).toBe(Array.from({ length: 10 }, (_, index) => floorReward(index + 1)).reduce((sum, coins) => sum + coins, 0));
    const choices = blessingChoices("player", 10, { attack: 0, defense: 6, hp: 0 });
    expect(choices).toHaveLength(3);
    expect(choices.find((option) => option.id === "coins:defense")?.coins).toBe(40);
    expect(blessingChoices("player", 10, { attack: 0, defense: 6, hp: 0 }).map((option) => option.id)).toEqual(choices.map((option) => option.id));
    expect(blessSide({ attack: 100, defense: 50, hp: 200, interval: 1.5 }, { attack: 1, defense: 0, hp: 0 }, false).attack).toBe(108);
    expect(blessSide({ attack: 100, defense: 50, hp: 200, interval: 1.5 }, { attack: 0, defense: 0, hp: 0 }, true).attack).toBe(120);
    expect(shanghaiWeekKey(NOW)).toBe("2026-W51");
    const end = weekEnd("2026-W51");
    expect(end.toISOString()).toBe("2026-12-20T16:00:00.000Z");
    expect(shanghaiWeekKey(new Date(end.getTime() - 1000))).toBe("2026-W51");
    expect(shanghaiWeekKey(end)).toBe("2026-W52");
  });
});

describe("tower climb", () => {
  it("climbs, sweeps, blesses, and leaves spirit stones alone", async () => {
    await withDb(async (db) => {
      await insertStartingRealm(db);
      const player = await registerPlayer(db, { username: "tower_climber", password: "correct-horse", now: NOW });
      const locked = await withTransaction(db, (tx) => readTower(tx, player.playerId, NOW));
      expect(locked.unlocked).toBe(false);

      await db.update(contentRealms).set({ sortOrder: 4, baseAttack: 0, baseDefense: 0, baseHp: 80, baseSpeed: 0 }).where(eq(contentRealms.slug, "mortal"));
      await db.update(playerStates).set({ spiritStones: 15, cultivation: 4 }).where(eq(playerStates.playerId, player.playerId));
      const weakWorld = (await loadCurrentWorld(db))!;
      const lost = await withTransaction(db, (tx) => fightTower(tx, weakWorld, player.playerId, NOW));
      expect(lost.highest).toBe(0);
      expect(lost.coins).toBe(0);
      expect(lost.lastFight?.win).toBe(false);
      expect(lost.lastFight?.playerHp).toBe(0);
      expect(lost.lastFight?.bossHp).toBeGreaterThan(0);

      await db.update(contentRealms).set({ baseAttack: 800, baseDefense: 80, baseHp: 8000, baseSpeed: 30 }).where(eq(contentRealms.slug, "mortal"));
      const world = (await loadCurrentWorld(db))!;
      let view = await withTransaction(db, (tx) => fightTower(tx, world, player.playerId, NOW));
      expect(view.highest).toBe(1);
      expect(view.coins).toBe(firstClearCoins(1));
      expect(view.weekGain).toBe(1);
      const again = await withIdempotency(db, player.playerId, "tower-fight-1", "tower-fight", NOW, (tx, live) => fightTower(tx, live, player.playerId, NOW));
      const replay = await withIdempotency(db, player.playerId, "tower-fight-1", "tower-fight", NOW, (tx, live) => fightTower(tx, live, player.playerId, NOW));
      expect(again.highest).toBe(2);
      expect(replay.highest).toBe(again.highest);
      expect(replay.coins).toBe(again.coins);
      view = again;

      while (view.highest < 10) {
        const before = view.highest;
        view = await withTransaction(db, (tx) => fightTower(tx, world, player.playerId, NOW));
        expect(view.highest).toBe(before + 1);
      }
      expect(view.pendingFloor).toBe(10);
      expect(view.pending).toHaveLength(3);
      let expectedClear = 0;
      for (let floor = 1; floor <= 10; floor += 1) expectedClear += firstClearCoins(floor);
      expect(view.coins).toBe(expectedClear);
      expect(firstClearCoins(10)).toBeGreaterThan(floorReward(10));
      await expect(withTransaction(db, (tx) => fightTower(tx, world, player.playerId, NOW))).rejects.toBeInstanceOf(AppError);
      const optionId = view.pending[0]!.id;
      view = await withTransaction(db, (tx) => pickBlessing(tx, player.playerId, optionId, NOW));
      expect(view.pendingFloor).toBeNull();
      const stacks = view.blessings.attack + view.blessings.defense + view.blessings.hp;
      expect(stacks).toBe(1);
      await expect(withTransaction(db, (tx) => pickBlessing(tx, player.playerId, optionId, NOW))).rejects.toBeInstanceOf(AppError);

      const before = await db.select().from(playerStates).where(eq(playerStates.playerId, player.playerId));
      expect(before[0]?.spiritStones).toBe(15);
      expect(before[0]?.cultivation).toBe(4);

      view = await withTransaction(db, (tx) => sweepTower(tx, player.playerId, NOW));
      expect(view.coins).toBeGreaterThan(0);
      const afterOne = view.coins;
      expect(view.sweepLeft).toBe(1);
      view = await withTransaction(db, (tx) => sweepTower(tx, player.playerId, NOW));
      expect(view.coins - afterOne).toBe(sweepCoins(10));
      await expect(withTransaction(db, (tx) => sweepTower(tx, player.playerId, NOW))).rejects.toBeInstanceOf(AppError);
      const cost = view.buyCost ?? 0;
      view = await withTransaction(db, (tx) => buySweep(tx, player.playerId, NOW));
      view = await withTransaction(db, (tx) => sweepTower(tx, player.playerId, NOW));
      expect(view.sweepLeft).toBe(0);
      expect(view.coins).toBe(afterOne + sweepCoins(10) - cost + sweepCoins(10));

      await db.update(playerTowers).set({ sweepDay: "2026-12-16", sweepCount: 2, sweepsBought: 3 }).where(eq(playerTowers.playerId, player.playerId));
      view = await withTransaction(db, (tx) => sweepTower(tx, player.playerId, NOW));
      expect(view.sweepLeft).toBe(1);

      view = await withTransaction(db, (tx) => buyGuard(tx, player.playerId, NOW));
      expect(view.guardReady).toBe(true);
      const coinsBeforeGuardFight = view.coins;
      view = await withTransaction(db, (tx) => fightTower(tx, world, player.playerId, NOW));
      expect(view.highest).toBe(11);
      expect(view.guardReady).toBe(false);
      expect(view.coins).toBe(coinsBeforeGuardFight + firstClearCoins(11));
      const still = await db.select().from(playerStates).where(eq(playerStates.playerId, player.playerId));
      expect(still[0]?.spiritStones).toBe(15);
      expect(still[0]?.cultivation).toBe(4);
    });
  });

  it("mails weekly tower coins once and does not pay spirit stones", async () => {
    await withDb(async (db) => {
      await insertStartingRealm(db);
      await db.update(contentRealms).set({ sortOrder: 4, baseAttack: 10, baseHp: 100 }).where(eq(contentRealms.slug, "mortal"));
      const fast = await registerPlayer(db, { username: "tower_fast", password: "correct-horse", now: NOW });
      const slow = await registerPlayer(db, { username: "tower_slow", password: "correct-horse", now: NOW });
      const week = shanghaiWeekKey(NOW);
      await db.insert(playerTowers).values([
        { playerId: fast.playerId, highestFloor: 4, coins: 10, weekKey: week, weekGain: 4, weekAt: NOW, reachedAt: NOW },
        { playerId: slow.playerId, highestFloor: 1, coins: 3, weekKey: week, weekGain: 1, weekAt: new Date(NOW.getTime() + 1000), reachedAt: NOW },
      ]);
      const later = weekEnd(week);
      const first = await withTransaction(db, (tx) => readTower(tx, fast.playerId, later));
      expect(first.coins).toBe(210);
      expect(first.lastWeek).toContain("名次第 1");
      const second = await withTransaction(db, (tx) => readTower(tx, slow.playerId, later));
      expect(second.coins).toBe(103);
      expect(second.lastWeek).toContain("名次第 2");
      const letters = await db.select().from(mailCampaigns);
      expect(letters).toHaveLength(2);
      expect(letters.every((letter) => (letter.attachments as unknown[]).length === 0)).toBe(true);
      const again = await withTransaction(db, (tx) => readTower(tx, fast.playerId, later));
      expect(again.coins).toBe(210);
      const stones = await db.select({ spiritStones: playerStates.spiritStones }).from(playerStates);
      expect(stones.every((row) => row.spiritStones === 0)).toBe(true);
    });
  });

  it("stops at the top, spends a guard on a loss, and ranks the faster climb first", async () => {
    await withDb(async (db) => {
      await insertStartingRealm(db);
      await db.update(contentRealms).set({ sortOrder: 4, baseAttack: 0, baseDefense: 0, baseHp: 80 }).where(eq(contentRealms.slug, "mortal"));
      const player = await registerPlayer(db, { username: "tower_edge", password: "correct-horse", now: NOW });
      const rival = await registerPlayer(db, { username: "tower_rival", password: "correct-horse", now: NOW });
      await db.update(playerStates).set({ spiritStones: 9 }).where(eq(playerStates.playerId, player.playerId));
      const week = shanghaiWeekKey(NOW);
      await db.insert(playerTowers).values([
        { playerId: player.playerId, highestFloor: 3, coins: 0, guardReady: true, weekKey: week, climbSeconds: 12, reachedAt: NOW },
        { playerId: rival.playerId, highestFloor: 9, coins: 1, weekKey: week, climbSeconds: 40, reachedAt: NOW },
      ]);
      const world = (await loadCurrentWorld(db))!;
      const lost = await withTransaction(db, (tx) => fightTower(tx, world, player.playerId, NOW));
      expect(lost.highest).toBe(3);
      expect(lost.guardReady).toBe(false);
      expect(lost.coins).toBe(0);
      await expect(withTransaction(db, (tx) => buyGuard(tx, player.playerId, NOW))).rejects.toBeInstanceOf(AppError);
      await expect(withTransaction(db, (tx) => buySweep(tx, player.playerId, NOW))).rejects.toBeInstanceOf(AppError);

      const options = blessingChoices(player.playerId, 20, { attack: 6, defense: 6, hp: 6 });
      await db.update(playerTowers).set({ attackStacks: 6, defenseStacks: 6, hpStacks: 6, pendingFloor: 20, pendingOptions: options, coins: 0 }).where(eq(playerTowers.playerId, player.playerId));
      await expect(withTransaction(db, (tx) => pickBlessing(tx, player.playerId, "missing", NOW))).rejects.toBeInstanceOf(AppError);
      const paid = await withTransaction(db, (tx) => pickBlessing(tx, player.playerId, options[0]!.id, NOW));
      expect(paid.pendingFloor).toBeNull();
      expect(paid.coins).toBe(40);
      expect(paid.blessings.attack).toBe(6);

      await db.update(playerTowers).set({ highestFloor: 9, pendingFloor: null, pendingOptions: [], climbSeconds: 10 }).where(eq(playerTowers.playerId, player.playerId));
      await db.update(playerTowers).set({ highestFloor: 9, climbSeconds: 40 }).where(eq(playerTowers.playerId, rival.playerId));
      const tied = await withTransaction(db, (tx) => readTower(tx, player.playerId, NOW));
      expect(tied.board.map((row) => row.name)).toEqual(["tower_edge", "tower_rival"]);
      await db.update(playerTowers).set({ highestFloor: 120, coins: 20 }).where(eq(playerTowers.playerId, player.playerId));
      await expect(withTransaction(db, (tx) => fightTower(tx, world, player.playerId, NOW))).rejects.toBeInstanceOf(AppError);
      const swept = await withTransaction(db, (tx) => sweepTower(tx, player.playerId, NOW));
      expect(swept.highest).toBe(120);
      expect(swept.coins).toBe(20 + sweepCoins(120));
      expect(swept.board[0]?.name).toBe("tower_edge");
      expect(swept.self?.rank).toBe(1);
      const stones = await db.select({ spiritStones: playerStates.spiritStones }).from(playerStates).where(eq(playerStates.playerId, player.playerId));
      expect(stones[0]?.spiritStones).toBe(9);
    });
  });
});
