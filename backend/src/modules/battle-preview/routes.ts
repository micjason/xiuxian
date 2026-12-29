import { randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { access, copyFile, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { FastifyInstance } from "fastify";
import { AppError } from "../../shared/errors.js";
import type { Db } from "../operations/record.js";
import { FRAME_NAME, MAX_CLIP_FRAMES, frameFileName, framesFromPngs, framesFromVideo } from "../animation/extract.js";
import { keyedPng } from "../animation/frames.js";
import { assertUploadSize } from "../animation/store.js";
import { parseDocument, parseKeepIds } from "./document.js";
import { assertClipFiles, clipDirectory, frameFile, pruneClipDirectories, pruneUnusedFrames, readDraft, writeDraft } from "./store.js";
import { asc, eq } from "drizzle-orm";
import { contentGlobals, contentRealms, contentSkills, contentStages, contentTrialPuppets } from "../../db/schema.js";
import { bumpContentVersion } from "../content/snapshot.js";
import { tuningOf } from "../content/tuning.js";
import { clientPlayback, DEFAULT_FRAME_MS, type PreviewClip, type PreviewFrame } from "./strike.js";

type Upload = { filename: string; bytes: Buffer };

export async function registerBattlePreviewRoutes(app: FastifyInstance, deps: { db: Db; now: () => Date }): Promise<void> {
  app.get("/admin/battle-preview/catalog", async () => {
    const [realms, stages, skills, puppets] = await Promise.all([
      dbSafe(() => deps.db.select().from(contentRealms).orderBy(asc(contentRealms.sortOrder))),
      dbSafe(() => deps.db.select().from(contentStages).orderBy(asc(contentStages.sortOrder))),
      dbSafe(() => deps.db.select().from(contentSkills).orderBy(asc(contentSkills.displayName))),
      dbSafe(() => deps.db.select().from(contentTrialPuppets)),
    ]);

    const characters = [
      { key: "player:default", name: "主角（通用默认）", group: "默认主角", hp: 1200, attack: 180, intervalMs: 1400 },
      ...realms.map((r) => ({
        key: `realm:${r.slug}`,
        name: `境界·${r.displayName}`,
        group: "境界主角",
        hp: Math.max(100, Math.round(r.baseHp || 1200)),
        attack: Math.max(10, Math.round(r.baseAttack || 180)),
        intervalMs: Math.max(500, Math.round((r.baseInterval || 1.4) * 1000)),
      })),
    ];

    const opponents: { key: string; name: string; group: string; hp: number; attack: number; intervalMs: number }[] = [];
    for (const s of stages) {
      const stageBosses = Array.isArray(s.bosses) ? s.bosses : [];
      if (stageBosses.length > 0) {
        stageBosses.forEach((b, idx) => {
          opponents.push({
            key: `boss:${s.slug}:${idx}`,
            name: `${b.name || s.bossName || s.displayName}（${s.displayName}）`,
            group: "关卡首领",
            hp: Math.max(100, Math.round(b.hp || s.bossHp || 1800)),
            attack: Math.max(10, Math.round(b.attack || s.bossAttack || 140)),
            intervalMs: Math.max(500, Math.round((b.interval || s.bossInterval || 1.8) * 1000)),
          });
        });
      } else if (s.bossName) {
        opponents.push({
          key: `boss:${s.slug}:0`,
          name: `${s.bossName}（${s.displayName}）`,
          group: "关卡首领",
          hp: Math.max(100, Math.round(s.bossHp || 1800)),
          attack: Math.max(10, Math.round(s.bossAttack || 140)),
          intervalMs: Math.max(500, Math.round((s.bossInterval || 1.8) * 1000)),
        });
      }
      const stageMonsters = Array.isArray(s.monsters) ? s.monsters : [];
      stageMonsters.forEach((m, idx) => {
        opponents.push({
          key: `monster:${s.slug}:${idx}`,
          name: `${m.name}（${s.displayName}）`,
          group: "关卡小怪",
          hp: Math.max(100, Math.round(m.hp || 900)),
          attack: Math.max(10, Math.round(m.attack || 90)),
          intervalMs: Math.max(500, Math.round((m.interval || 1.6) * 1000)),
        });
      });
    }
    for (const p of puppets) {
      opponents.push({
        key: `puppet:${p.slug}`,
        name: `假人·${p.displayName}`,
        group: "试炼假人",
        hp: Math.max(100, Math.round(p.hp || 1500)),
        attack: Math.max(10, Math.round(p.attack || 120)),
        intervalMs: Math.max(500, Math.round((p.interval || 1.6) * 1000)),
      });
    }

    const skillItems = [
      { key: "skill:basic", name: "普通攻击（默认）", group: "基础招式", multiplier: 1, fxType: "slash", castMode: "auto" },
      ...skills.map((sk) => ({
        key: `skill:${sk.slug}`,
        name: sk.displayName,
        group: sk.castMode === "passive" ? "被动技能" : "主动技能",
        multiplier: Math.max(0.5, Math.round(((sk.damageMultBp || 10000) / 10000) * 100) / 100),
        fxType: sk.fxType ?? "slash",
        castMode: sk.castMode ?? "auto",
      })),
    ];

    return { characters, opponents, skills: skillItems };
  });

  app.get("/admin/battle-preview/draft", async () => {
    const row = await readDraft(deps.db);
    return { draft: row?.document ?? null, updatedAt: row?.updatedAt ?? null };
  });

  app.post("/admin/battle-preview/publish", async (request) => {
    const row = await readDraft(deps.db);
    const playback = clientPlayback(row?.document ?? null);
    const [globals] = await deps.db.select().from(contentGlobals).where(eq(contentGlobals.id, 1)).limit(1);
    if (!globals) throw new AppError("INVALID_INPUT", "请先新建境界");
    const tuning = {
      ...tuningOf(globals.tuning),
      actors: {
        playback,
        actorProfiles: row?.document.actorProfiles ?? {},
        skillProfiles: row?.document.skillProfiles ?? {},
        publishedAt: deps.now().toISOString(),
      },
    };
    await deps.db.update(contentGlobals).set({ tuning, updatedAt: deps.now(), updatedBy: request.actor?.actorId ?? null }).where(eq(contentGlobals.id, 1));
    const version = await bumpContentVersion(deps.db);
    return { version, playback };
  });

  app.get("/battle-preview/playback", async () => {
    const row = await readDraft(deps.db);
    return clientPlayback(row?.document ?? null);
  });

  app.get("/battle-preview/frames/:clipId/:name", async (request, reply) => {
    const { clipId, name } = request.params as { clipId: string; name: string };
    const file = frameFile(clipId, name);
    try {
      await access(file);
    } catch {
      throw new AppError("NOT_FOUND", "这张帧不在");
    }
    reply.type("image/png");
    return reply.send(createReadStream(file));
  });

  app.put("/admin/battle-preview/draft", async (request) => {
    const document = parseDocument(request.body);
    await assertClipFiles(document);
    const saved = await writeDraft(deps.db, document, deps.now());
    await pruneClipDirectories(new Set(saved.document.clips.map((clip) => clip.id)));
    await pruneUnusedFrames(saved.document);
    return { draft: saved.document, updatedAt: saved.updatedAt };
  });

  app.post("/admin/battle-preview/prune", async (request) => {
    const saved = await readDraft(deps.db);
    const keep = new Set([...(saved?.document.clips.map((clip) => clip.id) ?? []), ...parseKeepIds(request.body)]);
    await pruneClipDirectories(keep);
    return { ok: true };
  });

  app.post("/admin/battle-preview/clips", async (request) => {
    const pngs: Upload[] = [];
    let video: Upload | null = null;
    let clipId = "";
    let mode = "";
    for await (const part of request.parts()) {
      if (part.type !== "file") {
        if (part.fieldname === "clipId") clipId = String(part.value ?? "").trim();
        if (part.fieldname === "mode") mode = String(part.value ?? "").trim();
        continue;
      }
      const bytes = await part.toBuffer();
      assertUploadSize(bytes.length);
      const filename = part.filename || "frame.png";
      const lower = filename.toLowerCase();
      if (part.mimetype === "image/png" || lower.endsWith(".png")) {
        pngs.push({ filename, bytes });
      } else if (part.mimetype.startsWith("video/") || lower.endsWith(".mp4") || lower.endsWith(".webm") || lower.endsWith(".mov")) {
        if (video) throw new AppError("INVALID_INPUT", "一次上传一段视频");
        video = { filename, bytes };
      } else {
        throw new AppError("INVALID_INPUT", "只接收 png，或一段 mp4 / webm / mov");
      }
    }
    if (video && pngs.length > 0) throw new AppError("INVALID_INPUT", "视频和图片分开上传");
    if (!video && pngs.length === 0) throw new AppError("INVALID_INPUT", "没有收到文件");
    const staged = await stagedNames(video, pngs);
    try {
      if (clipId && mode === "replace") return await replaceClip(clipId, staged);
      if (clipId) return await appendClip(clipId, staged);
      return await createClip(video, pngs, staged);
    } finally {
      await rm(staged.dir, { recursive: true, force: true });
    }
  });

  app.delete("/admin/battle-preview/clips/:id", async (request) => {
    const { id } = request.params as { id: string };
    const saved = await readDraft(deps.db);
    if (saved?.document.clips.some((clip) => clip.id === id)) {
      throw new AppError("INVALID_INPUT", "这份素材还在已保存的草稿里。从列表去掉并保存草稿后才会删掉。");
    }
    await rm(clipDirectory(id), { recursive: true, force: true });
    return { ok: true };
  });

  app.get("/admin/battle-preview/clips/:clipId/frames/:name", async (request, reply) => {
    const { clipId, name } = request.params as { clipId: string; name: string };
    const file = frameFile(clipId, name);
    try {
      await access(file);
    } catch {
      throw new AppError("NOT_FOUND", "这张帧不在");
    }
    reply.type("image/png");
    return reply.send(createReadStream(file));
  });
}

function frameRecord(name: string): PreviewFrame {
  return {
    id: randomUUID(),
    name,
    hidden: false,
    durationMs: DEFAULT_FRAME_MS,
    action: null,
  };
}

function clipTitle(video: Upload | null, pngs: Upload[]): string {
  const raw = video?.filename ?? (pngs.length === 1 ? pngs[0]?.filename : `${pngs.length} 张图`);
  const base = path.basename(raw ?? "素材", path.extname(raw ?? ""));
  const cleaned = base.replace(/[^\p{L}\p{N}_ -]+/gu, "").trim();
  return (cleaned || "素材").slice(0, 40);
}

async function stagedNames(video: Upload | null, pngs: Upload[]): Promise<{ dir: string; names: string[] }> {
  const dir = await mkdtemp(path.join(tmpdir(), "xiuxian-frames-"));
  try {
    const names = video ? await writeVideo(dir, video) : await framesFromPngs(pngs, dir);
    return { dir, names };
  } catch (error) {
    await rm(dir, { recursive: true, force: true });
    throw uploadFailure(error);
  }
}

async function createClip(video: Upload | null, pngs: Upload[], staged: { dir: string; names: string[] }): Promise<{ clip: PreviewClip }> {
  const clipId = randomUUID();
  const dir = clipDirectory(clipId);
  try {
    await mkdir(dir, { recursive: true });
    const names = await placeFrames(staged.dir, staged.names, dir);
    await keyFrames(dir, names);
    return {
      clip: {
        id: clipId,
        name: clipTitle(video, pngs),
        frames: names.map((name) => frameRecord(name)),
      },
    };
  } catch (error) {
    await rm(dir, { recursive: true, force: true });
    throw uploadFailure(error);
  }
}

async function replaceClip(clipId: string, staged: { dir: string; names: string[] }): Promise<{ frames: PreviewFrame[] }> {
  const dir = clipDirectory(clipId);
  try {
    await access(dir);
  } catch {
    throw new AppError("NOT_FOUND", "这套素材的文件不在");
  }
  if (staged.names.length > MAX_CLIP_FRAMES) {
    throw new AppError("INVALID_INPUT", `这一套最多 ${MAX_CLIP_FRAMES} 帧`);
  }
  const existing = (await readdir(dir)).filter((name) => FRAME_NAME.test(name));
  const placed: string[] = [];
  try {
    for (const name of staged.names) {
      await copyFile(path.join(staged.dir, name), path.join(dir, name));
      placed.push(name);
    }
    await keyFrames(dir, placed);
    const keep = new Set(placed);
    await Promise.all(existing.filter((name) => !keep.has(name)).map((name) => rm(path.join(dir, name), { force: true })));
  } catch (error) {
    const previous = new Set(existing);
    await Promise.all(placed.filter((name) => !previous.has(name)).map((name) => rm(path.join(dir, name), { force: true })));
    throw uploadFailure(error);
  }
  return { frames: placed.map((name) => frameRecord(name)) };
}

async function appendClip(clipId: string, staged: { dir: string; names: string[] }): Promise<{ frames: PreviewFrame[] }> {
  const dir = clipDirectory(clipId);
  try {
    await access(dir);
  } catch {
    throw new AppError("NOT_FOUND", "这套素材的文件不在");
  }
  const names = await placeFrames(staged.dir, staged.names, dir);
  try {
    await keyFrames(dir, names);
  } catch (error) {
    await Promise.all(names.map((name) => rm(path.join(dir, name), { force: true })));
    throw uploadFailure(error);
  }
  return { frames: names.map((name) => frameRecord(name)) };
}

async function placeFrames(staging: string, names: string[], dest: string): Promise<string[]> {
  const existing = (await readdir(dest)).filter((name) => FRAME_NAME.test(name));
  if (existing.length + names.length > MAX_CLIP_FRAMES) {
    throw new AppError("INVALID_INPUT", `这一套最多 ${MAX_CLIP_FRAMES} 帧，现在已经有 ${existing.length} 帧`);
  }
  const used = new Set(existing.map((name) => Number.parseInt(name, 10)));
  let cursor = used.size === 0 ? 0 : Math.max(...used) + 1;
  const placed: string[] = [];
  try {
    for (const name of names) {
      while (used.has(cursor)) cursor += 1;
      const target = frameFileName(cursor);
      await copyFile(path.join(staging, name), path.join(dest, target));
      used.add(cursor);
      placed.push(target);
      cursor += 1;
    }
    return placed;
  } catch (error) {
    await Promise.all(placed.map((name) => rm(path.join(dest, name), { force: true })));
    throw error;
  }
}

function uploadFailure(error: unknown): never {
  if (error instanceof AppError) throw error;
  const message = error instanceof Error ? error.message : "";
  if (message.includes("unsupported image") || message.includes("Input buffer")) {
    throw new AppError("INVALID_INPUT", "这张图读不出来，请换一张 png");
  }
  throw error;
}

async function writeVideo(dir: string, video: Upload): Promise<string[]> {
  await mkdir(dir, { recursive: true });
  const input = path.join(dir, `source${path.extname(video.filename) || ".mp4"}`);
  await writeFile(input, video.bytes);
  try {
    return await framesFromVideo(input, dir);
  } finally {
    await rm(input, { force: true });
  }
}

async function keyFrames(dir: string, names: string[]): Promise<void> {
  for (const name of names) {
    const file = path.join(dir, name);
    const keyed = await keyedPng(await readFile(file));
    await writeFile(file, keyed);
  }
}

async function dbSafe<T>(fn: () => Promise<T[]>): Promise<T[]> {
  try {
    return await fn();
  } catch {
    return [];
  }
}
