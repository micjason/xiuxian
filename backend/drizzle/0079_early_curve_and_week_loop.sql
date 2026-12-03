-- 炼气到金丹：金丹二层突破消耗提到 250 万，最勤奋模拟约第 4 天进入金丹三层。
-- 金丹三层突破消耗提到 80 万，避免进层当天就连破到元婴。只改仍是旧数字的行。
-- 前九关各加一件本境装备的首通/重复指定掉落。凝露草约 6 小时成熟，可炼凝露丹；筑基兵图纸约 2 小时。

UPDATE "content_realms"
SET "breakthrough_cost" = 2500000, "updated_at" = now()
WHERE "slug" = 'jindan_2' AND "breakthrough_cost" = 504000;
--> statement-breakpoint
UPDATE "content_realms"
SET "breakthrough_cost" = 800000, "updated_at" = now()
WHERE "slug" = 'jindan_3' AND "breakthrough_cost" IN (77760, 0);
--> statement-breakpoint
INSERT INTO "content_items" ("slug", "display_name", "description", "kind", "quality", "stackable", "icon_key", "origin", "effect")
VALUES
  ('seed_ninglu', '凝露种子', '药园种植，约六小时成熟，收获凝露草。', 'material', 'blue', true, 'seed_qingxin', 'manual', null),
  ('herb_ninglu', '凝露草', '凝露种子的收获，用来炼凝露丹。', 'material', 'blue', true, 'herb_qingxin', 'manual', null),
  ('pill_ninglu', '凝露丹', '使用后增加一笔修为。灵石只是炼制费用，不能代替这味草。', 'pill', 'blue', true, 'pill_cultivate', 'manual', '{"cultivationGain":800}'::jsonb)
ON CONFLICT ("slug") DO NOTHING;
--> statement-breakpoint
UPDATE "content_globals"
SET "dongfu" = jsonb_set("dongfu", '{seeds}', ("dongfu"->'seeds') || '[{"seedSlug":"seed_ninglu","herbSlug":"herb_ninglu","growSeconds":21600}]'::jsonb)
WHERE "id" = 1
  AND "dongfu" ? 'seeds'
  AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements("dongfu"->'seeds') seed WHERE seed->>'seedSlug' = 'seed_ninglu');
--> statement-breakpoint
UPDATE "content_globals"
SET "dongfu" = jsonb_set("dongfu", '{startingSeeds}', ("dongfu"->'startingSeeds') || '[{"itemSlug":"seed_ninglu","quantity":4}]'::jsonb)
WHERE "id" = 1
  AND "dongfu" ? 'startingSeeds'
  AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements("dongfu"->'startingSeeds') seed WHERE seed->>'itemSlug' = 'seed_ninglu');
--> statement-breakpoint
UPDATE "content_globals"
SET "dongfu" = jsonb_set("dongfu", '{seedOffers}', ("dongfu"->'seedOffers') || '[{"seedSlug":"seed_ninglu","spiritStones":8,"quantity":2}]'::jsonb)
WHERE "id" = 1
  AND "dongfu" ? 'seedOffers'
  AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements("dongfu"->'seedOffers') offer WHERE offer->>'seedSlug' = 'seed_ninglu');
--> statement-breakpoint
UPDATE "content_globals"
SET "dongfu" = jsonb_set(
  "dongfu",
  '{recipes}',
  ("dongfu"->'recipes') || '[{"recipeSlug":"pill_ninglu","outputItemSlug":"pill_ninglu","outputQty":1,"craftSeconds":1200,"spiritStones":8,"discoverMode":"starter","usageTag":"cultivate","costs":[{"itemSlug":"herb_ninglu","count":2}],"effect":{"cultivationGain":800}}]'::jsonb
)
WHERE "id" = 1
  AND "dongfu" ? 'recipes'
  AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements("dongfu"->'recipes') recipe WHERE recipe->>'recipeSlug' = 'pill_ninglu');
--> statement-breakpoint
UPDATE "content_globals"
SET "dongfu" = jsonb_set(
  "dongfu",
  '{forge,blueprints}',
  ("dongfu"->'forge'->'blueprints') || '[{"blueprintSlug":"bp_weapon_zhuji","displayName":"筑基兵图纸","slot":"weapon","craftSeconds":7200,"costs":[{"itemSlug":"wood_lingmu","count":20},{"itemSlug":"puppet_stone","count":12}],"outputByQuality":{"white":"gear_major4_weapon_white","green":"gear_major4_weapon_green","blue":"gear_major4_weapon_blue","purple":"gear_major4_weapon_purple","orange":"gear_major4_weapon_orange"}}]'::jsonb
)
WHERE "id" = 1
  AND "dongfu"->'forge' ? 'blueprints'
  AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements("dongfu"->'forge'->'blueprints') blueprint WHERE blueprint->>'blueprintSlug' = 'bp_weapon_zhuji')
  AND EXISTS (SELECT 1 FROM "content_items" WHERE "slug" = 'gear_major4_weapon_green');
--> statement-breakpoint
UPDATE "content_stages" AS stage
SET "designated_drops" = stage."designated_drops" || jsonb_build_array(
      jsonb_build_object('itemSlug', drop.item_slug, 'trigger', 'boss_first', 'chanceBp', 10000, 'count', 1),
      jsonb_build_object('itemSlug', drop.item_slug, 'trigger', 'boss_repeat', 'chanceBp', 3000, 'count', 1)
    ),
    "updated_at" = now()
FROM (VALUES
  ('lianqi_1', 'gear_major1_weapon_green'),
  ('lianqi_2', 'gear_major1_helmet_green'),
  ('lianqi_3', 'gear_major1_clothes_blue'),
  ('zhuji_1', 'gear_major4_weapon_green'),
  ('zhuji_2', 'gear_major4_helmet_green'),
  ('zhuji_3', 'gear_major4_clothes_blue'),
  ('jindan_1', 'gear_major7_weapon_green'),
  ('jindan_2', 'gear_major7_helmet_green'),
  ('jindan_3', 'gear_major7_clothes_blue')
) AS drop(stage_slug, item_slug)
WHERE stage."slug" = drop.stage_slug
  AND EXISTS (SELECT 1 FROM "content_items" item WHERE item."slug" = drop.item_slug)
  AND NOT EXISTS (
    SELECT 1 FROM jsonb_array_elements(stage."designated_drops") entry
    WHERE entry->>'itemSlug' = drop.item_slug AND entry->>'trigger' = 'boss_first'
  );
