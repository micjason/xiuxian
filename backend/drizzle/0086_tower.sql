CREATE TABLE IF NOT EXISTS "player_towers" (
  "player_id" uuid PRIMARY KEY REFERENCES "players"("id") ON DELETE cascade,
  "highest_floor" integer DEFAULT 0 NOT NULL,
  "reached_at" timestamptz,
  "climb_seconds" integer DEFAULT 0 NOT NULL,
  "coins" integer DEFAULT 0 NOT NULL,
  "attack_stacks" integer DEFAULT 0 NOT NULL,
  "defense_stacks" integer DEFAULT 0 NOT NULL,
  "hp_stacks" integer DEFAULT 0 NOT NULL,
  "pending_floor" integer,
  "pending_options" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "guard_ready" boolean DEFAULT false NOT NULL,
  "sweep_day" text,
  "sweep_count" integer DEFAULT 0 NOT NULL,
  "sweeps_bought" integer DEFAULT 0 NOT NULL,
  "week_key" text,
  "week_gain" integer DEFAULT 0 NOT NULL,
  "week_at" timestamptz,
  "last_week_gain" integer DEFAULT 0 NOT NULL,
  "last_week_rank" integer,
  "last_week_coins" integer DEFAULT 0 NOT NULL,
  "last_fight" jsonb,
  "created_at" timestamptz DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "player_towers_week_idx" ON "player_towers" ("week_key");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "player_towers_floor_idx" ON "player_towers" ("highest_floor");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "tower_week_settlements" (
  "week_key" text PRIMARY KEY,
  "settled_at" timestamptz NOT NULL
);
