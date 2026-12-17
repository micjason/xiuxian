import { randomInt as cryptoRandomInt } from "node:crypto";
import type { Tx } from "../../db/tx.js";
import { advanceWaves, waveCycle, type WaveCycle } from "../combat/wave.js";
import type { CombatSkill } from "../combat/battle.js";
import type { RageRule } from "../combat/rating.js";
import { dropMultsOf, rollMonsterKillDrop } from "../content/monster-drops.js";
import type { StageMonster } from "../content/combat-types.js";
import type { ContentSnapshot } from "../content/validate.js";
import type { GameRules } from "../content/rules.js";
import { orderedStages, type StageAccess } from "../content/stage-order.js";
import { grantItem } from "./bag.js";
import { resolveSeedDrops, rollSeedDropsForKill, seedDropsOf } from "../content/seed-drops.js";
import { rollDropTable } from "../content/roll-drops.js";
import { tuningOf } from "../content/tuning.js";

type World = ContentSnapshot & { version: number };
type Stage = ContentSnapshot["stages"][number];
type RandomInt = (min: number, max: number) => number;

/**
 * 结算时掷骰用的随机数来源。结算在很多入口都会发生（GET /me/state、/me、各种操作前后），
 * 一个个传参数太散，所以放在模块里，由 app.ts 在启动时用注入的 randomInt 设置；测试里注入固定序列即可。
 */
let waveRandom: RandomInt = (min, max) => cryptoRandomInt(min, max);
export function setWaveRandom(fn: RandomInt): void {
  waveRandom = fn;
}
/** 结算里别的掷骰（自动挑战首领的奖励）也用同一个来源。 */
export const waveRandomInt: RandomInt = (min, max) => waveRandom(min, max);

/** 可以刷怪的关卡（按游戏顺序）：启用、配了普通怪、已解锁且境界够（stage-order.ts 的 stageAccessList）。 */
export function farmableStages(world: World, access: StageAccess[]): Stage[] {
  const playable = new Set(access.filter((row) => row.playable).map((row) => row.slug));
  return orderedStages(world).filter((stage) => playable.has(stage.slug) && (stage.monsters?.length ?? 0) > 0);
}

/**
 * 现在在哪个关卡刷怪：玩家选过（idleStageSlug）且还能进就用它，否则用能进的最后一关（突破、打赢首领后自动往前走）。
 * 没有可刷的关卡就返回 null（这个世界没配普通怪，或者玩家境界太低）。
 */
export function resolveFarmStage(world: World, access: StageAccess[], idleStageSlug: string | null): Stage | null {
  const candidates = farmableStages(world, access);
  if (candidates.length === 0) {
    return null;
  }
  const chosen = idleStageSlug ? candidates.find((stage) => stage.slug === idleStageSlug) : undefined;
  return chosen ?? candidates[candidates.length - 1] ?? null;
}

export type WaveDrop = {
  itemSlug: string;
  quality: string | null;
  /** 行囊满，新掉落的白/绿直接分解成了强化经验。 */
  decomposed: boolean;
  /** 行囊满且腾不出格子（或自动分解关着），这件没掉。 */
  dropped: boolean;
  /** 为了放下这件蓝/紫，分解了包里的几件白/绿。 */
  freed: { itemSlug: string; enhanceExp: number }[];
  enhanceExp: number;
  /** 这件来自关卡的指定掉落（不是随机掉落）。 */
  designated?: boolean;
  /** 这件来自洞府种子掉落。 */
  seed?: boolean;
  /** 这件来自离线挂机掉落表（idleDropTableSlug）。 */
  idle?: boolean;
  quantity?: number;
};

export type WaveSettlement = {
  /** 这次结算是不是在线（距离上次结算不超过 onlineGapSeconds）。 */
  online: boolean;
  stageSlug: string | null;
  monsterName: string | null;
  kills: number;
  deaths: number;
  killCultivation: number;
  drops: WaveDrop[];
  bagFull: boolean;
  progress: number;
  deathsInRow: number;
  /** 第四批：这次结算里打完了几波（挂机刷首领按波数算）。 */
  wavesCompleted: number;
};

export const EMPTY_WAVES: WaveSettlement = { online: false, stageSlug: null, monsterName: null, kills: 0, deaths: 0, killCultivation: 0, drops: [], bagFull: false, progress: 0, deathsInRow: 0, wavesCompleted: 0 };

/**
 * 第四批：从「当前波次已进行 progress 秒」再过 seconds 秒，打完了几整波（和 advanceWaves 的整波数一致；
 * 3 秒一次的轮询和一次性算出来的总波数相同）。离线时 progress 传 0（离线不推进波次，只按时长折算波数）。
 */
export function wavesCompletedIn(progress: number, seconds: number, cycle: WaveCycle): number {
  if (!(cycle.cycleSeconds > 0) || seconds <= 0) {
    return 0;
  }
  const start = Math.min(Math.max(0, progress), cycle.cycleSeconds - 1e-9);
  return Math.floor((start + seconds + 1e-9) / cycle.cycleSeconds);
}

export function cycleFor(
  rules: GameRules,
  stats: { attack: number; defense: number; hp: number; interval: number },
  monster: StageMonster,
  battle: { rage?: RageRule; skills?: CombatSkill[]; companions?: CombatSkill[] } = {},
): WaveCycle {
  return waveCycle(
    { attack: stats.attack, defense: stats.defense, hp: stats.hp, interval: stats.interval },
    { attack: monster.attack, defense: monster.defense, hp: monster.hp, interval: monster.interval },
    {
      waveSize: rules.waveSize,
      transitionSeconds: rules.waveTransitionSeconds,
      reviveSeconds: rules.reviveSeconds,
      defenseConstant: rules.defenseConstant,
      timeLimitSeconds: rules.timeLimitSeconds,
      rage: battle.rage,
      companions: battle.companions,
    },
    battle.skills ?? [],
  );
}

/**
 * 在线 consumedSeconds 秒内的普通怪波次：确定性推进击杀/阵亡（见 combat/wave.ts），
 * 每次击杀给固定修为（整数、不吃功法加成），并按“每只 chanceBp 万分比、品质按区域权重、6 部位等概率”掷装备。
 * 掉落走行囊规则（grantItem）：满包时白/绿直接分解，蓝/紫腾格，腾不出则不掉并标记 bagFull。
 */
export async function settleWaves(
  tx: Tx,
  world: World,
  playerId: string,
  input: {
    rules: GameRules;
    stage: Stage;
    stats: { attack: number; defense: number; hp: number; interval: number };
    progress: number;
    deathsInRow: number;
    consumedSeconds: number;
    capacity: number;
    now: Date;
    battle?: { rage?: RageRule; skills?: CombatSkill[]; companions?: CombatSkill[] };
  },
): Promise<WaveSettlement> {
  const monster = input.stage.monsters?.[0];
  if (!monster) {
    return { ...EMPTY_WAVES, online: true };
  }
  const cycle = cycleFor(input.rules, input.stats, monster, input.battle);
  const advance = advanceWaves(input.progress, input.consumedSeconds, cycle, input.deathsInRow);
  const wavesCompleted = wavesCompletedIn(input.progress, input.consumedSeconds, cycle);
  const drops: WaveDrop[] = [];
  let bagFull = false;
  // 掉落的装备阶：关卡所属境界的大境界（炼气关刷炼气阶装备）。
  const majorKey = world.realms.find((row) => row.sortOrder === input.stage.requiredRealmOrder)?.majorKey ?? null;
  if (advance.kills > 0 && majorKey) {
    const multOf = dropMultsOf(world.items, world.realms);
    for (let index = 0; index < advance.kills; index += 1) {
      const rolled = rollMonsterKillDrop(majorKey, input.stage.monsterDrop, waveRandom, multOf);
      if (!rolled || !world.items.some((item) => item.slug === rolled.slug)) {
        continue;
      }
      const granted = await grantItem(tx, world, playerId, rolled.slug, 1, `wave:${input.stage.slug}`, input.now, {
        capacity: input.capacity,
      });
      drops.push({
        itemSlug: rolled.slug,
        quality: rolled.quality,
        decomposed: granted.decomposed > 0,
        dropped: granted.dropped > 0,
        freed: granted.freed,
        enhanceExp: granted.enhanceExp,
      });
      if (granted.dropped > 0) {
        bagFull = true;
      }
    }
  }
  // 指定掉落（普通怪每只）：和随机掉落同时生效，每条单独按概率抽；走同样的行囊规则。
  const designated = (input.stage.designatedDrops ?? []).filter((row) => row.trigger === "monster" && row.chanceBp > 0 && world.items.some((item) => item.slug === row.itemSlug));
  if (advance.kills > 0 && designated.length > 0) {
    for (let index = 0; index < advance.kills; index += 1) {
      for (const row of designated) {
        if (waveRandom(0, 10000) >= row.chanceBp) {
          continue;
        }
        const definition = world.items.find((item) => item.slug === row.itemSlug);
        const granted = await grantItem(tx, world, playerId, row.itemSlug, row.count, `wave:${input.stage.slug}`, input.now, {
          capacity: input.capacity,
          grant: { source: "stage_drop", sourceRef: input.stage.slug },
        });
        drops.push({
          itemSlug: row.itemSlug,
          quality: definition?.quality ?? null,
          decomposed: granted.decomposed > 0,
          dropped: granted.dropped > 0,
          freed: granted.freed,
          enhanceExp: granted.enhanceExp,
          designated: true,
        });
        if (granted.dropped > 0) {
          bagFull = true;
        }
      }
    }
  }
  // 洞府种子掉落：每只击杀独立掷；材料可堆叠，满包也照发（grantItem）。
  if (advance.kills > 0) {
    const effective = (
      input.stage.seedDrops ??
      resolveSeedDrops(input.stage.seedDropsOverride ?? null, seedDropsOf(tuningOf(world.globals.tuning).seedDrops))
    ).filter((row) => row.chanceBp > 0 && world.items.some((item) => item.slug === row.itemSlug));
    for (let index = 0; index < advance.kills; index += 1) {
      for (const rolled of rollSeedDropsForKill(effective, waveRandom)) {
        const definition = world.items.find((item) => item.slug === rolled.itemSlug);
        const granted = await grantItem(tx, world, playerId, rolled.itemSlug, rolled.quantity, `wave:${input.stage.slug}`, input.now, {
          capacity: input.capacity,
          grant: { source: "stage_drop", sourceRef: input.stage.slug },
        });
        drops.push({
          itemSlug: rolled.itemSlug,
          quality: definition?.quality ?? null,
          decomposed: granted.decomposed > 0,
          dropped: granted.dropped > 0,
          freed: granted.freed,
          enhanceExp: granted.enhanceExp,
          seed: true,
          quantity: rolled.quantity,
        });
        if (granted.dropped > 0) {
          bagFull = true;
        }
      }
    }
  }
  return {
    online: true,
    stageSlug: input.stage.slug,
    monsterName: monster.name,
    kills: advance.kills,
    deaths: advance.deaths,
    killCultivation: advance.kills * monster.killCultivation,
    drops,
    bagFull,
    progress: advance.progress,
    deathsInRow: advance.deathsInRow,
    wavesCompleted,
  };
}

/**
 * 离线时段种子仍按估算击杀发（装备改走 idleDropTableSlug，见 settleOfflineIdleDrops）：按同样的波次节奏估算击杀数，再按生效种子表掷骰。
 * 装备掉落仍仅在线（见 settleLocked 注释）；种子给洞府药园，离线也要能攒。
 */
export async function settleOfflineSeedDrops(
  tx: Tx,
  world: World,
  playerId: string,
  input: {
    rules: GameRules;
    stage: Stage;
    stats: { attack: number; defense: number; hp: number; interval: number };
    countedSeconds: number;
    capacity: number;
    now: Date;
    battle?: { rage?: RageRule; skills?: CombatSkill[]; companions?: CombatSkill[] };
  },
): Promise<WaveDrop[]> {
  const monster = input.stage.monsters?.[0];
  if (!monster || input.countedSeconds <= 0) {
    return [];
  }
  const cycle = cycleFor(input.rules, input.stats, monster, input.battle);
  const advance = advanceWaves(0, input.countedSeconds, cycle, 0);
  if (advance.kills <= 0) {
    return [];
  }
  const effective = (
    input.stage.seedDrops ??
    resolveSeedDrops(input.stage.seedDropsOverride ?? null, seedDropsOf(tuningOf(world.globals.tuning).seedDrops))
  ).filter((row) => row.chanceBp > 0 && world.items.some((item) => item.slug === row.itemSlug));
  if (effective.length === 0) {
    return [];
  }
  const drops: WaveDrop[] = [];
  for (let index = 0; index < advance.kills; index += 1) {
    for (const rolled of rollSeedDropsForKill(effective, waveRandom)) {
      const definition = world.items.find((item) => item.slug === rolled.itemSlug);
      await grantItem(tx, world, playerId, rolled.itemSlug, rolled.quantity, `wave:${input.stage.slug}`, input.now, {
        capacity: input.capacity,
        grant: { source: "stage_drop", sourceRef: input.stage.slug },
      });
      drops.push({
        itemSlug: rolled.itemSlug,
        quality: definition?.quality ?? null,
        decomposed: false,
        dropped: false,
        freed: [],
        enhanceExp: 0,
        seed: true,
        quantity: rolled.quantity,
      });
    }
  }
  return drops;
}

/**
 * 离线等效击杀：计入秒数 ÷ 一波周期秒数，余数携带到下次结算。
 * 不额外 ×0.5；离线上限由 settleTicks 的 offlineCapSeconds 管。
 */
export function idleEquivalentKills(
  countedSeconds: number,
  waveCycleSeconds: number,
  remainderSeconds = 0,
): { kills: number; remainderSeconds: number } {
  if (!(waveCycleSeconds > 0) || !(countedSeconds >= 0)) {
    return { kills: 0, remainderSeconds: Math.max(0, remainderSeconds) };
  }
  const total = Math.max(0, remainderSeconds) + countedSeconds;
  const kills = Math.floor(total / waveCycleSeconds);
  return { kills, remainderSeconds: total - kills * waveCycleSeconds };
}

/**
 * 离线挂机掉装：按等效击杀次数掷关卡 idleDropTableSlug；装备+材料都发。
 * 满包时装备按行囊规则跳过并标记 bagFull（材料可堆叠仍发）。
 * 余数写回 progress，下次离线/在线接着算。
 */
export async function settleOfflineIdleDrops(
  tx: Tx,
  world: World,
  playerId: string,
  input: {
    rules: GameRules;
    stage: Stage;
    stats: { attack: number; defense: number; hp: number; interval: number };
    countedSeconds: number;
    remainderSeconds: number;
    capacity: number;
    now: Date;
    battle?: { rage?: RageRule; skills?: CombatSkill[]; companions?: CombatSkill[] };
  },
): Promise<{ kills: number; drops: WaveDrop[]; bagFull: boolean; progress: number }> {
  const monster = input.stage.monsters?.[0];
  if (!monster || input.countedSeconds <= 0) {
    return { kills: 0, drops: [], bagFull: false, progress: Math.max(0, input.remainderSeconds) };
  }
  const cycle = cycleFor(input.rules, input.stats, monster, input.battle);
  const { kills, remainderSeconds } = idleEquivalentKills(input.countedSeconds, cycle.cycleSeconds, input.remainderSeconds);
  if (kills <= 0) {
    return { kills: 0, drops: [], bagFull: false, progress: remainderSeconds };
  }
  const table = world.dropTables.find((row) => row.slug === input.stage.idleDropTableSlug);
  const entries = (table?.entries ?? []).filter((entry) => entry.chanceBp > 0 && world.items.some((item) => item.slug === entry.itemSlug));
  const drops: WaveDrop[] = [];
  let bagFull = false;
  if (entries.length === 0) {
    return { kills, drops, bagFull: false, progress: remainderSeconds };
  }
  for (let index = 0; index < kills; index += 1) {
    for (const rolled of rollDropTable(entries, waveRandom)) {
      const definition = world.items.find((item) => item.slug === rolled.itemSlug);
      const granted = await grantItem(tx, world, playerId, rolled.itemSlug, rolled.quantity, `wave:${input.stage.slug}`, input.now, {
        capacity: input.capacity,
        grant: { source: "stage_drop", sourceRef: input.stage.slug },
      });
      drops.push({
        itemSlug: rolled.itemSlug,
        quality: definition?.quality ?? null,
        decomposed: granted.decomposed > 0,
        dropped: granted.dropped > 0,
        freed: granted.freed,
        enhanceExp: granted.enhanceExp,
        idle: true,
        quantity: rolled.quantity,
      });
      if (granted.dropped > 0) {
        bagFull = true;
      }
    }
  }
  return { kills, drops, bagFull, progress: remainderSeconds };
}
