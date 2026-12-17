/**
 * 通天塔。对照仙逆 H5 的通天塔：历练里单独一座塔，从第一层往上打，进度留下。
 * 每天可以扫荡已经打过的层。每十层有一次只在塔里生效的选择。层数排行留下。
 * 奖励是塔币，不进灵石、修为、装备。仙玉买次数、进阶丹、装备和五星碎片没有搬进来。
 * 层数用我们自己的 120 层，不照他们后来扩到的层数。
 */
export const TOWER_FLOORS = 120;
export const FLOORS_PER_CHAPTER = 10;
export const UNLOCK_SORT_ORDER = 4;
export const SWEEP_FREE = 2;
export const SWEEP_BUY_MAX = 3;
export const SWEEP_BUY_COST = [30, 60, 120] as const;
export const BLESSING_BP = 800;
export const BLESSING_CAP = 6;
export const GUARD_COST = 40;
export const GUARD_BP = 2000;
export const COIN_INSTEAD = 40;

export const RANK_COINS: { through: number; coins: number }[] = [
  { through: 1, coins: 200 },
  { through: 3, coins: 100 },
  { through: 10, coins: 50 },
];

export const CHAPTERS: { name: string; lord: string; blurb: string }[] = [
  { name: "石阶", lord: "石关主", blurb: "石阶上的守关人，只挡第一段路。" },
  { name: "松风", lord: "松风主", blurb: "风从松间过，守关人出手稳。" },
  { name: "霜桥", lord: "霜桥主", blurb: "桥面结霜，走慢一步就会被拦住。" },
  { name: "灯廊", lord: "灯廊主", blurb: "长廊挂着灯，守关人站在灯影里。" },
  { name: "泉台", lord: "泉台主", blurb: "泉台往上，气血开始见底。" },
  { name: "铁闸", lord: "铁闸主", blurb: "铁闸落下，只能硬打过去。" },
  { name: "云栈", lord: "云栈主", blurb: "栈道悬在云上，守关人出手更密。" },
  { name: "星井", lord: "星井主", blurb: "井口朝天，往上是星光。" },
  { name: "雷檐", lord: "雷檐主", blurb: "屋檐响雷，这一段不给人喘息。" },
  { name: "寂殿", lord: "寂殿主", blurb: "殿里很静，守关人却打得很重。" },
  { name: "月阙", lord: "月阙主", blurb: "月阙只留一条缝，过去就是天门。" },
  { name: "天门", lord: "天门主", blurb: "最后一章。过了天门主，这座塔就到顶。" },
];

export type BlessingStat = "attack" | "defense" | "hp";

export type BlessingOption = {
  id: string;
  stat: BlessingStat | "coins";
  name: string;
  text: string;
  coins: number;
};

const BLESSING_NAME: Record<BlessingStat, string> = {
  attack: "破关意",
  defense: "守关意",
  hp: "续命意",
};

const STATS: BlessingStat[] = ["attack", "defense", "hp"];

export type TowerFloor = {
  floor: number;
  chapter: string;
  lordName: string;
  name: string;
  blurb: string;
  lord: boolean;
  attack: number;
  defense: number;
  hp: number;
  interval: number;
};

export function floorReward(floor: number): number {
  return 2 + floor;
}

export function milestoneCoins(floor: number): number {
  if (floor <= 0 || floor % FLOORS_PER_CHAPTER !== 0) return 0;
  const chapter = Math.floor((floor - 1) / FLOORS_PER_CHAPTER) + 1;
  return 40 + chapter * 10;
}

export function firstClearCoins(floor: number): number {
  return floorReward(floor) + milestoneCoins(floor);
}

export function sweepCoins(highest: number): number {
  const n = Math.max(0, Math.min(TOWER_FLOORS, Math.floor(highest)));
  return 2 * n + (n * (n + 1)) / 2;
}

export function rankCoins(rank: number): number {
  return RANK_COINS.find((tier) => rank <= tier.through)?.coins ?? 0;
}

export function buyCost(alreadyBought: number): number | null {
  return SWEEP_BUY_COST[alreadyBought] ?? null;
}

export function floorOf(floor: number): TowerFloor {
  const safe = Math.min(TOWER_FLOORS, Math.max(1, Math.floor(floor)));
  const index = Math.floor((safe - 1) / FLOORS_PER_CHAPTER);
  const chapter = CHAPTERS[index] ?? CHAPTERS[CHAPTERS.length - 1]!;
  const place = ((safe - 1) % FLOORS_PER_CHAPTER) + 1;
  const lord = place === FLOORS_PER_CHAPTER;
  const attack = Math.round(6 + safe * 4 + safe * safe * 0.15);
  const defense = Math.max(1, Math.round(safe * 0.8));
  const hp = Math.round((50 + safe * 25 + safe * safe * 1.2) * (lord ? 1.35 : 1));
  const interval = Math.max(0.9, Math.round((2.4 - index * 0.08) * (lord ? 0.85 : 1) * 100) / 100);
  return {
    floor: safe,
    chapter: chapter.name,
    lordName: chapter.lord,
    name: lord ? chapter.lord : `${chapter.name}${place}守`,
    blurb: lord ? `${chapter.blurb}这一关出手更快。` : chapter.blurb,
    lord,
    attack,
    defense,
    hp,
    interval,
  };
}

export function blessingChoices(playerId: string, floor: number, stacks: Record<BlessingStat, number>): BlessingOption[] {
  const ordered = [...STATS].sort((left, right) => mix(`${playerId}:${floor}:${left}`) - mix(`${playerId}:${floor}:${right}`));
  return ordered.map((stat) => {
    if ((stacks[stat] ?? 0) >= BLESSING_CAP) {
      return {
        id: `coins:${stat}`,
        stat: "coins",
        name: "塔心",
        text: `${BLESSING_NAME[stat]}已经满了，改领 ${COIN_INSTEAD} 塔币。`,
        coins: COIN_INSTEAD,
      };
    }
    return {
      id: stat,
      stat,
      name: BLESSING_NAME[stat],
      text: `塔内${statName(stat)}提高 ${BLESSING_BP / 100}%，最多 ${BLESSING_CAP} 层。出了塔就不算。`,
      coins: 0,
    };
  });
}

export function blessSide<T extends { attack: number; defense: number; hp: number }>(
  side: T,
  stacks: Record<BlessingStat, number>,
  guard: boolean,
): T {
  const scaled = {
    ...side,
    attack: scaleStat(side.attack, stacks.attack),
    defense: scaleStat(side.defense, stacks.defense),
    hp: scaleStat(side.hp, stacks.hp),
  };
  if (!guard) return scaled;
  return {
    ...scaled,
    attack: scaleStat(scaled.attack, 1, GUARD_BP),
    defense: scaleStat(scaled.defense, 1, GUARD_BP),
    hp: scaleStat(scaled.hp, 1, GUARD_BP),
  };
}

export function shanghaiWeekKey(now: Date): string {
  const shifted = new Date(now.getTime() + 8 * 3_600_000);
  const date = new Date(Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate()));
  const day = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - day);
  const isoYear = date.getUTCFullYear();
  const yearStart = new Date(Date.UTC(isoYear, 0, 1));
  const week = Math.ceil(((date.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${isoYear}-W${String(week).padStart(2, "0")}`;
}

/** 这一周结束的时刻：下一个周一 00:00（上海）。到点就可以结算。 */
export function weekEnd(weekKey: string): Date {
  const match = /^(\d{4})-W(\d{2})$/.exec(weekKey);
  if (!match) throw new Error(`bad week ${weekKey}`);
  const year = Number(match[1]);
  const week = Number(match[2]);
  const jan4 = new Date(Date.UTC(year, 0, 4));
  const jan4Dow = jan4.getUTCDay() || 7;
  const monday = new Date(Date.UTC(year, 0, 4 - jan4Dow + 1 + (week - 1) * 7));
  return new Date(monday.getTime() + 7 * 86_400_000 - 8 * 3_600_000);
}

function scaleStat(value: number, stacks: number, perStack = BLESSING_BP): number {
  const count = Math.max(0, Math.min(BLESSING_CAP, Math.floor(stacks)));
  if (count <= 0) return value;
  return Math.max(1, Math.round((value * (10_000 + count * perStack)) / 10_000));
}

function statName(stat: BlessingStat): string {
  if (stat === "attack") return "攻击";
  if (stat === "defense") return "防御";
  return "气血";
}

function mix(text: string): number {
  let hash = 2_166_136_261;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 1_677_7619);
  }
  return hash >>> 0;
}
