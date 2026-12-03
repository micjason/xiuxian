import { describe, expect, it } from "vitest";
import { withDb } from "../../test/db.js";
import { contentItems } from "../../db/schema.js";
import { loadDraftSnapshot } from "./snapshot.js";
import { validateContent } from "./validate.js";
import { simulateBattle } from "../combat/battle.js";
import { DEFAULT_RAGE } from "../combat/rating.js";
import { computePower } from "../combat/stats.js";
import { stageRecommendedPower } from "./stage-power.js";
import { cumulativeFactoryStats } from "./realm-factory.js";
import { PROTOTYPE_LAYERS, applyPrototypeV12 } from "./prototype-v12.js";
import { REALM_FACTORY } from "./realm-factory.js";

const GATE_SLUGS = [
  "lianqi_1", "lianqi_2", "lianqi_3",
  "zhuji_1", "zhuji_2", "zhuji_3",
  "jindan_1", "jindan_2", "jindan_3",
] as const;

describe("prototype v1.2 content", () => {
  it("keeps breakthrough costs strictly increasing through 金丹", () => {
    const cost = Object.fromEntries(PROTOTYPE_LAYERS.map((row) => [row.slug, row.costToNext ?? 0]));
    expect(cost.jindan_2).toBeGreaterThan(cost.jindan_1 ?? 0);
    expect(cost.jindan_3).toBeGreaterThan(cost.jindan_2 ?? 0);
    expect(PROTOTYPE_LAYERS).toHaveLength(24);
  });

  it("ships 24 same-slug stages with a boss each, 8 chapters, and the 9 early-realm stage gates", async () => {
    await withDb(async (db) => {
      const seeded = await applyPrototypeV12(db);
      expect(seeded.stageSlugs).toHaveLength(24);
      expect(seeded.stageSlugs).toEqual(REALM_FACTORY.map((row) => row.slug));
      expect(seeded.realmSlugs).toEqual(REALM_FACTORY.map((row) => row.slug));
      const world = await loadDraftSnapshot(db);
      expect(world.realms).toHaveLength(24);
      expect(world.stages).toHaveLength(24);
      expect(world.stages.every((row) => (row.bosses ?? []).length === 1)).toBe(true);
      expect(world.stages.map((row) => row.slug)).toEqual(REALM_FACTORY.map((row) => row.slug));
      expect(world.realms.map((row) => row.requiredStageSlug)).toEqual(
        REALM_FACTORY.map((row) => (GATE_SLUGS as readonly string[]).includes(row.slug) ? row.slug : null),
      );
      expect(world.stages.filter((row) => row.tier === "chief").map((row) => row.slug)).toEqual([
        "lianqi_3", "zhuji_3", "jindan_3", "yuanying_3", "huashen_3", "lianxu_3", "heti_3", "dacheng_3",
      ]);
      expect(world.chapters?.map((row) => [row.slug, row.displayName, row.bgKey, row.bossFx, row.chiefStageSlug])).toEqual([
        ["heifeng", "黑风岭", "heifeng", "default", "lianqi_3"],
        ["youming", "幽冥古道", "youming", "default", "zhuji_3"],
        ["chiyan", "赤炎火山", "chiyan", "chiyan", "jindan_3"],
        ["zixiao", "紫霄秘境", "youming", "default", "yuanying_3"],
        ["shenyou", "神游泽", "heifeng", "default", "huashen_3"],
        ["taixu", "太虚谷", "youming", "default", "lianxu_3"],
        ["hedao", "合道峰", "chiyan", "chiyan", "heti_3"],
        ["daluo", "大罗天", "heifeng", "default", "dacheng_3"],
      ]);
      const wolfElite = world.stages.find((row) => row.slug === "lianqi_1")!;
      expect(wolfElite.bosses![0]).toMatchObject({ name: "青鬃狼王", artKey: "boss_wolf" });
      const naked = cumulativeFactoryStats(0);
      const interval = computePower({
        attack: naked.attack,
        defense: naked.defense,
        hp: naked.hp,
        speed: naked.speed,
        baseInterval: 1.5,
        minInterval: 0.5,
        speedBase: 100,
        weights: { attack: 1, defense: 1, hp: 1, speed: 1 },
        realmDefense: naked.defense,
      }).interval;
      const boss = wolfElite.bosses![0]!;
      const fight = simulateBattle(
        { attack: naked.attack, defense: naked.defense, hp: naked.hp, interval },
        { attack: boss.attack, defense: boss.defense, hp: boss.hp, interval: boss.interval },
        { timeLimitSeconds: 45, defenseConstant: 1, rage: DEFAULT_RAGE, random: () => 1 },
      );
      expect(fight.win).toBe(true);
      expect(fight.durationSeconds).toBeGreaterThanOrEqual(20);
      expect(fight.durationSeconds).toBeLessThanOrEqual(30);
      expect(stageRecommendedPower(world, wolfElite)).toBe(wolfElite.recommendedPower);
      const check = validateContent(world);
      expect(check.errors).toEqual([]);
      const items = await db.select().from(contentItems);
      expect(items.some((row) => row.slug === "gear_qi_weapon_blue")).toBe(true);
      const chiefs = ["lianqi_3", "zhuji_3", "jindan_3"].map((slug) => stageRecommendedPower(world, world.stages.find((row) => row.slug === slug)!));
      expect(chiefs[1]).toBeGreaterThan(chiefs[0]!);
      expect(chiefs[2]).toBeGreaterThan(chiefs[1]!);
    });
  });
});
