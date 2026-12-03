/**
 * 飞剑传书。
 * 指定玩家在发送时就写进行列；全服信只存一份模板，玩家拉邮箱或心跳时再展开。
 * 领取先占住「已领」，再发附件。行囊放不下装备或不可堆叠物品时，整封留下。
 * 一键删除只清已领、已读无附件、已过期，不会清掉还没领的奖励。
 */
import { and, desc, eq, inArray, isNull, lte, sql } from "drizzle-orm";
import { mailCampaigns, mailDeliveries, mailTargets, playerItems, players, playerStates, type MailAttachment } from "../../db/schema.js";
import { withTransaction, type Tx } from "../../db/tx.js";
import { AppError } from "../../shared/errors.js";
import { loadCurrentWorld } from "../content/snapshot.js";
import { readGameRules } from "../content/rules.js";
import type { Db } from "../operations/record.js";
import { GRANT_REASONS } from "../player/grant-admin.js";
import { addStack, bagUsedSlots, grantItem } from "../loop/bag.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const REQUEST_ID = /^[A-Za-z0-9_-]{8,64}$/;

export const MAIL_CATEGORIES = ["system", "reward", "compensation", "activity"] as const;
export const MAIL_AUDIENCES = ["players", "existing", "everyone"] as const;
export type MailCategory = (typeof MAIL_CATEGORIES)[number];
export type MailAudience = (typeof MAIL_AUDIENCES)[number];

const CATEGORY_NAME: Record<MailCategory, string> = { system: "系统", reward: "奖励", compensation: "补偿", activity: "活动" };
const DEFAULT_EXPIRE_DAYS: Record<MailCategory, number> = { system: 30, reward: 30, compensation: 90, activity: 30 };
const AUDIENCE_NAME: Record<MailAudience, string> = { players: "指定玩家", existing: "全服（不含之后注册的新玩家）", everyone: "全服（含新玩家）" };
const SENDER = "飞剑传书";
const LIMITS = { players: 100, attachments: 8, gear: 20, stack: 9999, stones: 1_000_000, title: 40, body: 800, note: 200, expireDays: 180, list: 100 };

type World = NonNullable<Awaited<ReturnType<typeof loadCurrentWorld>>>;

type Draft = {
  category: MailCategory;
  title: string;
  body: string;
  attachments: MailAttachment[];
  audience: MailAudience;
  playerIds: string[];
  registeredBefore: Date | null;
  expireAt: Date;
  reason: string;
  note: string;
  requestId: string;
};

type StoredLetter = {
  id: string;
  category: string;
  title: string;
  body: string;
  attachments: MailAttachment[];
  expireAt: Date;
  readAt: Date | null;
  claimedAt: Date | null;
  deliveredAt: Date;
};

export type MailBadge = { unread: number; unclaimed: number };

type GrantedLine = { name: string; quantity: number };

function isCategory(value: string): value is MailCategory {
  return (MAIL_CATEGORIES as readonly string[]).includes(value);
}

function isAudience(value: string): value is MailAudience {
  return (MAIL_AUDIENCES as readonly string[]).includes(value);
}

function cleanText(value: unknown): string {
  let out = "";
  for (const char of String(value ?? "")) {
    const code = char.charCodeAt(0);
    if (code < 32 && code !== 9 && code !== 10 && code !== 13) {
      continue;
    }
    out += char;
  }
  return out.trim();
}

function storedAttachments(value: unknown): MailAttachment[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const merged = new Map<string, MailAttachment>();
  for (const raw of value) {
    if (!raw || typeof raw !== "object") {
      continue;
    }
    const row = raw as { kind?: unknown; quantity?: unknown; itemSlug?: unknown };
    const quantity = Number(row.quantity);
    if (!Number.isInteger(quantity) || quantity < 1) {
      continue;
    }
    if (row.kind === "spirit_stone") {
      const prev = merged.get("spirit_stone");
      const next = (prev && prev.kind === "spirit_stone" ? prev.quantity : 0) + quantity;
      merged.set("spirit_stone", { kind: "spirit_stone", quantity: next });
      continue;
    }
    if (row.kind === "item" && typeof row.itemSlug === "string" && row.itemSlug) {
      const key = `item:${row.itemSlug}`;
      const prev = merged.get(key);
      const next = (prev && prev.kind === "item" ? prev.quantity : 0) + quantity;
      merged.set(key, { kind: "item", itemSlug: row.itemSlug, quantity: next });
    }
  }
  return [...merged.values()];
}

async function worldOrThrow(db: Db | Tx): Promise<World> {
  const world = await loadCurrentWorld(db);
  if (!world) {
    throw new AppError("CONTENT_NOT_PUBLISHED");
  }
  return world;
}

function parseDraft(input: Record<string, unknown>, now: Date, world: World, requireRequest: boolean): Draft {
  const category = String(input.category ?? "").trim();
  if (!isCategory(category)) {
    throw new AppError("INVALID_INPUT", "请选择传书类型");
  }
  const title = cleanText(input.title);
  const body = cleanText(input.body);
  if (!title || title.length > LIMITS.title) {
    throw new AppError("INVALID_INPUT", `标题要在 1–${LIMITS.title} 个字`);
  }
  if (!body || body.length > LIMITS.body) {
    throw new AppError("INVALID_INPUT", `正文要在 1–${LIMITS.body} 个字`);
  }
  const audience = String(input.audience ?? "").trim();
  if (!isAudience(audience)) {
    throw new AppError("INVALID_INPUT", "请选择发给谁");
  }
  const playerIds = audience === "players" ? [...new Set((Array.isArray(input.playerIds) ? input.playerIds : []).map((value) => String(value)))] : [];
  if (audience === "players") {
    if (playerIds.length === 0) {
      throw new AppError("INVALID_INPUT", "请选择玩家");
    }
    if (playerIds.length > LIMITS.players) {
      throw new AppError("INVALID_INPUT", `一次最多发给 ${LIMITS.players} 名玩家`);
    }
    if (playerIds.some((id) => !UUID.test(id))) {
      throw new AppError("INVALID_INPUT", "玩家编号不正确");
    }
  }
  const attachments = storedAttachments(input.attachments);
  if (attachments.length > LIMITS.attachments) {
    throw new AppError("INVALID_INPUT", `一封传书最多 ${LIMITS.attachments} 行附件`);
  }
  if (category !== "system" && attachments.length === 0) {
    throw new AppError("INVALID_INPUT", "奖励、补偿和活动传书至少要有一件附件");
  }
  for (const row of attachments) {
    if (row.kind === "spirit_stone") {
      if (row.quantity > LIMITS.stones) {
        throw new AppError("INVALID_INPUT", `灵石单封最多 ${LIMITS.stones}`);
      }
      continue;
    }
    const item = world.items.find((entry) => entry.slug === row.itemSlug);
    if (!item) {
      throw new AppError("INVALID_INPUT", `没有这个物品：${row.itemSlug}`);
    }
    const gear = item.kind === "equipment" && Boolean(item.slot);
    const cap = gear || !item.stackable ? LIMITS.gear : LIMITS.stack;
    if (row.quantity > cap) {
      throw new AppError("INVALID_INPUT", `「${item.displayName}」单封最多 ${cap}`);
    }
  }
  const reason = String(input.reason ?? "").trim();
  if (!(GRANT_REASONS as readonly string[]).includes(reason)) {
    throw new AppError("INVALID_INPUT", "请选择发放原因");
  }
  const note = cleanText(input.note);
  if (!note || note.length > LIMITS.note) {
    throw new AppError("INVALID_INPUT", `备注要在 1–${LIMITS.note} 个字（玩家看不到，写进发放记录）`);
  }
  const requestId = String(input.requestId ?? "").trim();
  if (requireRequest && !REQUEST_ID.test(requestId)) {
    throw new AppError("INVALID_INPUT", "缺少传书单号，请重新打开页面");
  }
  const expireDays = input.expireDays == null || input.expireDays === "" ? DEFAULT_EXPIRE_DAYS[category] : Number(input.expireDays);
  if (!Number.isInteger(expireDays) || expireDays < 1 || expireDays > LIMITS.expireDays) {
    throw new AppError("INVALID_INPUT", `有效期要在 1–${LIMITS.expireDays} 天`);
  }
  let registeredBefore: Date | null = null;
  if (audience === "existing") {
    if (input.registeredBefore) {
      const parsed = new Date(String(input.registeredBefore));
      if (Number.isNaN(parsed.getTime()) || parsed.getTime() > now.getTime() + 60_000) {
        throw new AppError("INVALID_INPUT", "注册截止时间不正确");
      }
      registeredBefore = parsed;
    } else {
      registeredBefore = now;
    }
  }
  return {
    category,
    title,
    body,
    attachments,
    audience,
    playerIds,
    registeredBefore,
    expireAt: new Date(now.getTime() + expireDays * 86_400_000),
    reason,
    note,
    requestId,
  };
}

function attachmentNames(world: World | null, attachments: MailAttachment[]): string {
  return attachments
    .map((row) => {
      if (row.kind === "spirit_stone") {
        return `灵石×${row.quantity}`;
      }
      const name = world?.items.find((item) => item.slug === row.itemSlug)?.displayName ?? row.itemSlug;
      return `${name}×${row.quantity}`;
    })
    .join("、");
}

function slotCost(world: World, attachments: MailAttachment[]): number {
  let slots = 0;
  for (const row of attachments) {
    if (row.kind !== "item") {
      continue;
    }
    const item = world.items.find((entry) => entry.slug === row.itemSlug);
    if (!item) {
      continue;
    }
    if ((item.kind === "equipment" && item.slot) || !item.stackable) {
      slots += row.quantity;
    }
  }
  return slots;
}

function missingItem(world: World, attachments: MailAttachment[]): string | null {
  for (const row of attachments) {
    if (row.kind === "item" && !world.items.some((item) => item.slug === row.itemSlug)) {
      return row.itemSlug;
    }
  }
  return null;
}

async function countPlayers(db: Db, draft: Pick<Draft, "audience" | "playerIds" | "registeredBefore">): Promise<number> {
  if (draft.audience === "players") {
    return draft.playerIds.length;
  }
  const where = draft.audience === "existing" && draft.registeredBefore ? lte(players.createdAt, draft.registeredBefore) : undefined;
  const [row] = await db.select({ n: sql<number>`count(*)::int` }).from(players).where(where);
  return row?.n ?? 0;
}

function sameDraft(existing: typeof mailCampaigns.$inferSelect, draft: Draft, targetIds: string[]): boolean {
  const samePlayers = draft.audience !== "players" || [...targetIds].sort().join() === [...draft.playerIds].sort().join();
  return (
    existing.category === draft.category &&
    existing.title === draft.title &&
    existing.body === draft.body &&
    existing.audience === draft.audience &&
    existing.reason === draft.reason &&
    (existing.note ?? "") === draft.note &&
    JSON.stringify(storedAttachments(existing.attachments)) === JSON.stringify(draft.attachments) &&
    samePlayers
  );
}

export async function mailItemCatalog(db: Db) {
  const world = await loadCurrentWorld(db);
  if (!world) {
    return [];
  }
  return world.items
    .map((item) => ({
      slug: item.slug,
      displayName: item.displayName,
      kind: item.kind ?? "material",
      quality: item.quality,
      stackable: Boolean(item.stackable),
      slot: item.slot ?? null,
    }))
    .sort((left, right) => (left.displayName ?? "").localeCompare(right.displayName ?? "", "zh"));
}

export async function previewMail(db: Db, input: Record<string, unknown>, now: Date) {
  const world = await worldOrThrow(db);
  const draft = parseDraft(input, now, world, false);
  if (draft.audience === "players") {
    const known = await db.select({ id: players.id }).from(players).where(inArray(players.id, draft.playerIds));
    if (known.length !== draft.playerIds.length) {
      throw new AppError("INVALID_INPUT", "有玩家不存在");
    }
  }
  return {
    playerCount: await countPlayers(db, draft),
    includesNewPlayers: draft.audience === "everyone",
    audienceName: AUDIENCE_NAME[draft.audience],
    expireAt: draft.expireAt.toISOString(),
    summary: attachmentNames(world, draft.attachments) || "无附件",
  };
}

export async function sendMail(db: Db, input: Record<string, unknown>, actorName: string, now: Date) {
  const world = await worldOrThrow(db);
  const draft = parseDraft(input, now, world, true);
  const [existing] = await db.select().from(mailCampaigns).where(eq(mailCampaigns.requestId, draft.requestId));
  if (existing) {
    const targets = await db.select({ playerId: mailTargets.playerId }).from(mailTargets).where(eq(mailTargets.campaignId, existing.id));
    if (!sameDraft(existing, draft, targets.map((row) => row.playerId))) {
      throw new AppError("GRANT_REQUEST_CONFLICT");
    }
    return { replay: true, campaign: await campaignView(db, existing.id, world) };
  }
  if (draft.audience === "players") {
    const known = await db.select({ id: players.id }).from(players).where(inArray(players.id, draft.playerIds));
    if (known.length !== draft.playerIds.length) {
      throw new AppError("INVALID_INPUT", "有玩家不存在");
    }
  }
  const created = await db.transaction(async (tx) => {
    const [campaign] = await tx
      .insert(mailCampaigns)
      .values({
        category: draft.category,
        title: draft.title,
        body: draft.body,
        attachments: draft.attachments,
        audience: draft.audience,
        registeredBefore: draft.registeredBefore,
        expireAt: draft.expireAt,
        status: "sent",
        sentAt: now,
        reason: draft.reason,
        note: draft.note,
        operator: actorName,
        requestId: draft.requestId,
      })
      .returning();
    if (!campaign) {
      throw new AppError("INTERNAL");
    }
    if (draft.playerIds.length > 0) {
      await tx.insert(mailTargets).values(draft.playerIds.map((playerId) => ({ campaignId: campaign.id, playerId })));
      await tx.insert(mailDeliveries).values(draft.playerIds.map((playerId) => ({ campaignId: campaign.id, playerId, deliveredAt: now })));
    }
    return campaign;
  });
  return { replay: false, campaign: await campaignView(db, created.id, world) };
}

async function campaignView(db: Db, id: string, world: World | null) {
  const [campaign] = await db.select().from(mailCampaigns).where(eq(mailCampaigns.id, id));
  if (!campaign) {
    throw new AppError("NOT_FOUND");
  }
  const rows = await listCampaignRows(db, world);
  return rows.find((row) => row.id === id) ?? null;
}

export async function listCampaigns(db: Db) {
  const world = await loadCurrentWorld(db);
  return { rows: await listCampaignRows(db, world), reasons: GRANT_REASONS, categories: MAIL_CATEGORIES, audiences: MAIL_AUDIENCES };
}

async function listCampaignRows(db: Db, world: World | null) {
  const campaigns = await db.select().from(mailCampaigns).orderBy(desc(mailCampaigns.sentAt));
  if (campaigns.length === 0) {
    return [];
  }
  const ids = campaigns.map((row) => row.id);
  const deliveryStats = await db
    .select({
      campaignId: mailDeliveries.campaignId,
      delivered: sql<number>`count(*)::int`,
      claimed: sql<number>`count(*) filter (where ${mailDeliveries.claimedAt} is not null)::int`,
      waiting: sql<number>`count(*) filter (where ${mailDeliveries.claimedAt} is null and ${mailDeliveries.deletedAt} is null)::int`,
    })
    .from(mailDeliveries)
    .where(inArray(mailDeliveries.campaignId, ids))
    .groupBy(mailDeliveries.campaignId);
  const targetStats = await db
    .select({ campaignId: mailTargets.campaignId, players: sql<number>`count(*)::int` })
    .from(mailTargets)
    .where(inArray(mailTargets.campaignId, ids))
    .groupBy(mailTargets.campaignId);
  return campaigns.map((row) => {
    const stats = deliveryStats.find((entry) => entry.campaignId === row.id);
    const targets = targetStats.find((entry) => entry.campaignId === row.id);
    const audience = isAudience(row.audience) ? row.audience : "players";
    const category = isCategory(row.category) ? row.category : "system";
    return {
      id: row.id,
      category,
      categoryName: CATEGORY_NAME[category],
      title: row.title,
      body: row.body,
      audience,
      audienceName: AUDIENCE_NAME[audience],
      playerCount: targets?.players ?? 0,
      includesNewPlayers: audience === "everyone",
      registeredBefore: row.registeredBefore?.toISOString() ?? null,
      expireAt: row.expireAt.toISOString(),
      status: row.status,
      sentAt: row.sentAt?.toISOString() ?? row.createdAt.toISOString(),
      reason: row.reason,
      note: row.note,
      operator: row.operator,
      summary: attachmentNames(world, storedAttachments(row.attachments)) || "无附件",
      delivered: stats?.delivered ?? 0,
      claimed: stats?.claimed ?? 0,
      waiting: stats?.waiting ?? 0,
    };
  });
}

export async function stopMail(db: Db, id: string) {
  if (!UUID.test(id)) {
    throw new AppError("NOT_FOUND");
  }
  const [row] = await db.update(mailCampaigns).set({ status: "stopped" }).where(eq(mailCampaigns.id, id)).returning({ id: mailCampaigns.id });
  if (!row) {
    throw new AppError("NOT_FOUND");
  }
  return { id, status: "stopped" as const };
}

export async function revokeUnclaimed(db: Db, id: string, now: Date) {
  if (!UUID.test(id)) {
    throw new AppError("NOT_FOUND");
  }
  return db.transaction(async (tx) => {
    const [row] = await tx.update(mailCampaigns).set({ status: "stopped" }).where(eq(mailCampaigns.id, id)).returning({ id: mailCampaigns.id });
    if (!row) {
      throw new AppError("NOT_FOUND");
    }
    const revoked = await tx
      .update(mailDeliveries)
      .set({ deletedAt: now })
      .where(and(eq(mailDeliveries.campaignId, id), isNull(mailDeliveries.claimedAt), isNull(mailDeliveries.deletedAt)))
      .returning({ id: mailDeliveries.id });
    return { id, revoked: revoked.length, status: "stopped" as const };
  });
}

/** 把这名玩家还没拿到的全服信写进他的邮箱。已停止、已过期、已撤回的不会再投。 */
export async function materializeMail(tx: Tx, playerId: string, now: Date): Promise<void> {
  const [player] = await tx.select({ createdAt: players.createdAt }).from(players).where(eq(players.id, playerId));
  if (!player) {
    return;
  }
  const campaigns = await tx.select().from(mailCampaigns).where(eq(mailCampaigns.status, "sent"));
  const pending = campaigns.filter((row) => row.expireAt.getTime() > now.getTime());
  if (pending.length === 0) {
    return;
  }
  const existing = await tx.select({ campaignId: mailDeliveries.campaignId }).from(mailDeliveries).where(eq(mailDeliveries.playerId, playerId));
  const have = new Set(existing.map((row) => row.campaignId));
  const targeted = new Set(
    (await tx.select({ campaignId: mailTargets.campaignId }).from(mailTargets).where(eq(mailTargets.playerId, playerId))).map((row) => row.campaignId),
  );
  const rows = pending.flatMap((campaign) => {
    if (have.has(campaign.id)) {
      return [];
    }
    if (campaign.audience === "players" && !targeted.has(campaign.id)) {
      return [];
    }
    if (campaign.audience === "existing" && campaign.registeredBefore && player.createdAt.getTime() > campaign.registeredBefore.getTime()) {
      return [];
    }
    if (campaign.audience !== "players" && campaign.audience !== "existing" && campaign.audience !== "everyone") {
      return [];
    }
    return [{ campaignId: campaign.id, playerId, deliveredAt: now }];
  });
  if (rows.length > 0) {
    await tx.insert(mailDeliveries).values(rows).onConflictDoNothing();
  }
}

function letterOf(world: World | null, row: StoredLetter, now: Date) {
  const attachments = storedAttachments(row.attachments).map((item) => {
    if (item.kind === "spirit_stone") {
      return { kind: "spirit_stone" as const, name: "灵石", quantity: item.quantity };
    }
    const found = world?.items.find((entry) => entry.slug === item.itemSlug);
    return { kind: "item" as const, itemSlug: item.itemSlug, name: found?.displayName ?? item.itemSlug, quantity: item.quantity, quality: found?.quality ?? "" };
  });
  const category = isCategory(row.category) ? row.category : "system";
  const expired = row.expireAt.getTime() <= now.getTime();
  return {
    id: row.id,
    category,
    categoryName: CATEGORY_NAME[category],
    title: row.title,
    body: row.body,
    sender: SENDER,
    createdAt: row.deliveredAt.toISOString(),
    expireAt: row.expireAt.toISOString(),
    read: row.readAt != null,
    claimed: row.claimedAt != null,
    expired,
    hasAttachments: attachments.length > 0,
    attachments,
  };
}

type LetterDto = ReturnType<typeof letterOf>;

function badgeOf(letters: LetterDto[]): MailBadge {
  return {
    unread: letters.filter((row) => !row.read && !row.expired).length,
    unclaimed: letters.filter((row) => row.hasAttachments && !row.claimed && !row.expired).length,
  };
}

function rank(letter: LetterDto): number {
  if (!letter.expired && letter.hasAttachments && !letter.claimed) {
    return 0;
  }
  if (!letter.expired && !letter.read) {
    return 1;
  }
  if (!letter.expired) {
    return 2;
  }
  return 3;
}

async function loadLetters(tx: Tx, playerId: string, now: Date): Promise<{ letters: LetterDto[]; mail: MailBadge }> {
  await materializeMail(tx, playerId, now);
  const world = await loadCurrentWorld(tx);
  const rows = await tx
    .select({
      id: mailDeliveries.id,
      category: mailCampaigns.category,
      title: mailCampaigns.title,
      body: mailCampaigns.body,
      attachments: mailCampaigns.attachments,
      expireAt: mailCampaigns.expireAt,
      readAt: mailDeliveries.readAt,
      claimedAt: mailDeliveries.claimedAt,
      deliveredAt: mailDeliveries.deliveredAt,
    })
    .from(mailDeliveries)
    .innerJoin(mailCampaigns, eq(mailCampaigns.id, mailDeliveries.campaignId))
    .where(and(eq(mailDeliveries.playerId, playerId), isNull(mailDeliveries.deletedAt)))
    .orderBy(desc(mailDeliveries.deliveredAt));
  const letters = rows
    .map((row) => letterOf(world, { ...row, attachments: storedAttachments(row.attachments) }, now))
    .sort((left, right) => rank(left) - rank(right) || right.createdAt.localeCompare(left.createdAt));
  return { letters, mail: badgeOf(letters) };
}

export async function mailBadge(tx: Tx, playerId: string, now: Date): Promise<MailBadge> {
  const box = await loadLetters(tx, playerId, now);
  return box.mail;
}

export async function listMail(db: Db, playerId: string, now: Date) {
  return withTransaction(db, async (tx) => {
    const box = await loadLetters(tx, playerId, now);
    return { letters: box.letters.slice(0, LIMITS.list), mail: box.mail };
  });
}

export async function readMail(db: Db, playerId: string, id: string, now: Date) {
  if (!UUID.test(id)) {
    throw new AppError("NOT_FOUND", "这封传书不在了");
  }
  return withTransaction(db, async (tx) => {
    await materializeMail(tx, playerId, now);
    const [row] = await tx
      .select()
      .from(mailDeliveries)
      .where(and(eq(mailDeliveries.id, id), eq(mailDeliveries.playerId, playerId), isNull(mailDeliveries.deletedAt)))
      .for("update");
    if (!row) {
      throw new AppError("NOT_FOUND", "这封传书不在了");
    }
    if (!row.readAt) {
      await tx.update(mailDeliveries).set({ readAt: now }).where(eq(mailDeliveries.id, row.id));
      row.readAt = now;
    }
    const box = await loadLetters(tx, playerId, now);
    const letter = box.letters.find((entry) => entry.id === id);
    if (!letter) {
      throw new AppError("NOT_FOUND", "这封传书不在了");
    }
    return { letter, mail: box.mail };
  });
}

type SlotState = { used: number; capacity: number };

async function claimDelivery(
  tx: Tx,
  world: World,
  playerId: string,
  deliveryId: string,
  now: Date,
  slots: SlotState,
  skipEmpty = false,
): Promise<{ status: "claimed" | "already" | "bag_full" | "expired" | "broken" | "missing" | "empty"; granted: GrantedLine[]; free?: number; need?: number }> {
  const [delivery] = await tx
    .select()
    .from(mailDeliveries)
    .where(and(eq(mailDeliveries.id, deliveryId), eq(mailDeliveries.playerId, playerId)))
    .for("update");
  if (!delivery || delivery.deletedAt) {
    return { status: "missing", granted: [] };
  }
  const [campaign] = await tx.select().from(mailCampaigns).where(eq(mailCampaigns.id, delivery.campaignId));
  if (!campaign) {
    return { status: "missing", granted: [] };
  }
  if (delivery.claimedAt) {
    return { status: "already", granted: [] };
  }
  if (campaign.expireAt.getTime() <= now.getTime()) {
    return { status: "expired", granted: [] };
  }
  const attachments = storedAttachments(campaign.attachments);
  if (attachments.length === 0) {
    if (skipEmpty) {
      return { status: "empty", granted: [] };
    }
    await tx.update(mailDeliveries).set({ claimedAt: now, readAt: delivery.readAt ?? now }).where(eq(mailDeliveries.id, delivery.id));
    return { status: "claimed", granted: [] };
  }
  const missing = missingItem(world, attachments);
  if (missing) {
    return { status: "broken", granted: [] };
  }
  const need = slotCost(world, attachments);
  const free = Math.max(0, slots.capacity - slots.used);
  if (need > 0 && slots.used + need > slots.capacity) {
    return { status: "bag_full", granted: [], free, need };
  }
  await tx.update(mailDeliveries).set({ claimedAt: now, readAt: delivery.readAt ?? now }).where(eq(mailDeliveries.id, delivery.id));
  const granted: GrantedLine[] = [];
  let stones = 0;
  for (const row of attachments) {
    if (row.kind === "spirit_stone") {
      stones += row.quantity;
      granted.push({ name: "灵石", quantity: row.quantity });
      continue;
    }
    const item = world.items.find((entry) => entry.slug === row.itemSlug)!;
    if (item.kind === "equipment" && item.slot) {
      const result = await grantItem(tx, world, playerId, row.itemSlug, row.quantity, `mail:${campaign.id}`, now, {
        capacity: slots.capacity,
        grant: { source: "mail", sourceRef: campaign.id },
      });
      if (result.dropped > 0) {
        throw new AppError("BAG_FULL");
      }
    } else if (!item.stackable) {
      await tx.insert(playerItems).values(
        Array.from({ length: row.quantity }, () => ({
          playerId,
          itemSlug: row.itemSlug,
          isStack: false,
          quantity: 1,
          source: "mail",
          acquiredAt: now,
        })),
      );
    } else {
      await addStack(tx, playerId, row.itemSlug, row.quantity, "mail", now);
    }
    granted.push({ name: item.displayName ?? row.itemSlug, quantity: row.quantity });
  }
  if (stones > 0) {
    await tx.update(playerStates).set({ spiritStones: sql`${playerStates.spiritStones} + ${stones}` }).where(eq(playerStates.playerId, playerId));
  }
  slots.used += need;
  return { status: "claimed", granted };
}

async function slotState(tx: Tx, world: World, playerId: string): Promise<SlotState> {
  const [state] = await tx.select({ bagBonus: playerStates.bagBonus }).from(playerStates).where(eq(playerStates.playerId, playerId)).for("update");
  if (!state) {
    throw new AppError("NOT_FOUND");
  }
  return { used: await bagUsedSlots(tx, playerId), capacity: readGameRules(world).bagCapacity + state.bagBonus };
}

function summaryOf(lines: GrantedLine[]): string {
  const merged = new Map<string, number>();
  for (const line of lines) {
    merged.set(line.name, (merged.get(line.name) ?? 0) + line.quantity);
  }
  return [...merged.entries()].map(([name, quantity]) => `${name}×${quantity}`).join("、");
}

async function boxAfter(tx: Tx, playerId: string, now: Date) {
  const box = await loadLetters(tx, playerId, now);
  return { letters: box.letters.slice(0, LIMITS.list), mail: box.mail };
}

export async function claimMail(db: Db, playerId: string, id: string, now: Date) {
  if (!UUID.test(id)) {
    throw new AppError("NOT_FOUND", "这封传书不在了");
  }
  return withTransaction(db, async (tx) => {
    const world = await worldOrThrow(tx);
    await materializeMail(tx, playerId, now);
    const slots = await slotState(tx, world, playerId);
    const result = await claimDelivery(tx, world, playerId, id, now, slots);
    if (result.status === "missing") {
      throw new AppError("NOT_FOUND", "这封传书不在了");
    }
    if (result.status === "expired") {
      throw new AppError("MAIL_EXPIRED");
    }
    if (result.status === "broken") {
      throw new AppError("INVALID_INPUT", "附件里有已经下架的物品，这封信先留着");
    }
    if (result.status === "bag_full") {
      throw new AppError("BAG_FULL", "行囊放不下这封传书里的物品，整理出空位后再领", { free: result.free, need: result.need });
    }
    const box = await boxAfter(tx, playerId, now);
    const summary = summaryOf(result.granted);
    return {
      result: result.status,
      summary: result.status === "already" ? "这封传书已经领过了" : summary ? `领到 ${summary}` : "已读",
      granted: result.granted,
      ...box,
    };
  });
}

export async function claimAllMail(db: Db, playerId: string, now: Date) {
  return withTransaction(db, async (tx) => {
    const world = await worldOrThrow(tx);
    await materializeMail(tx, playerId, now);
    const slots = await slotState(tx, world, playerId);
    const waiting = await tx
      .select({ id: mailDeliveries.id })
      .from(mailDeliveries)
      .where(and(eq(mailDeliveries.playerId, playerId), isNull(mailDeliveries.deletedAt), isNull(mailDeliveries.claimedAt)))
      .orderBy(mailDeliveries.deliveredAt);
    const granted: GrantedLine[] = [];
    let claimed = 0;
    let skippedFull = 0;
    let skippedBroken = 0;
    for (const row of waiting) {
      const result = await claimDelivery(tx, world, playerId, row.id, now, slots, true);
      if (result.status === "claimed" && result.granted.length > 0) {
        claimed += 1;
        granted.push(...result.granted);
      } else if (result.status === "bag_full") {
        skippedFull += 1;
      } else if (result.status === "broken") {
        skippedBroken += 1;
      }
    }
    const box = await boxAfter(tx, playerId, now);
    const parts = [];
    const summary = summaryOf(granted);
    if (claimed > 0) {
      parts.push(summary ? `领到 ${summary}` : `读过 ${claimed} 封`);
    }
    if (skippedFull > 0) {
      parts.push(`${skippedFull} 封因行囊已满还留着`);
    }
    if (skippedBroken > 0) {
      parts.push(`${skippedBroken} 封附件已下架，先留着`);
    }
    return { claimed, skippedFull, skippedBroken, summary: parts.join("；") || "没有可领取的附件", granted, ...box };
  });
}

function canDelete(letter: LetterDto): boolean {
  if (letter.expired || letter.claimed) {
    return true;
  }
  return !letter.hasAttachments && letter.read;
}

export async function deleteMail(db: Db, playerId: string, id: string, now: Date) {
  if (!UUID.test(id)) {
    throw new AppError("NOT_FOUND", "这封传书不在了");
  }
  return withTransaction(db, async (tx) => {
    await materializeMail(tx, playerId, now);
    const box = await loadLetters(tx, playerId, now);
    const letter = box.letters.find((row) => row.id === id);
    if (!letter) {
      throw new AppError("NOT_FOUND", "这封传书不在了");
    }
    if (!canDelete(letter)) {
      throw new AppError("INVALID_INPUT", "还有附件没领，不能删除");
    }
    await tx.update(mailDeliveries).set({ deletedAt: now }).where(and(eq(mailDeliveries.id, id), eq(mailDeliveries.playerId, playerId)));
    const next = await boxAfter(tx, playerId, now);
    return { deleted: 1, ...next };
  });
}

export async function deleteSettledMail(db: Db, playerId: string, now: Date) {
  return withTransaction(db, async (tx) => {
    await materializeMail(tx, playerId, now);
    const box = await loadLetters(tx, playerId, now);
    const ids = box.letters.filter((row) => canDelete(row)).map((row) => row.id);
    if (ids.length > 0) {
      await tx.update(mailDeliveries).set({ deletedAt: now }).where(and(eq(mailDeliveries.playerId, playerId), inArray(mailDeliveries.id, ids)));
    }
    const next = await boxAfter(tx, playerId, now);
    const kept = next.letters.filter((row) => row.hasAttachments && !row.claimed && !row.expired).length;
    return {
      deleted: ids.length,
      summary: ids.length === 0 ? "没有可以删除的传书" : kept > 0 ? `删了 ${ids.length} 封，还有 ${kept} 封没领的留着` : `删了 ${ids.length} 封`,
      ...next,
    };
  });
}
