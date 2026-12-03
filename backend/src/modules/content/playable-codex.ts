/**
 * 八个大境界各一套套装，以及可学习、可运转、会在战斗里生效的技能目录。
 * 服务器启动时写入现有内容表；已经填过的行不覆盖，避免冲掉后台改过的数值。
 */
import { eq } from "drizzle-orm";
import { contentGearSets, contentItems, contentSkills, contentStages } from "../../db/schema.js";
import type { Db } from "../operations/record.js";
import type { SkillEffect } from "../combat/battle.js";
import { SCHOOL_HINTS } from "../combat/skill-resonance.js";
import type { SkillFxType } from "./skill-fx.js";
import type { DesignatedDrop, SetTier } from "./combat-types.js";
import { bumpContentVersion } from "./snapshot.js";

type Slot = "weapon" | "helmet" | "clothes" | "gloves" | "shoes" | "accessory";

const SLOTS: { key: Slot; suffix: string }[] = [
  { key: "weapon", suffix: "剑" },
  { key: "helmet", suffix: "冠" },
  { key: "clothes", suffix: "袍" },
  { key: "gloves", suffix: "护" },
  { key: "shoes", suffix: "靴" },
  { key: "accessory", suffix: "佩" },
];

type SetSeed = {
  slug: string;
  name: string;
  stage: string;
  majorIndex: number;
  realmOrder: number;
  prefix: string;
  blurb: string;
  tiers: SetTier[];
};

const SETS: SetSeed[] = [
  {
    slug: "set_qingping",
    name: "青萍剑穗",
    stage: "lianqi",
    majorIndex: 0,
    realmOrder: 1,
    prefix: "青萍",
    blurb: "炼气剑修的入门套。两件加快出剑，六件让剑意自己咬上去。",
    tiers: [
      { pieces: 2, stats: [{ stat: "attack", mode: "pct", value: 6 }] },
      { pieces: 4, stats: [{ stat: "speed", mode: "flat", value: 3 }] },
      { pieces: 6, stats: [{ stat: "attack", mode: "pct", value: 10 }] },
    ],
  },
  {
    slug: "set_xuanyan",
    name: "玄岩镇岳",
    stage: "zhuji",
    majorIndex: 1,
    realmOrder: 4,
    prefix: "镇岳",
    blurb: "筑基以岩为甲。两件稳防，四件厚血，六件把护体再抬一截。",
    tiers: [
      { pieces: 2, stats: [{ stat: "defense", mode: "pct", value: 8 }] },
      { pieces: 4, stats: [{ stat: "hp", mode: "pct", value: 8 }] },
      { pieces: 6, stats: [{ stat: "defense", mode: "pct", value: 12 }] },
    ],
  },
  {
    slug: "set_chixia",
    name: "赤霞焚天",
    stage: "jindan",
    majorIndex: 2,
    realmOrder: 7,
    prefix: "赤霞",
    blurb: "金丹火行套。件数越齐，攻势越猛，六件再添一截身法。",
    tiers: [
      { pieces: 2, stats: [{ stat: "attack", mode: "pct", value: 8 }] },
      { pieces: 4, stats: [{ stat: "attack", mode: "pct", value: 6 }] },
      { pieces: 6, stats: [{ stat: "speed", mode: "flat", value: 5 }] },
    ],
  },
  {
    slug: "set_yinghuo",
    name: "紫府婴火",
    stage: "yuanying",
    majorIndex: 3,
    realmOrder: 10,
    prefix: "婴火",
    blurb: "元婴紫府外放。先厚血，再补攻，六件把防御也点着。",
    tiers: [
      { pieces: 2, stats: [{ stat: "hp", mode: "pct", value: 10 }] },
      { pieces: 4, stats: [{ stat: "attack", mode: "pct", value: 8 }] },
      { pieces: 6, stats: [{ stat: "defense", mode: "pct", value: 8 }] },
    ],
  },
  {
    slug: "set_xingdou",
    name: "神游星斗",
    stage: "huashen",
    majorIndex: 4,
    realmOrder: 13,
    prefix: "星斗",
    blurb: "化神神游套。速度是这套的语言，六件时星光会自己抢先手。",
    tiers: [
      { pieces: 2, stats: [{ stat: "speed", mode: "flat", value: 4 }] },
      { pieces: 4, stats: [{ stat: "attack", mode: "pct", value: 8 }] },
      { pieces: 6, stats: [{ stat: "speed", mode: "flat", value: 6 }] },
    ],
  },
  {
    slug: "set_taixu",
    name: "太虚裂空",
    stage: "lianxu",
    majorIndex: 5,
    realmOrder: 16,
    prefix: "裂空",
    blurb: "炼虚以虚空为刃。两件先拉攻击，四件补防，六件攻击再上一层。",
    tiers: [
      { pieces: 2, stats: [{ stat: "attack", mode: "pct", value: 10 }] },
      { pieces: 4, stats: [{ stat: "defense", mode: "pct", value: 8 }] },
      { pieces: 6, stats: [{ stat: "attack", mode: "pct", value: 8 }] },
    ],
  },
  {
    slug: "set_shuangyi",
    name: "合道双仪",
    stage: "heti",
    majorIndex: 6,
    realmOrder: 19,
    prefix: "双仪",
    blurb: "合体阴阳并持。血与防先齐，六件时攻势从两仪里涌出来。",
    tiers: [
      { pieces: 2, stats: [{ stat: "hp", mode: "pct", value: 12 }] },
      { pieces: 4, stats: [{ stat: "defense", mode: "pct", value: 10 }] },
      { pieces: 6, stats: [{ stat: "attack", mode: "pct", value: 8 }] },
    ],
  },
  {
    slug: "set_yilu",
    name: "大罗一炁",
    stage: "dacheng",
    majorIndex: 7,
    realmOrder: 22,
    prefix: "一炁",
    blurb: "大乘只留一口炁。攻击、气血、身法在六件时同时到位。",
    tiers: [
      { pieces: 2, stats: [{ stat: "attack", mode: "pct", value: 12 }] },
      { pieces: 4, stats: [{ stat: "hp", mode: "pct", value: 10 }] },
      { pieces: 6, stats: [{ stat: "speed", mode: "flat", value: 8 }] },
    ],
  },
];

function pieceStats(majorIndex: number, slot: Slot): { attack: number; defense: number; hp: number; speed: number } {
  const scale = 3 ** majorIndex;
  const attack = Math.round(10 * scale);
  const defense = Math.round(5 * scale);
  const hp = Math.round(70 * scale);
  const speed = 2 + majorIndex;
  switch (slot) {
    case "weapon":
      return { attack: attack * 2, defense: 0, hp: 0, speed: 0 };
    case "helmet":
      return { attack: 0, defense, hp, speed: 0 };
    case "clothes":
      return { attack: 0, defense: Math.round(defense * 1.4), hp: Math.round(hp * 1.3), speed: 0 };
    case "gloves":
      return { attack, defense, hp: 0, speed: 0 };
    case "shoes":
      return { attack: 0, defense: 0, hp, speed: speed + 2 };
    case "accessory":
      return { attack, defense: 0, hp: 0, speed };
  }
}

type SkillSeed = {
  slug: string;
  displayName: string;
  role: "heart" | "attack" | "body" | "step";
  rank: "yellow" | "xuan" | "earth" | "heaven";
  school: string;
  realmOrder: number;
  realmName: string;
  prereq?: string;
  prereqName?: string;
  attack?: number;
  defense?: number;
  hp?: number;
  speed?: number;
  cultivate?: number;
  fx: SkillFxType;
  every?: number;
  mult?: number;
  effects?: SkillEffect[];
  effectText: string;
};

const FX: Record<SkillFxType, { type: SkillFxType; primary: string; secondary: string; scale: number }> = {
  slash: { type: "slash", primary: "#F5FBFF", secondary: "#A8E8E0", scale: 1 },
  thunder: { type: "thunder", primary: "#E8D6FF", secondary: "#7B4DFF", scale: 1 },
  fire: { type: "fire", primary: "#FF9F43", secondary: "#E85D4C", scale: 1 },
  heal_circle: { type: "heal_circle", primary: "#5EE1C5", secondary: "#FFE27A", scale: 1 },
  ice: { type: "ice", primary: "#B9F3FF", secondary: "#3D8BFF", scale: 1 },
  wind: { type: "wind", primary: "#D8F5C8", secondary: "#5CB85C", scale: 1 },
  poison: { type: "poison", primary: "#7DDE6A", secondary: "#6B3FA0", scale: 1 },
  gold_light: { type: "gold_light", primary: "#FFD45C", secondary: "#FFE9A0", scale: 1 },
  shield: { type: "shield", primary: "#FFF8EC", secondary: "#E8C872", scale: 1 },
};

function skillText(row: SkillSeed): string {
  const school = SCHOOL_HINTS[row.school]?.name ?? row.school;
  const pre = row.prereqName ? `需先学会「${row.prereqName}」。` : "没有前置。";
  return `${row.effectText}流派：${school}。${SCHOOL_HINTS[row.school]?.hint ?? ""}${row.realmName}可学。${pre}`;
}

/** 至少 30 门。前 9 个 slug 与出厂技能相同，补上效果和流派；其余是新技能。 */
export const CODEX_SKILLS: SkillSeed[] = [
  { slug: "skill_tuna", displayName: "吐纳诀", role: "heart", rank: "yellow", school: "yangxin", realmOrder: 1, realmName: "炼气", cultivate: 500, fx: "heal_circle", mult: 4000, effects: [{ kind: "heal", valueBp: 600 }], effectText: "每 4 次攻击回复 6% 气血，并提高修炼速度。" },
  { slug: "skill_liekong", displayName: "裂空斩", role: "attack", rank: "yellow", school: "jinsha", realmOrder: 1, realmName: "炼气", attack: 800, fx: "slash", mult: 14000, effects: [{ kind: "defense_down", valueBp: 2500, durationSeconds: 4 }], effectText: "每 4 次攻击打出裂空，伤害更高，并降低目标防御。" },
  { slug: "skill_leiting", displayName: "雷霆诀", role: "attack", rank: "yellow", school: "leiting", realmOrder: 1, realmName: "炼气", attack: 800, fx: "thunder", mult: 16000, effects: [{ kind: "attack_up", valueBp: 1800, durationSeconds: 3 }], effectText: "落雷比普攻更重，并短时间提高自己的攻击。" },
  { slug: "skill_hanbing", displayName: "寒冰刺", role: "attack", rank: "yellow", school: "hanbing", realmOrder: 1, realmName: "炼气", attack: 700, fx: "ice", mult: 13000, effects: [{ kind: "defense_down", valueBp: 2000, durationSeconds: 4 }], effectText: "冰刺附在攻击上，压低目标防御。" },
  { slug: "skill_duwu", displayName: "毒雾术", role: "attack", rank: "yellow", school: "qingmu", realmOrder: 1, realmName: "炼气", attack: 600, fx: "poison", mult: 11000, effects: [{ kind: "defense_down", valueBp: 1500, durationSeconds: 4 }], effectText: "毒雾缠上目标，削掉一截防御。" },
  { slug: "skill_huti", displayName: "护体罡气", role: "body", rank: "yellow", school: "xuanjia", realmOrder: 1, realmName: "炼气", defense: 800, fx: "shield", mult: 4000, effects: [{ kind: "shield", valueBp: 2500, durationSeconds: 4 }], effectText: "出招时张起护盾，并提高防御。" },
  { slug: "skill_bufeng", displayName: "步风诀", role: "step", rank: "yellow", school: "fengxing", realmOrder: 1, realmName: "炼气", speed: 4, fx: "wind", every: 3, mult: 10000, effects: [{ kind: "attack_up", valueBp: 1000, durationSeconds: 3 }], effectText: "每 3 次攻击踏出一步，出手更勤，并略微提高攻击。" },
  { slug: "skill_qingyuan", displayName: "青元诀", role: "heart", rank: "xuan", school: "yangxin", realmOrder: 4, realmName: "筑基", prereq: "skill_tuna", prereqName: "吐纳诀", cultivate: 1500, fx: "wind", mult: 4000, effects: [{ kind: "heal", valueBp: 800 }], effectText: "青元流转，修炼更快，战斗中回复更多气血。" },
  { slug: "skill_guixi", displayName: "归息诀", role: "heart", rank: "yellow", school: "yangxin", realmOrder: 4, realmName: "筑基", prereq: "skill_tuna", prereqName: "吐纳诀", cultivate: 800, fx: "heal_circle", mult: 3000, effects: [{ kind: "heal", valueBp: 500 }, { kind: "shield", valueBp: 800, durationSeconds: 3 }], effectText: "把散掉的气息收回来，少量回复并留一层薄盾。" },
  { slug: "skill_chiyan", displayName: "赤炎掌", role: "attack", rank: "xuan", school: "chiyan", realmOrder: 4, realmName: "筑基", attack: 1000, fx: "fire", mult: 15000, effects: [{ kind: "attack_up", valueBp: 2200, durationSeconds: 4 }], effectText: "掌心吐炎，这一击更疼，并让接下来的攻击变高。" },
  { slug: "skill_pojun", displayName: "破军斩", role: "attack", rank: "xuan", school: "jinsha", realmOrder: 4, realmName: "筑基", prereq: "skill_liekong", prereqName: "裂空斩", attack: 1000, fx: "slash", mult: 15000, effects: [{ kind: "defense_down", valueBp: 3000, durationSeconds: 4 }], effectText: "专破甲胄。破防比裂空斩更深。" },
  { slug: "skill_xuanshuang", displayName: "玄霜刺", role: "attack", rank: "xuan", school: "hanbing", realmOrder: 4, realmName: "筑基", prereq: "skill_hanbing", prereqName: "寒冰刺", attack: 900, fx: "ice", mult: 14000, effects: [{ kind: "defense_down", valueBp: 2500, durationSeconds: 4 }], effectText: "霜气比寒冰刺更厚，破防更稳。" },
  { slug: "skill_qingmu", displayName: "青木引", role: "body", rank: "xuan", school: "qingmu", realmOrder: 4, realmName: "筑基", prereq: "skill_duwu", prereqName: "毒雾术", defense: 400, fx: "heal_circle", mult: 5000, effects: [{ kind: "heal", valueBp: 1200 }], effectText: "以木气养身，施放时回复一截气血。" },
  { slug: "skill_xuanjia", displayName: "玄甲功", role: "body", rank: "xuan", school: "xuanjia", realmOrder: 4, realmName: "筑基", prereq: "skill_huti", prereqName: "护体罡气", defense: 1000, fx: "shield", mult: 4000, effects: [{ kind: "shield", valueBp: 3000, durationSeconds: 4 }], effectText: "玄甲比罡气更厚，护盾按气血的三成来。" },
  { slug: "skill_yingbu", displayName: "影步", role: "step", rank: "xuan", school: "fengxing", realmOrder: 4, realmName: "筑基", prereq: "skill_bufeng", prereqName: "步风诀", speed: 6, fx: "wind", every: 3, mult: 11000, effects: [{ kind: "attack_up", valueBp: 1200, durationSeconds: 3 }], effectText: "影子先一步落地，出手间隔更短。" },
  { slug: "skill_zifu", displayName: "紫府金章", role: "heart", rank: "earth", school: "yangxin", realmOrder: 7, realmName: "金丹", prereq: "skill_qingyuan", prereqName: "青元诀", cultivate: 3000, fx: "gold_light", mult: 4000, effects: [{ kind: "heal", valueBp: 1000 }, { kind: "shield", valueBp: 1000, durationSeconds: 3 }], effectText: "金章护住心神，修炼大幅加快，战斗里回复并留盾。" },
  { slug: "skill_ningshen", displayName: "凝神诀", role: "heart", rank: "xuan", school: "yangxin", realmOrder: 7, realmName: "金丹", prereq: "skill_qingyuan", prereqName: "青元诀", cultivate: 2200, fx: "gold_light", mult: 3000, effects: [{ kind: "heal", valueBp: 700 }], effectText: "凝神之后，修炼和回复一起变稳。" },
  { slug: "skill_fenxin", displayName: "焚心掌", role: "attack", rank: "xuan", school: "chiyan", realmOrder: 7, realmName: "金丹", prereq: "skill_chiyan", prereqName: "赤炎掌", attack: 1200, fx: "fire", mult: 17000, effects: [{ kind: "attack_up", valueBp: 2800, durationSeconds: 4 }], effectText: "火从心里烧出来，增攻比赤炎掌更高。" },
  { slug: "skill_jinsui", displayName: "金碎击", role: "attack", rank: "earth", school: "jinsha", realmOrder: 7, realmName: "金丹", prereq: "skill_pojun", prereqName: "破军斩", attack: 1200, fx: "slash", mult: 18000, effects: [{ kind: "defense_down", valueBp: 3500, durationSeconds: 4 }], effectText: "把护甲敲碎。破防是金煞这一档里最深的一击。" },
  { slug: "skill_leiluo", displayName: "雷落诀", role: "attack", rank: "xuan", school: "leiting", realmOrder: 7, realmName: "金丹", prereq: "skill_leiting", prereqName: "雷霆诀", attack: 1100, fx: "thunder", mult: 18000, effects: [{ kind: "attack_up", valueBp: 2200, durationSeconds: 3 }], effectText: "雷从顶上落下，伤害和增攻都压过雷霆诀。" },
  { slug: "skill_huichun", displayName: "回春术", role: "body", rank: "earth", school: "qingmu", realmOrder: 7, realmName: "金丹", prereq: "skill_qingmu", prereqName: "青木引", defense: 600, fx: "heal_circle", mult: 4000, effects: [{ kind: "heal", valueBp: 1800 }], effectText: "春气回流，一次回复近两成气血。" },
  { slug: "skill_jingang", displayName: "金刚罩", role: "body", rank: "earth", school: "xuanjia", realmOrder: 7, realmName: "金丹", prereq: "skill_xuanjia", prereqName: "玄甲功", defense: 1400, fx: "shield", mult: 4000, effects: [{ kind: "shield", valueBp: 4000, durationSeconds: 5 }], effectText: "罩住全身，护盾按四成气血计算。" },
  { slug: "skill_tongming", displayName: "通明功", role: "heart", rank: "earth", school: "yangxin", realmOrder: 10, realmName: "元婴", prereq: "skill_zifu", prereqName: "紫府金章", cultivate: 4500, fx: "gold_light", mult: 4000, effects: [{ kind: "heal", valueBp: 1200 }], effectText: "心神通明，修炼速度进入元婴这一档。" },
  { slug: "skill_lihuo", displayName: "离火咒", role: "attack", rank: "earth", school: "chiyan", realmOrder: 10, realmName: "元婴", prereq: "skill_fenxin", prereqName: "焚心掌", attack: 1400, fx: "fire", mult: 19000, effects: [{ kind: "attack_up", valueBp: 3200, durationSeconds: 4 }], effectText: "离火贴着掌心走，增攻窗口更长。" },
  { slug: "skill_bingfeng", displayName: "冰封诀", role: "attack", rank: "earth", school: "hanbing", realmOrder: 10, realmName: "元婴", prereq: "skill_xuanshuang", prereqName: "玄霜刺", attack: 1100, fx: "ice", mult: 16000, effects: [{ kind: "defense_down", valueBp: 2800, durationSeconds: 4 }, { kind: "shield", valueBp: 1200, durationSeconds: 3 }], effectText: "封住对方的势，同时给自己一层冰盾。" },
  { slug: "skill_tianlei", displayName: "天雷引", role: "attack", rank: "earth", school: "leiting", realmOrder: 10, realmName: "元婴", prereq: "skill_leiluo", prereqName: "雷落诀", attack: 1400, fx: "thunder", mult: 20000, effects: [{ kind: "attack_up", valueBp: 2800, durationSeconds: 3 }], effectText: "把天雷引到剑上，这一击的倍率很高。" },
  { slug: "skill_suodi", displayName: "缩地成寸", role: "step", rank: "earth", school: "fengxing", realmOrder: 10, realmName: "元婴", prereq: "skill_yingbu", prereqName: "影步", speed: 10, fx: "wind", every: 3, mult: 12000, effects: [{ kind: "attack_up", valueBp: 1500, durationSeconds: 3 }], effectText: "一步跨出数丈，速度和攻击节奏一起变快。" },
  { slug: "skill_hunyuan", displayName: "混元心经", role: "heart", rank: "heaven", school: "yangxin", realmOrder: 13, realmName: "化神", prereq: "skill_tongming", prereqName: "通明功", cultivate: 7000, fx: "gold_light", mult: 4000, effects: [{ kind: "heal", valueBp: 1500 }, { kind: "shield", valueBp: 1500, durationSeconds: 4 }], effectText: "混元一口气温养全身，修炼、回复、护盾都在。" },
  { slug: "skill_duanfeng", displayName: "断锋诀", role: "attack", rank: "heaven", school: "jinsha", realmOrder: 13, realmName: "化神", prereq: "skill_jinsui", prereqName: "金碎击", attack: 1600, fx: "slash", mult: 21000, effects: [{ kind: "defense_down", valueBp: 4000, durationSeconds: 4 }], effectText: "断掉对方的锋芒，破防是金煞的终点。" },
  { slug: "skill_yanlong", displayName: "炎龙吐息", role: "attack", rank: "heaven", school: "chiyan", realmOrder: 13, realmName: "化神", prereq: "skill_lihuo", prereqName: "离火咒", attack: 1600, fx: "fire", mult: 22000, effects: [{ kind: "attack_up", valueBp: 3600, durationSeconds: 4 }], effectText: "一口炎息，赤炎流派的最高一击。" },
  { slug: "skill_zijian", displayName: "紫电斩", role: "attack", rank: "heaven", school: "leiting", realmOrder: 13, realmName: "化神", prereq: "skill_tianlei", prereqName: "天雷引", attack: 1600, fx: "thunder", mult: 23000, effects: [{ kind: "attack_up", valueBp: 3200, durationSeconds: 3 }], effectText: "紫电缠刃，雷霆流派的收束技。" },
  { slug: "skill_changsheng", displayName: "长生诀", role: "body", rank: "heaven", school: "qingmu", realmOrder: 13, realmName: "化神", prereq: "skill_huichun", prereqName: "回春术", defense: 800, hp: 800, fx: "heal_circle", mult: 4000, effects: [{ kind: "heal", valueBp: 2200 }], effectText: "木气长生，回复超过两成气血。" },
  { slug: "skill_hanming", displayName: "寒冥引", role: "attack", rank: "heaven", school: "hanbing", realmOrder: 16, realmName: "炼虚", prereq: "skill_bingfeng", prereqName: "冰封诀", attack: 1500, fx: "ice", mult: 20000, effects: [{ kind: "defense_down", valueBp: 3500, durationSeconds: 5 }], effectText: "寒意沉到骨头里，破防持续更久。" },
  { slug: "skill_buqi", displayName: "不灭体", role: "body", rank: "heaven", school: "xuanjia", realmOrder: 16, realmName: "炼虚", prereq: "skill_jingang", prereqName: "金刚罩", defense: 1800, hp: 1000, fx: "shield", mult: 5000, effects: [{ kind: "shield", valueBp: 5000, durationSeconds: 5 }, { kind: "heal", valueBp: 800 }], effectText: "盾破之前几乎不退，护盾按半管气血来，并顺手回一口血。" },
  { slug: "skill_lingkong", displayName: "凌空虚度", role: "step", rank: "heaven", school: "fengxing", realmOrder: 16, realmName: "炼虚", prereq: "skill_suodi", prereqName: "缩地成寸", speed: 14, fx: "wind", every: 3, mult: 14000, effects: [{ kind: "attack_up", valueBp: 1800, durationSeconds: 3 }], effectText: "脚不沾地，风行的终点。速度和攻击节奏都到顶。" },
];

export const CODEX_SETS = SETS;

function bookQuality(rank: SkillSeed["rank"]): string {
  if (rank === "heaven") return "purple";
  if (rank === "earth") return "blue";
  if (rank === "xuan") return "green";
  return "white";
}

/** 把套装、技能书写进当前内容，并把掉落挂到对应境界的三关首领上。 */
export async function installPlayableCodex(db: Db): Promise<{ sets: number; skills: number; changed: boolean }> {
  let changed = false;
  const setRows = await db.select({ slug: contentGearSets.slug }).from(contentGearSets);
  const haveSets = new Set(setRows.map((row) => row.slug));
  for (const set of SETS) {
    if (haveSets.has(set.slug)) continue;
    await db.insert(contentGearSets).values({
      slug: set.slug,
      displayName: set.name,
      description: set.blurb,
      tiers: set.tiers,
    });
    changed = true;
  }

  const itemRows = await db.select({ slug: contentItems.slug }).from(contentItems);
  const haveItems = new Set(itemRows.map((row) => row.slug));
  for (const set of SETS) {
    for (const slot of SLOTS) {
      const slug = `${set.slug}_${slot.key}`;
      if (haveItems.has(slug)) continue;
      const stats = pieceStats(set.majorIndex, slot.key);
      await db.insert(contentItems).values({
        slug,
        displayName: `${set.prefix}${slot.suffix}`,
        description: `${set.name}的${slot.suffix}。${set.blurb}`,
        kind: "equipment",
        quality: set.majorIndex >= 4 ? "orange" : "purple",
        slot: slot.key,
        ...stats,
        requiredRealmOrder: set.realmOrder,
        stackable: false,
        iconKey: "",
        origin: "manual",
        setSlug: set.slug,
        randomDrop: false,
        nameCustom: true,
        descriptionCustom: true,
        enabled: true,
      });
      haveItems.add(slug);
      changed = true;
    }
  }

  const skillRows = await db.select({ slug: contentSkills.slug, school: contentSkills.school, effects: contentSkills.effects }).from(contentSkills);
  const haveSkills = new Map(skillRows.map((row) => [row.slug, row]));
  for (const row of CODEX_SKILLS) {
    const description = skillText(row);
    const values = {
      displayName: row.displayName,
      description,
      role: row.role,
      rank: row.rank,
      attack: row.attack ?? 0,
      defense: row.defense ?? 0,
      hp: row.hp ?? 0,
      speed: row.speed ?? 0,
      cultivateBonusBp: row.cultivate ?? 0,
      requiredRealmOrder: row.realmOrder,
      prerequisiteSkillSlugs: row.prereq ? [row.prereq] : [],
      fxType: row.fx,
      fx: FX[row.fx],
      castMode: "auto" as const,
      castEveryAttacks: row.every ?? 4,
      damageMultBp: row.mult ?? 10000,
      effects: row.effects ?? [],
      school: row.school,
      enabled: true,
    };
    const current = haveSkills.get(row.slug);
    if (!current) {
      await db.insert(contentSkills).values({ slug: row.slug, ...values });
      changed = true;
      continue;
    }
    if (current.school || (current.effects && current.effects.length > 0)) {
      continue;
    }
    await db.update(contentSkills).set(values).where(eq(contentSkills.slug, row.slug));
    changed = true;
  }

  const books = await db.select({ skillSlug: contentItems.skillSlug }).from(contentItems);
  const haveBooks = new Set(books.map((row) => row.skillSlug).filter((slug): slug is string => Boolean(slug)));
  for (const row of CODEX_SKILLS) {
    if (haveBooks.has(row.slug)) continue;
    await db.insert(contentItems).values({
      slug: `book_${row.slug}`,
      displayName: `${row.displayName}技能书`,
      description: `使用后学会「${row.displayName}」。${skillText(row)}已学会时每用一本提升一层（最多 7 层），满层后再使用会转为修为。`,
      kind: "skill_book",
      quality: bookQuality(row.rank),
      stackable: false,
      skillSlug: row.slug,
      iconKey: "book_other",
      enabled: true,
    });
    changed = true;
  }

  const stages = await db.select({ slug: contentStages.slug, designatedDrops: contentStages.designatedDrops }).from(contentStages);
  const byStage = new Map(stages.map((row) => [row.slug, row.designatedDrops ?? []]));
  const extra = new Map<string, DesignatedDrop[]>();
  const push = (stage: string, itemSlug: string, trigger: DesignatedDrop["trigger"], chanceBp: number) => {
    const list = extra.get(stage) ?? [];
    list.push({ itemSlug, trigger, chanceBp, count: 1 });
    extra.set(stage, list);
  };
  for (const set of SETS) {
    const groups: [string, Slot[]][] = [
      [`${set.stage}_1`, ["weapon", "helmet"]],
      [`${set.stage}_2`, ["clothes", "gloves"]],
      [`${set.stage}_3`, ["shoes", "accessory"]],
    ];
    for (const [stage, slots] of groups) {
      for (const slot of slots) {
        const slug = `${set.slug}_${slot}`;
        push(stage, slug, "boss_first", 10000);
        push(stage, slug, "boss_repeat", 4000);
      }
    }
  }
  for (const row of CODEX_SKILLS) {
    const set = SETS.find((item) => item.realmOrder === row.realmOrder);
    if (!set) continue;
    push(`${set.stage}_1`, `book_${row.slug}`, "boss_first", 10000);
    push(`${set.stage}_1`, `book_${row.slug}`, "boss_repeat", 2500);
  }
  for (const [slug, adds] of extra) {
    const current = byStage.get(slug);
    if (!current) continue;
    const seen = new Set(current.map((drop) => `${drop.itemSlug}:${drop.trigger}`));
    const merged = [...current];
    for (const drop of adds) {
      const key = `${drop.itemSlug}:${drop.trigger}`;
      if (seen.has(key) || !haveItems.has(drop.itemSlug) && !drop.itemSlug.startsWith("book_")) continue;
      if (drop.itemSlug.startsWith("book_") && !haveItems.has(drop.itemSlug) && !haveBooks.has(drop.itemSlug.slice(5)) && !CODEX_SKILLS.some((skill) => `book_${skill.slug}` === drop.itemSlug)) {
        continue;
      }
      merged.push(drop);
      seen.add(key);
    }
    if (merged.length !== current.length) {
      await db.update(contentStages).set({ designatedDrops: merged }).where(eq(contentStages.slug, slug));
      changed = true;
    }
  }

  if (changed) {
    await bumpContentVersion(db);
  }
  return { sets: SETS.length, skills: CODEX_SKILLS.length, changed };
}
