import { hitDamage, simulateBattle, type BattleEvent, type BattleSide, type CombatSkill } from "./battle.js";

export type RageRule = { max: number; onAttack: number; onHit: number; damageMultBp: number };

/** 实战默认怒气：每 5 次普攻一次 3 倍强击。评分和试打都算上它。 */
export const DEFAULT_RAGE: RageRule = { max: 100, onAttack: 20, onHit: 10, damageMultBp: 30000 };

/** 主动技能和怒气相对一次普攻多出来的伤害。被动不进这里。 */
export function attackMultiplier(skills: CombatSkill[] = [], rage?: RageRule): number {
  const active = skills.filter((skill) => skill.castMode !== "passive" && skill.damageMultBp > 0);
  let extra = 0;
  if (active.length > 0) {
    const every = active.reduce((sum, skill) => sum + skill.castEveryAttacks, 0) / active.length;
    const mult = active.reduce((sum, skill) => sum + skill.damageMultBp / 10000, 0) / active.length;
    if (every > 0) extra += mult / every;
  }
  if (rage && rage.max > 0 && rage.onAttack > 0 && rage.damageMultBp > 0) {
    extra += rage.damageMultBp / 10000 / (rage.max / rage.onAttack);
  }
  return 1 + extra;
}

export type CombatScores = { dps: number; ehp: number; power: number; coefficient: number };

/**
 * 战斗评分。输出按「打同境参考防御」的每秒伤害（含主动技能和怒气），
 * 生存按有效生命。展示战力是两者的几何平均，血堆高但打不出伤害不会虚高。
 */
export function combatScores(input: {
  attack: number;
  defense: number;
  hp: number;
  interval: number;
  /** 同境参考防御。不传时用自身防御，有效生命就只跟气血走。 */
  realmDefense?: number;
  defenseConstant?: number;
  skills?: CombatSkill[];
  rage?: RageRule;
}): CombatScores {
  const coefficient = Math.max(input.realmDefense ?? input.defenseConstant ?? input.defense, 1);
  const basic = hitDamage(Math.max(input.attack, 0), coefficient, coefficient);
  const dps = (basic * attackMultiplier(input.skills, input.rage)) / Math.max(input.interval, 0.05);
  const ehp = (Math.max(input.hp, 0) * (coefficient + Math.max(input.defense, 0))) / coefficient;
  const power = Math.max(1, Math.round(Math.sqrt(Math.max(dps, 0) * Math.max(ehp, 0))));
  return { dps, ehp, power, coefficient };
}

export function hpLeftRatio(log: BattleEvent[], maxHp: number): number {
  const last = [...log].reverse().find((event) => event.playerHpAfter != null);
  if (!last || !(maxHp > 0)) return 0;
  return Math.max(0, (last.playerHpAfter ?? 0) / maxHp);
}

export type PowerBand = {
  ratio: number;
  power: number;
  win: boolean;
  reason: "win" | "defeated" | "timeout" | "retreat";
  durationSeconds: number;
  hpLeft: number;
};

/** 把面板按比例放大，直到战斗评分落到目标附近。 */
export function scaleToPower<T extends { attack: number; defense: number; hp: number; interval: number }>(
  player: T,
  targetPower: number,
  rage: RageRule = DEFAULT_RAGE,
): T {
  const realmDefense = Math.max(player.defense, 1);
  let low = 0.05;
  let high = 8;
  for (let step = 0; step < 28; step += 1) {
    const mid = (low + high) / 2;
    const power = combatScores({
      attack: player.attack * mid,
      defense: player.defense * mid,
      hp: player.hp * mid,
      interval: player.interval,
      realmDefense,
      rage,
    }).power;
    if (power < targetPower) low = mid;
    else high = mid;
  }
  const scale = (low + high) / 2;
  return { ...player, attack: player.attack * scale, defense: player.defense * scale, hp: player.hp * scale };
}

const STEADY = () => 1;

/**
 * 用和正式战斗同一个模拟器，看 80% / 100% / 120% 推荐战力的胜负。
 * 推荐战力就是这名角色现在的战斗评分。
 */
export function powerBands(
  player: BattleSide,
  boss: BattleSide,
  config: { timeLimitSeconds: number; defenseConstant: number; rage?: RageRule },
  skills: CombatSkill[] = [],
): PowerBand[] {
  const rage = config.rage ?? DEFAULT_RAGE;
  const realmDefense = Math.max(player.defense, boss.defense, 1);
  const base = combatScores({ ...player, realmDefense, skills, rage }).power;
  return [0.8, 1, 1.2].map((ratio) => {
    const scaled = scaleToPower(player, Math.max(1, base * ratio), rage);
    const fight = simulateBattle(scaled, boss, { ...config, rage, random: STEADY }, skills);
    return {
      ratio,
      power: combatScores({ ...scaled, realmDefense, skills, rage }).power,
      win: fight.win,
      reason: fight.reason,
      durationSeconds: fight.durationSeconds,
      hpLeft: fight.win ? hpLeftRatio(fight.log, scaled.hp) : 0,
    };
  });
}

export type TunedBoss = { boss: BattleSide; playerPower: number };

/**
 * 按参考角色反推首领：防御和出手跟参考角色同境，攻击和气血搜到
 * 「评分相等时约 25 秒取胜、剩两到四成血」。
 */
function bandOk(player: { attack: number; defense: number; hp: number; interval: number }, boss: BattleSide, timeLimitSeconds: number, rage: RageRule): boolean {
  const config = { timeLimitSeconds, defenseConstant: 1, rage, random: STEADY };
  const even = simulateBattle(player, boss, config);
  const left = even.win ? hpLeftRatio(even.log, player.hp) : 0;
  if (!even.win || even.durationSeconds < 20 || even.durationSeconds > 30 || left < 0.2 || left > 0.4) return false;
  const realmDefense = Math.max(player.defense, 1);
  const power = combatScores({ ...player, realmDefense, rage }).power;
  const weak = simulateBattle(scaleToPower(player, power * 0.8, rage), boss, config);
  const strong = simulateBattle(scaleToPower(player, power * 1.2, rage), boss, config);
  // 战力高两成会明显缩短战斗。平滑伤害下做不到从 25 秒直接压到 15 秒，差 3 秒以上才算拉开。
  return !weak.win && strong.win && strong.durationSeconds <= even.durationSeconds - 3;
}

export function bossForRating(
  player: { attack: number; defense: number; hp: number; interval: number },
  options: { timeLimitSeconds?: number; rage?: RageRule } = {},
): TunedBoss {
  const rage = options.rage ?? DEFAULT_RAGE;
  const timeLimitSeconds = options.timeLimitSeconds ?? 45;
  const realmDefense = Math.max(player.defense, 1);
  const playerPower = combatScores({ ...player, realmDefense, rage }).power;
  const config = { timeLimitSeconds, defenseConstant: 1, rage, random: STEADY };
  let best: { boss: BattleSide; score: number } | null = null;
  const intervals = [player.interval, player.interval * 1.6, player.interval * 2.4, player.interval * 4, 6, 8];
  for (const interval of intervals) {
    for (let attackStep = 0; attackStep <= 16; attackStep += 1) {
      const attack = Math.max(1, Math.round(player.attack * (0.2 + attackStep * 0.08)));
      for (let hpStep = 0; hpStep <= 16; hpStep += 1) {
        const boss: BattleSide = {
          attack,
          defense: Math.round(player.defense),
          hp: Math.max(1, Math.round(player.hp * (0.35 + hpStep * 0.18))),
          interval,
        };
        if (bandOk(player, boss, timeLimitSeconds, rage)) return { boss, playerPower };
        const fight = simulateBattle(player, boss, config);
        if (!fight.win) continue;
        const left = hpLeftRatio(fight.log, player.hp);
        const score = Math.abs(fight.durationSeconds - 25) + Math.abs(left - 0.3) * 35;
        if (!best || score < best.score) best = { boss, score };
      }
    }
  }
  return { boss: best?.boss ?? { attack: 1, defense: Math.round(player.defense), hp: Math.round(player.hp), interval: player.interval }, playerPower };
}
