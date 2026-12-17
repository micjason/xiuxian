import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { contentRealms, playerBeastFragments, playerBeastHalls, playerBeasts, playerItems, playerStates } from "../../db/schema.js";
import { withTransaction } from "../../db/tx.js";
import { simulateBattle } from "../combat/battle.js";
import { AppError } from "../../shared/errors.js";
import { insertEquipment, insertStartingRealm, withDb } from "../../test/db.js";
import { registerPlayer } from "../auth/service.js";
import { extraSkillOpen, grownStats, pourSoul, shareStats, beastDef } from "./catalog.js";
import { beastFight, claimSoul, equipBeast, feedBeast, readBeasts, seekBeast, skillBeast, starBeast } from "./service.js";

const NOW = new Date("2026-12-17T04:00:00.000Z");

describe("beast formulas", () => {
  it("stops soul feeding at the owner's realm and keeps the leftover fire", () => {
    expect(pourSoul(0, 0, 100, 4)).toEqual({ realmOrder: 4, realmXp: 0, spent: 30 });
    expect(pourSoul(4, 0, 10, 4).spent).toBe(0);
  });

  it("gives a benched beast forty percent and keeps the extra skill for a full orange or red", () => {
    const def = beastDef("zifu")!;
    const full = grownStats(def, 0, 0);
    expect(shareStats(full, false).attack).toBe(Math.round(full.attack * 0.4));
    expect(extraSkillOpen(beastDef("danxia")!, 4)).toBe(false);
    expect(extraSkillOpen(beastDef("danxia")!, 5)).toBe(true);
    expect(extraSkillOpen(def, 5)).toBe(false);
  });

  it("lets a deployed beast cast on its own turn", () => {
    const fight = simulateBattle(
      { attack: 50, defense: 10, hp: 400, interval: 1 },
      { attack: 1, defense: 0, hp: 800, interval: 9 },
      { timeLimitSeconds: 20, defenseConstant: 50, companions: [{ slug: "beast:zifu", name: "紫气", castMode: "auto", castEveryAttacks: 6, damageMultBp: 10000 }] },
      [],
    );
    const casts = fight.log.filter((event) => event.name === "紫气");
    expect(casts.length).toBeGreaterThan(0);
    expect(fight.log.find((event) => event.kind === "skill" && event.name !== "紫气")).toBeUndefined();
  });
});

describe("beast hall", () => {
  it("opens at realm order 4, feeds, stars, and puts the coffin to work", async () => {
    await withDb(async (db) => {
      await insertStartingRealm(db);
      const player = await registerPlayer(db, { username: "beast_owner", password: "correct-horse", now: NOW });
      const locked = await withTransaction(db, (tx) => readBeasts(tx, player.playerId, NOW));
      expect(locked.unlocked).toBe(false);

      await db.update(contentRealms).set({ sortOrder: 4 }).where(eq(contentRealms.slug, "mortal"));
      const opened = await withTransaction(db, (tx) => readBeasts(tx, player.playerId, NOW));
      expect(opened.unlocked).toBe(true);
      expect(opened.beasts.map((row) => row.name)).toEqual(["紫府客"]);
      expect(opened.beasts[0]?.deployed).toBe(1);
      const beastId = opened.beasts[0]!.id;
      const before = (await withTransaction(db, (tx) => beastFight(tx, player.playerId, NOW))).bonus.attack;

      const claimed = await withTransaction(db, (tx) => claimSoul(tx, player.playerId, NOW));
      expect(claimed.soulFire).toBe(16);
      await expect(withTransaction(db, (tx) => claimSoul(tx, player.playerId, NOW))).rejects.toBeInstanceOf(AppError);
      const fed = await withTransaction(db, (tx) => feedBeast(tx, player.playerId, beastId, 16, NOW));
      expect(fed.beasts[0]?.realmOrder).toBeGreaterThan(0);
      expect(fed.soulFire).toBe(0);

      await db.update(playerBeastHalls).set({ soulFire: 100 }).where(eq(playerBeastHalls.playerId, player.playerId));
      const capped = await withTransaction(db, (tx) => feedBeast(tx, player.playerId, beastId, 100, NOW));
      expect(capped.beasts[0]?.realmOrder).toBe(4);
      expect(capped.soulFire).toBeGreaterThan(0);
      await expect(withTransaction(db, (tx) => feedBeast(tx, player.playerId, beastId, 1, NOW))).rejects.toBeInstanceOf(AppError);

      await db.update(playerBeastHalls).set({ yinQi: 2 }).where(eq(playerBeastHalls.playerId, player.playerId));
      await db.insert(playerBeastFragments).values({ playerId: player.playerId, slug: "zifu", count: 8 });
      const starred = await withTransaction(db, (tx) => starBeast(tx, player.playerId, beastId, NOW));
      expect(starred.beasts[0]?.star).toBe(1);
      expect(starred.yinQi).toBe(0);
      await expect(withTransaction(db, (tx) => starBeast(tx, player.playerId, beastId, NOW))).rejects.toBeInstanceOf(AppError);

      await db.update(playerBeasts).set({ inCoffin: true, coffinSince: new Date(NOW.getTime() - 2 * 3_600_000), realmOrder: 0, realmXp: 0 }).where(eq(playerBeasts.id, beastId));
      const coffined = await withTransaction(db, (tx) => readBeasts(tx, player.playerId, NOW));
      expect(coffined.beasts[0]?.realmXp).toBe(10);

      await db.update(playerStates).set({ spiritStones: 500 }).where(eq(playerStates.playerId, player.playerId));
      const sought = await withTransaction(db, (tx) => seekBeast(tx, player.playerId, NOW, (min) => min));
      expect(sought.notice).toContain("石甲童");
      const [stones] = await db.select({ spiritStones: playerStates.spiritStones }).from(playerStates).where(eq(playerStates.playerId, player.playerId));
      expect(stones?.spiritStones).toBe(460);

      const sword = await insertEquipment(db, { displayName: "木剑", slot: "weapon", attack: 20 });
      const [item] = await db.insert(playerItems).values({ playerId: player.playerId, itemSlug: sword.id, quantity: 1, source: "test" }).returning();
      const worn = await withTransaction(db, (tx) => equipBeast(tx, player.playerId, beastId, "weapon", item!.id, NOW));
      expect(worn.beasts[0]?.weaponItemId).toBe(item!.id);
      const fight = await withTransaction(db, (tx) => beastFight(tx, player.playerId, NOW));
      expect(fight.bonus.attack).toBeGreaterThan(before);
      expect(fight.companions[0]?.name).toBe("紫气");

      await db.insert(playerBeasts).values({ playerId: player.playerId, slug: "shijia", star: 5 });
      const [guard] = await db.select().from(playerBeasts).where(eq(playerBeasts.slug, "shijia"));
      await expect(withTransaction(db, (tx) => skillBeast(tx, player.playerId, guard!.id, "any-skill", NOW))).rejects.toBeInstanceOf(AppError);
    });
  });
});
