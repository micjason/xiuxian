ALTER TABLE "player_quiz_days" ADD COLUMN "elapsed_ms" jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE "player_quiz_days" ADD COLUMN "streak" integer NOT NULL DEFAULT 0;
ALTER TABLE "player_quiz_days" ADD COLUMN "streak_stones" integer NOT NULL DEFAULT 0;
ALTER TABLE "player_quiz_days" ADD COLUMN "rank" integer;
ALTER TABLE "player_quiz_days" ADD COLUMN "rank_stones" integer NOT NULL DEFAULT 0;
CREATE INDEX "player_quiz_days_day_idx" ON "player_quiz_days" ("day_key");

CREATE TABLE "quiz_day_settlements" (
  "day_key" text PRIMARY KEY,
  "settled_at" timestamptz NOT NULL
);
