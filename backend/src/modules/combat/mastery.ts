import type { CombatSkill, SkillEffect } from "./battle.js";

export const MASTERY_NAMES = ["入门", "小成", "大成"] as const;

/** 小成把已有战斗效果加强到 1.5 倍。大成加强到 2 倍，并改一条规则。 */
export function applyMastery(skill: CombatSkill, mastery: number): CombatSkill {
  const tier = Math.max(0, Math.min(2, Math.floor(mastery || 0)));
  if (tier === 0) return skill;
  const mul = tier >= 2 ? 2 : 1.5;
  const effects: SkillEffect[] = (skill.effects ?? []).map((effect) => ({ ...effect, valueBp: Math.round(effect.valueBp * mul) }));
  const next: CombatSkill = { ...skill, mastery: tier, effects: effects.length > 0 ? effects : skill.effects };
  if (tier < 2) return next;
  const kinds = new Set(effects.map((effect) => effect.kind));
  if (kinds.has("shield") && !kinds.has("heal")) {
    effects.push({ kind: "heal", valueBp: 600 });
  } else if (kinds.has("heal") && !kinds.has("shield")) {
    effects.push({ kind: "shield", valueBp: 800, durationSeconds: 3 });
  }
  if (kinds.has("defense_down")) {
    next.followUp = true;
    next.damageMultBp = Math.round(skill.damageMultBp * 1.35);
  } else if (kinds.has("attack_up")) {
    next.damageMultBp = Math.round(skill.damageMultBp * 1.25);
  }
  next.effects = effects.length > 0 ? effects : skill.effects;
  return next;
}

export function masteryNote(mastery: number, effects: { kind: string }[] | undefined, cultivateBonusBp: number): string {
  const tier = Math.max(0, Math.min(2, mastery));
  if (tier >= 2) {
    if (effects?.some((effect) => effect.kind === "defense_down")) return "大成：破防更深，并且这一击后再补一次攻击。";
    if (effects?.some((effect) => effect.kind === "shield")) return "大成：护盾更厚，盾破时回一口血。";
    if (effects?.some((effect) => effect.kind === "heal")) return "大成：回复更多，并留下一层护盾。";
    if (cultivateBonusBp > 0) return "大成：修炼加成再提高五成。";
    return "大成：这一击的伤害更高。";
  }
  if (tier === 1) return "小成：当前效果加强五成。再研修一次到大成。";
  if (effects?.some((effect) => effect.kind === "defense_down")) return "入门。小成加强破防，大成会在破防后再补一击。";
  if (effects?.some((effect) => effect.kind === "shield")) return "入门。小成加厚护盾，大成在盾破时回血。";
  if (effects?.some((effect) => effect.kind === "heal")) return "入门。小成加强回复，大成再留一层护盾。";
  if (cultivateBonusBp > 0) return "入门。小成、大成会继续提高这本功法的修炼速度。";
  return "入门。小成加强效果，大成改变打法。";
}
