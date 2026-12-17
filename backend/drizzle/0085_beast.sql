CREATE TABLE "player_beast_halls" (
  "player_id" uuid PRIMARY KEY REFERENCES "players"("id") ON DELETE CASCADE,
  "coffin_level" integer NOT NULL DEFAULT 1,
  "soul_fire" integer NOT NULL DEFAULT 0,
  "yin_qi" integer NOT NULL DEFAULT 0,
  "soul_claim_day" text,
  "seek_day" text,
  "seek_count" integer NOT NULL DEFAULT 0,
  "yin_buy_day" text,
  "yin_bought" integer NOT NULL DEFAULT 0
);

CREATE TABLE "player_beasts" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "player_id" uuid NOT NULL REFERENCES "players"("id") ON DELETE CASCADE,
  "slug" text NOT NULL,
  "realm_order" integer NOT NULL DEFAULT 0,
  "realm_xp" double precision NOT NULL DEFAULT 0,
  "star" integer NOT NULL DEFAULT 0,
  "deploy_slot" integer,
  "in_coffin" boolean NOT NULL DEFAULT false,
  "weapon_item_id" uuid REFERENCES "player_items"("id") ON DELETE SET NULL,
  "clothes_item_id" uuid REFERENCES "player_items"("id") ON DELETE SET NULL,
  "extra_skill_slug" text,
  "coffin_since" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  UNIQUE ("player_id", "slug")
);

CREATE UNIQUE INDEX "player_beasts_deploy_idx" ON "player_beasts" ("player_id", "deploy_slot") WHERE "deploy_slot" IS NOT NULL;
CREATE UNIQUE INDEX "player_beasts_coffin_idx" ON "player_beasts" ("player_id") WHERE "in_coffin";
CREATE UNIQUE INDEX "player_beasts_weapon_idx" ON "player_beasts" ("weapon_item_id") WHERE "weapon_item_id" IS NOT NULL;
CREATE UNIQUE INDEX "player_beasts_clothes_idx" ON "player_beasts" ("clothes_item_id") WHERE "clothes_item_id" IS NOT NULL;

CREATE TABLE "player_beast_fragments" (
  "player_id" uuid NOT NULL REFERENCES "players"("id") ON DELETE CASCADE,
  "slug" text NOT NULL,
  "count" integer NOT NULL DEFAULT 0,
  PRIMARY KEY ("player_id", "slug")
);
