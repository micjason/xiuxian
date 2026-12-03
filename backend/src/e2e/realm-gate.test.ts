import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { buildApp } from "../app.js";
import { contentRealms, contentStages, playerStageProgress, playerStates, players } from "../db/schema.js";
import { applyPrototypeV12 } from "../modules/content/prototype-v12.js";
import { REALM_FACTORY } from "../modules/content/realm-factory.js";
import { loadDraftSnapshot } from "../modules/content/snapshot.js";
import { validateContent } from "../modules/content/validate.js";
import { testAdmin } from "../test/admin.js";
import { withDb } from "../test/db.js";

const start = new Date("2026-10-08T03:00:00.000Z");

async function boot(db: Parameters<Parameters<typeof withDb>[0]>[0]) {
  await applyPrototypeV12(db);
  await testAdmin(db, "gate_admin");
  let clock = start;
  const app = await buildApp(db, () => clock, { randomInt: () => 0 });
  const login = await app.inject({ method: "POST", url: "/admin/auth/login", payload: { username: "gate_admin", password: "admin-secret" } });
  const admin = { authorization: `Bearer ${login.json().token as string}` };
  return { app, admin, setClock: (next: Date) => (clock = next) };
}

describe("realm table: fixed 24 rows and major-breakthrough boss gate (admin API)", () => {
  it("lists the fixed 24 rows, upserts missing factory layers, and refuses create, delete, and import", async () => {
    await withDb(async (db) => {
      const { app, admin } = await boot(db);
      await db.insert(contentRealms).values({
        slug: "mortal",
        displayName: "凡人",
        sortOrder: 99,
        tickSeconds: 1,
        gainPerTick: 1,
        breakthroughCost: 0,
        baseAttack: 1,
        baseDefense: 1,
        baseHp: 1,
        baseSpeed: 0,
        baseInterval: 1.5,
      });
      const list = (await app.inject({ method: "GET", url: "/admin/draft/realms", headers: admin })).json();
      expect(list).toHaveLength(24);
      expect(list.some((row: { displayName: string }) => row.displayName === "凡人")).toBe(false);
      expect(list[0]).toMatchObject({ code: 1, displayName: "炼气一层", etaLabel: REALM_FACTORY[0]!.etaLabel });
      expect(list[0].ultName).toBeUndefined();
      expect(list[0].changed).toEqual([]);
      expect(list[0]).toMatchObject({ code: 1, displayName: "炼气一层", requiredStageId: "lianqi_1", showGate: true, etaLabel: REALM_FACTORY[0]!.etaLabel });
      expect(list[1]).toMatchObject({ code: 2, displayName: "炼气二层", requiredStageId: "lianqi_2", showGate: true });
      expect(list[2]).toMatchObject({ code: 3, displayName: "炼气三层", requiredStageId: "lianqi_3", showGate: true, etaLabel: REALM_FACTORY[2]!.etaLabel });
      expect(list[2].changed).not.toContain("requiredStageId");
      expect(list[9]).toMatchObject({
        code: 10,
        slug: "yuanying_1",
        displayName: "元婴一层",
        gainPerTick: REALM_FACTORY[9]!.gainPerTick,
        breakthroughCost: REALM_FACTORY[9]!.breakthroughCost,
        attack: REALM_FACTORY[9]!.attack,
        speed: REALM_FACTORY[9]!.speed,
        tuned: false,
        etaLabel: REALM_FACTORY[9]!.etaLabel,
        stored: true,
      });
      expect(list[23]).toMatchObject({ code: 24, displayName: "大乘三层", showBreakthroughCost: false, showGate: false, etaLabel: "已是顶点", breakthroughCost: 0 });
      const created = await db.select().from(contentRealms).where(eq(contentRealms.slug, "yuanying_1"));
      expect(created[0]).toMatchObject({ tickSeconds: 1, gainPerTick: REALM_FACTORY[9]!.gainPerTick, nextRealmSlug: "yuanying_2", baseInterval: 1.5 });
      expect(created[0]).not.toHaveProperty("ultName");
      expect(created[0]).not.toHaveProperty("ultDamageMultBp");
      expect(created[0]).not.toHaveProperty("ultCooldownSeconds");
      expect(created[0]).not.toHaveProperty("ultFirstCooldownSeconds");
      const [lianqi1] = await db.select().from(contentRealms).where(eq(contentRealms.slug, "lianqi_1"));
      expect(lianqi1).toMatchObject({ nextRealmSlug: "lianqi_2", breakthroughCost: 60, gainPerTick: 1 });
      const [jindan3] = await db.select().from(contentRealms).where(eq(contentRealms.slug, "jindan_3"));
      expect(jindan3).toMatchObject({ nextRealmSlug: "yuanying_1", breakthroughCost: REALM_FACTORY[8]!.breakthroughCost, gainPerTick: REALM_FACTORY[8]!.gainPerTick, requiredStageSlug: "jindan_3" });
      const stored = await db.select({ slug: contentRealms.slug, nextRealmSlug: contentRealms.nextRealmSlug }).from(contentRealms);
      const nextOf = new Map(stored.map((row) => [row.slug, row.nextRealmSlug]));
      const chain = ["lianqi_1", "lianqi_2", "lianqi_3", "zhuji_1", "zhuji_2", "zhuji_3", "jindan_1", "jindan_2", "jindan_3", "yuanying_1", "yuanying_2", "yuanying_3", "huashen_1", "huashen_2", "huashen_3", "lianxu_1", "lianxu_2", "lianxu_3", "heti_1", "heti_2", "heti_3", "dacheng_1", "dacheng_2", "dacheng_3"];
      for (let index = 0; index < chain.length; index += 1) {
        expect(nextOf.get(chain[index]!), `${chain[index]} next`).toBe(chain[index + 1] ?? null);
      }
      const world = await loadDraftSnapshot(db);
      const worldNext = new Map(world.realms.map((row) => [row.slug, row.nextRealmSlug]));
      for (let index = 0; index < chain.length; index += 1) {
        expect(worldNext.get(chain[index]!), `snapshot ${chain[index]} next`).toBe(chain[index + 1] ?? null);
      }
      expect(worldNext.get("mortal")).toBeNull();
      for (const [method, url] of [
        ["POST", "/admin/draft/realms/major"],
        ["POST", "/admin/draft/realms"],
        ["DELETE", "/admin/draft/realms/1"],
        ["GET", "/admin/draft/realms/major-preview"],
      ] as const) {
        const response = await app.inject({ method, url, headers: admin, payload: method === "GET" ? undefined : { majorName: "元婴", displayName: "新人" } });
        expect(response.statusCode, `${method} ${url}`).toBe(404);
      }
      const [still] = await db.select().from(contentRealms).where(eq(contentRealms.slug, "lianqi_1"));
      expect(still?.displayName).toBe("炼气一层");
      await app.close();
    });
  });

  it("PUT only accepts editable numbers, keeps the chain and the ETA, and rejects a breakthrough cost on 大乘三层", async () => {
    await withDb(async (db) => {
      const { app, admin } = await boot(db);
      const rename = await app.inject({
        method: "PUT",
        url: "/admin/draft/realms/5",
        headers: admin,
        payload: { displayName: "筑基改名", gainPerTick: 4 },
      });
      expect(rename.statusCode).toBe(400);
      expect(rename.json().error.message).toContain("displayName");
      const [before] = await db.select().from(contentRealms).where(eq(contentRealms.slug, "zhuji_2"));
      const saved = await app.inject({
        method: "PUT",
        url: "/admin/draft/realms/5",
        headers: admin,
        payload: { gainPerTick: 4 },
      });
      expect(saved.statusCode).toBe(200);
      const [after] = await db.select().from(contentRealms).where(eq(contentRealms.slug, "zhuji_2"));
      expect(after).toMatchObject({
        displayName: "筑基二层",
        gainPerTick: 4,
        nextRealmSlug: before?.nextRealmSlug,
        slug: "zhuji_2",
        sortOrder: 5,
      });
      const list = (await app.inject({ method: "GET", url: "/admin/draft/realms", headers: admin })).json();
      expect(list[4]).toMatchObject({ gainPerTick: 4, etaLabel: REALM_FACTORY[4]!.etaLabel });
      expect(list[4].changed).toContain("gainPerTick");
      expect(list[4].etaLabel).toBe(REALM_FACTORY[4]!.etaLabel);
      const capped = await app.inject({
        method: "PUT",
        url: "/admin/draft/realms/24",
        headers: admin,
        payload: { breakthroughCost: 9, gainPerTick: 2187 },
      });
      expect(capped.statusCode).toBe(400);
      expect(capped.json().error.message).toContain("大乘三层");
      const minorGate = await app.inject({
        method: "PUT",
        url: "/admin/draft/realms/1",
        headers: admin,
        payload: { requiredStageId: "lianqi_1" },
      });
      expect(minorGate.statusCode).toBe(200);
      const [lq1] = await db.select().from(contentRealms).where(eq(contentRealms.slug, "lianqi_1"));
      expect(lq1?.requiredStageSlug).toBe("lianqi_1");
      const nascentGate = await app.inject({
        method: "PUT",
        url: "/admin/draft/realms/10",
        headers: admin,
        payload: { requiredStageId: "yuanying_1" },
      });
      expect(nascentGate.statusCode).toBe(400);
      expect(nascentGate.json().error.message).toContain("没有可配");
      await app.close();
    });
  });

  it("saves requiredStageId on a major's third layer, keeps the slug, clears the gate, and has no realm ult columns", async () => {
    await withDb(async (db) => {
      const { app, admin } = await boot(db);
      const put = (code: number, payload: Record<string, unknown>) =>
        app.inject({ method: "PUT", url: `/admin/draft/realms/${code}`, headers: admin, payload });
      await db.update(contentStages).set({ bosses: [], bossHp: 0 }).where(eq(contentStages.slug, "lianqi_2"));
      const bossless = await put(3, { requiredStageId: "lianqi_2" });
      expect(bossless.statusCode).toBe(400);
      expect(bossless.json().error.message).toContain("没有首领");
      const unknown = await put(3, { requiredStageId: "nope" });
      expect(unknown.statusCode).toBe(400);
      const tooHigh = await put(3, { requiredStageId: "zhuji_3" });
      expect(tooHigh.statusCode).toBe(400);
      expect(tooHigh.json().error.message).toContain("永远打不到");
      const [before] = await db.select().from(contentRealms).where(eq(contentRealms.slug, "lianqi_3"));
      const good = await put(3, { requiredStageId: "lianqi_3" });
      expect(good.statusCode).toBe(200);
      const [row] = await db.select().from(contentRealms).where(eq(contentRealms.slug, "lianqi_3"));
      expect(row).toMatchObject({
        requiredStageSlug: "lianqi_3",
        displayName: "炼气三层",
        slug: "lianqi_3",
        nextRealmSlug: before?.nextRealmSlug,
        gainPerTick: before?.gainPerTick,
      });
      expect(row).not.toHaveProperty("ultName");
      expect(row).not.toHaveProperty("ultDamageMultBp");
      expect(row).not.toHaveProperty("ultCooldownSeconds");
      expect(row).not.toHaveProperty("ultFirstCooldownSeconds");
      const cleared = await put(3, { requiredStageId: "" });
      expect(cleared.statusCode).toBe(200);
      const [after] = await db.select().from(contentRealms).where(eq(contentRealms.slug, "lianqi_3"));
      expect(after?.requiredStageSlug).toBeNull();
      await app.close();
    });
  });

  it("validateContent: a gate stage must have a boss and be reachable; bossless stages are fine", async () => {
    await withDb(async (db) => {
      await applyPrototypeV12(db);
      expect(validateContent(await loadDraftSnapshot(db)).errors).toEqual([]); // 24 关都有首领（每小层 1 精英或章末）
      await db.update(contentStages).set({ bosses: [], bossHp: 0, bossName: "" }).where(eq(contentStages.slug, "lianqi_1"));
      await db.update(contentRealms).set({ requiredStageSlug: "lianqi_1" }).where(eq(contentRealms.slug, "lianqi_3"));
      let errors = validateContent(await loadDraftSnapshot(db)).errors;
      expect(errors.some((row) => row.field === "requiredStageSlug" && row.message.includes("没有首领"))).toBe(true);
      await db.update(contentRealms).set({ requiredStageSlug: "zhuji_3" }).where(eq(contentRealms.slug, "lianqi_3"));
      errors = validateContent(await loadDraftSnapshot(db)).errors;
      expect(errors.some((row) => row.message.includes("永远打不到"))).toBe(true);
    });
  });

  it("deleting a stage that a realm uses as its gate is refused", async () => {
    await withDb(async (db) => {
      const { app, admin } = await boot(db);
      const response = await app.inject({ method: "DELETE", url: "/admin/draft/stages/lianqi_3", headers: admin });
      expect(response.statusCode).toBe(400);
      expect(response.json().error.message).toContain("突破门槛");
      await app.close();
    });
  });

  it("each early layer breakthrough is blocked until its same-slug stage is cleared", async () => {
    await withDb(async (db) => {
      const { app, admin, setClock } = await boot(db);
      expect((await app.inject({ method: "PUT", url: "/admin/draft/boss-rules", headers: admin, payload: { autoChallenge: false } })).statusCode).toBe(200);
      const registered = await app.inject({ method: "POST", url: "/api/v1/auth/register", payload: { username: "gate_player", password: "correct-horse" } });
      const headers = { authorization: `Bearer ${registered.json().token as string}` };
      const [player] = await db.select().from(players).where(eq(players.usernameLower, "gate_player"));
      let n = 0;
      const post = (url: string, payload: Record<string, unknown> = {}) => app.inject({ method: "POST", url: `/api/v1${url}`, headers: { ...headers, "idempotency-key": `gate-key-${(n += 1)}-padding` }, payload });
      await db.update(playerStates).set({ cultivation: 100000 }).where(eq(playerStates.playerId, player!.id));
      // 炼气一层：修为够但没打过黑风岭·一 → STAGE_REQUIRED
      let state = (await app.inject({ method: "GET", url: "/api/v1/me/state", headers })).json();
      expect(state.realmSlug).toBe("lianqi_1");
      expect(state.breakthrough.requiredStage).toMatchObject({ slug: "lianqi_1", name: "黑风岭·一", cleared: false });
      let blocked = await post("/me/breakthrough");
      expect(blocked.statusCode).toBeGreaterThanOrEqual(400);
      expect(blocked.json().error.code).toBe("STAGE_REQUIRED");
      const clearStage = async (slug: string) => {
        await db
          .insert(playerStageProgress)
          .values({ playerId: player!.id, stageSlug: slug, unlockedAt: start, firstClearedAt: start, clearCount: 1 })
          .onConflictDoUpdate({
            target: [playerStageProgress.playerId, playerStageProgress.stageSlug],
            set: { firstClearedAt: start, clearCount: 1 },
          });
      };
      await clearStage("lianqi_1");
      setClock(new Date(start.getTime() + 1000));
      expect((await post("/me/breakthrough")).json().result.success).toBe(true);
      // 炼气二：修为够但没打过黑风岭·二 → STAGE_REQUIRED（成鹏定案验收）
      state = (await app.inject({ method: "GET", url: "/api/v1/me/state", headers })).json();
      expect(state.realmSlug).toBe("lianqi_2");
      expect(state.breakthrough.requiredStage).toMatchObject({ slug: "lianqi_2", name: "黑风岭·二", cleared: false });
      blocked = await post("/me/breakthrough");
      expect(blocked.statusCode).toBeGreaterThanOrEqual(400);
      expect(blocked.json().error.code).toBe("STAGE_REQUIRED");
      await clearStage("lianqi_2");
      setClock(new Date(start.getTime() + 2000));
      expect((await post("/me/breakthrough")).json().result.success).toBe(true);
      state = (await app.inject({ method: "GET", url: "/api/v1/me/state", headers })).json();
      expect(state.realmSlug).toBe("lianqi_3");
      expect(state.breakthrough.requiredStage).toMatchObject({ slug: "lianqi_3", name: "黑风岭·三", cleared: false });
      blocked = await post("/me/breakthrough");
      expect(blocked.statusCode).toBeGreaterThanOrEqual(400);
      expect(blocked.json().error.code).toBe("STAGE_REQUIRED");
      await clearStage("lianqi_3");
      setClock(new Date(start.getTime() + 3000));
      const passed = await post("/me/breakthrough");
      expect(passed.json().result.success).toBe(true);
      expect(passed.json().state.realmSlug).toBe("zhuji_1");
      expect(passed.json().state.breakthrough.requiredStage).toMatchObject({ slug: "zhuji_1", cleared: false });
      await app.close();
    });
  });
});
