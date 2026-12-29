import {
  clipById,
  DEFAULT_FRAME_MS,
  defaultHitFeel,
  frameIndexAtTime,
  resolveSkillVisual,
  visibleActionFrames,
  type ActionId,
  type BattlePreviewDocument,
  type BlendMode,
  type DeliveryType,
  type HitFeelConfig,
  type PreviewFrame,
  type Side,
} from "./strike";

export type DuelSkillConfig = {
  id: string;
  name: string;
  skillKey?: string | null;
  skillClipId: string | null;
  multiplier: number;
  cooldownTurns: number;
};

export type DuelFighterConfig = {
  name: string;
  actorKey?: string | null;
  clipId: string | null;
  maxHp: number;
  attackPower: number;
  intervalMs: number;
  skills: DuelSkillConfig[];
};

export type DuelActionEvent = {
  id: string;
  attackerSide: Side;
  defenderSide: Side;
  skillClipId: string | null;
  skillName: string;
  deliveryType: DeliveryType;
  arcHeight: number;
  projectileSize: number;
  impactSize: number;
  blendMode: BlendMode;
  rotateToDirection: boolean;
  hitFeel: HitFeelConfig;
  attackStartMs: number;
  attackEndMs: number;
  projectileStartMs: number | null;
  projectileEndMs: number | null;
  hitMs: number;
  impactStartMs: number | null;
  impactEndMs: number | null;
  defenderHitStartMs: number;
  defenderHitEndMs: number;
  numberEndMs: number;
  amount: number;
  isHeal: boolean;
  targetHpAfter: number;
  isFatal: boolean;
};

export type DuelTimeline = {
  leftName: string;
  rightName: string;
  leftClipId: string | null;
  rightClipId: string | null;
  leftMaxHp: number;
  rightMaxHp: number;
  events: DuelActionEvent[];
  winner: Side;
  victoryAtMs: number;
  durationMs: number;
};

export type DuelProjectilePose = {
  id: string;
  frameId: string;
  attackerSide: Side;
  defenderSide: Side;
  deliveryType: DeliveryType;
  arcHeight: number;
  projectileSize: number;
  blendMode: BlendMode;
  rotateToDirection: boolean;
  progress: number;
};

export type DuelImpactPose = {
  id: string;
  frameId: string;
  side: Side;
  deliveryType: DeliveryType;
  impactSize: number;
  blendMode: BlendMode;
};

export type DuelNumberPose = {
  id: string;
  side: Side;
  text: string;
  isHeal: boolean;
  progress: number;
};

export type DuelPose = {
  leftFrameId: string | null;
  rightFrameId: string | null;
  leftAction: ActionId | "missing";
  rightAction: ActionId | "missing";
  leftFlashAlpha: number;
  rightFlashAlpha: number;
  shakeIntensity: number;
  shakeRatio: number;
  inHitstop: boolean;
  projectiles: DuelProjectilePose[];
  impacts: DuelImpactPose[];
  numbers: DuelNumberPose[];
  leftHp: number;
  rightHp: number;
  winner: Side | null;
};

function sumMs(frames: PreviewFrame[]): number {
  return frames.reduce((acc, f) => acc + f.durationMs, 0);
}

function skillFrames(doc: BattlePreviewDocument, skillClipId: string | null, action: "projectile" | "impact"): PreviewFrame[] {
  const clip = clipById(doc, skillClipId);
  if (!clip) return [];
  return clip.frames.filter((f) => !f.hidden && f.action === action);
}

function resolveSkillSetup(doc: BattlePreviewDocument, skill: DuelSkillConfig): {
  skillClipId: string | null;
  deliveryType: DeliveryType;
  arcHeight: number;
  flightMs: number | null;
  projectileSize: number;
  impactSize: number;
  blendMode: BlendMode;
  rotateToDirection: boolean;
  hitFeel: HitFeelConfig;
} {
  const profile = skill.skillKey ? doc.skillProfiles?.[skill.skillKey] : undefined;
  const skillClipId = profile ? profile.skillClipId : skill.skillClipId;
  const clip = clipById(doc, skillClipId);
  const visual = resolveSkillVisual(profile, clip);
  return {
    skillClipId,
    deliveryType: profile?.deliveryType ?? clip?.deliveryType ?? "straight",
    arcHeight: profile?.arcHeight ?? clip?.arcHeight ?? 120,
    flightMs: profile ? profile.flightMs : (clip?.flightMs ?? null),
    projectileSize: visual.projectileSize,
    impactSize: visual.impactSize,
    blendMode: visual.blendMode,
    rotateToDirection: visual.rotateToDirection,
    hitFeel: profile ? { ...defaultHitFeel(), ...profile.hitFeel } : { ...defaultHitFeel(), ...(doc.hitFeel ?? {}) },
  };
}

export function simulateDuel(
  doc: BattlePreviewDocument,
  left: DuelFighterConfig,
  right: DuelFighterConfig,
): DuelTimeline {
  const leftMaxHp = Math.max(1, Math.round(left.maxHp));
  const rightMaxHp = Math.max(1, Math.round(right.maxHp));
  let leftHp = leftMaxHp;
  let rightHp = rightMaxHp;

  let nextLeftMs = 550;
  let nextRightMs = 850;
  const leftCooldowns = new Map<string, number>();
  const rightCooldowns = new Map<string, number>();

  const events: DuelActionEvent[] = [];
  const maxEvents = 80;

  while (leftHp > 0 && rightHp > 0 && events.length < maxEvents) {
    const attackerSide: Side = nextLeftMs <= nextRightMs ? "left" : "right";
    const defenderSide: Side = attackerSide === "left" ? "right" : "left";
    const fighter = attackerSide === "left" ? left : right;
    const defender = attackerSide === "left" ? right : left;
    const startMs = attackerSide === "left" ? nextLeftMs : nextRightMs;
    const cooldownMap = attackerSide === "left" ? leftCooldowns : rightCooldowns;

    const skill = pickSkill(fighter.skills, cooldownMap);
    const setup = resolveSkillSetup(doc, skill);

    const attackerClip = clipById(doc, fighter.clipId);
    const defenderClip = clipById(doc, defender.clipId);

    const attackFrames = visibleActionFrames(attackerClip, "attack");
    const hitFrames = visibleActionFrames(defenderClip, "hit");
    const projectiles = skillFrames(doc, setup.skillClipId, "projectile");
    const impacts = skillFrames(doc, setup.skillClipId, "impact");

    const usesProjectile = (setup.deliveryType === "straight" || setup.deliveryType === "arc") && projectiles.length > 0;
    const attackDuration = Math.max(240, sumMs(attackFrames));
    const attackEndMs = startMs + attackDuration;

    const triggerOffset =
      attackFrames.length > 0
        ? Math.min(attackDuration * 0.45, sumMs(attackFrames.slice(0, Math.max(1, Math.floor(attackFrames.length / 2)))))
        : 120;

    let projectileStartMs: number | null = null;
    let projectileEndMs: number | null = null;
    if (usesProjectile) {
      const flightDuration =
        setup.flightMs != null && setup.flightMs > 0 ? setup.flightMs : Math.max(220, sumMs(projectiles));
      projectileStartMs = Math.round(startMs + triggerOffset);
      projectileEndMs = Math.round(projectileStartMs + flightDuration);
    }

    const hitMs = projectileEndMs ?? Math.round(startMs + triggerOffset);
    const stopMs = Math.max(0, setup.hitFeel.hitstopMs);
    const impactStartMs = impacts.length > 0 ? hitMs : null;
    const impactEndMs = impactStartMs != null ? impactStartMs + Math.max(DEFAULT_FRAME_MS, sumMs(impacts)) : null;

    const isHeal = setup.deliveryType === "self";
    const rawAmount = Math.max(1, Math.round(fighter.attackPower * skill.multiplier));
    let targetHpAfter: number;
    let isFatal = false;

    if (isHeal) {
      if (attackerSide === "left") {
        leftHp = Math.min(leftMaxHp, leftHp + rawAmount);
        targetHpAfter = leftHp;
      } else {
        rightHp = Math.min(rightMaxHp, rightHp + rawAmount);
        targetHpAfter = rightHp;
      }
    } else {
      if (defenderSide === "left") {
        leftHp = Math.max(0, leftHp - rawAmount);
        targetHpAfter = leftHp;
        isFatal = leftHp <= 0;
      } else {
        rightHp = Math.max(0, rightHp - rawAmount);
        targetHpAfter = rightHp;
        isFatal = rightHp <= 0;
      }
    }

    const defenderHitStartMs = hitMs;
    const defenderHitEndMs = isHeal ? hitMs : hitMs + Math.max(180, sumMs(hitFrames));
    const numberEndMs = hitMs + 700 + stopMs;

    events.push({
      id: `${events.length + 1}`,
      attackerSide,
      defenderSide,
      skillClipId: setup.skillClipId,
      skillName: skill.name,
      deliveryType: setup.deliveryType,
      arcHeight: setup.arcHeight,
      projectileSize: setup.projectileSize,
      impactSize: setup.impactSize,
      blendMode: setup.blendMode,
      rotateToDirection: setup.rotateToDirection,
      hitFeel: setup.hitFeel,
      attackStartMs: startMs,
      attackEndMs,
      projectileStartMs,
      projectileEndMs,
      hitMs,
      impactStartMs,
      impactEndMs,
      defenderHitStartMs,
      defenderHitEndMs,
      numberEndMs,
      amount: rawAmount,
      isHeal,
      targetHpAfter,
      isFatal,
    });

    const interval = Math.max(500, Math.round(fighter.intervalMs)) + stopMs;
    if (attackerSide === "left") nextLeftMs = Math.max(attackEndMs + 120 + stopMs, startMs + interval);
    else nextRightMs = Math.max(attackEndMs + 120 + stopMs, startMs + interval);
  }

  const winner: Side = rightHp <= 0 ? "left" : "right";
  const lastEvent = events[events.length - 1];
  const lastVisualEnd = lastEvent
    ? Math.max(lastEvent.attackEndMs, lastEvent.defenderHitEndMs, lastEvent.impactEndMs ?? 0, lastEvent.numberEndMs)
    : 1000;
  const victoryAtMs = lastEvent ? lastEvent.hitMs + 300 : 1000;

  return {
    leftName: left.name,
    rightName: right.name,
    leftClipId: left.clipId,
    rightClipId: right.clipId,
    leftMaxHp,
    rightMaxHp,
    events,
    winner,
    victoryAtMs,
    durationMs: lastVisualEnd + 1100,
  };
}

function pickSkill(skills: DuelSkillConfig[], cooldowns: Map<string, number>): DuelSkillConfig {
  const valid = skills.length > 0 ? skills : [{ id: "basic", name: "普攻", skillClipId: null, multiplier: 1, cooldownTurns: 0 }];
  for (const [id, cd] of cooldowns.entries()) {
    if (cd > 0) cooldowns.set(id, cd - 1);
  }
  const readySpecial = valid.find((s) => s.cooldownTurns > 0 && (cooldowns.get(s.id) ?? 0) === 0);
  if (readySpecial) {
    cooldowns.set(readySpecial.id, readySpecial.cooldownTurns);
    return readySpecial;
  }
  const basic = valid.find((s) => s.cooldownTurns === 0) ?? valid[0]!;
  if (basic.cooldownTurns > 0) cooldowns.set(basic.id, basic.cooldownTurns);
  return basic;
}

function actorPoseForSide(
  doc: BattlePreviewDocument,
  clipId: string | null,
  side: Side,
  events: DuelActionEvent[],
  timeMs: number,
): { frameId: string | null; action: ActionId | "missing" } {
  const clip = clipById(doc, clipId);
  const idle = visibleActionFrames(clip, "idle");
  const attack = visibleActionFrames(clip, "attack");
  const hit = visibleActionFrames(clip, "hit");

  const activeAttack = [...events]
    .reverse()
    .find((ev) => ev.attackerSide === side && timeMs >= ev.attackStartMs && timeMs < ev.attackEndMs);

  if (activeAttack && attack.length > 0) {
    const idx = frameIndexAtTime(attack, timeMs - activeAttack.attackStartMs, false);
    return { frameId: idx >= 0 ? (attack[idx]?.id ?? null) : null, action: "attack" };
  }

  const activeHit = [...events]
    .reverse()
    .find((ev) => !ev.isHeal && ev.defenderSide === side && timeMs >= ev.defenderHitStartMs && timeMs < ev.defenderHitEndMs);

  if (activeHit && hit.length > 0) {
    const idx = frameIndexAtTime(hit, timeMs - activeHit.defenderHitStartMs, false);
    return { frameId: idx >= 0 ? (hit[idx]?.id ?? null) : null, action: "hit" };
  }

  if (idle.length > 0) {
    const idx = frameIndexAtTime(idle, timeMs, true);
    return { frameId: idx >= 0 ? (idle[idx]?.id ?? null) : null, action: "idle" };
  }
  return { frameId: null, action: "missing" };
}

export function duelPoseAt(doc: BattlePreviewDocument, timeline: DuelTimeline, timeMs: number): DuelPose {
  const rawT = Math.max(0, timeMs);

  // 检查是否处于某次命中的顿帧窗口内：如果在顿帧窗口内，将角色和特效动作冻结在命中那一毫秒
  const hitstopEvent = timeline.events.find(
    (ev) => ev.hitFeel.hitstopMs > 0 && rawT >= ev.hitMs && rawT < ev.hitMs + ev.hitFeel.hitstopMs,
  );
  const inHitstop = Boolean(hitstopEvent);
  const t = hitstopEvent ? hitstopEvent.hitMs : rawT;

  const leftPose = actorPoseForSide(doc, timeline.leftClipId, "left", timeline.events, t);
  const rightPose = actorPoseForSide(doc, timeline.rightClipId, "right", timeline.events, t);

  let leftHp = timeline.leftMaxHp;
  let rightHp = timeline.rightMaxHp;
  let leftFlashAlpha = 0;
  let rightFlashAlpha = 0;
  let shakeIntensity = 0;
  let shakeRatio = 0;

  for (const ev of timeline.events) {
    if (rawT >= ev.hitMs) {
      const targetSide = ev.isHeal ? ev.attackerSide : ev.defenderSide;
      if (targetSide === "left") leftHp = ev.targetHpAfter;
      else rightHp = ev.targetHpAfter;

      const elapsed = rawT - ev.hitMs;
      if (!ev.isHeal && ev.hitFeel.hitFlash && elapsed < 140) {
        const alpha = Math.max(0, 0.85 * (1 - elapsed / 140));
        if (ev.defenderSide === "left") leftFlashAlpha = Math.max(leftFlashAlpha, alpha);
        else rightFlashAlpha = Math.max(rightFlashAlpha, alpha);
      }
      const sDur = Math.max(1, ev.hitFeel.shakeDurationMs);
      if (ev.hitFeel.shakeIntensity > 0 && elapsed < sDur) {
        const ratio = Math.max(0, 1 - elapsed / sDur);
        if (ev.hitFeel.shakeIntensity * ratio > shakeIntensity * shakeRatio) {
          shakeIntensity = ev.hitFeel.shakeIntensity;
          shakeRatio = ratio;
        }
      }
    }
  }

  const projectiles: DuelProjectilePose[] = [];
  const impacts: DuelImpactPose[] = [];
  const numbers: DuelNumberPose[] = [];

  for (const ev of timeline.events) {
    if (ev.projectileStartMs != null && ev.projectileEndMs != null && t >= ev.projectileStartMs && t < ev.projectileEndMs) {
      const pFrames = skillFrames(doc, ev.skillClipId, "projectile");
      const idx = frameIndexAtTime(pFrames, t - ev.projectileStartMs, true);
      const frameId = idx >= 0 ? (pFrames[idx]?.id ?? null) : null;
      if (frameId) {
        const span = Math.max(1, ev.projectileEndMs - ev.projectileStartMs);
        projectiles.push({
          id: ev.id,
          frameId,
          attackerSide: ev.attackerSide,
          defenderSide: ev.defenderSide,
          deliveryType: ev.deliveryType,
          arcHeight: ev.arcHeight,
          projectileSize: ev.projectileSize,
          blendMode: ev.blendMode,
          rotateToDirection: ev.rotateToDirection,
          progress: (t - ev.projectileStartMs) / span,
        });
      }
    }

    if (ev.impactStartMs != null && ev.impactEndMs != null && t >= ev.impactStartMs && t < ev.impactEndMs) {
      const iFrames = skillFrames(doc, ev.skillClipId, "impact");
      const idx = frameIndexAtTime(iFrames, t - ev.impactStartMs, false);
      const frameId = idx >= 0 ? (iFrames[idx]?.id ?? null) : null;
      if (frameId) {
        impacts.push({
          id: ev.id,
          frameId,
          side: ev.isHeal ? ev.attackerSide : ev.defenderSide,
          deliveryType: ev.deliveryType,
          impactSize: ev.impactSize,
          blendMode: ev.blendMode,
        });
      }
    }

    if (rawT >= ev.hitMs && rawT < ev.numberEndMs) {
      const span = Math.max(1, ev.numberEndMs - ev.hitMs);
      numbers.push({
        id: ev.id,
        side: ev.isHeal ? ev.attackerSide : ev.defenderSide,
        text: ev.isHeal ? `+${ev.amount}` : `-${ev.amount}`,
        isHeal: ev.isHeal,
        progress: (rawT - ev.hitMs) / span,
      });
    }
  }

  return {
    leftFrameId: leftPose.frameId,
    rightFrameId: rightPose.frameId,
    leftAction: leftPose.action,
    rightAction: rightPose.action,
    leftFlashAlpha,
    rightFlashAlpha,
    shakeIntensity,
    shakeRatio,
    inHitstop,
    projectiles,
    impacts,
    numbers,
    leftHp,
    rightHp,
    winner: rawT >= timeline.victoryAtMs ? timeline.winner : null,
  };
}
