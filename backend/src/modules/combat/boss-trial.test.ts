import { describe, expect, it } from "vitest";
import { simulateBattle } from "./battle.js";
import { BOSS_TRIALS } from "./boss-trial.js";

const player = { attack: 100, defense: 40, hp: 500, interval: 1 };
const boss = { attack: 30, defense: 40, hp: 400, interval: 1.2 };
const config = { timeLimitSeconds: 30, defenseConstant: 1, random: () => 1 };

describe("boss trials", () => {
  it("armor makes the same fighter take longer than a plain fight", () => {
    const plain = simulateBattle(player, boss, config);
    const armored = simulateBattle(player, boss, { ...config, trial: BOSS_TRIALS.armor });
    expect(armored.durationSeconds).toBeGreaterThan(plain.durationSeconds);
  });

  it("a ward absorbs the first hits", () => {
    const fight = simulateBattle(player, { ...boss, hp: 200 }, { ...config, timeLimitSeconds: 4, trial: BOSS_TRIALS.ward });
    const first = fight.log.find((event) => event.side === "player" && (event.absorbed ?? 0) > 0);
    expect(first).toBeTruthy();
  });

  it("regen writes a heal tick and a timeout explains the heal", () => {
    const fight = simulateBattle({ ...player, attack: 20 }, { ...boss, hp: 5000, defense: 80 }, { ...config, timeLimitSeconds: 9, trial: BOSS_TRIALS.regen });
    expect(fight.log.some((event) => event.name === "回血")).toBe(true);
    expect(fight.win).toBe(false);
    expect(fight.trialFail).toContain("回血");
  });
});
