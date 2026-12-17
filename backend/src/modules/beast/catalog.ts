/**
 * 灵宠图鉴和养成公式。
 * 规则对齐大道仙途的尸傀：上阵三只并轮流放技能，品阶、境界、星级都加属性，
 * 没上阵的也给一部分，注灵不能超过主人，塑魂不退还，橙红满星才能再带一门功法。
 * 名字、技能和系数是这款游戏自己的。
 */
import type { CombatSkill, SkillEffect } from "../combat/battle.js";

export const DEPLOY_LIMIT = 3;
export const MAX_STAR = 5;
export const BENCH_BP = 4000;
export const UNLOCK_SORT_ORDER = 4;
export const SOUL_XP = 10;
export const SEEK_COST = 40;
export const SEEK_DAILY = 5;
export const YIN_PRICE = 30;
export const YIN_DAILY = 10;
export const COFFIN_MAX = 10;
export const COFFIN_XP_PER_HOUR = 5;
export const COMPANION_EVERY_ATTACKS = 6;
export const STARTER_SLUG = "zifu";

const QUALITY_BP = { green: 10000, blue: 14000, purple: 18000, orange: 24000, red: 32000 } as const;
export const QUALITY_NAME = { green: "绿", blue: "蓝", purple: "紫", orange: "橙", red: "红" } as const;

export type BeastQuality = keyof typeof QUALITY_BP;
export type BeastStats = { attack: number; defense: number; hp: number; speed: number };

export type BeastDef = {
  slug: string;
  name: string;
  quality: BeastQuality;
  role: "guard" | "strike";
  blurb: string;
  skillName: string;
  skillText: string;
  damageMultBp: number;
  effects?: SkillEffect[];
  base: BeastStats;
};

export const BEASTS: BeastDef[] = [
  {
    slug: "shijia",
    name: "石甲童",
    quality: "green",
    role: "guard",
    blurb: "举盾挡在前面，适合先顶住。",
    skillName: "石肤",
    skillText: "短时间给自己套一层护盾。",
    damageMultBp: 4000,
    effects: [{ kind: "shield", valueBp: 1200, durationSeconds: 3 }],
    base: { attack: 4, defense: 10, hp: 80, speed: 0 },
  },
  {
    slug: "qingya",
    name: "青芽侍",
    quality: "green",
    role: "strike",
    blurb: "出手快，伤害浅。",
    skillName: "抽枝",
    skillText: "抽一记，伤害不长。",
    damageMultBp: 7000,
    base: { attack: 8, defense: 3, hp: 40, speed: 2 },
  },
  {
    slug: "xuanjia",
    name: "玄甲卫",
    quality: "blue",
    role: "guard",
    blurb: "比石甲童更扛打。",
    skillName: "玄壁",
    skillText: "抬盾，并压低对手一截防御。",
    damageMultBp: 5000,
    effects: [{ kind: "defense_down", valueBp: 800, durationSeconds: 3 }],
    base: { attack: 6, defense: 14, hp: 110, speed: 0 },
  },
  {
    slug: "shuangren",
    name: "霜刃侍",
    quality: "blue",
    role: "strike",
    blurb: "一刀见血，站不了多久。",
    skillName: "霜切",
    skillText: "补一刀，随后就退。",
    damageMultBp: 9000,
    base: { attack: 12, defense: 4, hp: 50, speed: 3 },
  },
  {
    slug: "zifu",
    name: "紫府客",
    quality: "purple",
    role: "strike",
    blurb: "收服灵宠时送来的第一位。",
    skillName: "紫气",
    skillText: "提一提自己的攻击，再打一下。",
    damageMultBp: 10000,
    effects: [{ kind: "attack_up", valueBp: 800, durationSeconds: 3 }],
    base: { attack: 14, defense: 6, hp: 70, speed: 2 },
  },
  {
    slug: "danxia",
    name: "丹霞侍",
    quality: "orange",
    role: "strike",
    blurb: "满星以后可以再带一门已经学会的功法。",
    skillName: "霞落",
    skillText: "落下一击，窗口很短。",
    damageMultBp: 12000,
    base: { attack: 18, defense: 7, hp: 80, speed: 3 },
  },
  {
    slug: "zhenyue",
    name: "镇岳偶",
    quality: "orange",
    role: "guard",
    blurb: "站得住，满星后也能带功法。",
    skillName: "岳镇",
    skillText: "镇住场面，补一层盾。",
    damageMultBp: 6000,
    effects: [{ kind: "shield", valueBp: 1800, durationSeconds: 3 }],
    base: { attack: 8, defense: 18, hp: 140, speed: 1 },
  },
  {
    slug: "chilian",
    name: "赤炼使",
    quality: "red",
    role: "strike",
    blurb: "品阶最高的一击，同样站不久。",
    skillName: "赤炼",
    skillText: "打出这一场里最重的一下，然后退下。",
    damageMultBp: 15000,
    base: { attack: 24, defense: 8, hp: 90, speed: 4 },
  },
];

const BY_SLUG = new Map(BEASTS.map((row) => [row.slug, row]));

export function beastDef(slug: string): BeastDef | undefined {
  return BY_SLUG.get(slug);
}

export function xpNeed(realmOrder: number): number {
  return 30 * (realmOrder + 1);
}

export function starCost(nextStar: number): { fragments: number; yin: number } {
  const index = nextStar - 1;
  return { fragments: 8 * 2 ** index, yin: 2 * 2 ** index };
}

export function grownStats(def: BeastDef, star: number, realmOrder: number): BeastStats {
  const quality = QUALITY_BP[def.quality] / 10000;
  const stars = 1 + star * 0.15;
  const realm = 1 + realmOrder * 0.08;
  const scale = quality * stars * realm;
  return {
    attack: Math.round(def.base.attack * scale),
    defense: Math.round(def.base.defense * scale),
    hp: Math.round(def.base.hp * scale),
    speed: Math.round(def.base.speed * scale),
  };
}

export function shareStats(stats: BeastStats, deployed: boolean): BeastStats {
  const bp = deployed ? 10000 : BENCH_BP;
  return {
    attack: Math.round(stats.attack * bp / 10000),
    defense: Math.round(stats.defense * bp / 10000),
    hp: Math.round(stats.hp * bp / 10000),
    speed: Math.round(stats.speed * bp / 10000),
  };
}

export function addStats(left: BeastStats, right: BeastStats): BeastStats {
  return {
    attack: left.attack + right.attack,
    defense: left.defense + right.defense,
    hp: left.hp + right.hp,
    speed: left.speed + right.speed,
  };
}

export const EMPTY_STATS: BeastStats = { attack: 0, defense: 0, hp: 0, speed: 0 };

export function extraSkillOpen(def: BeastDef, star: number): boolean {
  return (def.quality === "orange" || def.quality === "red") && star >= MAX_STAR;
}

export function innateSkill(def: BeastDef): CombatSkill {
  const skill: CombatSkill = {
    slug: `beast:${def.slug}`,
    name: def.skillName,
    castMode: "auto",
    castEveryAttacks: COMPANION_EVERY_ATTACKS,
    damageMultBp: def.damageMultBp,
  };
  if (def.effects) skill.effects = def.effects;
  return skill;
}

/** 魂火换境界。到主人的境界就停，多出来的魂火留着。 */
export function pourSoul(realmOrder: number, realmXp: number, fire: number, cap: number): { realmOrder: number; realmXp: number; spent: number } {
  if (fire <= 0 || realmOrder >= cap) return { realmOrder, realmXp, spent: 0 };
  let order = realmOrder;
  let xp = realmXp;
  let left = fire;
  while (left > 0 && order < cap) {
    const need = xpNeed(order);
    if (xp >= need) {
      xp -= need;
      order += 1;
      continue;
    }
    const take = Math.min(left, Math.ceil((need - xp) / SOUL_XP));
    xp += take * SOUL_XP;
    left -= take;
    while (order < cap && xp >= xpNeed(order)) {
      xp -= xpNeed(order);
      order += 1;
    }
  }
  if (order >= cap) xp = 0;
  return { realmOrder: order, realmXp: xp, spent: fire - left };
}

export function pourXp(realmOrder: number, realmXp: number, gain: number, cap: number): { realmOrder: number; realmXp: number } {
  if (gain <= 0 || realmOrder >= cap) return { realmOrder, realmXp: realmOrder >= cap ? 0 : realmXp };
  let order = realmOrder;
  let xp = realmXp + gain;
  while (order < cap && xp >= xpNeed(order)) {
    xp -= xpNeed(order);
    order += 1;
  }
  if (order >= cap) xp = 0;
  return { realmOrder: order, realmXp: xp };
}
