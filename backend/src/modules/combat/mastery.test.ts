import { describe, expect, it } from "vitest";
import { applyMastery, masteryNote } from "./mastery.js";
import type { CombatSkill } from "./battle.js";

const breaker: CombatSkill = {
  slug: "skill_liekong",
  name: "裂空斩",
  castMode: "auto",
  castEveryAttacks: 4,
  damageMultBp: 14000,
  effects: [{ kind: "defense_down", valueBp: 2000, durationSeconds: 4 }],
};

describe("scripture mastery", () => {
  it("小成 strengthens the existing effect and 大成 adds a follow-up hit", () => {
    const minor = applyMastery(breaker, 1);
    expect(minor.effects?.[0]?.valueBp).toBe(3000);
    expect(minor.followUp).toBeUndefined();
    const major = applyMastery(breaker, 2);
    expect(major.effects?.[0]?.valueBp).toBe(4000);
    expect(major.followUp).toBe(true);
    expect(major.damageMultBp).toBeGreaterThan(breaker.damageMultBp);
  });

  it("大成盾破时会补回复，回复类会补护盾", () => {
    const shield = applyMastery({ ...breaker, effects: [{ kind: "shield", valueBp: 2000, durationSeconds: 4 }] }, 2);
    expect(shield.effects?.map((effect) => effect.kind)).toEqual(["shield", "heal"]);
    const heal = applyMastery({ ...breaker, effects: [{ kind: "heal", valueBp: 1000 }] }, 2);
    expect(heal.effects?.map((effect) => effect.kind)).toEqual(["heal", "shield"]);
  });

  it("explains the next tier in words", () => {
    expect(masteryNote(0, breaker.effects, 0)).toContain("破防");
    expect(masteryNote(2, breaker.effects, 0)).toContain("补一次攻击");
  });
});
