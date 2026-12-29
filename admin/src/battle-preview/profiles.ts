import {
  clipById,
  defaultHitFeel,
  type ActorProfile,
  type BattlePreviewDocument,
  type BlendMode,
  type HitFeelConfig,
  type PreviewClip,
  type SfxPreset,
  type SkillProfile,
} from "./strike";

export type CatalogActor = {
  key: string;
  name: string;
  group: string;
  hp: number;
  attack: number;
  intervalMs: number;
};

export type CatalogSkill = {
  key: string;
  name: string;
  group: string;
  multiplier: number;
  fxType: string;
  castMode: string;
};

export type PreviewCatalog = {
  characters: CatalogActor[];
  opponents: CatalogActor[];
  skills: CatalogSkill[];
};

export function emptyCatalog(): PreviewCatalog {
  return {
    characters: [{ key: "player:default", name: "主角（通用默认）", group: "默认主角", hp: 1200, attack: 180, intervalMs: 1400 }],
    opponents: [],
    skills: [{ key: "skill:basic", name: "普通攻击（默认）", group: "基础招式", multiplier: 1, fxType: "slash", castMode: "auto" }],
  };
}

export function defaultHitFeelForFx(fxType?: string): HitFeelConfig {
  if (fxType === "thunder") return { hitstopMs: 70, shakeIntensity: 18, shakeDurationMs: 240, hitFlash: true, castSfx: "thunder", hitSfx: "thunder" };
  if (fxType === "fire") return { hitstopMs: 55, shakeIntensity: 12, shakeDurationMs: 200, hitFlash: true, castSfx: "fire", hitSfx: "fire" };
  if (fxType === "heal_circle") return { hitstopMs: 0, shakeIntensity: 0, shakeDurationMs: 120, hitFlash: false, castSfx: "heal", hitSfx: "heal" };
  if (fxType === "shield") return { hitstopMs: 0, shakeIntensity: 0, shakeDurationMs: 120, hitFlash: false, castSfx: "shield", hitSfx: "shield" };
  if (fxType === "slash") return { hitstopMs: 40, shakeIntensity: 8, shakeDurationMs: 160, hitFlash: true, castSfx: "sword", hitSfx: "heavy" };
  return { ...defaultHitFeel(), hitstopMs: 45, shakeIntensity: 10, shakeDurationMs: 180, hitFlash: true, castSfx: "sword", hitSfx: "heavy" };
}

export function suggestedSfxByFx(fxType?: string): { castSfx: SfxPreset; hitSfx: SfxPreset } {
  const f = defaultHitFeelForFx(fxType);
  return { castSfx: f.castSfx, hitSfx: f.hitSfx };
}

export function syncActiveActorToProfiles(doc: BattlePreviewDocument, role: "character" | "opponent"): void {
  const key = role === "character" ? doc.activeCharacterKey : doc.activeOpponentKey;
  if (!key) return;
  const clipId = role === "character" ? doc.characterClipId : doc.opponentClipId;
  const clip = clipById(doc, clipId);
  if (!doc.actorProfiles) doc.actorProfiles = {};
  const prev = doc.actorProfiles[key];
  doc.actorProfiles[key] = {
    entityKey: key,
    ...(prev?.label ? { label: prev.label } : {}),
    clipId,
    facing: clip?.facing ?? prev?.facing ?? "right",
    scale: clip?.scale ?? prev?.scale ?? 1,
    offsetX: clip?.offsetX ?? prev?.offsetX ?? 0,
    offsetY: clip?.offsetY ?? prev?.offsetY ?? 0,
    ...(prev?.muzzle ? { muzzle: { ...prev.muzzle } } : {}),
    ...(prev?.hitPoint ? { hitPoint: { ...prev.hitPoint } } : {}),
  };
}

export function switchActorProfile(
  doc: BattlePreviewDocument,
  role: "character" | "opponent",
  nextKey: string,
  label?: string,
): void {
  syncActiveActorToProfiles(doc, role);
  if (!doc.actorProfiles) doc.actorProfiles = {};
  if (role === "character") doc.activeCharacterKey = nextKey;
  else doc.activeOpponentKey = nextKey;

  const existing = doc.actorProfiles[nextKey];
  if (existing) {
    if (role === "character") doc.characterClipId = existing.clipId;
    else doc.opponentClipId = existing.clipId;
    const clip = clipById(doc, existing.clipId);
    if (clip) {
      clip.facing = existing.facing;
      clip.scale = existing.scale;
      clip.offsetX = existing.offsetX;
      clip.offsetY = existing.offsetY;
    }
    return;
  }

  const currentClipId = role === "character" ? doc.characterClipId : doc.opponentClipId;
  const clip = clipById(doc, currentClipId);
  const created: ActorProfile = {
    entityKey: nextKey,
    ...(label ? { label } : {}),
    clipId: currentClipId,
    facing: clip?.facing ?? "right",
    scale: clip?.scale ?? 1,
    offsetX: clip?.offsetX ?? 0,
    offsetY: clip?.offsetY ?? 0,
  };
  doc.actorProfiles[nextKey] = created;
}

export function syncActiveSkillToProfiles(doc: BattlePreviewDocument): void {
  const key = doc.activeSkillKey;
  if (!key) return;
  const clip = clipById(doc, doc.skillClipId);
  if (!doc.skillProfiles) doc.skillProfiles = {};
  const prev = doc.skillProfiles[key];
  doc.skillProfiles[key] = {
    skillKey: key,
    ...(prev?.label ? { label: prev.label } : {}),
    skillClipId: doc.skillClipId,
    deliveryType: clip?.deliveryType ?? prev?.deliveryType ?? "straight",
    arcHeight: clip?.arcHeight ?? prev?.arcHeight ?? 120,
    flightMs: clip?.flightMs !== undefined ? clip.flightMs : (prev?.flightMs ?? null),
    projectileFrame: doc.projectileFrame,
    projectileShiftMs: doc.projectileShiftMs,
    hitMode: doc.hitMode,
    hitFrame: doc.hitFrame,
    hitShiftMs: doc.hitShiftMs,
    impactOffsetMs: doc.impactOffsetMs,
    numberOffsetMs: doc.numberOffsetMs,
    defenderHitOffsetMs: doc.defenderHitOffsetMs,
    hitFeel: { ...defaultHitFeel(), ...(doc.hitFeel ?? {}) },
    ...skillVisualFields(clip, prev),
  };
}

export function switchSkillProfile(
  doc: BattlePreviewDocument,
  nextKey: string,
  meta?: { label?: string; fxType?: string },
): void {
  syncActiveSkillToProfiles(doc);
  if (!doc.skillProfiles) doc.skillProfiles = {};
  doc.activeSkillKey = nextKey;

  const existing = doc.skillProfiles[nextKey];
  if (existing) {
    doc.skillClipId = existing.skillClipId;
    doc.projectileFrame = existing.projectileFrame;
    doc.projectileShiftMs = existing.projectileShiftMs;
    doc.hitMode = existing.hitMode;
    doc.hitFrame = existing.hitFrame;
    doc.hitShiftMs = existing.hitShiftMs;
    doc.impactOffsetMs = existing.impactOffsetMs;
    doc.numberOffsetMs = existing.numberOffsetMs;
    doc.defenderHitOffsetMs = existing.defenderHitOffsetMs;
    doc.hitFeel = { ...defaultHitFeel(), ...existing.hitFeel };
    const clip = clipById(doc, existing.skillClipId);
    if (clip) {
      clip.deliveryType = existing.deliveryType;
      clip.arcHeight = existing.arcHeight;
      clip.flightMs = existing.flightMs;
      applySkillVisual(clip, existing);
    }
    return;
  }

  const clip = clipById(doc, doc.skillClipId);
  const hitFeel = meta?.fxType ? defaultHitFeelForFx(meta.fxType) : { ...defaultHitFeel(), ...(doc.hitFeel ?? {}) };
  doc.hitFeel = hitFeel;
  const created: SkillProfile = {
    skillKey: nextKey,
    ...(meta?.label ? { label: meta.label } : {}),
    skillClipId: doc.skillClipId,
    deliveryType: meta?.fxType === "thunder" ? "target" : meta?.fxType === "heal_circle" || meta?.fxType === "shield" ? "self" : (clip?.deliveryType ?? "straight"),
    arcHeight: clip?.arcHeight ?? 120,
    flightMs: clip?.flightMs ?? null,
    projectileFrame: doc.projectileFrame,
    projectileShiftMs: doc.projectileShiftMs,
    hitMode: doc.hitMode,
    hitFrame: doc.hitFrame,
    hitShiftMs: doc.hitShiftMs,
    impactOffsetMs: doc.impactOffsetMs,
    numberOffsetMs: doc.numberOffsetMs,
    defenderHitOffsetMs: doc.defenderHitOffsetMs,
    hitFeel,
    ...skillVisualFields(clip, undefined),
  };
  if (clip) {
    clip.deliveryType = created.deliveryType;
  }
  doc.skillProfiles[nextKey] = created;
}

function skillVisualFields(clip: PreviewClip | null, prev: SkillProfile | undefined): Partial<SkillProfile> {
  const projectileSize = clip?.projectileSize !== undefined ? clip.projectileSize : prev?.projectileSize;
  const impactSize = clip?.impactSize !== undefined ? clip.impactSize : prev?.impactSize;
  const blendMode: BlendMode | undefined = clip?.blendMode !== undefined ? clip.blendMode : prev?.blendMode;
  const rotateToDirection = clip?.rotateToDirection !== undefined ? clip.rotateToDirection : prev?.rotateToDirection;
  return {
    ...(projectileSize !== undefined ? { projectileSize } : {}),
    ...(impactSize !== undefined ? { impactSize } : {}),
    ...(blendMode !== undefined ? { blendMode } : {}),
    ...(rotateToDirection !== undefined ? { rotateToDirection } : {}),
  };
}

function applySkillVisual(clip: PreviewClip, profile: SkillProfile): void {
  if (profile.projectileSize !== undefined) clip.projectileSize = profile.projectileSize;
  else delete clip.projectileSize;
  if (profile.impactSize !== undefined) clip.impactSize = profile.impactSize;
  else delete clip.impactSize;
  if (profile.blendMode !== undefined) clip.blendMode = profile.blendMode;
  else delete clip.blendMode;
  if (profile.rotateToDirection !== undefined) clip.rotateToDirection = profile.rotateToDirection;
  else delete clip.rotateToDirection;
}
