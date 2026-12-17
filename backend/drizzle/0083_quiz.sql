CREATE TABLE "player_quiz_days" (
  "player_id" uuid NOT NULL REFERENCES "players"("id") ON DELETE CASCADE,
  "day_key" text NOT NULL,
  "choices" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "question_started_at" timestamptz,
  "finished_at" timestamptz,
  "stones_granted" integer NOT NULL DEFAULT 0,
  "cultivation_granted" double precision NOT NULL DEFAULT 0,
  PRIMARY KEY ("player_id", "day_key")
);
