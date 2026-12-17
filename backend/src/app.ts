import { randomInt as cryptoRandomInt, randomUUID } from "node:crypto";
import rateLimit from "@fastify/rate-limit";
import multipart from "@fastify/multipart";
import { sql } from "drizzle-orm";
import Fastify, { type FastifyInstance } from "fastify";
import { contentCurrent } from "./db/schema.js";
import { authPlugin } from "./plugins/auth.js";
import { AppError } from "./shared/errors.js";
import { registerAuthRoutes } from "./modules/auth/routes.js";
import { registerContentRoutes } from "./modules/content/routes.js";
import { registerDraftRoutes } from "./modules/content/draft-routes.js";
import { registerNoticeRoutes } from "./modules/notices/routes.js";
import { registerRevisionGuards, registerRevisionRoutes } from "./modules/content/revisions.js";
import { registerOperationRoutes } from "./modules/operations/routes.js";
import type { Db } from "./modules/operations/record.js";
import { registerPlayerRoutes } from "./modules/player/routes.js";
import { registerReleaseRoutes } from "./modules/releases/routes.js";
import { registerRepairRoutes } from "./modules/repairs/routes.js";
import { registerGmRoutes } from "./modules/tools/gm.js";
import { registerLoopRoutes } from "./modules/loop/routes.js";
import { registerMailRoutes } from "./modules/mail/routes.js";
import { registerDongfuRoutes } from "./modules/dongfu/routes.js";
import { registerQuizRoutes } from "./modules/quiz/routes.js";
import { registerBeastRoutes } from "./modules/beast/routes.js";
import { registerTowerRoutes } from "./modules/tower/routes.js";
import { registerAcquaintanceRoutes } from "./modules/acquaintance/routes.js";
import { registerBattlePreviewRoutes } from "./modules/battle-preview/routes.js";
import { registerFogRoutes } from "./modules/fog/routes.js";
import { registerSimRoutes } from "./modules/sim/routes.js";
import { registerStaticSite } from "./plugins/static-site.js";

export const logRedact = ["req.headers.authorization", "*.password", "*.token"];

export async function buildApp(
  db: Db,
  now: () => Date = () => new Date(),
  options: { randomInt?: (min: number, max: number) => number } = {},
): Promise<FastifyInstance> {
  // 前面有 nginx 时设 TRUST_PROXY=127.0.0.1，限流和日志才按玩家真实 IP 算；没设就不信任任何代理头。
  const trustProxy = process.env.TRUST_PROXY ? process.env.TRUST_PROXY : false;
  const app = Fastify({
    trustProxy,
    logger: {
      level: process.env.VITEST ? "silent" : (process.env.LOG_LEVEL ?? "info"),
      redact: logRedact,
    },
    genReqId: (request) => {
      const incoming = request.headers["x-request-id"];
      return typeof incoming === "string" && incoming.length > 0 ? incoming : randomUUID();
    },
  });
  app.addHook("onRequest", async (request, reply) => {
    reply.header("x-request-id", request.id);
  });
  app.setErrorHandler((error: unknown, _request, reply) => {
    if (error instanceof AppError) {
      return reply.code(error.status).send(error.body());
    }
    const statusCode =
      error && typeof error === "object" && "statusCode" in error && typeof error.statusCode === "number"
        ? error.statusCode
        : 500;
    const message = error instanceof Error ? error.message : "请求参数不正确";
    if (statusCode === 400) {
      return reply.code(400).send(new AppError("INVALID_INPUT", message).body());
    }
    if (statusCode === 429) {
      return reply.code(429).send(new AppError("RATE_LIMITED").body());
    }
    app.log.error(error);
    return reply.code(500).send(new AppError("INTERNAL").body());
  });
  app.get("/healthz", async () => {
    await db.execute(sql`select 1`);
    const [current] = await db.select().from(contentCurrent).limit(1);
    return {
      ok: true,
      version: process.env.APP_RELEASE ?? process.env.npm_package_version ?? "dev",
      contentVersion: current?.version ?? null,
    };
  });
  await app.register(rateLimit, {
    global: false,
    errorResponseBuilder: () => new AppError("RATE_LIMITED"),
  });
  await app.register(multipart, { limits: { fileSize: 200 * 1024 * 1024 } });
  const deps = { db, now, randomInt: options.randomInt ?? ((min: number, max: number) => cryptoRandomInt(min, max)) };
  await authPlugin(db, now)(app);
  // 旧表单覆盖保护：要在 authPlugin 之后注册（onRoute 里排在 requireAdmin 后面）
  registerRevisionGuards(app, db);
  await registerAuthRoutes(app, deps);
  await registerPlayerRoutes(app, deps);
  await registerContentRoutes(app, deps);
  await registerDraftRoutes(app, deps);
  await registerNoticeRoutes(app, deps);
  await registerRevisionRoutes(app, deps);
  await registerOperationRoutes(app, deps);
  await registerRepairRoutes(app, deps);
  await registerReleaseRoutes(app, deps);
  await registerLoopRoutes(app, deps);
  await registerMailRoutes(app, deps);
  await registerDongfuRoutes(app, deps);
  await registerQuizRoutes(app, deps);
  await registerBeastRoutes(app, deps);
  await registerTowerRoutes(app, deps);
  await registerAcquaintanceRoutes(app, deps);
  await registerFogRoutes(app, deps);
  await registerBattlePreviewRoutes(app, deps);
  await registerSimRoutes(app, deps);
  if (process.env.ENABLE_GM_TOOLS === "true") {
    await registerGmRoutes(app, deps);
  }
  await app.register(async (scope) => {
    await authPlugin(db, now)(scope);
    await registerAuthRoutes(scope, deps);
    await registerPlayerRoutes(scope, deps);
    await registerContentRoutes(scope, deps);
    await registerDraftRoutes(scope, deps);
    await registerNoticeRoutes(scope, deps);
    await registerRevisionRoutes(scope, deps);
    await registerOperationRoutes(scope, deps);
    await registerRepairRoutes(scope, deps);
    await registerReleaseRoutes(scope, deps);
    await registerLoopRoutes(scope, deps);
    await registerMailRoutes(scope, deps);
    await registerDongfuRoutes(scope, deps);
    await registerQuizRoutes(scope, deps);
    await registerBeastRoutes(scope, deps);
    await registerTowerRoutes(scope, deps);
    await registerAcquaintanceRoutes(scope, deps);
    await registerFogRoutes(scope, deps);
    await registerBattlePreviewRoutes(scope, deps);
    await registerSimRoutes(scope, deps);
    if (process.env.ENABLE_GM_TOOLS === "true") {
      await registerGmRoutes(scope, deps);
    }
  }, { prefix: "/api/v1" });
  await registerStaticSite(app);
  app.addHook("onSend", async (request, reply) => {
    if (!request.url.startsWith("/api/v1") && !request.url.startsWith("/download/")) {
      reply.header("deprecation", "true");
    }
  });
  return app;
}
