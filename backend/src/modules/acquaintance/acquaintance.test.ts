import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { playerAcquaintances, playerSkills, playerStageProgress, playerStates } from "../../db/schema.js";
import { withTransaction } from "../../db/tx.js";
import { AppError } from "../../shared/errors.js";
import { insertStartingRealm, withDb } from "../../test/db.js";
import { registerPlayer } from "../auth/service.js";
import type { Db } from "../operations/record.js";
import { RULES } from "./catalog.js";
import { actAcquaintance, readAcquaintance, type AcquaintanceAct, type AcquaintanceView } from "./service.js";

const NOW = new Date("2026-12-17T04:00:00.000Z");
const LATE = new Date("2026-12-17T15:59:00.000Z");
const NEXT = new Date("2026-12-17T16:00:00.000Z");

async function setup(db: Db, name: string) {
  await insertStartingRealm(db);
  return registerPlayer(db, { username: name, password: "correct-horse", now: NOW });
}

function act(db: Db, playerId: string, input: AcquaintanceAct, now = NOW) {
  return withTransaction(db, (tx) => actAcquaintance(tx, playerId, input, now));
}

function read(db: Db, playerId: string, now = NOW) {
  return withTransaction(db, (tx) => readAcquaintance(tx, playerId, now));
}

async function wallet(db: Db, playerId: string) {
  const [row] = await db
    .select({ spiritStones: playerStates.spiritStones, cultivation: playerStates.cultivation, realmSlug: playerStates.realmSlug })
    .from(playerStates)
    .where(eq(playerStates.playerId, playerId));
  if (!row) throw new Error("missing wallet");
  return row;
}

function errand(view: AcquaintanceView, id: string) {
  const found = view.errands.find((item) => item.id === id);
  if (!found) throw new Error(id);
  return found;
}

describe("逢识", () => {
  it("keeps both people on the road until someone answers", async () => {
    await withDb(async (db) => {
      const player = await setup(db, "road_new");
      const view = await read(db, player.playerId);
      expect(view.person.met).toBe(false);
      expect(view.person.line).toContain("芦生");
      expect(view.visitors.map((visitor) => visitor.name)).toEqual(["芦生", "陶姑姑"]);
      expect(view.visitors.every((visitor) => visitor.options.length === 3 && !visitor.chosen)).toBe(true);
      expect(view.errands.every((item) => item.state === "locked")).toBe(true);
      expect(view.actions.every((item) => item.enabled === false)).toBe(true);
      await expect(act(db, player.playerId, { kind: "talk" })).rejects.toMatchObject({ message: "路上还没有人把你记下" });
    });
  });

  it("pays a road answer once and still shows the chosen line", async () => {
    await withDb(async (db) => {
      const player = await setup(db, "road_pole");
      const first = await act(db, player.playerId, { kind: "choose", visitorId: "lusheng", optionId: "pole" });
      expect(first.notice).toContain("四十块灵石");
      expect(first.person.met).toBe(true);
      expect(first.visitors[0]).toMatchObject({ chosen: true, options: [] });
      expect(first.visitors[0]?.line).toContain("自己撑过去");
      expect(await wallet(db, player.playerId)).toMatchObject({ spiritStones: 40, cultivation: 0 });
      const again = await act(db, player.playerId, { kind: "choose", visitorId: "lusheng", optionId: "wait" });
      expect(again.notice).toBe("这句话已经答过了");
      expect(await wallet(db, player.playerId)).toMatchObject({ spiritStones: 40, cultivation: 0 });
      await expect(act(db, player.playerId, { kind: "choose", visitorId: "nobody", optionId: "pole" })).rejects.toBeInstanceOf(AppError);
    });
  });

  it("turns the shallow-ford answer into a larger errand reward", async () => {
    await withDb(async (db) => {
      const player = await setup(db, "road_ask");
      const asked = await act(db, player.playerId, { kind: "choose", visitorId: "lusheng", optionId: "ask" });
      expect(errand(asked, "wolf_post").rewardText).toBe("90 灵石");
      expect((await wallet(db, player.playerId)).spiritStones).toBe(0);
    });
  });

  it("pays cultivation minutes for waiting out the fog", async () => {
    await withDb(async (db) => {
      const player = await setup(db, "road_wait");
      await act(db, player.playerId, { kind: "choose", visitorId: "lusheng", optionId: "wait" });
      expect(await wallet(db, player.playerId)).toMatchObject({ spiritStones: 0, cultivation: 360 });
    });
  });

  it("lets the well add affinity and remembers who is still unanswered", async () => {
    await withDb(async (db) => {
      const player = await setup(db, "road_well");
      const view = await act(db, player.playerId, { kind: "choose", visitorId: "tao", optionId: "leave" });
      expect(view.person).toMatchObject({ met: true, affinity: 6, band: "相识" });
      expect(view.person.line).toContain("芦生还没问");
    });
  });

  it("shares four daily actions and lets talk repeat until the pool is gone", async () => {
    await withDb(async (db) => {
      const player = await setup(db, "road_pool");
      await act(db, player.playerId, { kind: "choose", visitorId: "lusheng", optionId: "pole" });
      await db.update(playerStates).set({ spiritStones: 100 }).where(eq(playerStates.playerId, player.playerId));
      const gifted = await act(db, player.playerId, { kind: "gift" }, LATE);
      expect(gifted.person).toMatchObject({ affinity: RULES.gift.affinity, actionsLeft: 3 });
      await expect(act(db, player.playerId, { kind: "gift" }, LATE)).rejects.toMatchObject({ message: "今天做过了" });
      const next = await act(db, player.playerId, { kind: "gift" }, NEXT);
      expect(next.person.affinity).toBe(RULES.gift.affinity * 2);
      expect((await wallet(db, player.playerId)).spiritStones).toBe(50);

      const sparred = await act(db, player.playerId, { kind: "spar" }, NEXT);
      expect(sparred.person.affinity).toBe(20);
      expect(await wallet(db, player.playerId)).toMatchObject({ spiritStones: 86, cultivation: 240 });
      await expect(act(db, player.playerId, { kind: "spar" }, NEXT)).rejects.toMatchObject({ message: "今天做过了" });
    });
  });

  it("lets four talks fill the day while a visit still pays", async () => {
    await withDb(async (db) => {
      const player = await setup(db, "road_talk");
      await act(db, player.playerId, { kind: "choose", visitorId: "lusheng", optionId: "pole" });
      await db.update(playerStates).set({ spiritStones: 0 }).where(eq(playerStates.playerId, player.playerId));
      for (let index = 0; index < RULES.actions; index += 1) {
        await act(db, player.playerId, { kind: "talk" });
      }
      const full = await read(db, player.playerId);
      expect(full.person).toMatchObject({ affinity: 12, actionsLeft: 0 });
      expect(full.actions.find((item) => item.id === "talk")?.reason).toBe("今天的次数用完了");
      await expect(act(db, player.playerId, { kind: "talk" })).rejects.toMatchObject({ code: "QUEUE_FULL" });
      await expect(act(db, player.playerId, { kind: "gift" })).rejects.toMatchObject({ message: "今天的次数用完了" });
      const visited = await act(db, player.playerId, { kind: "visit" });
      expect(visited.notice).toContain("22");
      expect(visited.person.actionsLeft).toBe(0);
      expect((await wallet(db, player.playerId)).spiritStones).toBe(RULES.visit.stones);
      await expect(act(db, player.playerId, { kind: "visit" })).rejects.toMatchObject({ message: "他今天已经来过了" });
    });
  });

  it("drops affinity when a demand is too early and pays once it is high enough", async () => {
    await withDb(async (db) => {
      const player = await setup(db, "road_demand");
      await act(db, player.playerId, { kind: "choose", visitorId: "lusheng", optionId: "pole" });
      await db.update(playerAcquaintances).set({ affinity: 10 }).where(eq(playerAcquaintances.playerId, player.playerId));
      const failed = await act(db, player.playerId, { kind: "demand" });
      expect(failed.person.affinity).toBe(4);
      expect((await wallet(db, player.playerId)).spiritStones).toBe(40);
      await expect(act(db, player.playerId, { kind: "demand" })).rejects.toMatchObject({ message: "今天做过了" });
      await db.update(playerAcquaintances).set({ affinity: 16 }).where(eq(playerAcquaintances.playerId, player.playerId));
      const paid = await act(db, player.playerId, { kind: "demand" }, NEXT);
      expect(paid.person.affinity).toBe(16);
      expect((await wallet(db, player.playerId)).spiritStones).toBe(90);
    });
  });

  it("refuses a visit before the threshold and does not spend the daily pool", async () => {
    await withDb(async (db) => {
      const player = await setup(db, "road_visit");
      await act(db, player.playerId, { kind: "choose", visitorId: "lusheng", optionId: "pole" });
      await db.update(playerAcquaintances).set({ affinity: 11 }).where(eq(playerAcquaintances.playerId, player.playerId));
      await expect(act(db, player.playerId, { kind: "visit" })).rejects.toMatchObject({ message: "交情还没到，他不会上门" });
      expect((await read(db, player.playerId)).person.actionsLeft).toBe(4);
    });
  });

  it("opens the errand at familiarity, pays a stage already cleared, and keeps the chain in order", async () => {
    await withDb(async (db) => {
      const player = await setup(db, "road_errand");
      await act(db, player.playerId, { kind: "choose", visitorId: "lusheng", optionId: "pole" });
      await expect(act(db, player.playerId, { kind: "claim", errandId: "wolf_post" })).rejects.toMatchObject({ message: "他还没把这件事交给你" });
      await db.update(playerAcquaintances).set({ affinity: 19 }).where(eq(playerAcquaintances.playerId, player.playerId));
      expect(errand(await read(db, player.playerId), "wolf_post").state).toBe("locked");
      await db.update(playerAcquaintances).set({ affinity: 20 }).where(eq(playerAcquaintances.playerId, player.playerId));
      expect(errand(await read(db, player.playerId), "wolf_post")).toMatchObject({ state: "open", rewardText: "70 灵石" });
      await expect(act(db, player.playerId, { kind: "claim", errandId: "ridge_post" })).rejects.toMatchObject({ message: "先把上一件办完" });
      await expect(act(db, player.playerId, { kind: "claim", errandId: "wolf_post" })).rejects.toMatchObject({ message: "这件事还没办完，办完再回来" });
      await db.insert(playerStageProgress).values({ playerId: player.playerId, stageSlug: "lianqi_2", unlockedAt: NOW, firstClearedAt: NOW, clearCount: 1 });
      const ready = await read(db, player.playerId);
      expect(errand(ready, "wolf_post").state).toBe("ready");
      const claimed = await act(db, player.playerId, { kind: "claim", errandId: "wolf_post" });
      expect(claimed.notice).toContain("70 灵石");
      expect(errand(claimed, "wolf_post").state).toBe("claimed");
      expect(errand(claimed, "ridge_post").state).toBe("open");
      expect((await wallet(db, player.playerId)).spiritStones).toBe(110);
      await expect(act(db, player.playerId, { kind: "claim", errandId: "wolf_post" })).rejects.toMatchObject({ message: "已经领过了" });
    });
  });

  it("walks the return chain and adds the well mark on the last reward", async () => {
    await withDb(async (db) => {
      const player = await setup(db, "road_chain");
      await act(db, player.playerId, { kind: "choose", visitorId: "lusheng", optionId: "pole" });
      await act(db, player.playerId, { kind: "choose", visitorId: "tao", optionId: "mark" });
      await db.update(playerAcquaintances).set({ affinity: 20 }).where(eq(playerAcquaintances.playerId, player.playerId));
      await db.insert(playerStageProgress).values({ playerId: player.playerId, stageSlug: "lianqi_2", unlockedAt: NOW, firstClearedAt: NOW, clearCount: 1 });
      const wolf = await act(db, player.playerId, { kind: "claim", errandId: "wolf_post" });
      expect(errand(wolf, "ridge_post").state).toBe("open");
      await db.insert(playerStageProgress).values({ playerId: player.playerId, stageSlug: "lianqi_3", unlockedAt: NOW, firstClearedAt: NOW, clearCount: 1 });
      const ridgeReady = await read(db, player.playerId);
      expect(errand(ridgeReady, "ridge_post")).toMatchObject({ state: "ready", rewardText: "40 灵石，5 分钟修为" });
      await act(db, player.playerId, { kind: "claim", errandId: "ridge_post" });
      const back = await read(db, player.playerId);
      expect(errand(back, "bring_back")).toMatchObject({ state: "ready", rewardText: "95 灵石，交情 +10" });
      expect(back.visitors[0]?.reply).toEqual({ errandId: "bring_back", label: "回话" });
      const done = await act(db, player.playerId, { kind: "claim", errandId: "bring_back" });
      expect(done.person.affinity).toBe(30);
      expect(errand(done, "bring_back").state).toBe("claimed");
      expect(await wallet(db, player.playerId)).toMatchObject({ spiritStones: 245, cultivation: 300, realmSlug: "mortal" });
      expect(await db.select().from(playerSkills).where(eq(playerSkills.playerId, player.playerId))).toEqual([]);
    });
  });

  it("keeps company after he stays and pauses it when affinity falls", async () => {
    await withDb(async (db) => {
      const player = await setup(db, "road_stay");
      await act(db, player.playerId, { kind: "choose", visitorId: "lusheng", optionId: "pole" });
      await db.update(playerAcquaintances).set({ affinity: 40 }).where(eq(playerAcquaintances.playerId, player.playerId));
      const stayed = await read(db, player.playerId);
      expect(stayed.person).toMatchObject({ staying: true, band: "留驻" });
      expect(stayed.company.ready).toBe(true);
      await act(db, player.playerId, { kind: "company" });
      expect((await wallet(db, player.playerId)).cultivation).toBe(360);
      await db.update(playerAcquaintances).set({ affinity: 27 }).where(eq(playerAcquaintances.playerId, player.playerId));
      await expect(act(db, player.playerId, { kind: "company" })).rejects.toMatchObject({ message: "交情淡了，伴修先停一停" });
      expect((await read(db, player.playerId)).company.paused).toBe(true);
      await db.update(playerAcquaintances).set({ affinity: 28 }).where(eq(playerAcquaintances.playerId, player.playerId));
      await expect(act(db, player.playerId, { kind: "company" })).rejects.toMatchObject({ message: "今天已经伴修过了" });
      const again = await act(db, player.playerId, { kind: "company" }, NEXT);
      expect(again.company.ready).toBe(false);
      expect((await wallet(db, player.playerId)).cultivation).toBe(720);
    });
  });
});
