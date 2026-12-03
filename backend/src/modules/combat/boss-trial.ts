import type { BossTrialConfig } from "./battle.js";

/** 每个大境界一种首领机制。数值只让「不对路」更难，不把关卡做成必须吃丹。 */
export const BOSS_TRIALS = {
  plain: {
    kind: "plain",
    hint: "这一关看攻防能不能在限时内打过。",
    failTimeout: "输出没在限时内打完。",
    failDefeated: "被首领压死了。先补气血或护盾再来。",
  },
  armor: {
    kind: "armor",
    hint: "此妖皮厚，破防功法会明显缩短战斗。",
    failTimeout: "护甲没破开，这场输出进不去。",
    failDefeated: "皮厚的敌人拖得越久越危险。带上破防再来。",
    defenseMul: 1.65,
  },
  regen: {
    kind: "regen",
    hint: "此妖会持续回血，要在回复前打完。",
    failTimeout: "输出被回血抵消了。",
    failDefeated: "磨得太久，回血把你耗死了。",
    regenEverySeconds: 8,
    regenBp: 800,
  },
  opener: {
    kind: "opener",
    hint: "开场攻势很猛，先用护盾或回复撑过。",
    failTimeout: "开场过去了，但后面的输出还是不够。",
    failDefeated: "开场被压死，护盾没接上。",
    openerSeconds: 8,
    openerMul: 1.45,
  },
  ward: {
    kind: "ward",
    hint: "先有一层厚护盾，破防或更快的出手能把盾打破。",
    failTimeout: "护盾没打破，限时到了。",
    failDefeated: "盾还在的时候你先倒下了。",
    wardBp: 2500,
  },
} as const satisfies Record<string, BossTrialConfig>;

export type BossTrialKind = keyof typeof BOSS_TRIALS;

/** 章节对应的机制。炼气教学，筑基破防，金丹回血，元婴开场，化神以后护盾或回血轮换。 */
export const CHAPTER_TRIAL: Record<string, BossTrialKind> = {
  heifeng: "plain",
  youming: "armor",
  chiyan: "regen",
  zixiao: "opener",
  shenyou: "ward",
  taixu: "armor",
  hedao: "regen",
  daluo: "ward",
};

export function bossTrialConfig(raw: unknown): BossTrialConfig | null {
  if (!raw || typeof raw !== "object") return null;
  const kind = (raw as { kind?: unknown }).kind;
  if (typeof kind !== "string" || !(kind in BOSS_TRIALS)) return null;
  return { ...BOSS_TRIALS[kind as BossTrialKind], ...(raw as BossTrialConfig), kind: kind as BossTrialConfig["kind"] };
}
