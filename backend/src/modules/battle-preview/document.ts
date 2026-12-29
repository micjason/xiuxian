import { FRAME_NAME, MAX_CLIP_FRAMES } from "../animation/extract.js";
import { AppError } from "../../shared/errors.js";
import {
  ACTION_IDS,
  defaultHitFeel,
  MAX_FRAME_MS,
  MIN_FRAME_MS,
  SFX_PRESETS,
  type ActionId,
  type ActorProfile,
  type AnchorPoint,
  type BattlePreviewDocument,
  type BlendMode,
  type ClipCategory,
  type DeliveryType,
  type DuelFighterPreset,
  type DuelPreset,
  type HitFeelConfig,
  type HitMode,
  type PreviewClip,
  type PreviewFrame,
  type SfxPreset,
  type Side,
  type SkillProfile,
} from "./strike.js";

export const MAX_PREVIEW_CLIPS = 48;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function parseDocument(input: unknown): BattlePreviewDocument {
  const body = asRecord(input);
  if (body.schemaVersion !== 1) {
    throw new AppError("INVALID_INPUT", "这份草稿版本不对，没有写入");
  }
  const clips = parseClips(body.clips);
  const clipIds = new Set(clips.map((clip) => clip.id));
  const characterClipId = parseClipRef(body.characterClipId, clipIds, "当前角色");
  const opponentClipId = parseClipRef(body.opponentClipId, clipIds, "演示对手");
  const skillClipId = parseClipRef(body.skillClipId, clipIds, "当前技能");
  return {
    schemaVersion: 1,
    characterClipId,
    opponentClipId,
    skillClipId,
    characterSide: parseSide(body.characterSide, "当前角色站位"),
    attackerSide: parseSide(body.attackerSide, "谁出招"),
    demoNumber: parseDemoNumber(body.demoNumber),
    attackLeadMs: parseOptionalMs(body.attackLeadMs, "出招开始"),
    projectileFrame: parseFrameNumber(body.projectileFrame, "飞出物对齐"),
    projectileShiftMs: parseShift(body.projectileShiftMs, "飞出物早晚"),
    hitMode: parseHitMode(body.hitMode),
    hitFrame: parseFrameNumber(body.hitFrame, "命中对齐"),
    hitShiftMs: parseShift(body.hitShiftMs, "命中早晚"),
    impactOffsetMs: parseShift(body.impactOffsetMs, "爆开早晚"),
    numberOffsetMs: parseShift(body.numberOffsetMs, "演示数字早晚"),
    defenderHitOffsetMs: parseShift(body.defenderHitOffsetMs, "受击早晚"),
    clips,
    ...(body.activeCharacterKey !== undefined ? { activeCharacterKey: parseOptionalKey(body.activeCharacterKey) } : {}),
    ...(body.activeOpponentKey !== undefined ? { activeOpponentKey: parseOptionalKey(body.activeOpponentKey) } : {}),
    ...(body.activeSkillKey !== undefined ? { activeSkillKey: parseOptionalKey(body.activeSkillKey) } : {}),
    ...(body.hitFeel !== undefined ? { hitFeel: parseHitFeel(body.hitFeel) } : {}),
    ...(body.actorProfiles !== undefined ? { actorProfiles: parseActorProfiles(body.actorProfiles, clipIds) } : {}),
    ...(body.skillProfiles !== undefined ? { skillProfiles: parseSkillProfiles(body.skillProfiles, clipIds) } : {}),
    ...(body.duelPreset !== undefined ? { duelPreset: parseDuelPreset(body.duelPreset) } : {}),
  };
}

export function parseKeepIds(input: unknown): string[] {
  const body = asRecord(input);
  if (!Array.isArray(body.keep)) return [];
  return body.keep.filter((id): id is string => typeof id === "string" && UUID.test(id));
}

function parseClips(input: unknown): PreviewClip[] {
  if (!Array.isArray(input)) throw new AppError("INVALID_INPUT", "素材列表不正确");
  if (input.length > MAX_PREVIEW_CLIPS) throw new AppError("INVALID_INPUT", `素材最多 ${MAX_PREVIEW_CLIPS} 套`);
  const clips = input.map(parseClip);
  const ids = new Set<string>();
  for (const clip of clips) {
    if (ids.has(clip.id)) throw new AppError("INVALID_INPUT", "素材编号重复");
    ids.add(clip.id);
  }
  return clips;
}

function parseClip(input: unknown): PreviewClip {
  const body = asRecord(input);
  if (typeof body.id !== "string" || !UUID.test(body.id)) {
    throw new AppError("INVALID_INPUT", "素材编号不正确");
  }
  if (typeof body.name !== "string" || body.name.trim().length === 0 || body.name.length > 40) {
    throw new AppError("INVALID_INPUT", "素材名称要在 1 到 40 个字");
  }
  if (!Array.isArray(body.frames)) throw new AppError("INVALID_INPUT", "帧列表不正确");
  if (body.frames.length > MAX_CLIP_FRAMES) throw new AppError("INVALID_INPUT", `一套素材最多 ${MAX_CLIP_FRAMES} 帧`);
  const frames = body.frames.map(parseFrame);
  const frameIds = new Set<string>();
  const names = new Set<string>();
  for (const frame of frames) {
    if (frameIds.has(frame.id)) throw new AppError("INVALID_INPUT", "帧编号重复");
    if (names.has(frame.name)) throw new AppError("INVALID_INPUT", "同一套素材里的帧文件名重复");
    frameIds.add(frame.id);
    names.add(frame.name);
  }
  return {
    id: body.id,
    name: body.name.trim(),
    frames,
    ...(body.category !== undefined ? { category: parseCategory(body.category) } : {}),
    ...(body.facing !== undefined ? { facing: parseSide(body.facing, "默认朝向") } : {}),
    ...(body.scale !== undefined ? { scale: parseScale(body.scale) } : {}),
    ...(body.offsetX !== undefined ? { offsetX: parseOffset(body.offsetX, "水平偏移") } : {}),
    ...(body.offsetY !== undefined ? { offsetY: parseOffset(body.offsetY, "垂直偏移") } : {}),
    ...(body.deliveryType !== undefined ? { deliveryType: parseDeliveryType(body.deliveryType) } : {}),
    ...(body.arcHeight !== undefined ? { arcHeight: parseArcHeight(body.arcHeight) } : {}),
    ...(body.flightMs !== undefined ? { flightMs: parseFlightMs(body.flightMs) } : {}),
    ...parseSkillVisual(body),
  };
}

function parseCategory(input: unknown): ClipCategory {
  if (input === "character" || input === "boss" || input === "skill") return input;
  throw new AppError("INVALID_INPUT", "素材分类只能是人物、Boss 或技能");
}

function parseScale(input: unknown): number {
  if (typeof input !== "number" || !Number.isFinite(input) || input < 0.3 || input > 3) {
    throw new AppError("INVALID_INPUT", "缩放比例要在 0.3 到 3.0 之间");
  }
  return Math.round(input * 100) / 100;
}

function parseOffset(input: unknown, label: string): number {
  if (typeof input !== "number" || !Number.isInteger(input) || input < -400 || input > 400) {
    throw new AppError("INVALID_INPUT", `${label}要在 -400 到 400 之间`);
  }
  return input;
}

function parseDeliveryType(input: unknown): DeliveryType {
  if (input === "straight" || input === "arc" || input === "target" || input === "self") return input;
  throw new AppError("INVALID_INPUT", "技能投放方式不正确");
}

function parseArcHeight(input: unknown): number {
  if (typeof input !== "number" || !Number.isInteger(input) || input < 0 || input > 400) {
    throw new AppError("INVALID_INPUT", "抛物线弧度要在 0 到 400 之间");
  }
  return input;
}

function parseBlendMode(input: unknown): BlendMode {
  if (input === "normal" || input === "add") return input;
  throw new AppError("INVALID_INPUT", "叠加方式只能是普通或发光");
}

function parseFxSize(input: unknown, label: string): number {
  if (typeof input !== "number" || !Number.isInteger(input) || input < 20 || input > 600) {
    throw new AppError("INVALID_INPUT", `${label}要在 20 到 600 之间`);
  }
  return input;
}

function parseRotateFlag(input: unknown): boolean {
  if (typeof input !== "boolean") throw new AppError("INVALID_INPUT", "朝向运动方向要是开关");
  return input;
}

function parseSkillVisual(body: Record<string, unknown>): {
  projectileSize?: number;
  impactSize?: number;
  blendMode?: BlendMode;
  rotateToDirection?: boolean;
} {
  return {
    ...(body.projectileSize !== undefined ? { projectileSize: parseFxSize(body.projectileSize, "飞出物大小") } : {}),
    ...(body.impactSize !== undefined ? { impactSize: parseFxSize(body.impactSize, "爆开大小") } : {}),
    ...(body.blendMode !== undefined ? { blendMode: parseBlendMode(body.blendMode) } : {}),
    ...(body.rotateToDirection !== undefined ? { rotateToDirection: parseRotateFlag(body.rotateToDirection) } : {}),
  };
}

function parseAnchor(input: unknown, label: string): AnchorPoint {
  const body = asRecord(input);
  const forward = body.forward;
  const up = body.up;
  if (typeof forward !== "number" || !Number.isFinite(forward) || forward < -1.5 || forward > 1.5) {
    throw new AppError("INVALID_INPUT", `${label}超出范围`);
  }
  if (typeof up !== "number" || !Number.isFinite(up) || up < -0.5 || up > 2) {
    throw new AppError("INVALID_INPUT", `${label}超出范围`);
  }
  return {
    forward: Math.round(forward * 100) / 100,
    up: Math.round(up * 100) / 100,
  };
}

function parseFlightMs(input: unknown): number | null {
  if (input == null) return null;
  if (typeof input !== "number" || !Number.isInteger(input) || input < 80 || input > 3000) {
    throw new AppError("INVALID_INPUT", "飞行时长要在 80 到 3000 毫秒之间");
  }
  return input;
}

function parseFrame(input: unknown): PreviewFrame {
  const body = asRecord(input);
  if (typeof body.id !== "string" || !UUID.test(body.id)) {
    throw new AppError("INVALID_INPUT", "帧编号不正确");
  }
  if (typeof body.name !== "string" || !FRAME_NAME.test(body.name)) {
    throw new AppError("INVALID_INPUT", "帧文件名不正确");
  }
  if (typeof body.hidden !== "boolean") throw new AppError("INVALID_INPUT", "隐藏标记不正确");
  if (typeof body.durationMs !== "number" || !Number.isInteger(body.durationMs) || body.durationMs < MIN_FRAME_MS || body.durationMs > MAX_FRAME_MS) {
    throw new AppError("INVALID_INPUT", `每帧时长要在 ${MIN_FRAME_MS} 到 ${MAX_FRAME_MS} 毫秒之间`);
  }
  return {
    id: body.id,
    name: body.name,
    hidden: body.hidden,
    durationMs: body.durationMs,
    action: parseAction(body.action),
  };
}

function parseAction(input: unknown): ActionId | null {
  if (input == null) return null;
  if (typeof input === "string" && (ACTION_IDS as readonly string[]).includes(input)) return input as ActionId;
  throw new AppError("INVALID_INPUT", "动作只能是待机、出招、受击、飞出物或打中爆开");
}

function parseClipRef(input: unknown, ids: Set<string>, label: string): string | null {
  if (input == null) return null;
  if (typeof input !== "string" || !UUID.test(input) || !ids.has(input)) {
    throw new AppError("INVALID_INPUT", `${label}指向的素材不在这份草稿里`);
  }
  return input;
}

function parseSide(input: unknown, label: string): Side {
  if (input === "left" || input === "right") return input;
  throw new AppError("INVALID_INPUT", `${label}只能是左或右`);
}

function parseHitMode(input: unknown): HitMode {
  if (input === "attackFrame" || input === "projectileArrive") return input;
  throw new AppError("INVALID_INPUT", "命中对齐方式不正确");
}

function parseDemoNumber(input: unknown): string {
  if (typeof input !== "string") throw new AppError("INVALID_INPUT", "演示数字要写成文字");
  const text = input.trim();
  if (text.length < 1 || text.length > 8) throw new AppError("INVALID_INPUT", "演示数字用 1 到 8 个字");
  if (/[\r\n]/.test(text)) throw new AppError("INVALID_INPUT", "演示数字不能换行");
  return text;
}

function parseFrameNumber(input: unknown, label: string): number {
  if (typeof input !== "number" || !Number.isInteger(input) || input < 1 || input > MAX_CLIP_FRAMES) {
    throw new AppError("INVALID_INPUT", `${label}要是第几帧，从 1 开始`);
  }
  return input;
}

function parseOptionalMs(input: unknown, label: string): number | null {
  if (input == null) return null;
  return parseShift(input, label);
}

function parseShift(input: unknown, label: string): number {
  if (typeof input !== "number" || !Number.isInteger(input) || input < -60000 || input > 60000) {
    throw new AppError("INVALID_INPUT", `${label}要在 -60000 到 60000 毫秒之间`);
  }
  return input;
}

function parseOptionalKey(input: unknown): string | null {
  if (input == null) return null;
  if (typeof input !== "string") throw new AppError("INVALID_INPUT", "档位编号不正确");
  const text = input.trim();
  return text ? text.slice(0, 120) : null;
}

function parseSfxPreset(input: unknown): SfxPreset {
  if (input == null) return "none";
  if (typeof input === "string" && (SFX_PRESETS as readonly string[]).includes(input)) return input as SfxPreset;
  throw new AppError("INVALID_INPUT", "音效预设不正确");
}

function parseIntRange(input: unknown, min: number, max: number, fallback: number, label: string): number {
  if (input == null) return fallback;
  if (typeof input !== "number" || !Number.isFinite(input) || input < min || input > max) {
    throw new AppError("INVALID_INPUT", `${label}要在 ${min} 到 ${max} 之间`);
  }
  return Math.round(input);
}

function parseHitFeel(input: unknown): HitFeelConfig {
  const def = defaultHitFeel();
  if (input == null) return def;
  const body = asRecord(input);
  return {
    hitstopMs: parseIntRange(body.hitstopMs, 0, 300, def.hitstopMs, "顿帧时长"),
    shakeIntensity: parseIntRange(body.shakeIntensity, 0, 40, def.shakeIntensity, "震屏强度"),
    shakeDurationMs: parseIntRange(body.shakeDurationMs, 0, 500, def.shakeDurationMs, "震屏时长"),
    hitFlash: typeof body.hitFlash === "boolean" ? body.hitFlash : def.hitFlash,
    castSfx: parseSfxPreset(body.castSfx),
    hitSfx: parseSfxPreset(body.hitSfx),
  };
}

function safeClipRef(input: unknown, clipIds: Set<string>): string | null {
  if (typeof input !== "string" || !UUID.test(input)) return null;
  return clipIds.has(input) ? input : null;
}

function parseActorProfiles(input: unknown, clipIds: Set<string>): Record<string, ActorProfile> {
  const body = asRecord(input);
  const out: Record<string, ActorProfile> = {};
  const entries = Object.entries(body).slice(0, 200);
  for (const [key, raw] of entries) {
    if (!key.trim()) continue;
    const item = asRecord(raw);
    out[key] = {
      entityKey: typeof item.entityKey === "string" && item.entityKey.trim() ? item.entityKey.trim().slice(0, 120) : key,
      ...(typeof item.label === "string" && item.label.trim() ? { label: item.label.trim().slice(0, 60) } : {}),
      clipId: safeClipRef(item.clipId, clipIds),
      facing: item.facing === "left" || item.facing === "right" ? item.facing : "right",
      scale: item.scale != null ? parseScale(item.scale) : 1,
      offsetX: item.offsetX != null ? parseOffset(item.offsetX, "水平偏移") : 0,
      offsetY: item.offsetY != null ? parseOffset(item.offsetY, "垂直偏移") : 0,
      ...(item.muzzle !== undefined ? { muzzle: parseAnchor(item.muzzle, "出手点") } : {}),
      ...(item.hitPoint !== undefined ? { hitPoint: parseAnchor(item.hitPoint, "命中点") } : {}),
    };
  }
  return out;
}

function parseSkillProfiles(input: unknown, clipIds: Set<string>): Record<string, SkillProfile> {
  const body = asRecord(input);
  const out: Record<string, SkillProfile> = {};
  const entries = Object.entries(body).slice(0, 200);
  for (const [key, raw] of entries) {
    if (!key.trim()) continue;
    const item = asRecord(raw);
    out[key] = {
      skillKey: typeof item.skillKey === "string" && item.skillKey.trim() ? item.skillKey.trim().slice(0, 120) : key,
      ...(typeof item.label === "string" && item.label.trim() ? { label: item.label.trim().slice(0, 60) } : {}),
      skillClipId: safeClipRef(item.skillClipId, clipIds),
      deliveryType: item.deliveryType != null ? parseDeliveryType(item.deliveryType) : "straight",
      arcHeight: item.arcHeight != null ? parseArcHeight(item.arcHeight) : 120,
      flightMs: item.flightMs !== undefined ? parseFlightMs(item.flightMs) : null,
      projectileFrame: item.projectileFrame != null ? parseFrameNumber(item.projectileFrame, "飞出物对齐") : 1,
      projectileShiftMs: item.projectileShiftMs != null ? parseShift(item.projectileShiftMs, "飞出物早晚") : 0,
      hitMode: item.hitMode != null ? parseHitMode(item.hitMode) : "attackFrame",
      hitFrame: item.hitFrame != null ? parseFrameNumber(item.hitFrame, "命中对齐") : 1,
      hitShiftMs: item.hitShiftMs != null ? parseShift(item.hitShiftMs, "命中早晚") : 0,
      impactOffsetMs: item.impactOffsetMs != null ? parseShift(item.impactOffsetMs, "爆开早晚") : 0,
      numberOffsetMs: item.numberOffsetMs != null ? parseShift(item.numberOffsetMs, "演示数字早晚") : 0,
      defenderHitOffsetMs: item.defenderHitOffsetMs != null ? parseShift(item.defenderHitOffsetMs, "受击早晚") : 0,
      hitFeel: parseHitFeel(item.hitFeel),
      ...parseSkillVisual(item),
    };
  }
  return out;
}

function parseDuelFighterPreset(input: unknown, fallbackName: string): DuelFighterPreset {
  const body = asRecord(input);
  return {
    actorKey: parseOptionalKey(body.actorKey),
    name: typeof body.name === "string" && body.name.trim() ? body.name.trim().slice(0, 40) : fallbackName,
    maxHp: parseIntRange(body.maxHp, 1, 9999999, 1200, "生命值"),
    attackPower: parseIntRange(body.attackPower, 1, 999999, 150, "攻击力"),
    intervalMs: parseIntRange(body.intervalMs, 300, 10000, 1500, "出手间隔"),
    basicSkillKey: parseOptionalKey(body.basicSkillKey),
    ultSkillKey: parseOptionalKey(body.ultSkillKey),
  };
}

function parseDuelPreset(input: unknown): DuelPreset {
  const body = asRecord(input);
  return {
    left: parseDuelFighterPreset(body.left, "我方弟子"),
    right: parseDuelFighterPreset(body.right, "妖兽 Boss"),
  };
}

function asRecord(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new AppError("INVALID_INPUT", "草稿内容不正确");
  }
  return input as Record<string, unknown>;
}
