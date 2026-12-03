-- 飞剑传书：一封模板 + 玩家打开邮箱时再投递。when 必须大于 0081（1802100000000）。
CREATE TABLE IF NOT EXISTS "mail_campaigns" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "category" text NOT NULL,
  "title" text NOT NULL,
  "body" text NOT NULL,
  "attachments" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "audience" text NOT NULL,
  "registered_before" timestamp with time zone,
  "expire_at" timestamp with time zone NOT NULL,
  "status" text NOT NULL,
  "sent_at" timestamp with time zone,
  "reason" text NOT NULL,
  "note" text,
  "operator" text,
  "request_id" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "mail_campaigns_category_check" CHECK ("category" IN ('system', 'reward', 'compensation', 'activity')),
  CONSTRAINT "mail_campaigns_audience_check" CHECK ("audience" IN ('players', 'existing', 'everyone')),
  CONSTRAINT "mail_campaigns_status_check" CHECK ("status" IN ('sent', 'stopped'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "mail_campaigns_request_id" ON "mail_campaigns" ("request_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "mail_campaigns_sent_idx" ON "mail_campaigns" ("status", "expire_at");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "mail_targets" (
  "campaign_id" uuid NOT NULL REFERENCES "mail_campaigns"("id"),
  "player_id" uuid NOT NULL REFERENCES "players"("id"),
  CONSTRAINT "mail_targets_pk" PRIMARY KEY ("campaign_id", "player_id")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "mail_deliveries" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "campaign_id" uuid NOT NULL REFERENCES "mail_campaigns"("id"),
  "player_id" uuid NOT NULL REFERENCES "players"("id"),
  "delivered_at" timestamp with time zone NOT NULL,
  "read_at" timestamp with time zone,
  "claimed_at" timestamp with time zone,
  "deleted_at" timestamp with time zone,
  CONSTRAINT "mail_deliveries_campaign_player" UNIQUE ("campaign_id", "player_id")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "mail_deliveries_player_idx" ON "mail_deliveries" ("player_id", "delivered_at");
