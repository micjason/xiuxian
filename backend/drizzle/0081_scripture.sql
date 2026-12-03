-- 藏经阁：功法入门 / 小成 / 大成，以及研修队列。
ALTER TABLE "player_skills" ADD COLUMN IF NOT EXISTS "mastery" integer DEFAULT 0;
--> statement-breakpoint
UPDATE "player_skills" SET "mastery" = 0 WHERE "mastery" IS NULL;
--> statement-breakpoint
ALTER TABLE "player_skills" ALTER COLUMN "mastery" SET DEFAULT 0;
--> statement-breakpoint
ALTER TABLE "player_skills" ALTER COLUMN "mastery" SET NOT NULL;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "player_dongfu_scripture" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "player_id" uuid NOT NULL REFERENCES "players"("id") ON DELETE cascade,
  "skill_slug" text NOT NULL,
  "books" integer NOT NULL,
  "target_mastery" integer NOT NULL,
  "started_at" timestamp with time zone NOT NULL,
  "ready_at" timestamp with time zone NOT NULL,
  "claimed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "player_dongfu_scripture_player_idx" ON "player_dongfu_scripture" ("player_id");
