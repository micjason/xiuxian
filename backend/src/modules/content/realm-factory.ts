/**
 * 境界出厂 seed：固定 8 大境界 × 3 层，全部由同一条曲线生成。
 * 大境之间累计攻击约 3 倍，境內三层约 1.2 倍。突破消耗只升不降，大乘三层为 0。
 *
 * 出厂突破闸：凡有下一境、且已有同名 content_stages.slug 的层挂同名关
 * （当前炼气/筑基/金丹共 9 层：lianqi_1..jindan_3）。元婴及以后仍空（关卡未正式开闸）。
 * 「恢复出厂」回到这些闸。
 */

export type RealmLayer = 1 | 2 | 3;

export type RealmFactoryRow = {
  code: number;
  slug: string;
  majorKey: string;
  majorName: string;
  layer: RealmLayer;
  displayName: string;
  gainPerTick: number;
  breakthroughCost: number;
  attack: number;
  defense: number;
  hp: number;
  speed: number;
  /** 出厂突破关卡。空字符串 = 不需要。 */
  requiredStageId: string;
  /** 出厂展示字符串，不随修为重算。 */
  etaLabel: string;
};

export type RealmNumbers = {
  gainPerTick: number;
  breakthroughCost: number;
  attack: number;
  defense: number;
  hp: number;
  speed: number;
  requiredStageId: string;
};

export type StoredRealmNumbers = {
  slug: string;
  displayName: string;
  sortOrder: number;
  gainPerTick: number;
  breakthroughCost: number;
  baseAttack: number;
  baseDefense: number;
  baseHp: number;
  baseSpeed: number;
  baseInterval: number | null;
  tickSeconds: number;
  requiredStageSlug: string | null;
};

export type FixedRealmView = RealmNumbers & {
  code: number;
  slug: string;
  majorKey: string;
  majorName: string;
  layer: RealmLayer;
  displayName: string;
  tickSeconds: number;
  interval: number | null;
  etaLabel: string;
  showBreakthroughCost: boolean;
  showGate: boolean;
  factory: RealmNumbers;
  changed: string[];
  tuned: boolean;
  stored: boolean;
};

const MAJORS: { key: string; name: string; slug: string }[] = [
  { key: "qi", name: "炼气", slug: "lianqi" },
  { key: "foundation", name: "筑基", slug: "zhuji" },
  { key: "core", name: "金丹", slug: "jindan" },
  { key: "nascent", name: "元婴", slug: "yuanying" },
  { key: "spirit", name: "化神", slug: "huashen" },
  { key: "void", name: "炼虚", slug: "lianxu" },
  { key: "unity", name: "合体", slug: "heti" },
  { key: "mahayana", name: "大乘", slug: "dacheng" },
];

const LAYER_LABEL = ["一层", "二层", "三层"] as const;

export type CumulativeRealmStats = {
  attack: number;
  defense: number;
  hp: number;
  speed: number;
  gainPerTick: number;
  breakthroughCost: number;
};

/** 到达这一层之后的累计面板。index 从 0（炼气一层）到 23（大乘三层）。 */
export function cumulativeFactoryStats(index: number): CumulativeRealmStats {
  const major = Math.floor(index / 3);
  const layer = index % 3;
  const scale = 3 ** major * 1.2 ** layer;
  return {
    attack: Math.round(30 * scale),
    defense: Math.round(10 * scale),
    hp: Math.round(300 * scale),
    speed: 20 + major * 10,
    gainPerTick: 3 ** major,
    breakthroughCost: breakthroughCostAt(index),
  };
}

function breakthroughCostAt(index: number): number {
  if (index >= 23) return 0;
  let cost = 60;
  for (let cursor = 0; cursor < index; cursor += 1) {
    cost *= cursor % 3 === 2 ? 3 : 1.8;
  }
  return Math.round(cost);
}

function etaLabelOf(cost: number, gain: number): string {
  if (cost <= 0 || gain <= 0) return "已是顶点";
  const seconds = cost / gain;
  if (seconds < 5400) return `约 ${Math.max(1, Math.round(seconds / 60))} 分`;
  if (seconds < 36 * 3600) {
    const hours = Math.round((seconds / 3600) * 10) / 10;
    return `约 ${hours} 小时`;
  }
  return `约 ${Math.max(1, Math.round(seconds / 86400))} 天`;
}

/**
 * 已有同名关卡、出厂即挂闸的层（与 tip/原型前九关一致）。
 * 元婴及以后暂不挂：即便库里有占位关，也不强制突破前通关。
 */
export const SHIPPED_STAGE_GATES = new Set([
  "lianqi_1",
  "lianqi_2",
  "lianqi_3",
  "zhuji_1",
  "zhuji_2",
  "zhuji_3",
  "jindan_1",
  "jindan_2",
  "jindan_3",
]);

function gateOf(slug: string): string {
  return SHIPPED_STAGE_GATES.has(slug) ? slug : "";
}

export const REALM_FACTORY: readonly RealmFactoryRow[] = MAJORS.flatMap((major, majorIndex) =>
  LAYER_LABEL.map((label, layerIndex) => {
    const index = majorIndex * 3 + layerIndex;
    const layer = (layerIndex + 1) as RealmLayer;
    const slug = `${major.slug}_${layer}`;
    const current = cumulativeFactoryStats(index);
    const previous = index === 0 ? { attack: 0, defense: 0, hp: 0, speed: 0 } : cumulativeFactoryStats(index - 1);
    return {
      code: index + 1,
      slug,
      majorKey: major.key,
      majorName: major.name,
      layer,
      displayName: `${major.name}${label}`,
      gainPerTick: current.gainPerTick,
      breakthroughCost: current.breakthroughCost,
      attack: current.attack - previous.attack,
      defense: current.defense - previous.defense,
      hp: current.hp - previous.hp,
      speed: current.speed - previous.speed,
      requiredStageId: gateOf(slug),
      etaLabel: etaLabelOf(current.breakthroughCost, current.gainPerTick),
    };
  }),
);

const BY_CODE = new Map(REALM_FACTORY.map((row) => [row.code, row]));
const NEXT_BY_SLUG = new Map<string, string | null>(REALM_FACTORY.map((row, index) => [row.slug, REALM_FACTORY[index + 1]?.slug ?? null]));

/** 固定表里的下一境。不是这 24 行时返回 undefined。大乘三层返回 null。 */
export function canonicalNextSlug(slug: string): string | null | undefined {
  if (!NEXT_BY_SLUG.has(slug)) return undefined;
  return NEXT_BY_SLUG.get(slug) ?? null;
}

export function factoryByCode(code: number): RealmFactoryRow | undefined {
  return BY_CODE.get(code);
}

/** 大乘三层没有下一层，不提供突破修为。 */
export function showsBreakthroughCost(row: Pick<RealmFactoryRow, "code">): boolean {
  return row.code !== 24;
}

/** 有下一境且出厂关卡表里有同名关时，后台可配「突破前通关」。 */
export function showsGate(row: Pick<RealmFactoryRow, "slug" | "code">): boolean {
  return showsBreakthroughCost(row) && SHIPPED_STAGE_GATES.has(row.slug);
}

export function editableKeys(row: RealmFactoryRow): string[] {
  const keys = ["gainPerTick", "attack", "defense", "hp", "speed"];
  if (showsBreakthroughCost(row)) keys.splice(1, 0, "breakthroughCost");
  if (showsGate(row)) keys.push("requiredStageId");
  return keys;
}

function sameNumber(left: number, right: number): boolean {
  return Number(left) === Number(right);
}

/** 相对出厂常量有差异的字段。预计时长不参与比较。不可配闸的层即使库里有关卡值也不算改动（界面不提供）。 */
export function changedFieldKeys(seed: RealmFactoryRow, current: RealmNumbers): string[] {
  const changed: string[] = [];
  if (!sameNumber(current.gainPerTick, seed.gainPerTick)) changed.push("gainPerTick");
  if (!sameNumber(current.breakthroughCost, seed.breakthroughCost)) changed.push("breakthroughCost");
  if (!sameNumber(current.attack, seed.attack)) changed.push("attack");
  if (!sameNumber(current.defense, seed.defense)) changed.push("defense");
  if (!sameNumber(current.hp, seed.hp)) changed.push("hp");
  if (!sameNumber(current.speed, seed.speed)) changed.push("speed");
  if (showsGate(seed) && (current.requiredStageId ?? "") !== seed.requiredStageId) changed.push("requiredStageId");
  return changed;
}

function numbersFromSeed(seed: RealmFactoryRow): RealmNumbers {
  return {
    gainPerTick: seed.gainPerTick,
    breakthroughCost: seed.breakthroughCost,
    attack: seed.attack,
    defense: seed.defense,
    hp: seed.hp,
    speed: seed.speed,
    requiredStageId: seed.requiredStageId,
  };
}

function numbersFromStored(row: StoredRealmNumbers): RealmNumbers {
  return {
    gainPerTick: row.gainPerTick,
    breakthroughCost: row.breakthroughCost,
    attack: row.baseAttack,
    defense: row.baseDefense,
    hp: row.baseHp,
    speed: row.baseSpeed,
    requiredStageId: row.requiredStageSlug ?? "",
  };
}

/**
 * 固定 24 行。库里多出来的境界不进列表。
 * 名称用出厂表，不用库里改过的名字（名称已不可编辑）。
 * 缺行时用出厂数字占位，stored = false。
 */
export function listFixedRealms(rows: StoredRealmNumbers[]): FixedRealmView[] {
  const bySlug = new Map(rows.map((row) => [row.slug, row]));
  return REALM_FACTORY.map((seed) => {
    const stored = bySlug.get(seed.slug);
    const current = stored ? numbersFromStored(stored) : numbersFromSeed(seed);
    const changed = changedFieldKeys(seed, current);
    return {
      ...current,
      code: seed.code,
      slug: seed.slug,
      majorKey: seed.majorKey,
      majorName: seed.majorName,
      layer: seed.layer,
      displayName: seed.displayName,
      tickSeconds: stored?.tickSeconds ?? 1,
      interval: stored?.baseInterval ?? 1.5,
      etaLabel: seed.etaLabel,
      showBreakthroughCost: showsBreakthroughCost(seed),
      showGate: showsGate(seed),
      factory: numbersFromSeed(seed),
      changed,
      tuned: changed.length > 0,
      stored: Boolean(stored),
    };
  });
}
