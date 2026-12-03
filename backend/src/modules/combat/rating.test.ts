import { describe, expect, it } from "vitest";
import { simulateBattle } from "./battle.js";
import { bossForRating, combatScores, hpLeftRatio, powerBands, scaleToPower } from "./rating.js";

const template = { attack: 100, defense: 40, hp: 800, interval: 1.25 };

describe("combat rating", () => {
  it("does not treat raw hp as the whole rating", () => {
    const sack = combatScores({ attack: 8, defense: 8, hp: 5000, interval: 1.5, realmDefense: 8 });
    expect(sack.power).toBeLessThan(1000);
    expect(sack.dps).toBeLessThan(10);
  });

  it("keeps defense meaningful inside one realm", () => {
    const open = combatScores({ attack: 100, defense: 10, hp: 500, interval: 1.2, realmDefense: 40 });
    const guarded = combatScores({ attack: 100, defense: 160, hp: 500, interval: 1.2, realmDefense: 40 });
    expect(guarded.ehp).toBeGreaterThan(open.ehp * 2);
    expect(guarded.power).toBeGreaterThan(open.power);
  });

  it("tunes a boss so the reference rating wins in 20–30s, and the 80/120 bands go the other way", () => {
    const tuned = bossForRating(template);
    const even = simulateBattle(template, tuned.boss, { timeLimitSeconds: 45, defenseConstant: 1, rage: { max: 100, onAttack: 20, onHit: 10, damageMultBp: 30000 }, random: () => 1 });
    const left = hpLeftRatio(even.log, template.hp);
    expect(even.win).toBe(true);
    expect(even.durationSeconds).toBeGreaterThanOrEqual(20);
    expect(even.durationSeconds).toBeLessThanOrEqual(30);
    expect(left).toBeGreaterThanOrEqual(0.2);
    expect(left).toBeLessThanOrEqual(0.4);

    const weak = scaleToPower(template, tuned.playerPower * 0.8);
    const weakFight = simulateBattle(weak, tuned.boss, { timeLimitSeconds: 45, defenseConstant: 1, rage: { max: 100, onAttack: 20, onHit: 10, damageMultBp: 30000 }, random: () => 1 });
    const strong = scaleToPower(template, tuned.playerPower * 1.2);
    const strongFight = simulateBattle(strong, tuned.boss, { timeLimitSeconds: 45, defenseConstant: 1, rage: { max: 100, onAttack: 20, onHit: 10, damageMultBp: 30000 }, random: () => 1 });
    expect(weakFight.win).toBe(false);
    expect(strongFight.win).toBe(true);
    expect(strongFight.durationSeconds).toBeLessThanOrEqual(even.durationSeconds - 3);

    const bands = powerBands(template, tuned.boss, { timeLimitSeconds: 45, defenseConstant: 1 });
    expect(bands.map((band) => band.ratio)).toEqual([0.8, 1, 1.2]);
    expect(bands[0]?.win).toBe(false);
    expect(bands[1]).toMatchObject({ win: true });
    expect(bands[1]!.durationSeconds).toBeGreaterThanOrEqual(20);
    expect(bands[1]!.durationSeconds).toBeLessThanOrEqual(30);
    expect(bands[2]?.win).toBe(true);
    expect(bands[2]!.durationSeconds).toBeLessThanOrEqual(bands[1]!.durationSeconds - 3);
  });
});
