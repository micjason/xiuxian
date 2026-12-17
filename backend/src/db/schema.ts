import type { OptionalRuleValues, StageMonster, MonsterDropOverride, BossRewardEntry, BossRepeatReward, DesignatedDrop, SetTier } from "../modules/content/combat-types.js";
import type { SeedDropEntry } from "../modules/content/seed-drops.js";
import type { Tuning } from "../modules/content/tuning.js";
import type { BossRuleOverride, BossStatKey } from "../modules/content/boss-rules.js";
import type { RealmYieldMajor } from "../modules/content/enhance.js";
import type { DongfuConfig } from "../modules/dongfu/config.js";
import type { FogConfig } from "../modules/fog/config.js";
import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

export const actorType = pgEnum("actor_type", ["player", "admin"]);
export const releaseStatus = pgEnum("release_status", ["draft", "published", "archived"]);
export const operationAction = pgEnum("operation_action", [
  "login",
  "settle",
  "breakthrough",
  "publish",
  "repair",
]);
export const operationResult = pgEnum("operation_result", ["success", "failure"]);

export const players = pgTable("players", {
  id: uuid("id").primaryKey().defaultRandom(),
  username: text("username").notNull().unique(),
  usernameLower: text("username_lower").notNull().default("").unique(),
  passwordHash: text("password_hash").notNull(),
  status: text("status").notNull().default("active"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
});

export const admins = pgTable("admins", {
  id: uuid("id").primaryKey().defaultRandom(),
  username: text("username").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  role: text("role").notNull().default("owner"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
});

export const sessions = pgTable("sessions", {
  id: uuid("id").primaryKey().defaultRandom(),
  tokenHash: text("token_hash").notNull().unique(),
  actorType: actorType("actor_type").notNull(),
  actorId: uuid("actor_id").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
});

export const contentReleases = pgTable("content_releases", {
  id: uuid("id").primaryKey().defaultRandom(),
  status: releaseStatus("status").notNull(),
  offlineCapSeconds: doublePrecision("offline_cap_seconds").notNull(),
  publishedAt: timestamp("published_at", { withTimezone: true }),
  note: text("note"),
});

export const realms = pgTable(
  "realms",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    releaseId: uuid("release_id")
      .notNull()
      .references(() => contentReleases.id),
    slug: text("slug").notNull(),
    displayName: text("display_name").notNull(),
    sortOrder: doublePrecision("sort_order").notNull(),
    gainPerSecond: doublePrecision("gain_per_second").notNull(),
    breakthroughCost: doublePrecision("breakthrough_cost").notNull(),
    nextSlug: text("next_slug"),
    attack: doublePrecision("attack").notNull(),
    defense: doublePrecision("defense").notNull(),
    hp: doublePrecision("hp").notNull(),
    speed: doublePrecision("speed").notNull(),
  },
  (table) => [unique("realms_release_slug").on(table.releaseId, table.slug)],
);

export const skills = pgTable(
  "skills",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    releaseId: uuid("release_id")
      .notNull()
      .references(() => contentReleases.id),
    slug: text("slug").notNull(),
    displayName: text("display_name").notNull(),
    description: text("description").notNull(),
    role: text("role").notNull(),
    attack: doublePrecision("attack").notNull(),
    defense: doublePrecision("defense").notNull(),
    hp: doublePrecision("hp").notNull(),
    speed: doublePrecision("speed").notNull(),
    cultivateBonus: doublePrecision("cultivate_bonus").notNull(),
    minRealmOrder: doublePrecision("min_realm_order").notNull(),
    prerequisiteSlugs: jsonb("prerequisite_slugs").$type<string[]>().notNull().default([]),
  },
  (table) => [unique("skills_release_slug").on(table.releaseId, table.slug)],
);

export const items = pgTable(
  "items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    releaseId: uuid("release_id")
      .notNull()
      .references(() => contentReleases.id),
    slug: text("slug").notNull(),
    displayName: text("display_name").notNull(),
    description: text("description").notNull(),
    kind: text("kind").notNull(),
    quality: text("quality").notNull(),
    slot: text("slot"),
    attack: doublePrecision("attack").notNull(),
    defense: doublePrecision("defense").notNull(),
    hp: doublePrecision("hp").notNull(),
    speed: doublePrecision("speed").notNull(),
    grantable: boolean("grantable").notNull().default(false),
    skillSlug: text("skill_slug"),
  },
  (table) => [unique("items_release_slug").on(table.releaseId, table.slug)],
);

export const popupTypes = pgTable("popup_types", {
  slug: text("slug").primaryKey(),
  priority: integer("priority").notNull(),
  enabled: boolean("enabled").notNull().default(true),
  template: text("template").notNull(),
});

export const announcements = pgTable("announcements", {
  id: uuid("id").primaryKey().defaultRandom(),
  title: text("title").notNull(),
  body: text("body").notNull(),
  enabled: boolean("enabled").notNull().default(false),
  enabledAt: timestamp("enabled_at", { withTimezone: true }),
});

export const noticeDismissals = pgTable(
  "notice_dismissals",
  {
    playerId: uuid("player_id")
      .notNull()
      .references(() => players.id),
    noticeId: text("notice_id").notNull(),
    dismissedAt: timestamp("dismissed_at", { withTimezone: true }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.playerId, table.noticeId] })],
);

export const playerNotices = pgTable(
  "player_notices",
  {
    playerId: uuid("player_id")
      .notNull()
      .references(() => players.id),
    noticeId: text("notice_id").notNull(),
    type: text("type").notNull(),
    priority: integer("priority").notNull(),
    template: text("template").notNull(),
    triggeredAt: timestamp("triggered_at", { withTimezone: true }).notNull(),
    payload: jsonb("payload").notNull(),
  },
  (table) => [primaryKey({ columns: [table.playerId, table.noticeId] })],
);

export const contentVersions = pgTable("content_versions", {
  version: integer("version").primaryKey().generatedAlwaysAsIdentity(),
  snapshot: jsonb("snapshot").notNull(),
  checksum: text("checksum").notNull(),
  note: text("note").notNull(),
  publishedBy: uuid("published_by"),
  publishedAt: timestamp("published_at", { withTimezone: true }).notNull(),
  sourceVersion: integer("source_version"),
});

export const contentCurrent = pgTable("content_current", {
  id: integer("id").primaryKey().default(1),
  version: integer("version").notNull(),
});

export const contentKnownSlugs = pgTable(
  "content_known_slugs",
  {
    kind: text("kind").notNull(),
    slug: text("slug").notNull(),
  },
  (table) => [primaryKey({ columns: [table.kind, table.slug] })],
);

export const contentGlobals = pgTable("content_globals", {
  id: integer("id").primaryKey().default(1),
  startingRealmSlug: text("starting_realm_slug").notNull().default("mortal"),
  offlineCapSeconds: integer("offline_cap_seconds"),
  bagCapacity: integer("bag_capacity"),
  starterItems: jsonb("starter_items").notNull().default([]),
  powerWeights: jsonb("power_weights").$type<{ attack: number; defense: number; hp: number; speed: number }>(),
  combat: jsonb("combat").$type<{
    baseInterval?: number;
    minInterval?: number;
    challengeCooldownSeconds?: number;
    timeLimitSeconds?: number;
    defenseConstant?: number;
    speedBase?: number;
    recommendedPowerMargin?: number;
    gearSpeedFactor?: number;
  } & OptionalRuleValues>(),
  gearQualityFactors: jsonb("gear_quality_factors").$type<{
    white: number;
    green: number;
    blue: number;
    purple: number;
    orange: number;
  }>(),
  enhance: jsonb("enhance").$type<{
    expBase: number;
    expGrowth: number;
    statGrowthBp: number;
    refundBp: number;
    qualities: Partial<
      Record<
        "white" | "green" | "blue" | "purple" | "orange",
        {
          cap: number;
          costMult: number;
          decomposeExp: number;
          expGrowth?: number;
          statGrowthBp?: number;
          breakthroughs: { level: number; materials: { itemSlug: string; count: number }[] }[];
        }
      >
    >;
    /** 第五批：炼器精粹（见 content/enhance.ts EssenceRules）。 */
    essence?: {
      itemSlug: string;
      yields: Record<"white" | "green" | "blue" | "purple" | "orange", number>;
      slotMultBp: Partial<Record<string, number>>;
      slotOverrides: Partial<Record<string, Partial<Record<string, number>>>>;
      refundPerLevel: number;
      realmYieldMult: Record<RealmYieldMajor, number>;
      costBase: number;
      costGrowth: number;
      costTable: Partial<Record<string, number[]>>;
      migrationRatioBp: number;
    };
  }>(),
  /** 配置概览里的默认数值（见 content/tuning.ts）；缺的项用代码默认值。 */
  tuning: jsonb("tuning").$type<Partial<Tuning>>(),
  artSlotRules: jsonb("art_slot_rules").$type<{ minRealmOrder: number; slots: number }[]>(),
  /** 洞府：药园 / 炼丹 / 灵仆分配 / 设施升级（见 modules/dongfu/config.ts）。 */
  dongfu: jsonb("dongfu").$type<DongfuConfig>(),
  /** 迷雾秘境 P0（见 modules/fog/config.ts）。 */
  fog: jsonb("fog").$type<FogConfig>(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  updatedBy: uuid("updated_by"),
});

export const contentRealms = pgTable("content_realms", {
  slug: text("slug").primaryKey(),
  displayName: text("display_name").notNull(),
  majorName: text("major_name").notNull().default(""),
  majorKey: text("major_key"),
  sortOrder: integer("sort_order").notNull(),
  nextRealmSlug: text("next_realm_slug"),
  tickSeconds: integer("tick_seconds").notNull().default(1),
  gainPerTick: integer("gain_per_tick").notNull().default(0),
  baseAttack: doublePrecision("base_attack").notNull().default(0),
  baseDefense: doublePrecision("base_defense").notNull().default(0),
  baseHp: doublePrecision("base_hp").notNull().default(0),
  baseSpeed: doublePrecision("base_speed").notNull().default(0),
  baseInterval: doublePrecision("base_interval"),
  breakthroughCost: doublePrecision("breakthrough_cost").notNull().default(0),
  requiredStageSlug: text("required_stage_slug"),
  recommendedPower: integer("recommended_power").notNull().default(0),
  enabled: boolean("enabled").notNull().default(true),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  updatedBy: uuid("updated_by"),
});

export const contentWeaponCategories = pgTable("content_weapon_categories", {
  slug: text("slug").primaryKey(),
  displayName: text("display_name").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  updatedBy: uuid("updated_by"),
});

export const contentSkillCategories = pgTable("content_skill_categories", {
  slug: text("slug").primaryKey(),
  displayName: text("display_name").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  updatedBy: uuid("updated_by"),
});

export const contentItems = pgTable("content_items", {
  slug: text("slug").primaryKey(),
  displayName: text("display_name").notNull(),
  description: text("description").notNull().default(""),
  kind: text("kind"),
  quality: text("quality").notNull().default("white"),
  slot: text("slot"),
  attack: doublePrecision("attack").notNull().default(0),
  defense: doublePrecision("defense").notNull().default(0),
  hp: doublePrecision("hp").notNull().default(0),
  speed: doublePrecision("speed").notNull().default(0),
  requiredRealmOrder: integer("required_realm_order").notNull().default(0),
  skillSlug: text("skill_slug"),
  weaponCategorySlug: text("weapon_category_slug"),
  stackable: boolean("stackable").notNull().default(false),
  iconKey: text("icon_key").notNull().default(""),
  /** 装备掉率倍数：同大境界、同品质 6 件按倍数分配被抽中的机会（默认 1）。 */
  dropMult: doublePrecision("drop_mult").notNull().default(1),
  /** 名称 / 描述被后台改过：重新生成装备时不覆盖。 */
  nameCustom: boolean("name_custom").notNull().default(false),
  descriptionCustom: boolean("description_custom").notNull().default(false),
  /** formula = 公式生成的 90 件（重新生成会重算数值）；manual = 后台手动新建（gear_m_0001…，永远不被重算）。 */
  origin: text("origin").notNull().default("formula"),
  /** 所属套装（content_gear_sets.slug）；只有手动装备能进套装。 */
  setSlug: text("set_slug"),
  /** 参与本境界本品质的随机掉落池。公式装备总是参与；手动装备默认不参与（只靠指定掉落 / 补发）。 */
  randomDrop: boolean("random_drop").notNull().default(true),
  /** 丹药等消耗品效果（洞府 v1：修为增益 / 临时属性 buff）。0060 与 0048 同列。 */
  effect: jsonb("effect").$type<{
    cultivationGain?: number;
    buffStat?: string;
    buffBp?: number;
    durationSeconds?: number;
  } | null>(),
  enabled: boolean("enabled").notNull().default(true),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  updatedBy: uuid("updated_by"),
});

export const contentSkills = pgTable("content_skills", {
  slug: text("slug").primaryKey(),
  displayName: text("display_name").notNull(),
  description: text("description").notNull().default(""),
  role: text("role"),
  rank: text("rank").notNull().default("yellow"),
  attack: doublePrecision("attack").notNull().default(0),
  defense: doublePrecision("defense").notNull().default(0),
  hp: doublePrecision("hp").notNull().default(0),
  speed: doublePrecision("speed").notNull().default(0),
  cultivateBonusBp: integer("cultivate_bonus_bp").notNull().default(0),
  requiredRealmOrder: integer("required_realm_order").notNull().default(0),
  prerequisiteSkillSlugs: jsonb("prerequisite_skill_slugs").$type<string[]>().notNull().default([]),
  skillCategorySlug: text("skill_category_slug"),
  /** 表现资源真名。空 = 未指定。九套：slash/thunder/fire/heal_circle/ice/wind/poison/gold_light/shield。 */
  fxType: text("fx_type"),
  /** 可选表现参数。type 与 fx_type 一致。 */
  fx: jsonb("fx").$type<{ type: string; primary?: string; secondary?: string; scale?: number } | null>(),
  /** 自动或被动。不提供手动释放。 */
  castMode: text("cast_mode").notNull().default("auto"),
  /** 每 N 次普攻追加一次自动技能（默认 4：第 1、5、9… 次）。 */
  castEveryAttacks: integer("cast_every_attacks").notNull().default(4),
  /** 自动技能伤害 = 当次普攻伤害 × damageMultBp / 10000（默认 10000 = 1.0×）。 */
  damageMultBp: integer("damage_mult_bp").notNull().default(10000),
  /** 出手时附加的战斗效果。空 = 只有属性。 */
  effects: jsonb("effects").$type<{ kind: "attack_up" | "defense_down" | "heal" | "shield"; valueBp: number; durationSeconds?: number }[] | null>(),
  /** 流派。两门同流派同时运转触发共鸣。 */
  school: text("school"),
  enabled: boolean("enabled").notNull().default(true),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  updatedBy: uuid("updated_by"),
});

export const contentDropTables = pgTable("content_drop_tables", {
  slug: text("slug").primaryKey(),
  displayName: text("display_name").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  updatedBy: uuid("updated_by"),
});

export const contentDropEntries = pgTable(
  "content_drop_entries",
  {
    dropTableSlug: text("drop_table_slug")
      .notNull()
      .references(() => contentDropTables.slug),
    itemSlug: text("item_slug").notNull(),
    chanceBp: integer("chance_bp").notNull(),
    minQty: integer("min_qty").notNull(),
    maxQty: integer("max_qty").notNull(),
  },
  (table) => [primaryKey({ columns: [table.dropTableSlug, table.itemSlug] })],
);

export type StageBoss = {
  name: string;
  attack: number;
  defense: number;
  hp: number;
  interval: number;
  drops: { itemSlug: string; chanceBp: number }[];
  reward?: { major: string; stageIndex: number; nextMajor: string | null };
  /** 原型奖励模型：首通固定奖励（配了它或 repeat 就不再走旧的掉落表/方案奖励）。 */
  firstClear?: BossRewardEntry[];
  /** 首通之后每天前 N 次胜利的奖励（N = 首领规则的「每日次数」）。 */
  repeat?: BossRepeatReward;
  /** 立绘编号（art-keys.ts）；精英不填 = 用本关普通怪的立绘（客户端按 tier 加描边）。 */
  artKey?: string;
  /** 首领规则的单关覆盖（只存改过的项，boss-rules.ts）。 */
  rules?: BossRuleOverride;
  /** 这一关的战斗机制（皮厚 / 回血 / 开场猛攻 / 护盾）。 */
  trial?: { kind: "plain" | "armor" | "regen" | "opener" | "ward"; hint: string; failTimeout: string; failDefeated: string };
  /** 自动属性模式下，哪几项保留手填值（其余按普通怪 × 倍率算）。 */
  statsCustom?: BossStatKey[];
};

/** 章节（第三批）：关卡按章节分组；章末关 = chief_stage_slug，没填 = 本章 sortOrder 最大的一关。 */
export const contentChapters = pgTable("content_chapters", {
  slug: text("slug").primaryKey(),
  displayName: text("display_name").notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
  /** 战斗区背景（art-keys.ts CHAPTER_BG_KEYS）。 */
  bgKey: text("bg_key").notNull(),
  /** 章节首领特效（art-keys.ts CHAPTER_BOSS_FX）：default | chiyan。 */
  bossFx: text("boss_fx").notNull().default("default"),
  /** 第四批：首领战斗页背景（art-keys.ts CHAPTER_BATTLE_BG_KEYS，竖版 1080×1640）；null = 跟随 bgKey。 */
  battleBgKey: text("battle_bg_key"),
  /** 手动指定章末关；null = 自动取本章 sortOrder 最大的一关。 */
  chiefStageSlug: text("chief_stage_slug"),
  enabled: boolean("enabled").notNull().default(true),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  updatedBy: uuid("updated_by"),
});

export const contentStages = pgTable("content_stages", {
  slug: text("slug").primaryKey(),
  displayName: text("display_name").notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
  nextStageSlug: text("next_stage_slug"),
  /** 所属章节（content_chapters.slug）。 */
  chapterSlug: text("chapter_slug"),
  requiredRealmOrder: integer("required_realm_order").notNull().default(0),
  /** null = 按公式自动算；数字 = 后台手动覆盖。 */
  recommendedPower: integer("recommended_power"),
  bossName: text("boss_name").notNull().default(""),
  bossAttack: doublePrecision("boss_attack").notNull().default(1),
  bossDefense: doublePrecision("boss_defense").notNull().default(0),
  bossHp: doublePrecision("boss_hp").notNull().default(1),
  bossInterval: doublePrecision("boss_interval").notNull().default(1.5),
  bosses: jsonb("bosses").$type<StageBoss[]>().notNull().default([]),
  /** 普通怪（每个关卡一种），空 = 这个关卡没有波次。 */
  monsters: jsonb("monsters").$type<StageMonster[]>().notNull().default([]),
  /** 关卡自己改过的掉率 / 品质权重；没改的项不存（或存 null），跟随配置概览。 */
  monsterDrop: jsonb("monster_drop").$type<MonsterDropOverride | null>(),
  /** 指定掉落：每条单独按概率抽，和随机掉落同时生效（迁移 0028）。 */
  designatedDrops: jsonb("designated_drops").$type<DesignatedDrop[]>().notNull().default([]),
  /** 洞府种子掉落覆盖（迁移 0047）：null = 跟随 tuning.seedDrops；[] = 本关不掉；非空 = 用这份。 */
  seedDrops: jsonb("seed_drops").$type<SeedDropEntry[] | null>(),
  bossDropTableSlug: text("boss_drop_table_slug").notNull(),
  idleDropTableSlug: text("idle_drop_table_slug").notNull(),
  firstClearDropTableSlug: text("first_clear_drop_table_slug").notNull(),
  enabled: boolean("enabled").notNull().default(true),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  updatedBy: uuid("updated_by"),
});

/** 套装（迁移 0028）：成员是 content_items.set_slug 指向它的手动装备；tiers 是件数档位加成。 */
export const contentGearSets = pgTable("content_gear_sets", {
  slug: text("slug").primaryKey(),
  displayName: text("display_name").notNull(),
  description: text("description").notNull().default(""),
  tiers: jsonb("tiers").$type<SetTier[]>().notNull().default([]),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  updatedBy: uuid("updated_by"),
});

export const contentTrialPuppets = pgTable("content_trial_puppets", {
  slug: text("slug").primaryKey(),
  displayName: text("display_name").notNull(),
  kind: text("kind").notNull(),
  realmCode: integer("realm_code"),
  weaponIds: jsonb("weapon_ids").$type<string[]>().notNull().default([]),
  skillIds: jsonb("skill_ids").$type<string[]>().notNull().default([]),
  attack: doublePrecision("attack"),
  defense: doublePrecision("defense"),
  hp: doublePrecision("hp"),
  speed: doublePrecision("speed"),
  interval: doublePrecision("interval"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  updatedBy: uuid("updated_by"),
});

export const playerStates = pgTable("player_states", {
  playerId: uuid("player_id")
    .primaryKey()
    .references(() => players.id),
  cultivation: doublePrecision("cultivation").notNull(),
  spiritStones: bigint("spirit_stones", { mode: "number" }).notNull().default(0),
  realmSlug: text("realm_slug").notNull(),
  lastSettledAt: timestamp("last_settled_at", { withTimezone: true }).notNull(),
  breakthroughFailStreak: integer("breakthrough_fail_streak").notNull().default(0),
  idleStageSlug: text("idle_stage_slug"),
  lastChallengeAt: timestamp("last_challenge_at", { withTimezone: true }),
  stateVersion: integer("state_version").notNull().default(0),
  dropPity: jsonb("drop_pity").$type<Record<string, number>>().notNull().default({}),
  autoDecompose: boolean("auto_decompose").notNull().default(true),
  /** 挂机/关卡掉落时自动拆成炼器精粹的品质列表（白绿蓝默勾，紫橙不勾）。 */
  autoDecomposeQualities: jsonb("auto_decompose_qualities").$type<string[]>().notNull().default(["white", "green", "blue"]),
  enhanceExp: bigint("enhance_exp", { mode: "number" }).notNull().default(0),
  bagBonus: integer("bag_bonus").notNull().default(0),
  /** 结算时不足 1 点修为的部分，单位万分之一点，0..9999。见 progress/settle.ts。 */
  cultivationRemainderBp: integer("cultivation_remainder_bp").notNull().default(0),
  /** 当前波次已经进行的秒数（前台在线时按波次周期推进）。 */
  waveProgress: doublePrecision("wave_progress").notNull().default(0),
  /** 连续阵亡次数（打赢一只就清零），客户端 ≥3 时提示去强化或切低关。 */
  waveDeathsInRow: integer("wave_deaths_in_row").notNull().default(0),
  /** 第四批：每日首领挑战总次数今天（按每日重置整点算）已经用了几次，和对应的日期（所有首领合计）。 */
  bossDailyCount: integer("boss_daily_count").notNull().default(0),
  bossDailyDay: text("boss_daily_day"),
  /** 首局引导。老玩家迁移成已结束；新注册从看修为开始。 */
  guide: jsonb("guide").$type<{ status: "active" | "done"; step: string; completed: string[] }>().notNull().default({ status: "active", step: "cultivate", completed: [] }),
});

export const playerItems = pgTable(
  "player_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    playerId: uuid("player_id")
      .notNull()
      .references(() => players.id),
    itemSlug: text("item_slug").notNull(),
    isStack: boolean("is_stack").notNull().default(false),
    quantity: bigint("quantity", { mode: "number" }).notNull().default(1),
    equippedSlot: text("equipped_slot"),
    enhanceLevel: integer("enhance_level").notNull().default(0),
    /** 已经突破过的最高节点等级（0 表示一个节点都没突破过） */
    breakLevel: integer("break_level").notNull().default(0),
    acquiredAt: timestamp("acquired_at", { withTimezone: true }).notNull().defaultNow(),
    source: text("source").notNull().default("drop"),
  },
  (table) => [
    index("player_items_player_idx").on(table.playerId),
    uniqueIndex("player_items_equipped_slot")
      .on(table.playerId, table.equippedSlot)
      .where(sql`${table.equippedSlot} is not null`),
    uniqueIndex("player_items_stack")
      .on(table.playerId, table.itemSlug)
      .where(sql`${table.isStack} = true`),
  ],
);

/** 「发放指定装备」流水（ADMIN_SPEC §14，迁移 0027）：每次发放一行，request_id 唯一（幂等键）。 */
/**
 * 第五批：一次性迁移「强化经验 → 炼器精粹」的记录（每个玩家最多一行，主键保证只迁一次）。
 * 迁移在玩家下次结算时做（actions.ts settleLocked），后台「装备强化」也能一键给所有玩家做完。
 */
/** 部位强化等级（0074）：绑格子不绑胚子；换下装备 enhance_level 归 0，部位等级仍保留。 */
export const playerSlotEnhances = pgTable(
  "player_slot_enhances",
  {
    playerId: uuid("player_id")
      .notNull()
      .references(() => players.id, { onDelete: "cascade" }),
    slot: text("slot").notNull(),
    enhanceLevel: integer("enhance_level").notNull().default(0),
  },
  (table) => [primaryKey({ name: "player_slot_enhances_pk", columns: [table.playerId, table.slot] })],
);

export const enhanceExpMigrations = pgTable("enhance_exp_migrations", {
  playerId: uuid("player_id")
    .primaryKey()
    .references(() => players.id, { onDelete: "cascade" }),
  enhanceExp: bigint("enhance_exp", { mode: "number" }).notNull(),
  essence: bigint("essence", { mode: "number" }).notNull(),
  ratioBp: integer("ratio_bp").notNull(),
  itemSlug: text("item_slug").notNull(),
  migratedAt: timestamp("migrated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const equipmentGrants = pgTable(
  "equipment_grants",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    requestId: text("request_id").notNull(),
    playerId: uuid("player_id")
      .notNull()
      .references(() => players.id),
    itemSlug: text("item_slug").notNull(),
    count: integer("count").notNull(),
    source: text("source").notNull(),
    sourceRef: text("source_ref"),
    operator: text("operator"),
    reason: text("reason"),
    note: text("note"),
    /** 这次发放生成的 player_items.id（按生成顺序）。 */
    instanceIds: jsonb("instance_ids").$type<string[]>().notNull().default([]),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("equipment_grants_request_id").on(table.requestId),
    index("equipment_grants_player_idx").on(table.playerId, table.createdAt),
    index("equipment_grants_source_idx").on(table.source, table.createdAt),
  ],
);

export type MailAttachment =
  | { kind: "spirit_stone"; quantity: number }
  | { kind: "item"; itemSlug: string; quantity: number };

/** 飞剑传书模板。全服信只存这一行，玩家打开邮箱时再写 mail_deliveries。 */
export const mailCampaigns = pgTable(
  "mail_campaigns",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    category: text("category").notNull(),
    title: text("title").notNull(),
    body: text("body").notNull(),
    attachments: jsonb("attachments").$type<MailAttachment[]>().notNull().default([]),
    audience: text("audience").notNull(),
    registeredBefore: timestamp("registered_before", { withTimezone: true }),
    expireAt: timestamp("expire_at", { withTimezone: true }).notNull(),
    status: text("status").notNull(),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    reason: text("reason").notNull(),
    note: text("note"),
    operator: text("operator"),
    requestId: text("request_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("mail_campaigns_request_id").on(table.requestId), index("mail_campaigns_sent_idx").on(table.status, table.expireAt)],
);

export const mailTargets = pgTable(
  "mail_targets",
  {
    campaignId: uuid("campaign_id")
      .notNull()
      .references(() => mailCampaigns.id),
    playerId: uuid("player_id")
      .notNull()
      .references(() => players.id),
  },
  (table) => [primaryKey({ columns: [table.campaignId, table.playerId] })],
);

export const mailDeliveries = pgTable(
  "mail_deliveries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    campaignId: uuid("campaign_id")
      .notNull()
      .references(() => mailCampaigns.id),
    playerId: uuid("player_id")
      .notNull()
      .references(() => players.id),
    deliveredAt: timestamp("delivered_at", { withTimezone: true }).notNull(),
    readAt: timestamp("read_at", { withTimezone: true }),
    claimedAt: timestamp("claimed_at", { withTimezone: true }),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (table) => [unique("mail_deliveries_campaign_player").on(table.campaignId, table.playerId), index("mail_deliveries_player_idx").on(table.playerId, table.deliveredAt)],
);

export const playerSkills = pgTable(
  "player_skills",
  {
    playerId: uuid("player_id")
      .notNull()
      .references(() => players.id),
    skillSlug: text("skill_slug").notNull(),
    learnedAt: timestamp("learned_at", { withTimezone: true }).notNull().defaultNow(),
    level: integer("level").notNull().default(1),
    /** 藏经阁：0 入门，1 小成，2 大成。 */
    mastery: integer("mastery").notNull().default(0),
    runningSlot: text("running_slot"),
  },
  (table) => [
    primaryKey({ columns: [table.playerId, table.skillSlug] }),
    uniqueIndex("player_skills_running_slot")
      .on(table.playerId, table.runningSlot)
      .where(sql`${table.runningSlot} is not null`),
  ],
);

export const playerStageProgress = pgTable(
  "player_stage_progress",
  {
    playerId: uuid("player_id")
      .notNull()
      .references(() => players.id),
    stageSlug: text("stage_slug").notNull(),
    unlockedAt: timestamp("unlocked_at", { withTimezone: true }).notNull().defaultNow(),
    firstClearedAt: timestamp("first_cleared_at", { withTimezone: true }),
    clearCount: integer("clear_count").notNull().default(0),
    bestClearSeconds: doublePrecision("best_clear_seconds"),
    /** 第三批的每关每日奖励次数（第四批起改成全局的 player_states.boss_daily_count，这两列不再读写，留着只为老数据）。 */
    dailyRewardCount: integer("daily_reward_count").notNull().default(0),
    dailyRewardDay: text("daily_reward_day"),
    /** 上一次自动挑战（输了）的时间：隔「自动挑战重试间隔」再试。 */
    autoChallengeAt: timestamp("auto_challenge_at", { withTimezone: true }),
    /** 第四批：首领已击败后，在本关挂机累计的小怪波数（攒够「每多少波刷一次首领」就打一场，余数留着）。 */
    idleWaves: integer("idle_waves").notNull().default(0),
  },
  (table) => [primaryKey({ columns: [table.playerId, table.stageSlug] })],
);

export const idempotencyKeys = pgTable(
  "idempotency_keys",
  {
    playerId: uuid("player_id")
      .notNull()
      .references(() => players.id),
    key: text("key").notNull(),
    endpoint: text("endpoint").notNull(),
    response: jsonb("response").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.playerId, table.key] })],
);

export const operationRecords = pgTable("operation_records", {
  id: uuid("id").primaryKey().defaultRandom(),
  at: timestamp("at", { withTimezone: true }).notNull(),
  actorType: actorType("actor_type").notNull(),
  actorId: uuid("actor_id"),
  actorName: text("actor_name").notNull(),
  action: operationAction("action").notNull(),
  result: operationResult("result").notNull(),
  reason: text("reason"),
  contentReleaseId: uuid("content_release_id"),
  summary: jsonb("summary").notNull(),
});

export const repairPreviews = pgTable("repair_previews", {
  id: uuid("id").primaryKey().defaultRandom(),
  repairName: text("repair_name").notNull(),
  entries: jsonb("entries").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  stateToken: text("state_token").notNull(),
});

export const contentDocuments = pgTable(
  "content_documents",
  {
    releaseId: uuid("release_id")
      .notNull()
      .references(() => contentReleases.id),
    kind: text("kind").notNull(),
    body: jsonb("body").notNull(),
  },
  (table) => [primaryKey({ columns: [table.releaseId, table.kind] })],
);

export const appReleases = pgTable("app_releases", {
  id: uuid("id").primaryKey().defaultRandom(),
  versionName: text("version_name").notNull(),
  versionCode: integer("version_code").notNull().unique(),
  releaseNotes: text("release_notes").notNull().default(""),
  forceUpdate: boolean("force_update").notNull().default(false),
  sha256: text("sha256").notNull(),
  sizeBytes: integer("size_bytes").notNull(),
  storedName: text("stored_name").notNull(),
  isCurrent: boolean("is_current").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const repairApplications = pgTable(
  "repair_applications",
  {
    repairName: text("repair_name").notNull(),
    playerId: uuid("player_id")
      .notNull()
      .references(() => players.id),
    previewId: uuid("preview_id")
      .notNull()
      .references(() => repairPreviews.id),
    appliedAt: timestamp("applied_at", { withTimezone: true }).notNull(),
  },
  (table) => [unique("repair_applications_name_player").on(table.repairName, table.playerId)],
);

/** 离线结算记录：一次离线（两次结算间隔超过在线判定）的结果。≥ 弹窗最短时长的会让客户端弹“闭关归来”，点“已读”只是确认，不领取（修为已经入账）。 */
export const playerOfflineReports = pgTable("player_offline_reports", {
  id: uuid("id").primaryKey().defaultRandom(),
  playerId: uuid("player_id")
    .notNull()
    .references(() => players.id),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
  endedAt: timestamp("ended_at", { withTimezone: true }).notNull(),
  /** 离线总秒数（可能超过上限）。 */
  seconds: integer("seconds").notNull(),
  /** 实际计入的秒数（≤ 离线上限）。 */
  countedSeconds: integer("counted_seconds").notNull(),
  hitCap: boolean("hit_cap").notNull().default(false),
  gained: bigint("gained", { mode: "number" }).notNull().default(0),
  baseGained: bigint("base_gained", { mode: "number" }).notNull().default(0),
  bonusGained: bigint("bonus_gained", { mode: "number" }).notNull().default(0),
  realmSlug: text("realm_slug").notNull(),
  /** 离线发放的物品（挂机掉落表 + 种子等），供客户端战利品弹层。 */
  loot: jsonb("loot")
    .$type<{ itemSlug: string; quantity: number; quality: string | null; idle?: boolean; seed?: boolean }[]>()
    .notNull()
    .default([]),
  /** 行囊满导致装备掉落被跳过。 */
  bagFullSkipped: boolean("bag_full_skipped").notNull().default(false),
  acknowledgedAt: timestamp("acknowledged_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** 洞府药园地块：有种子才有行；领取后删除该行。 */
export const playerDongfuPlots = pgTable(
  "player_dongfu_plots",
  {
    playerId: uuid("player_id")
      .notNull()
      .references(() => players.id, { onDelete: "cascade" }),
    slot: integer("slot").notNull(),
    seedSlug: text("seed_slug"),
    plantedAt: timestamp("planted_at", { withTimezone: true }),
    matureAt: timestamp("mature_at", { withTimezone: true }),
    /** P1 灵气：0～globals.dongfu.gardenAuraMax。 */
    aura: integer("aura").notNull().default(0),
    /** ready 达龄写入；now>=ancient_at ⇒ 可领万年。 */
    ancientAt: timestamp("ancient_at", { withTimezone: true }),
  },
  (table) => [primaryKey({ columns: [table.playerId, table.slot] })],
);

/** 洞府灵仆与设施等级。首次读 state 时按 globals.dongfu 发初始灵仆 / 灵木。 */
export const playerDongfu = pgTable("player_dongfu", {
  playerId: uuid("player_id")
    .primaryKey()
    .references(() => players.id, { onDelete: "cascade" }),
  servantTotal: integer("servant_total").notNull(),
  gardenAllocation: integer("garden_allocation").notNull().default(0),
  alchemyAllocation: integer("alchemy_allocation").notNull().default(0),
  gardenLevel: integer("garden_level").notNull().default(1),
  alchemyLevel: integer("alchemy_level").notNull().default(1),
  woodGranted: boolean("wood_granted").notNull().default(false),
  /** 首次进洞府是否已发 startingSeeds。 */
  seedsGranted: boolean("seeds_granted").notNull().default(false),
  /** 已悟丹方 slug 列表；starter 可登录时合并。 */
  discoveredRecipeSlugs: jsonb("discovered_recipe_slugs").$type<string[]>().notNull().default([]),
  /** 日界试炼计数：{ dayKey, count, extraBought }。 */
  trialUsedOnDay: jsonb("trial_used_on_day").$type<{ dayKey: string; count: number; extraBought: number } | null>(),
  /** 丹道经验；P1 先落库，头衔 P2 再读。 */
  alchemyXp: integer("alchemy_xp").notNull().default(0),
  /** 阵法日游累计经验。 */
  arrayXp: integer("array_xp").notNull().default(0),
  /** 最近一次接引成功日 YYYY-MM-DD Asia/Shanghai。 */
  lastClearDay: text("last_clear_day"),
  /** 最近一次通关关卡，审计用。 */
  lastPuzzleId: text("last_puzzle_id"),
  /** 傀儡产线仓内状态（JSON：settledAt + lines）。 */
  puppetState: jsonb("puppet_state"),
  /** 器道经验。 */
  forgeXp: integer("forge_xp").notNull().default(0),
});

/** 洞府炼丹队列：claimed_at 为空表示未领取（占队列）；领取后保留记录。 */

/** 洞府炼器队列：claimed_at 空表示进行中/待领。 */
export const playerDongfuForge = pgTable(
  "player_dongfu_forge",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    playerId: uuid("player_id")
      .notNull()
      .references(() => players.id, { onDelete: "cascade" }),
    blueprintSlug: text("blueprint_slug").notNull(),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
    readyAt: timestamp("ready_at", { withTimezone: true }).notNull(),
    claimedAt: timestamp("claimed_at", { withTimezone: true }),
    rolledQuality: text("rolled_quality"),
    outputItemSlug: text("output_item_slug"),
  },
  (table) => [index("player_dongfu_forge_player_idx").on(table.playerId)],
);

/** 午时论道：每人每天一份答卷。choices 里 -1 表示超时或散场未答。elapsed_ms 与 choices 对齐，用来比名次。 */
export const playerQuizDays = pgTable(
  "player_quiz_days",
  {
    playerId: uuid("player_id")
      .notNull()
      .references(() => players.id, { onDelete: "cascade" }),
    dayKey: text("day_key").notNull(),
    choices: jsonb("choices").$type<number[]>().notNull().default([]),
    elapsedMs: jsonb("elapsed_ms").$type<number[]>().notNull().default([]),
    questionStartedAt: timestamp("question_started_at", { withTimezone: true }),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    stonesGranted: integer("stones_granted").notNull().default(0),
    cultivationGranted: doublePrecision("cultivation_granted").notNull().default(0),
    streak: integer("streak").notNull().default(0),
    streakStones: integer("streak_stones").notNull().default(0),
    rank: integer("rank"),
    rankStones: integer("rank_stones").notNull().default(0),
  },
  (table) => [primaryKey({ columns: [table.playerId, table.dayKey] }), index("player_quiz_days_day_idx").on(table.dayKey)],
);

/** 某一天的名次已经算过。散场后第一次有人打开论道时写入，避免重复发传书。 */
export const quizDaySettlements = pgTable("quiz_day_settlements", {
  dayKey: text("day_key").primaryKey(),
  settledAt: timestamp("settled_at", { withTimezone: true }).notNull(),
});

/** 灵宠：魂火、阴气、灵棺和当天的收取次数。 */
export const playerBeastHalls = pgTable("player_beast_halls", {
  playerId: uuid("player_id")
    .primaryKey()
    .references(() => players.id, { onDelete: "cascade" }),
  coffinLevel: integer("coffin_level").notNull().default(1),
  soulFire: integer("soul_fire").notNull().default(0),
  yinQi: integer("yin_qi").notNull().default(0),
  soulClaimDay: text("soul_claim_day"),
  seekDay: text("seek_day"),
  seekCount: integer("seek_count").notNull().default(0),
  yinBuyDay: text("yin_buy_day"),
  yinBought: integer("yin_bought").notNull().default(0),
});

/** 一只灵宠。deploy_slot 1 到 3 是上阵顺序。没上阵的也算一部分属性。塑魂只升不退。 */
export const playerBeasts = pgTable(
  "player_beasts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    playerId: uuid("player_id")
      .notNull()
      .references(() => players.id, { onDelete: "cascade" }),
    slug: text("slug").notNull(),
    realmOrder: integer("realm_order").notNull().default(0),
    realmXp: doublePrecision("realm_xp").notNull().default(0),
    star: integer("star").notNull().default(0),
    deploySlot: integer("deploy_slot"),
    inCoffin: boolean("in_coffin").notNull().default(false),
    weaponItemId: uuid("weapon_item_id").references(() => playerItems.id, { onDelete: "set null" }),
    clothesItemId: uuid("clothes_item_id").references(() => playerItems.id, { onDelete: "set null" }),
    extraSkillSlug: text("extra_skill_slug"),
    coffinSince: timestamp("coffin_since", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique("player_beasts_player_slug").on(table.playerId, table.slug),
    uniqueIndex("player_beasts_deploy_idx").on(table.playerId, table.deploySlot).where(sql`${table.deploySlot} is not null`),
    uniqueIndex("player_beasts_coffin_idx").on(table.playerId).where(sql`${table.inCoffin} = true`),
    uniqueIndex("player_beasts_weapon_idx").on(table.weaponItemId).where(sql`${table.weaponItemId} is not null`),
    uniqueIndex("player_beasts_clothes_idx").on(table.clothesItemId).where(sql`${table.clothesItemId} is not null`),
  ],
);

/** 通天塔。层数、塔币、赐福和护持都只在这座塔里，不写回战力和修为。 */
export const playerTowers = pgTable(
  "player_towers",
  {
    playerId: uuid("player_id")
      .primaryKey()
      .references(() => players.id, { onDelete: "cascade" }),
    highestFloor: integer("highest_floor").notNull().default(0),
    reachedAt: timestamp("reached_at", { withTimezone: true }),
    climbSeconds: integer("climb_seconds").notNull().default(0),
    coins: integer("coins").notNull().default(0),
    attackStacks: integer("attack_stacks").notNull().default(0),
    defenseStacks: integer("defense_stacks").notNull().default(0),
    hpStacks: integer("hp_stacks").notNull().default(0),
    pendingFloor: integer("pending_floor"),
    pendingOptions: jsonb("pending_options").notNull().default([]),
    guardReady: boolean("guard_ready").notNull().default(false),
    sweepDay: text("sweep_day"),
    sweepCount: integer("sweep_count").notNull().default(0),
    sweepsBought: integer("sweeps_bought").notNull().default(0),
    weekKey: text("week_key"),
    weekGain: integer("week_gain").notNull().default(0),
    weekAt: timestamp("week_at", { withTimezone: true }),
    lastWeekGain: integer("last_week_gain").notNull().default(0),
    lastWeekRank: integer("last_week_rank"),
    lastWeekCoins: integer("last_week_coins").notNull().default(0),
    lastFight: jsonb("last_fight"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("player_towers_week_idx").on(table.weekKey), index("player_towers_floor_idx").on(table.highestFloor)],
);

/** 某一周的通天塔名次已经算过。到了下一周，第一次有人打开塔时写入。 */
export const towerWeekSettlements = pgTable("tower_week_settlements", {
  weekKey: text("week_key").primaryKey(),
  settledAt: timestamp("settled_at", { withTimezone: true }).notNull(),
});

/** 逢识：闻舟的交情、每天四次，以及他有没有留下。 */
export const playerAcquaintances = pgTable("player_acquaintances", {
  playerId: uuid("player_id")
    .primaryKey()
    .references(() => players.id, { onDelete: "cascade" }),
  affinity: integer("affinity").notNull().default(0),
  met: boolean("met").notNull().default(false),
  staying: boolean("staying").notNull().default(false),
  actionsDay: text("actions_day"),
  actionsUsed: integer("actions_used").notNull().default(0),
  giftDay: text("gift_day"),
  sparDay: text("spar_day"),
  demandDay: text("demand_day"),
  visitDay: text("visit_day"),
  companyDay: text("company_day"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** 路上的人，每人只能答一次。选项本身就是钥匙。 */
export const playerRoadChoices = pgTable(
  "player_road_choices",
  {
    playerId: uuid("player_id")
      .notNull()
      .references(() => players.id, { onDelete: "cascade" }),
    visitorId: text("visitor_id").notNull(),
    optionId: text("option_id").notNull(),
    chosenAt: timestamp("chosen_at", { withTimezone: true }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.playerId, table.visitorId] })],
);

/** 闻舟交代的事。打开之后就留着，关卡早就打过也能回来领。 */
export const playerErrands = pgTable(
  "player_errands",
  {
    playerId: uuid("player_id")
      .notNull()
      .references(() => players.id, { onDelete: "cascade" }),
    errandId: text("errand_id").notNull(),
    openedAt: timestamp("opened_at", { withTimezone: true }).notNull(),
    claimedAt: timestamp("claimed_at", { withTimezone: true }),
  },
  (table) => [primaryKey({ columns: [table.playerId, table.errandId] })],
);

export const playerBeastFragments = pgTable(
  "player_beast_fragments",
  {
    playerId: uuid("player_id")
      .notNull()
      .references(() => players.id, { onDelete: "cascade" }),
    slug: text("slug").notNull(),
    count: integer("count").notNull().default(0),
  },
  (table) => [primaryKey({ columns: [table.playerId, table.slug] })],
);

/** 藏经阁研修。和炼丹共用队列长度；取消未完成的研修会退还技能书。 */
export const playerDongfuScripture = pgTable(
  "player_dongfu_scripture",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    playerId: uuid("player_id")
      .notNull()
      .references(() => players.id, { onDelete: "cascade" }),
    skillSlug: text("skill_slug").notNull(),
    books: integer("books").notNull(),
    targetMastery: integer("target_mastery").notNull(),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
    readyAt: timestamp("ready_at", { withTimezone: true }).notNull(),
    claimedAt: timestamp("claimed_at", { withTimezone: true }),
  },
  (table) => [index("player_dongfu_scripture_player_idx").on(table.playerId)],
);

export const playerDongfuAlchemy = pgTable(
  "player_dongfu_alchemy",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    playerId: uuid("player_id")
      .notNull()
      .references(() => players.id, { onDelete: "cascade" }),
    recipeSlug: text("recipe_slug").notNull(),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
    readyAt: timestamp("ready_at", { withTimezone: true }).notNull(),
    claimedAt: timestamp("claimed_at", { withTimezone: true }),
  },
  (table) => [index("player_dongfu_alchemy_player_idx").on(table.playerId)],
);

/**
 * 临时属性丹生效 buff。表结构以迁移 0060 为准（0048 为 CREATE TABLE IF NOT EXISTS，同结构）。
 * useItem / applyPillUse 落库；战斗结算读取未过期行并乘算攻防。
 */
export const playerActiveBuffs = pgTable(
  "player_active_buffs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    playerId: uuid("player_id")
      .notNull()
      .references(() => players.id, { onDelete: "cascade" }),
    buffStat: text("buff_stat").notNull(),
    buffBp: integer("buff_bp").notNull(),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    sourceItemSlug: text("source_item_slug").notNull(),
  },
  (table) => [index("player_active_buffs_player_idx").on(table.playerId)],
);

/** 后台战斗预览草稿。不参与内容发布，游戏和 animation_packs 都不读。 */
export const battlePreviewDrafts = pgTable("battle_preview_drafts", {
  id: text("id").primaryKey(),
  document: jsonb("document").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** 当前动画包。开发阶段一份即生效，战斗预览草稿不写这张表。 */
export const animationPacks = pgTable("animation_packs", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  subject: text("subject").notNull(),
  manifest: jsonb("manifest").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** 迷雾秘境进度：位置、已开雾、箱/怪状态、游历点日限。 */
export const playerFogRuns = pgTable(
  "player_fog_runs",
  {
    playerId: uuid("player_id")
      .notNull()
      .references(() => players.id, { onDelete: "cascade" }),
    mapId: text("map_id").notNull(),
    posR: integer("pos_r").notNull().default(0),
    posC: integer("pos_c").notNull().default(0),
    revealed: jsonb("revealed").$type<string[]>().notNull().default([]),
    objects: jsonb("objects")
      .$type<Record<string, { opened?: boolean; defeated?: boolean }>>()
      .notNull()
      .default({}),
    travelPoints: integer("travel_points").notNull().default(0),
    travelDay: text("travel_day"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ name: "player_fog_runs_pk", columns: [table.playerId, table.mapId] })],
);

