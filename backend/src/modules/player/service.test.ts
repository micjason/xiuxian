import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { contentGlobals, contentRealms, playerStates } from "../../db/schema.js";
import { registerPlayer } from "../auth/service.js";
import { testAdmin } from "../../test/admin.js";
import { publish, saveRealm } from "../content/service.js";
import { listOperations } from "../operations/record.js";
import { withDb } from "../../test/db.js";
import { combatScores, DEFAULT_RAGE } from "../combat/rating.js";
import { openProgress, tryBreakthrough } from "./service.js";

const start = new Date("2026-10-06T00:00:00.000Z");
const later = new Date(start.getTime() + 50_000);

const mortal = {
  slug: "mortal",
  displayName: "凡人",
  sortOrder: 0,
  gainPerSecond: 2,
  breakthroughCost: 360,
  nextSlug: "qi_early",
  attack: 10,
  defense: 6,
  hp: 50,
  speed: 0,
};

const weights = { attack: 4.7, defense: 1.6, hp: 0.95, speed: 2.6 };

async function publishedMortal(db: Parameters<typeof saveRealm>[0]) {
  await saveRealm(db, "publisher", mortal);
  await saveRealm(db, "publisher", {
    ...mortal,
    slug: "qi_early",
    displayName: "炼气初期",
    sortOrder: 1,
    nextSlug: null,
  });
  await publish(db, await testAdmin(db), start);
  // 新内容（/me 和 /me/state 共用的结算）：每秒 2 点，基础属性同上面的旧发布内容。
  await db.insert(contentRealms).values({
    slug: "mortal",
    displayName: "凡人",
    sortOrder: 0,
    nextRealmSlug: "qi_early",
    tickSeconds: 1,
    gainPerTick: 2,
    breakthroughCost: 360,
    baseAttack: 10,
    baseDefense: 6,
    baseHp: 50,
    baseSpeed: 0,
    baseInterval: 1.5,
  });
  await db.insert(contentGlobals).values({
    id: 1,
    startingRealmSlug: "mortal",
    offlineCapSeconds: 28800,
    bagCapacity: 20,
    powerWeights: weights,
    combat: {
      minInterval: 0.5,
      challengeCooldownSeconds: 0,
      timeLimitSeconds: 20,
      defenseConstant: 1,
      speedBase: 100,
      recommendedPowerMargin: 1.05,
    },
  });
}

describe("openProgress", { timeout: 20_000 }, () => {
  it("settles fifty seconds once and ignores a client cultivation value", async () => {
    await withDb(async (db) => {
      await publishedMortal(db);
      const player = await registerPlayer(db, { username: "settler", password: "correct-horse", now: start });
      const first = await openProgress(db, player.playerId, later);
      expect(first).toMatchObject({
        realmSlug: "mortal",
        realmName: "凡人",
        cultivation: 100,
        gained: 100,
        power: combatScores({
          attack: 10,
          defense: 6,
          hp: 50,
          interval: 1.5,
          realmDefense: 6,
          rage: DEFAULT_RAGE,
        }).power,
      });
      const second = await openProgress(db, player.playerId, later);
      expect(second.cultivation).toBe(100);
      expect(second.gained).toBe(0);
      const short = await tryBreakthrough(db, player.playerId, later);
      expect(short).toEqual({ ok: false, reason: "not_enough" });
      const rows = await listOperations(db, {
        name: "settler",
        action: "breakthrough",
        from: start,
        to: new Date("2026-10-07T00:00:00.000Z"),
      });
      expect(rows.some((row) => row.result === "failure" && row.reason === "not_enough")).toBe(true);
    });
  });

  it("fails without a published config and does not change cultivation", async () => {
    await withDb(async (db) => {
      await db.insert(contentRealms).values({ slug: "mortal", displayName: "凡人", sortOrder: 0, nextRealmSlug: null });
      const player = await registerPlayer(db, { username: "unpublished", password: "correct-horse", now: start });
      // 新内容的境界还没填完整（没有基础出手间隔 / 规则）：报错，修为不动。
      await expect(openProgress(db, player.playerId, later)).rejects.toThrow();
      const [state] = await db
        .select()
        .from(playerStates)
        .where(eq(playerStates.playerId, player.playerId))
        .limit(1);
      expect(state?.cultivation).toBe(0);
    });
  });

  it("breaks through after cultivation is enough", async () => {
    await withDb(async (db) => {
      await publishedMortal(db);
      const player = await registerPlayer(db, { username: "breaker", password: "correct-horse", now: start });
      const rich = new Date(start.getTime() + 200_000);
      await openProgress(db, player.playerId, rich);
      const result = await tryBreakthrough(db, player.playerId, rich);
      expect(result).toEqual({ ok: true, realmSlug: "qi_early", cultivation: 400 - 360 });
      const rows = await listOperations(db, {
        name: "breaker",
        action: "breakthrough",
        from: start,
        to: new Date("2026-10-07T00:00:00.000Z"),
      });
      expect(JSON.stringify(rows)).toContain("qi_early");
    });
  });
});
