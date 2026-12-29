import {
  anchorStagePoint,
  clientPlayback,
  defaultHitFeel,
  emptyDocument,
  poseAt,
  projectileAngle,
  projectilePoint,
  resolveHitPoint,
  resolveMuzzle,
  resolveSkillVisual,
  resolveStrike,
  shouldMirrorClip,
  visibleActionFrames,
  type BattlePreviewDocument,
  type PreviewFrame,
} from "./strike.js";
import { parseDocument } from "./document.js";
import { describe, expect, it } from "vitest";

const clipId = "11111111-1111-4111-8111-111111111111";

function frame(id: string, action: PreviewFrame["action"], durationMs: number, hidden = false): PreviewFrame {
  return { id, name: `${id.slice(0, 2)}.png`, durationMs, hidden, action };
}

function sample(): BattlePreviewDocument {
  const doc = emptyDocument();
  doc.characterClipId = clipId;
  doc.opponentClipId = clipId;
  doc.hitFrame = 2;
  doc.clips = [
    {
      id: clipId,
      name: "主角",
      frames: [
        frame("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1", "idle", 100),
        frame("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2", "idle", 100, true),
        frame("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3", "attack", 100),
        frame("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4", "attack", 100),
        frame("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa5", "hit", 80),
      ],
    },
  ];
  return doc;
}

describe("battle preview strike", () => {
  it("skips hidden frames and optional projectile or impact", () => {
    const doc = sample();
    const plan = resolveStrike(doc);
    expect(plan.warnings).toEqual(expect.arrayContaining(["飞出物没有素材，这一段会跳过", "打中爆开没有素材，这一段会跳过"]));
    expect(plan.events.find((event) => event.id === "projectile")?.skipped).toBe(true);
    expect(plan.events.find((event) => event.id === "impact")?.skipped).toBe(true);
    expect(plan.events.find((event) => event.id === "number")?.note).toContain("不是真实伤害");
    expect(plan.numberText).toBe("123");
    expect(plan.attackStartMs).toBe(100);
    expect(plan.attackEndMs).toBe(300);
    expect(plan.events.find((event) => event.id === "hit")?.timeMs).toBe(200);

    const during = poseAt(doc, plan, 200);
    expect(during.attackerFrameId).toBe("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4");
    expect(during.defenderFrameId).toBe("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa5");
    expect(during.showNumber).toBe(true);
    expect(during.projectileFrameId).toBeNull();
    expect(during.impactFrameId).toBeNull();
    expect(during.attackerFrameId).not.toBe("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2");

    const idle = poseAt(doc, plan, 0);
    expect(idle.attackerFrameId).toBe("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1");
    expect(visibleActionFrames(doc.clips[0] ?? null, "idle").map((item) => item.id)).toEqual([
      "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1",
    ]);
  });

  it("plays a projectile then impact when those frames exist", () => {
    const doc = sample();
    doc.hitMode = "projectileArrive";
    doc.clips[0]?.frames.push(
      frame("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa6", "projectile", 100),
      frame("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa7", "impact", 50),
    );
    const plan = resolveStrike(doc);
    expect(plan.projectileStartMs).toBe(100);
    expect(plan.projectileEndMs).toBe(200);
    expect(plan.events.find((event) => event.id === "hit")?.timeMs).toBe(200);
    expect(plan.impactStartMs).toBe(200);
    expect(plan.impactEndMs).toBe(250);
    expect(poseAt(doc, plan, 150).projectileFrameId).toBe("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa6");
    expect(poseAt(doc, plan, 210).impactFrameId).toBe("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa7");
    expect(poseAt(doc, plan, 150).impactFrameId).toBeNull();
  });

  it("keeps the typed demo text instead of a damage total", () => {
    const doc = sample();
    doc.demoNumber = "演示";
    expect(resolveStrike(doc).numberText).toBe("演示");
  });

  it("plays only the selected skill, not every projectile in the draft", () => {
    const doc = sample();
    const skillId = "22222222-2222-4222-8222-222222222222";
    doc.skillClipId = skillId;
    doc.clips[0]?.frames.push(frame("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa6", "projectile", 100));
    doc.clips.push({
      id: skillId,
      name: "技能·剑气",
      frames: [
        frame("bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1", "projectile", 100),
        frame("bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2", "impact", 50),
      ],
    });
    const playback = clientPlayback(doc);
    expect(playback.actions.projectile.map((item) => item.clipId)).toEqual([skillId]);
    expect(playback.actions.impact.map((item) => item.clipId)).toEqual([skillId]);
    const plan = resolveStrike(doc);
    expect(poseAt(doc, plan, plan.projectileStartMs ?? 0).projectileFrameId).toBe("bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1");
  });

  it("gives the game the visible body frames and leaves hidden frames out", () => {
    const playback = clientPlayback(sample());
    expect(playback.actions.idle).toHaveLength(1);
    expect(playback.actions.attack).toHaveLength(2);
    expect(playback.actions.hit).toHaveLength(1);
    expect(playback.actions.projectile).toEqual([]);
    expect(clientPlayback(null).actions.attack).toEqual([]);
  });

  it("applies hitstop freeze, hit flash, and screen shake decay", () => {
    const doc = sample();
    doc.hitFeel = { ...defaultHitFeel(), hitstopMs: 60, shakeIntensity: 16, shakeDurationMs: 200, hitFlash: true };
    const plan = resolveStrike(doc);
    expect(plan.hitMs).toBe(200);

    const duringStop = poseAt(doc, plan, 230);
    expect(duringStop.inHitstop).toBe(true);
    expect(duringStop.flashAlpha).toBeGreaterThan(0);
    expect(duringStop.shakeRatio).toBeGreaterThan(0.8);
    expect(duringStop.defenderFrameId).toBe("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa5");

    const afterStop = poseAt(doc, plan, 270);
    expect(afterStop.inHitstop).toBe(false);
    expect(poseAt(doc, plan, 450).shakeRatio).toBe(0);
  });

  it("handles mirroring, arc trajectory, and target delivery skipping projectile", () => {
    const doc = sample();
    const skillId = "22222222-2222-4222-8222-222222222222";
    doc.skillClipId = skillId;
    doc.clips.push({
      id: skillId,
      name: "技能·天雷",
      deliveryType: "target",
      frames: [
        frame("bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1", "projectile", 100),
        frame("bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2", "impact", 80),
      ],
    });
    const plan = resolveStrike(doc);
    expect(plan.projectileStartMs).toBeNull();
    expect(plan.events.find((e) => e.id === "projectile")?.skipped).toBe(true);

    const mid = projectilePoint(200, 1000, 800, 1000, 0.5, "arc", 150);
    expect(mid.x).toBe(500);
    expect(mid.y).toBe(850);

    expect(shouldMirrorClip(doc.clips[0] ?? null, "left")).toBe(false);
    expect(shouldMirrorClip(doc.clips[0] ?? null, "right")).toBe(true);
  });

  it("parses actorProfiles, skillProfiles, hitFeel, and duelPreset in document validation", () => {
    const doc = sample();
    doc.clips[0]!.frames.forEach((f, idx) => {
      f.name = `${String(idx).padStart(2, "0")}.png`;
    });
    doc.activeCharacterKey = "player:default";
    doc.activeSkillKey = "skill:thunder";
    doc.hitFeel = { ...defaultHitFeel(), hitstopMs: 70, shakeIntensity: 15, castSfx: "thunder", hitSfx: "thunder" };
    doc.actorProfiles = {
      "player:default": { entityKey: "player:default", label: "主角", clipId, facing: "right", scale: 1.2, offsetX: 10, offsetY: -5 },
    };
    doc.skillProfiles = {
      "skill:thunder": {
        skillKey: "skill:thunder",
        label: "九天惊雷",
        skillClipId: null,
        deliveryType: "target",
        arcHeight: 120,
        flightMs: null,
        projectileFrame: 1,
        projectileShiftMs: 0,
        hitMode: "attackFrame",
        hitFrame: 2,
        hitShiftMs: 0,
        impactOffsetMs: 0,
        numberOffsetMs: 0,
        defenderHitOffsetMs: 0,
        hitFeel: doc.hitFeel,
      },
    };
    doc.duelPreset = {
      left: { actorKey: "player:default", name: "主角", maxHp: 1500, attackPower: 220, intervalMs: 1300, basicSkillKey: "skill:basic", ultSkillKey: "skill:thunder" },
      right: { actorKey: "boss:1", name: "黑风大王", maxHp: 2400, attackPower: 160, intervalMs: 1800, basicSkillKey: "skill:basic", ultSkillKey: null },
    };

    const parsed = parseDocument(doc);
    expect(parsed.actorProfiles?.["player:default"]?.scale).toBe(1.2);
    expect(parsed.actorProfiles?.["player:default"]?.muzzle).toBeUndefined();
    expect(parsed.skillProfiles?.["skill:thunder"]?.hitFeel.castSfx).toBe("thunder");
    expect(parsed.skillProfiles?.["skill:thunder"]?.blendMode).toBeUndefined();
    expect(parsed.skillProfiles?.["skill:thunder"]?.projectileSize).toBeUndefined();
    expect(parsed.clips[0]?.blendMode).toBeUndefined();
    expect(parsed.duelPreset?.right.name).toBe("黑风大王");
  });

  it("keeps the old muzzle and hit positions when anchors are missing", () => {
    expect(resolveMuzzle(undefined)).toEqual({ forward: 0.25, up: 0.55 });
    expect(resolveHitPoint(undefined)).toEqual({ forward: -0.15, up: 0.5 });
    const profile = {
      entityKey: "player:default",
      clipId,
      facing: "right" as const,
      scale: 1,
      offsetX: 0,
      offsetY: 0,
    };
    expect(resolveMuzzle(profile)).toEqual({ forward: 0.25, up: 0.55 });
    expect(resolveHitPoint({ ...profile, hitPoint: { forward: 0, up: 1 } })).toEqual({ forward: 0, up: 1 });

    const feetX = 200;
    const feetY = 1000;
    const height = 280;
    expect(anchorStagePoint(feetX, feetY, height, 1, resolveMuzzle(undefined))).toEqual({
      x: feetX + height * 0.25,
      y: feetY - height * 0.55,
    });
    expect(anchorStagePoint(feetX, feetY, height, -1, resolveMuzzle(undefined))).toEqual({
      x: feetX - height * 0.25,
      y: feetY - height * 0.55,
    });
    expect(anchorStagePoint(feetX, feetY, height, 1, resolveHitPoint(undefined))).toEqual({
      x: feetX - height * 0.15,
      y: feetY - height * 0.5,
    });
    expect(anchorStagePoint(feetX, feetY, height, -1, resolveHitPoint(undefined))).toEqual({
      x: feetX + height * 0.15,
      y: feetY - height * 0.5,
    });
  });

  it("points projectiles along the flight path", () => {
    expect(projectileAngle(0, 0, 200, 0, 0.4, "straight", 0)).toBeCloseTo(0);
    expect(projectileAngle(200, 0, 0, 0, 0.4, "straight", 0)).toBeCloseTo(Math.PI);
    expect(projectileAngle(0, 500, 400, 500, 0.05, "arc", 120)).toBeLessThan(0);
    expect(projectileAngle(0, 500, 400, 500, 0.95, "arc", 120)).toBeGreaterThan(0);
    expect(resolveSkillVisual(undefined, undefined)).toEqual({
      projectileSize: 140,
      impactSize: 180,
      blendMode: "normal",
      rotateToDirection: false,
    });
    expect(resolveSkillVisual({ blendMode: "add", projectileSize: 240 }, { blendMode: "normal", projectileSize: 100 }).blendMode).toBe("add");
    expect(resolveSkillVisual(undefined, { impactSize: 300, rotateToDirection: true }).impactSize).toBe(300);
  });

  it("accepts effect fields and rejects illegal ones", () => {
    const doc = sample();
    doc.clips[0]!.frames.forEach((frameItem, idx) => {
      frameItem.name = `${String(idx).padStart(2, "0")}.png`;
    });
    doc.clips[0]!.blendMode = "add";
    doc.clips[0]!.projectileSize = 200;
    doc.clips[0]!.impactSize = 220;
    doc.clips[0]!.rotateToDirection = true;
    doc.actorProfiles = {
      "player:default": {
        entityKey: "player:default",
        clipId,
        facing: "right",
        scale: 1,
        offsetX: 0,
        offsetY: 0,
        muzzle: { forward: 0.4, up: 0.8 },
        hitPoint: { forward: 0, up: 1 },
      },
    };
    doc.skillProfiles = {
      "skill:thunder": {
        skillKey: "skill:thunder",
        skillClipId: clipId,
        deliveryType: "straight",
        arcHeight: 120,
        flightMs: null,
        projectileFrame: 1,
        projectileShiftMs: 0,
        hitMode: "attackFrame",
        hitFrame: 1,
        hitShiftMs: 0,
        impactOffsetMs: 0,
        numberOffsetMs: 0,
        defenderHitOffsetMs: 0,
        hitFeel: defaultHitFeel(),
        blendMode: "add",
        projectileSize: 200,
        impactSize: 220,
        rotateToDirection: true,
      },
    };
    const parsed = parseDocument(doc);
    expect(parsed.clips[0]?.blendMode).toBe("add");
    expect(parsed.clips[0]?.projectileSize).toBe(200);
    expect(parsed.actorProfiles?.["player:default"]?.muzzle).toEqual({ forward: 0.4, up: 0.8 });
    expect(parsed.actorProfiles?.["player:default"]?.hitPoint).toEqual({ forward: 0, up: 1 });
    expect(parsed.skillProfiles?.["skill:thunder"]?.blendMode).toBe("add");
    expect(parsed.skillProfiles?.["skill:thunder"]?.rotateToDirection).toBe(true);

    const illegalBlend = structuredClone(doc);
    illegalBlend.clips[0]!.blendMode = "screen" as "add";
    expect(() => parseDocument(illegalBlend)).toThrow(/叠加方式/);

    const illegalSize = structuredClone(doc);
    illegalSize.skillProfiles!["skill:thunder"]!.projectileSize = 10;
    expect(() => parseDocument(illegalSize)).toThrow(/飞出物大小/);

    const illegalAnchor = structuredClone(doc);
    illegalAnchor.actorProfiles!["player:default"]!.muzzle = { forward: 3, up: 0.5 };
    expect(() => parseDocument(illegalAnchor)).toThrow(/出手点超出范围/);
  });
});
