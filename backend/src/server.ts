import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { loadConfig } from "./config.js";
import { getDb } from "./db/client.js";
import { buildApp } from "./app.js";
import { installPlayableCodex } from "./modules/content/playable-codex.js";
import { installChapterDepth } from "./modules/content/chapter-depth.js";
import { startSessionCleanup } from "./modules/auth/sessions.js";
import { writeCrash } from "./modules/operations/record.js";

const config = loadConfig();

// 线上发布目录里有 RELEASE 文件（部署脚本写入的版本号），/healthz 会带上它，部署后可以确认跑的是新版本。
const releaseFile = path.join(process.cwd(), "RELEASE");
if (!process.env.APP_RELEASE && existsSync(releaseFile)) {
  process.env.APP_RELEASE = readFileSync(releaseFile, "utf8").trim();
}

const crashLog = path.join(process.cwd(), "var", "crash.log");

process.on("uncaughtException", (error) => {
  writeCrash(error, crashLog);
  process.exit(1);
});

process.on("unhandledRejection", (error) => {
  writeCrash(error instanceof Error ? error : new Error(String(error)), crashLog);
  process.exit(1);
});

const db = getDb();
try {
  const installed = await installPlayableCodex(db);
  if (installed.changed) {
    console.log(`[codex] 已写入 ${installed.sets} 套套装、${installed.skills} 门技能`);
  }
  const depth = await installChapterDepth(db);
  if (depth.changed) {
    console.log(`[chapters] 新增 ${depth.stages} 关，补上 ${depth.trials} 个首领机制，挂上 ${depth.gates} 道突破闸`);
  }
} catch (error) {
  console.error("[codex] 套装和技能目录没有写进数据库。先跑迁移 0080 再启动。", error);
}
const stopSessionCleanup = startSessionCleanup(db);
const app = await buildApp(db);
const port = config.PORT;
await app.listen({ port, host: config.HOST });

async function shutdown() {
  stopSessionCleanup();
  await app.close();
  const { getSql } = await import("./db/client.js");
  await getSql().end();
  process.exit(0);
}
process.on("SIGTERM", () => void shutdown());
process.on("SIGINT", () => void shutdown());
