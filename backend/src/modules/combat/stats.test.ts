import { describe, expect, it } from "vitest";
import { bossPower, computePower, sumReachedRealmStats } from "./stats.js";

describe("combat power", () => {
  it("adds every reached realm and rates the total with combat score, not a hp-weighted sum", () => {
    const stats = sumReachedRealmStats(
      [
        { sortOrder: 1, attack: 10, defense: 0, hp: 100, speed: 1 },
        { sortOrder: 2, attack: 20, defense: 5, hp: 0, speed: 0 },
        { sortOrder: 3, attack: 100, defense: 0, hp: 0, speed: 0 },
      ],
      2,
    );
    expect(stats).toEqual({ attack: 30, defense: 5, hp: 100, speed: 1 });
    const rated = computePower({
      ...stats,
      baseInterval: 1.5,
      minInterval: 0.7,
      speedBase: 100,
      weights: { attack: 1, defense: 0.8, hp: 0.04, speed: 1.5 },
      realmDefense: 5,
    });
    expect(rated.power).toBeGreaterThan(1);
    expect(rated.power).toBeLessThan(stats.hp);
    expect(rated.interval).toBeGreaterThan(0.7);
  });

  it("gives a slower boss a lower score when everything else matches", () => {
    const fast = bossPower({ attack: 100, defense: 40, hp: 400, interval: 1.25 }, { realmDefense: 40 });
    const slow = bossPower({ attack: 100, defense: 40, hp: 400, interval: 2 }, { realmDefense: 40 });
    expect(slow).toBeLessThan(fast);
  });
});
