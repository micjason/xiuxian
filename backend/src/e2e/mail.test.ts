/* eslint-disable @typescript-eslint/no-explicit-any */
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { buildApp } from "../app.js";
import { contentItems, playerItems, players } from "../db/schema.js";
import { createAdmin } from "../modules/auth/service.js";
import { insertEquipment, insertStartingRealm, withDb } from "../test/db.js";

const start = new Date("2026-10-21T03:00:00.000Z");

describe("飞剑传书", () => {
  it("sends compensation, claims once, keeps a full bag, and never bulk-deletes unclaimed rewards", async () => {
    await withDb(async (db) => {
      await insertStartingRealm(db);
      const sword = await insertEquipment(db, { displayName: "青锋剑", slot: "weapon", attack: 8 });
      await db.insert(contentItems).values({ slug: "herb_mail", displayName: "灵草", description: "", kind: "material", quality: "green", stackable: true });
      let clock = start;
      const app = await buildApp(db, () => clock);
      await createAdmin(db, { username: "mail_owner", password: "correct-horse-battery" });
      const login = await app.inject({ method: "POST", url: "/api/v1/admin/auth/login", payload: { username: "mail_owner", password: "correct-horse-battery" } });
      const admin = { authorization: `Bearer ${login.json().token as string}` };
      const register = async (username: string, createdAt: Date) => {
        const res = await app.inject({ method: "POST", url: "/api/v1/auth/register", payload: { username, password: "correct-horse" } });
        const [player] = await db.select().from(players).where(eq(players.usernameLower, username.toLowerCase()));
        await db.update(players).set({ createdAt }).where(eq(players.id, player!.id));
        return { id: player!.id, headers: { authorization: `Bearer ${res.json().token as string}` } };
      };
      const old = await register("mail_old", new Date(start.getTime() - 86_400_000));
      const call = async (method: "GET" | "POST", url: string, payload?: Record<string, unknown>, headers = admin) => {
        const res = await app.inject({ method, url: `/api/v1${url}`, headers, ...(payload === undefined ? {} : { payload }) });
        const code = res.statusCode;
        const parsed = res.json() as Record<string, any>;
        return { status: code, body: parsed };
      };

      const preview = await call("POST", "/admin/mails/preview", {
        category: "compensation",
        title: "停机补偿",
        body: "昨晚维护，奉上薄礼。",
        audience: "players",
        playerIds: [old.id],
        reason: "补偿 · 服务器故障",
        note: "工单 11",
        expireDays: 90,
        attachments: [
          { kind: "spirit_stone", quantity: 120 },
          { kind: "item", itemSlug: "herb_mail", quantity: 3 },
          { kind: "item", itemSlug: sword.id, quantity: 1 },
        ],
      });
      expect(preview.status).toBe(200);
      expect(preview.body).toMatchObject({ playerCount: 1, includesNewPlayers: false, summary: "灵石×120、灵草×3、青锋剑×1" });

      const sent = await call("POST", "/admin/mails", {
        category: "compensation",
        title: "停机补偿",
        body: "昨晚维护，奉上薄礼。",
        audience: "players",
        playerIds: [old.id],
        reason: "补偿 · 服务器故障",
        note: "工单 11",
        expireDays: 90,
        requestId: "mail_test_0001",
        attachments: [
          { kind: "spirit_stone", quantity: 120 },
          { kind: "item", itemSlug: "herb_mail", quantity: 3 },
          { kind: "item", itemSlug: sword.id, quantity: 1 },
        ],
      });
      expect(sent.status).toBe(200);
      expect(sent.body.replay).toBe(false);
      const again = await call("POST", "/admin/mails", sent.body ? {
        category: "compensation",
        title: "停机补偿",
        body: "昨晚维护，奉上薄礼。",
        audience: "players",
        playerIds: [old.id],
        reason: "补偿 · 服务器故障",
        note: "工单 11",
        expireDays: 90,
        requestId: "mail_test_0001",
        attachments: [
          { kind: "spirit_stone", quantity: 120 },
          { kind: "item", itemSlug: "herb_mail", quantity: 3 },
          { kind: "item", itemSlug: sword.id, quantity: 1 },
        ],
      } : {});
      expect(again.status).toBe(200);
      expect(again.body.replay).toBe(true);
      const conflict = await call("POST", "/admin/mails", {
        category: "reward",
        title: "另一封",
        body: "不该用同一个单号。",
        audience: "players",
        playerIds: [old.id],
        reason: "测试",
        note: "冲突",
        requestId: "mail_test_0001",
        attachments: [{ kind: "spirit_stone", quantity: 1 }],
      });
      expect(conflict.status).toBe(409);

      const state = await call("GET", "/me/state", undefined, old.headers);
      expect(state.body.mail).toEqual({ unread: 1, unclaimed: 1 });
      const list = await call("GET", "/me/mail", undefined, old.headers);
      expect(list.status).toBe(200);
      const letter = list.body.letters[0];
      expect(letter).toMatchObject({ title: "停机补偿", categoryName: "补偿", sender: "飞剑传书", read: false, claimed: false, hasAttachments: true });
      expect(letter.attachments.map((row: { name: string; quantity: number }) => `${row.name}×${row.quantity}`)).toEqual(["灵石×120", "灵草×3", "青锋剑×1"]);

      const opened = await call("GET", `/me/mail/${letter.id}`, undefined, old.headers);
      expect(opened.body.letter.read).toBe(true);
      expect(opened.body.mail.unread).toBe(0);

      const claimed = await call("POST", `/me/mail/${letter.id}/claim`, {}, old.headers);
      expect(claimed.status).toBe(200);
      expect(claimed.body.summary).toContain("灵石×120");
      expect(claimed.body.state.spiritStones).toBe(120);
      expect(claimed.body.state.mail.unclaimed).toBe(0);
      const twice = await call("POST", `/me/mail/${letter.id}/claim`, {}, old.headers);
      expect(twice.status).toBe(200);
      expect(twice.body.state.spiritStones).toBe(120);
      const herbs = await db.select().from(playerItems).where(eq(playerItems.playerId, old.id));
      expect(herbs.find((row) => row.itemSlug === "herb_mail")).toMatchObject({ quantity: 3, isStack: true });
      expect(herbs.filter((row) => row.itemSlug === sword.id)).toHaveLength(1);

      const removed = await call("POST", `/me/mail/${letter.id}/delete`, {}, old.headers);
      expect(removed.status).toBe(200);
      expect(removed.body.letters).toEqual([]);

      await db.insert(playerItems).values(Array.from({ length: 20 }, () => ({ playerId: old.id, itemSlug: sword.id, isStack: false, quantity: 1, source: "test" })));
      const full = await call("POST", "/admin/mails", {
        category: "reward",
        title: "装备太多",
        body: "行囊满了就留在传书里。",
        audience: "players",
        playerIds: [old.id],
        reason: "测试",
        note: "满包",
        requestId: "mail_test_0002",
        attachments: [{ kind: "item", itemSlug: sword.id, quantity: 1 }],
      });
      expect(full.status).toBe(200);
      const fullId = (await call("GET", "/me/mail", undefined, old.headers)).body.letters[0].id as string;
      const blocked = await call("POST", `/me/mail/${fullId}/claim`, {}, old.headers);
      expect(blocked.status).toBe(409);
      expect(blocked.body.error.code).toBe("BAG_FULL");
      const stones = await call("POST", "/admin/mails", {
        category: "activity",
        title: "灵石福利",
        body: "这封不占行囊。",
        audience: "players",
        playerIds: [old.id],
        reason: "活动奖励",
        note: "福利",
        requestId: "mail_test_0003",
        attachments: [{ kind: "spirit_stone", quantity: 5 }],
      });
      expect(stones.status).toBe(200);
      const batch = await call("POST", "/me/mail/claim-all", {}, old.headers);
      expect(batch.status).toBe(200);
      expect(batch.body.skippedFull).toBe(1);
      expect(batch.body.claimed).toBe(1);
      expect(batch.body.state.spiritStones).toBe(125);
      const kept = await call("POST", "/me/mail/delete-read", {}, old.headers);
      expect(kept.body.letters.map((row: { title: string }) => row.title)).toEqual(["装备太多"]);
      const refused = await call("POST", `/me/mail/${fullId}/delete`, {}, old.headers);
      expect(refused.status).toBe(400);

      const expiredSend = await call("POST", "/admin/mails", {
        category: "system",
        title: "过期说明",
        body: "纯文字通知。",
        audience: "players",
        playerIds: [old.id],
        reason: "其他",
        note: "通知",
        expireDays: 1,
        requestId: "mail_test_0004",
        attachments: [],
      });
      expect(expiredSend.status).toBe(200);
      clock = new Date(start.getTime() + 2 * 86_400_000);
      const expiredList = await call("GET", "/me/mail", undefined, old.headers);
      const notice = expiredList.body.letters.find((row: { title: string }) => row.title === "过期说明");
      expect(notice.expired).toBe(true);
      const late = await call("POST", `/me/mail/${notice.id}/claim`, {}, old.headers);
      expect(late.status).toBe(409);
      expect(late.body.error.code).toBe("MAIL_EXPIRED");
      const swept = await call("POST", "/me/mail/delete-read", {}, old.headers);
      expect(swept.body.letters.some((row: { title: string }) => row.title === "过期说明")).toBe(false);
      expect(swept.body.letters.some((row: { title: string }) => row.title === "装备太多")).toBe(true);
      await app.close();
    });
  });

  it("keeps global mail as one template: existing players only, new players only when included, stop and revoke cut off the rest", async () => {
    await withDb(async (db) => {
      await insertStartingRealm(db);
      const clock = start;
      const app = await buildApp(db, () => clock);
      await createAdmin(db, { username: "mail_owner2", password: "correct-horse-battery" });
      const login = await app.inject({ method: "POST", url: "/api/v1/admin/auth/login", payload: { username: "mail_owner2", password: "correct-horse-battery" } });
      const admin = { authorization: `Bearer ${login.json().token as string}` };
      const register = async (username: string, createdAt: Date) => {
        const res = await app.inject({ method: "POST", url: "/api/v1/auth/register", payload: { username, password: "correct-horse" } });
        const [player] = await db.select().from(players).where(eq(players.usernameLower, username.toLowerCase()));
        await db.update(players).set({ createdAt }).where(eq(players.id, player!.id));
        return { id: player!.id, headers: { authorization: `Bearer ${res.json().token as string}` } };
      };
      const old = await register("mail_old2", new Date(start.getTime() - 86_400_000));
      const call = async (method: "GET" | "POST", url: string, payload?: Record<string, unknown>, headers = admin) => {
        const res = await app.inject({ method, url: `/api/v1${url}`, headers, ...(payload === undefined ? {} : { payload }) });
        const code = res.statusCode;
        const parsed = res.json() as Record<string, any>;
        return { status: code, body: parsed };
      };

      const existing = await call("POST", "/admin/mails", {
        category: "compensation",
        title: "只补给老人",
        body: "新注册的领不到。",
        audience: "existing",
        reason: "补偿 · 服务器故障",
        note: "停机",
        requestId: "mail_global_0001",
        attachments: [{ kind: "spirit_stone", quantity: 8 }],
      });
      expect(existing.status).toBe(200);
      const campaignId = existing.body.campaign.id as string;
      const newbie = await register("mail_new2", new Date(start.getTime() + 86_400_000));
      const oldBox = await call("GET", "/me/mail", undefined, old.headers);
      const newBox = await call("GET", "/me/mail", undefined, newbie.headers);
      expect(oldBox.body.letters.map((row: { title: string }) => row.title)).toContain("只补给老人");
      expect(newBox.body.letters).toEqual([]);

      const everyone = await call("POST", "/admin/mails", {
        category: "activity",
        title: "全服福利",
        body: "之后进服也能领，直到过期或停止。",
        audience: "everyone",
        reason: "活动奖励",
        note: "节日",
        requestId: "mail_global_0002",
        attachments: [{ kind: "spirit_stone", quantity: 2 }],
      });
      expect(everyone.status).toBe(200);
      const everyoneId = everyone.body.campaign.id as string;
      expect((await call("GET", "/me/mail", undefined, newbie.headers)).body.letters.map((row: { title: string }) => row.title)).toEqual(["全服福利"]);
      await call("POST", `/admin/mails/${everyoneId}/stop`);
      const later = await register("mail_late2", new Date(start.getTime() + 2 * 86_400_000));
      expect((await call("GET", "/me/mail", undefined, later.headers)).body.letters).toEqual([]);
      expect((await call("GET", "/me/mail", undefined, newbie.headers)).body.letters).toHaveLength(1);

      const revoked = await call("POST", `/admin/mails/${campaignId}/revoke`);
      expect(revoked.status).toBe(200);
      expect(revoked.body.revoked).toBe(1);
      expect((await call("GET", "/me/mail", undefined, old.headers)).body.letters.map((row: { title: string }) => row.title)).not.toContain("只补给老人");
      const log = await call("GET", "/admin/mails");
      expect(log.body.rows.find((row: { id: string }) => row.id === everyoneId)).toMatchObject({ status: "stopped", includesNewPlayers: true });
      await app.close();
    });
  });
});
