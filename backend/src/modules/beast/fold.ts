import type { ContentSnapshot } from "../content/validate.js";
import { computePower, sumReachedRealmStats } from "../combat/stats.js";
import { readGameRules } from "../content/rules.js";
import { EMPTY_STATS, type BeastStats } from "./catalog.js";

type CombatNumbers = { attack: number; defense: number; hp: number; speed: number; interval: number; power: number };

/** 把灵宠的攻防血速加进已经算好的面板，并按同一套战力公式重算。没有灵宠时原样返回。 */
export function foldBeastStats<T extends CombatNumbers>(world: ContentSnapshot, realmSlug: string, stats: T, bonus: BeastStats): T {
  if (bonus.attack === 0 && bonus.defense === 0 && bonus.hp === 0 && bonus.speed === 0) return stats;
  const realm = world.realms.find((row) => row.slug === realmSlug);
  const reached = sumReachedRealmStats(
    world.realms.filter((row) => row.sortOrder != null).map((row) => ({
      sortOrder: row.sortOrder as number,
      attack: row.baseAttack ?? 0,
      defense: row.baseDefense ?? 0,
      hp: row.baseHp ?? 0,
      speed: row.baseSpeed ?? 0,
    })),
    realm?.sortOrder ?? 0,
  );
  const rules = readGameRules(world);
  const attack = stats.attack + bonus.attack;
  const defense = stats.defense + bonus.defense;
  const hp = stats.hp + bonus.hp;
  const speed = stats.speed + bonus.speed;
  const combat = computePower({
    attack,
    defense,
    hp,
    speed,
    baseInterval: rules.baseInterval,
    minInterval: rules.minInterval,
    speedBase: rules.speedBase,
    weights: rules.powerWeights,
    realmDefense: Math.max(reached.defense, 1),
  });
  return { ...stats, attack, defense, hp, speed, interval: combat.interval, power: combat.power };
}

export { EMPTY_STATS };
