import { describe, expect, it } from "vitest";
import { DEFAULT_DONGFU } from "../dongfu/config.js";
import { PROTOTYPE_ELITE_STONES } from "../content/prototype-v12.js";

describe("spirit stone ledger", () => {
  it("comes from boss first clears and is spent on seeds and pills, not instead of breakthrough herbs", () => {
    expect(PROTOTYPE_ELITE_STONES[0]).toBeGreaterThan(0);
    expect(PROTOTYPE_ELITE_STONES[2]).toBeGreaterThan(PROTOTYPE_ELITE_STONES[1]!);
    expect(DEFAULT_DONGFU.seedOffers.every((row) => row.spiritStones >= 1)).toBe(true);
    const barrier = DEFAULT_DONGFU.recipes.find((row) => row.usageTag === "breakthrough");
    expect(barrier?.spiritStones).toBe(0);
    expect(barrier?.costs.length).toBeGreaterThan(0);
    const ninglu = DEFAULT_DONGFU.recipes.find((row) => row.recipeSlug === "pill_ninglu");
    expect(ninglu?.spiritStones).toBe(8);
    expect(ninglu?.costs.map((row) => row.itemSlug)).toContain("herb_ninglu");
    expect(ninglu?.effect).toEqual({ cultivationGainBp: 2000 });
  });
});
