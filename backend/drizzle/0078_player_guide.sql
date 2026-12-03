-- 首局引导进度。已有玩家标成结束，避免升级后被重新拦住。新注册走列默认，从「看修为」开始。

ALTER TABLE "player_states" ADD COLUMN IF NOT EXISTS "guide" jsonb;

UPDATE "player_states"
SET "guide" = '{"status":"done","step":"done","completed":[]}'::jsonb
WHERE "guide" IS NULL;

ALTER TABLE "player_states" ALTER COLUMN "guide" SET DEFAULT '{"status":"active","step":"cultivate","completed":[]}'::jsonb;
ALTER TABLE "player_states" ALTER COLUMN "guide" SET NOT NULL;
