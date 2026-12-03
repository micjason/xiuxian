-- 技能战斗效果与流派。套装和技能目录由服务器启动时写入，不在这条迁移里塞数据。
ALTER TABLE "content_skills" ADD COLUMN IF NOT EXISTS "effects" jsonb;
--> statement-breakpoint
ALTER TABLE "content_skills" ADD COLUMN IF NOT EXISTS "school" text;
