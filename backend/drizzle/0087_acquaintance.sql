CREATE TABLE IF NOT EXISTS "player_acquaintances" (
  "player_id" uuid PRIMARY KEY REFERENCES "players"("id") ON DELETE cascade,
  "affinity" integer DEFAULT 0 NOT NULL,
  "met" boolean DEFAULT false NOT NULL,
  "staying" boolean DEFAULT false NOT NULL,
  "actions_day" text,
  "actions_used" integer DEFAULT 0 NOT NULL,
  "gift_day" text,
  "spar_day" text,
  "demand_day" text,
  "visit_day" text,
  "company_day" text,
  "created_at" timestamptz DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "player_road_choices" (
  "player_id" uuid NOT NULL REFERENCES "players"("id") ON DELETE cascade,
  "visitor_id" text NOT NULL,
  "option_id" text NOT NULL,
  "chosen_at" timestamptz NOT NULL,
  PRIMARY KEY ("player_id", "visitor_id")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "player_errands" (
  "player_id" uuid NOT NULL REFERENCES "players"("id") ON DELETE cascade,
  "errand_id" text NOT NULL,
  "opened_at" timestamptz NOT NULL,
  "claimed_at" timestamptz,
  PRIMARY KEY ("player_id", "errand_id")
);
