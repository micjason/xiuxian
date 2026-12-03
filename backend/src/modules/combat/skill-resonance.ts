import type { CombatSkill, SkillEffect } from "./battle.js";

/** 两门同流派同时运转时，追加在该流派第一门会出手的技能上。养心的共鸣在属性结算里，不在这里。 */
export const SCHOOL_RESONANCE: Record<string, SkillEffect> = {
  jinsha: { kind: "defense_down", valueBp: 2000, durationSeconds: 4 },
  chiyan: { kind: "attack_up", valueBp: 2000, durationSeconds: 4 },
  hanbing: { kind: "defense_down", valueBp: 1500, durationSeconds: 4 },
  leiting: { kind: "attack_up", valueBp: 2500, durationSeconds: 3 },
  qingmu: { kind: "heal", valueBp: 800 },
  xuanjia: { kind: "shield", valueBp: 2000, durationSeconds: 5 },
  fengxing: { kind: "attack_up", valueBp: 1500, durationSeconds: 3 },
};

/** 两门养心同时运转时，修炼速度额外增加的万分比。 */
export const YANGXIN_RESONANCE_BP = 500;

export const SCHOOL_HINTS: Record<string, { name: string; hint: string }> = {
  yangxin: { name: "养心", hint: "两门养心同时运转：修炼速度额外 +5%。" },
  jinsha: { name: "金煞", hint: "两门金煞同时运转：施放时再破甲 20%，持续 4 秒。" },
  chiyan: { name: "赤炎", hint: "两门赤炎同时运转：施放时攻击提高 20%，持续 4 秒。" },
  hanbing: { name: "寒冰", hint: "两门寒冰同时运转：施放时再破甲 15%，持续 4 秒。" },
  leiting: { name: "雷霆", hint: "两门雷霆同时运转：施放时攻击提高 25%，持续 3 秒。" },
  qingmu: { name: "青木", hint: "两门青木同时运转：施放时额外回复 8% 气血。" },
  xuanjia: { name: "玄甲", hint: "两门玄甲同时运转：施放时额外获得 20% 气血的护盾。" },
  fengxing: { name: "风行", hint: "两门风行同时运转：施放时攻击提高 15%，持续 3 秒。" },
};

export function comboHintOf(school: string | null | undefined): string {
  if (!school) return "";
  return SCHOOL_HINTS[school]?.hint ?? "";
}

export function applySchoolResonance(skills: CombatSkill[]): CombatSkill[] {
  const groups = new Map<string, number[]>();
  skills.forEach((skill, index) => {
    const school = skill.school;
    if (!school || !SCHOOL_RESONANCE[school]) {
      return;
    }
    const list = groups.get(school) ?? [];
    list.push(index);
    groups.set(school, list);
  });
  const next = skills.map((skill) => ({ ...skill, effects: skill.effects ? [...skill.effects] : undefined }));
  for (const [school, indexes] of groups) {
    if (indexes.length < 2) {
      continue;
    }
    const effect = SCHOOL_RESONANCE[school];
    if (!effect) {
      continue;
    }
    const target = indexes.find((index) => next[index]?.castMode !== "passive") ?? indexes[0];
    if (target === undefined) {
      continue;
    }
    const skill = next[target];
    if (!skill) {
      continue;
    }
    skill.effects = [...(skill.effects ?? []), effect];
  }
  return next;
}
