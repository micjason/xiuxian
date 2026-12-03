import { describe, expect, it } from "vitest";
import { withDb } from "../../test/db.js";
import { applyPrototypeV12, PROTOTYPE_LAYERS } from "../content/prototype-v12.js";
import { cumulativeFactoryStats } from "../content/realm-factory.js";
import { loadCurrentWorld } from "../content/snapshot.js";
import { combatStats } from "./actions.js";

describe("server pipeline vs the realm curve", () => {
  it("naked combat stats follow the single 24-layer factory", async () => {
    await withDb(async (db) => {
      await applyPrototypeV12(db);
      const world = (await loadCurrentWorld(db))!;
      for (const [index, layer] of PROTOTYPE_LAYERS.entries()) {
        const naked = cumulativeFactoryStats(index);
        const stats = combatStats(world, layer.slug, [], []);
        expect(Math.round(stats.attack), layer.slug).toBe(naked.attack);
        expect(Math.round(stats.defense), layer.slug).toBe(naked.defense);
        expect(Math.round(stats.hp), layer.slug).toBe(naked.hp);
      }
    });
  });
});
