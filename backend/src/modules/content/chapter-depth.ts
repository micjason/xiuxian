/**
 * 把元婴到大乘补成每章 6 个首领，给全部章节写上机制，并把空着的突破闸挂到对应首领上。
 * 已有关卡和已经填过的机制不覆盖。
 */
import { eq } from "drizzle-orm";
import { contentChapters, contentRealms, contentStages, type StageBoss } from "../../db/schema.js";
import type { StageMonster } from "./combat-types.js";
import type { Db } from "../operations/record.js";
import { BOSS_TRIALS, CHAPTER_TRIAL, type BossTrialKind } from "../combat/boss-trial.js";
import { bumpContentVersion } from "./snapshot.js";

type Extra = {
  chapter: string;
  prefix: string;
  realmOrder: number;
  finaleGate: string;
  stages: { slug: string; name: string; boss: string; art: string }[];
};

const EXTRAS: Extra[] = [
  {
    chapter: "zixiao",
    prefix: "yuanying",
    realmOrder: 10,
    finaleGate: "yuanying_3",
    stages: [
      { slug: "yuanying_4", name: "紫霄秘境·四", boss: "噬婴鬼母", art: "ghost" },
      { slug: "yuanying_5", name: "紫霄秘境·五", boss: "紫府魔胎", art: "ghost_elder" },
      { slug: "yuanying_6", name: "紫霄秘境·六", boss: "元婴魔尊", art: "ghost_elder" },
    ],
  },
  {
    chapter: "shenyou",
    prefix: "huashen",
    realmOrder: 13,
    finaleGate: "huashen_3",
    stages: [
      { slug: "huashen_4", name: "神游泽·四", boss: "泽中星傀", art: "bone_golem" },
      { slug: "huashen_5", name: "神游泽·五", boss: "神游魔将", art: "lava_lizard" },
      { slug: "huashen_6", name: "神游泽·六", boss: "泽心天魔", art: "fire_crow" },
    ],
  },
  {
    chapter: "taixu",
    prefix: "lianxu",
    realmOrder: 16,
    finaleGate: "lianxu_3",
    stages: [
      { slug: "lianxu_4", name: "太虚谷·四", boss: "虚空甲士", art: "bone_golem" },
      { slug: "lianxu_5", name: "太虚谷·五", boss: "裂空魔将", art: "wolf" },
      { slug: "lianxu_6", name: "太虚谷·六", boss: "太虚魔尊", art: "fire_jiao" },
    ],
  },
  {
    chapter: "hedao",
    prefix: "heti",
    realmOrder: 19,
    finaleGate: "heti_3",
    stages: [
      { slug: "heti_4", name: "合道峰·四", boss: "双生魔婴", art: "ghost" },
      { slug: "heti_5", name: "合道峰·五", boss: "合道血魔", art: "bat" },
      { slug: "heti_6", name: "合道峰·六", boss: "阴阳魔尊", art: "ghost_elder" },
    ],
  },
  {
    chapter: "daluo",
    prefix: "dacheng",
    realmOrder: 22,
    finaleGate: "dacheng_3",
    stages: [
      { slug: "dacheng_4", name: "大罗天·四", boss: "罗天魔将", art: "bone_golem" },
      { slug: "dacheng_5", name: "大罗天·五", boss: "仙域魔主", art: "lava_lizard" },
      { slug: "dacheng_6", name: "大罗天·六", boss: "大罗魔尊", art: "fire_jiao" },
    ],
  },
];

const SCALE = [1.12, 1.28, 1.45];

function scale(value: number, mul: number): number {
  return Math.max(1, Math.round(value * mul));
}

export async function installChapterDepth(db: Db): Promise<{ stages: number; trials: number; gates: number; changed: boolean }> {
  let changed = false;
  let stagesAdded = 0;
  let trials = 0;
  let gates = 0;
  const chapters = await db.select().from(contentChapters);
  const chapterSlug = new Set(chapters.map((row) => row.slug));
  const existing = await db.select().from(contentStages);
  const bySlug = new Map(existing.map((row) => [row.slug, row]));
  const pending: (typeof contentStages.$inferInsert)[] = [];

  for (const block of EXTRAS) {
    if (!chapterSlug.has(block.chapter)) continue;
    const anchor = bySlug.get(`${block.prefix}_3`);
    if (!anchor) continue;
    const anchorBoss = anchor.bosses?.[0];
    const anchorMonster = anchor.monsters?.[0];
    let sort = anchor.sortOrder;
    for (const [index, stage] of block.stages.entries()) {
      const found = bySlug.get(stage.slug);
      if (found) {
        sort = found.sortOrder;
        continue;
      }
      sort += 1;
      const mul = SCALE[index] ?? 1.45;
      const monster: StageMonster = {
        name: `${stage.boss}的残影`,
        attack: scale(anchorMonster?.attack ?? anchor.bossAttack, mul * 0.45),
        defense: scale(anchorMonster?.defense ?? anchor.bossDefense, mul * 0.7),
        hp: scale(anchorMonster?.hp ?? anchor.bossHp, mul * 0.35),
        interval: anchorMonster?.interval ?? anchor.bossInterval,
        killCultivation: anchorMonster?.killCultivation ?? 1,
        artKey: stage.art,
      };
      const boss: StageBoss = {
        name: stage.boss,
        attack: scale(anchorBoss?.attack ?? anchor.bossAttack, mul),
        defense: scale(anchorBoss?.defense ?? anchor.bossDefense, mul),
        hp: scale(anchorBoss?.hp ?? anchor.bossHp, mul),
        interval: anchorBoss?.interval ?? anchor.bossInterval,
        drops: [],
        artKey: anchorBoss?.artKey || `boss_${stage.art}`,
        firstClear: anchorBoss?.firstClear ?? [{ kind: "gear", count: 1 }],
        repeat: anchorBoss?.repeat ?? { gear: true, extras: [] },
        rules: { statMode: "manual" },
        trial: BOSS_TRIALS[CHAPTER_TRIAL[block.chapter] ?? "plain"],
      };
      const row = {
        slug: stage.slug,
        displayName: stage.name,
        chapterSlug: block.chapter,
        sortOrder: sort,
        nextStageSlug: null,
        requiredRealmOrder: block.realmOrder,
        recommendedPower: anchor.recommendedPower ? scale(anchor.recommendedPower, mul) : null,
        bossName: boss.name,
        bossAttack: boss.attack,
        bossDefense: boss.defense,
        bossHp: boss.hp,
        bossInterval: boss.interval,
        bosses: [boss],
        monsters: [monster],
        monsterDrop: anchor.monsterDrop,
        designatedDrops: [],
        bossDropTableSlug: anchor.bossDropTableSlug,
        idleDropTableSlug: anchor.idleDropTableSlug,
        firstClearDropTableSlug: anchor.firstClearDropTableSlug,
        enabled: true,
      };
      pending.push(row);
    }
  }

  for (const row of pending) {
    await db.insert(contentStages).values(row);
    stagesAdded += 1;
    changed = true;
  }

  const fresh = await db.select().from(contentStages);
  for (const stage of fresh) {
    const kind: BossTrialKind | undefined = stage.chapterSlug ? CHAPTER_TRIAL[stage.chapterSlug] : undefined;
    if (!kind) continue;
    const bosses = stage.bosses ?? [];
    if (bosses.length === 0) continue;
    if (bosses[0]?.trial?.kind) continue;
    const next = bosses.map((boss, index) => (index === 0 ? { ...boss, trial: BOSS_TRIALS[kind] } : boss));
    await db.update(contentStages).set({ bosses: next, bossName: next[0]?.name ?? stage.bossName }).where(eq(contentStages.slug, stage.slug));
    trials += 1;
    changed = true;
  }

  const realms = await db.select().from(contentRealms);
  for (const realm of realms) {
    if (realm.requiredStageSlug) continue;
    const finale = EXTRAS.find((block) => block.finaleGate === realm.slug);
    const target = finale ? finale.stages[finale.stages.length - 1]?.slug : realm.slug;
    if (!target || !fresh.some((stage) => stage.slug === target)) continue;
    await db.update(contentRealms).set({ requiredStageSlug: target }).where(eq(contentRealms.slug, realm.slug));
    gates += 1;
    changed = true;
  }

  if (changed) await bumpContentVersion(db);
  return { stages: stagesAdded, trials, gates, changed };
}
