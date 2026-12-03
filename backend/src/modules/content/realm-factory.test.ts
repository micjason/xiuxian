import { describe, expect, it } from "vitest";
import { DEFAULT_REALM_YIELD_MULT, REALM_YIELD_MAJORS, resolveRealmYieldMajor } from "./enhance.js";
import { REALM_FACTORY, canonicalNextSlug, changedFieldKeys, cumulativeFactoryStats, editableKeys, listFixedRealms, showsBreakthroughCost, showsGate, type RealmNumbers } from "./realm-factory.js";

function numbersOf(code: number, patch: Partial<RealmNumbers> = {}): RealmNumbers {
  const seed = REALM_FACTORY[code - 1]!;
  return {
    gainPerTick: seed.gainPerTick,
    breakthroughCost: seed.breakthroughCost,
    attack: seed.attack,
    defense: seed.defense,
    hp: seed.hp,
    speed: seed.speed,
    requiredStageId: seed.requiredStageId,
    ...patch,
  };
}

describe("realm factory seed (§17)", () => {
  it("builds one 24-row curve: majors about 3x, layers about 1.2x, costs only rise", () => {
    expect(REALM_FACTORY).toHaveLength(24);
    const costs = REALM_FACTORY.slice(0, 23).map((row) => row.breakthroughCost);
    for (let index = 1; index < costs.length; index += 1) {
      expect(costs[index]!).toBeGreaterThan(costs[index - 1]!);
    }
    expect(REALM_FACTORY[23]!.breakthroughCost).toBe(0);
    expect(cumulativeFactoryStats(8).breakthroughCost).toBeGreaterThan(cumulativeFactoryStats(7).breakthroughCost);
    const qi = cumulativeFactoryStats(0);
    const qi2 = cumulativeFactoryStats(1);
    const foundation = cumulativeFactoryStats(3);
    expect(qi.attack).toBe(30);
    expect(qi.hp).toBe(300);
    expect(qi2.attack / qi.attack).toBeCloseTo(1.2, 1);
    expect(foundation.attack / qi.attack).toBeCloseTo(3, 1);
    expect(REALM_FACTORY[0]).toMatchObject({ gainPerTick: 1, attack: 30, defense: 10, hp: 300, speed: 20 });
    expect(REALM_FACTORY.slice(0, 9).map((row) => row.slug)).toEqual([
      "lianqi_1", "lianqi_2", "lianqi_3",
      "zhuji_1", "zhuji_2", "zhuji_3",
      "jindan_1", "jindan_2", "jindan_3",
    ]);
    for (let index = 0; index < REALM_FACTORY.length; index += 1) {
      const row = REALM_FACTORY[index]!;
      expect(canonicalNextSlug(row.slug)).toBe(REALM_FACTORY[index + 1]?.slug ?? null);
      expect(resolveRealmYieldMajor({ majorKey: row.majorKey, majorName: row.majorName })).toBe(row.majorKey);
    }
    expect(canonicalNextSlug("mortal")).toBeUndefined();
    expect([...REALM_YIELD_MAJORS]).toEqual([...new Set(REALM_FACTORY.map((row) => row.majorKey))]);
    for (const key of REALM_YIELD_MAJORS) expect(DEFAULT_REALM_YIELD_MULT[key]).toBeGreaterThan(0);
    expect(REALM_FACTORY.slice(0, 9).map((row) => row.majorKey)).toEqual([
      "qi", "qi", "qi",
      "foundation", "foundation", "foundation",
      "core", "core", "core",
    ]);
    expect(REALM_FACTORY.map((row) => row.majorName)).toEqual([
      "炼气", "炼气", "炼气",
      "筑基", "筑基", "筑基",
      "金丹", "金丹", "金丹",
      "元婴", "元婴", "元婴",
      "化神", "化神", "化神",
      "炼虚", "炼虚", "炼虚",
      "合体", "合体", "合体",
      "大乘", "大乘", "大乘",
    ]);
  });

  it("hides breakthrough cost only on 大乘三层, and shows gate on shipped same-slug stages (炼气～金丹)", () => {
    const qi1 = REALM_FACTORY[0]!;
    const qi2 = REALM_FACTORY[1]!;
    const qi3 = REALM_FACTORY[2]!;
    const nascent1 = REALM_FACTORY[9]!;
    const last = REALM_FACTORY[23]!;
    expect(showsBreakthroughCost(last)).toBe(false);
    expect(showsBreakthroughCost(REALM_FACTORY[22]!)).toBe(true);
    expect(showsGate(qi1)).toBe(true);
    expect(showsGate(qi2)).toBe(true);
    expect(showsGate(qi3)).toBe(true);
    expect(showsGate(nascent1)).toBe(false);
    expect(showsGate(last)).toBe(false);
    expect(editableKeys(last)).toEqual(["gainPerTick", "attack", "defense", "hp", "speed"]);
    expect(editableKeys(qi1)).toEqual(["gainPerTick", "breakthroughCost", "attack", "defense", "hp", "speed", "requiredStageId"]);
    expect(editableKeys(qi3)).toEqual(["gainPerTick", "breakthroughCost", "attack", "defense", "hp", "speed", "requiredStageId"]);
    expect(editableKeys(nascent1)).toEqual(["gainPerTick", "breakthroughCost", "attack", "defense", "hp", "speed"]);
  });

  it("diffs numbers against the factory constants; shipped gates stay factory and are not recomputed from cultivation", () => {
    // 炼气/筑基/金丹共 9 个同名关闸；元婴及以后空
    expect(REALM_FACTORY.filter((row) => row.requiredStageId).map((row) => row.requiredStageId)).toEqual([
      "lianqi_1", "lianqi_2", "lianqi_3",
      "zhuji_1", "zhuji_2", "zhuji_3",
      "jindan_1", "jindan_2", "jindan_3",
    ]);
    expect(REALM_FACTORY[23]!.requiredStageId).toBe("");
    expect(REALM_FACTORY.slice(9).every((row) => row.requiredStageId === "")).toBe(true);
    expect(changedFieldKeys(REALM_FACTORY[4]!, numbersOf(5, { gainPerTick: 4 }))).toEqual(["gainPerTick"]);
    expect(changedFieldKeys(REALM_FACTORY[23]!, numbersOf(24, { breakthroughCost: 5 }))).toEqual(["breakthroughCost"]);
    expect(changedFieldKeys(REALM_FACTORY[0]!, numbersOf(1, { requiredStageId: "lianqi_1" }))).toEqual([]);
    expect(changedFieldKeys(REALM_FACTORY[0]!, numbersOf(1, { requiredStageId: "" }))).toEqual(["requiredStageId"]);
    expect(changedFieldKeys(REALM_FACTORY[8]!, numbersOf(9, { requiredStageId: "jindan_3" }))).toEqual([]);
    expect(changedFieldKeys(REALM_FACTORY[8]!, numbersOf(9, { requiredStageId: "" }))).toEqual(["requiredStageId"]);
    // 元婴一层不可配闸：库里即使有值也不算改动
    expect(changedFieldKeys(REALM_FACTORY[9]!, numbersOf(10, { requiredStageId: "yuanying_1" }))).toEqual([]);
    expect(REALM_FACTORY[23]!.etaLabel).toBe("已是顶点");
  });

  it("lists exactly the 24 canonical rows, shows canonical names, and drops extra realms", () => {
    const listed = listFixedRealms([
      {
        slug: "mortal",
        displayName: "凡人",
        sortOrder: 99,
        gainPerTick: 9,
        breakthroughCost: 1,
        baseAttack: 1,
        baseDefense: 1,
        baseHp: 1,
        baseSpeed: 1,
        baseInterval: 1.5,
        tickSeconds: 1,
        requiredStageSlug: null,
      },
      {
        slug: "zhuji_2",
        displayName: "随便改的名字",
        sortOrder: 5,
        gainPerTick: 4,
        breakthroughCost: REALM_FACTORY[4]!.breakthroughCost,
        baseAttack: REALM_FACTORY[4]!.attack,
        baseDefense: REALM_FACTORY[4]!.defense,
        baseHp: REALM_FACTORY[4]!.hp,
        baseSpeed: REALM_FACTORY[4]!.speed,
        baseInterval: 1.5,
        tickSeconds: 1,
        requiredStageSlug: null,
      },
    ]);
    expect(listed).toHaveLength(24);
    expect(listed.some((row) => row.slug === "mortal" || row.displayName === "凡人")).toBe(false);
    expect(listed[0]).toMatchObject({
      code: 1,
      slug: "lianqi_1",
      displayName: "炼气一层",
      stored: false,
      tuned: false,
      etaLabel: REALM_FACTORY[0]!.etaLabel,
      gainPerTick: 1,
      breakthroughCost: REALM_FACTORY[0]!.breakthroughCost,
      attack: 30,
      interval: 1.5,
    });
    expect(listed[4]).toMatchObject({
      code: 5,
      displayName: "筑基二层",
      stored: true,
      gainPerTick: 4,
      tuned: true,
      changed: ["gainPerTick", "requiredStageId"],
      etaLabel: REALM_FACTORY[4]!.etaLabel,
      showGate: true,
      showBreakthroughCost: true,
      requiredStageId: "",
    });
    expect(listed[0]).toMatchObject({ showGate: true, requiredStageId: "lianqi_1" });
    expect(listed[9]).toMatchObject({ showGate: false, requiredStageId: "" });
    expect(listed[23]).toMatchObject({ showBreakthroughCost: false, showGate: false, etaLabel: "已是顶点", breakthroughCost: 0 });
  });
});
