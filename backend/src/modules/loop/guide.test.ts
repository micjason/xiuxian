import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { playerStates } from "../../db/schema.js";
import { withTransaction } from "../../db/tx.js";
import { withDb } from "../../test/db.js";
import { registerPlayer } from "../auth/service.js";
import { insertStartingRealm } from "../../test/db.js";
import { loadCurrentWorld } from "../content/snapshot.js";
import { readState, setGuide } from "./actions.js";
import { ACTIVE_GUIDE, applyGuide, normalizeGuide } from "./guide.js";

const now = new Date("2026-11-24T01:00:00.000Z");

describe("newbie guide steps", () => {
  it("starts on cultivate and only advances the current step", () => {
    const started = normalizeGuide(ACTIVE_GUIDE);
    expect(started).toEqual({ status: "active", step: "cultivate", completed: [] });
    expect(applyGuide(started, "complete", "bag")).toEqual(started);
    const adventure = applyGuide(started, "complete", "cultivate");
    expect(adventure.step).toBe("adventure");
    expect(adventure.completed).toEqual(["cultivate"]);
    const done = ["adventure", "report", "bag", "breakthrough", "cave"].reduce(
      (guide, step) => applyGuide(guide, "complete", step),
      adventure,
    );
    expect(done).toEqual({
      status: "done",
      step: "done",
      completed: ["cultivate", "adventure", "report", "bag", "breakthrough", "cave"],
    });
    expect(applyGuide(done, "complete", "cave")).toEqual(done);
  });

  it("skip ends the guide and replay starts again without touching completed history until replay", () => {
    const mid = applyGuide(normalizeGuide(ACTIVE_GUIDE), "complete", "cultivate");
    const skipped = applyGuide(mid, "skip");
    expect(skipped).toEqual({ status: "done", step: "done", completed: ["cultivate"] });
    expect(applyGuide(skipped, "replay")).toEqual(ACTIVE_GUIDE);
    expect(normalizeGuide(null)).toEqual({ status: "done", step: "done", completed: [] });
    expect(normalizeGuide({ status: "nope" })).toEqual({ status: "done", step: "done", completed: [] });
  });
});

describe("setGuide", () => {
  it("gives a new player the guide and does not change cultivation when they skip or replay", async () => {
    await withDb(async (db) => {
      await insertStartingRealm(db);
      const player = await registerPlayer(db, { username: "guide", password: "correct-horse", now });
      const world = (await loadCurrentWorld(db))!;
      const first = await readState(db, player.playerId, now);
      expect(first.guide).toEqual(ACTIVE_GUIDE);
      const skipped = await withTransaction(db, (tx) => setGuide(tx, world, player.playerId, { op: "skip" }, now));
      expect(skipped.state.guide.status).toBe("done");
      expect(skipped.state.cultivation).toBe(first.cultivation);
      expect(skipped.state.realmSlug).toBe(first.realmSlug);
      const again = await withTransaction(db, (tx) => setGuide(tx, world, player.playerId, { op: "replay" }, now));
      expect(again.state.guide).toEqual(ACTIVE_GUIDE);
      const [row] = await db.select({ cultivation: playerStates.cultivation, guide: playerStates.guide }).from(playerStates).where(eq(playerStates.playerId, player.playerId));
      expect(row?.guide).toEqual(ACTIVE_GUIDE);
      expect(row?.cultivation).toBe(first.cultivation);
    });
  });
});
