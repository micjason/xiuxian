import type { FastifyInstance } from "fastify";
import { AppError } from "../../shared/errors.js";
import type { Db } from "../operations/record.js";
import { withIdempotency } from "../loop/actions.js";
import {
  allocateServants,
  assignPuppetLines,
  buySeed,
  claimAlchemy,
  claimForge,
  claimGarden,
  completeArrayDaily,
  hirePuppet,
  plantSeed,
  startAlchemy,
  startForge,
  trialAlchemy,
  upgradeFacility,
  upgradePuppetLine,
  readDongfuState,
} from "./actions.js";
import { cancelScripture, claimScripture, startScripture } from "./scripture.js";
import type { DongfuPuppetLineId } from "./config.js";

function idempotencyKey(header: string | string[] | undefined): string {
  const key = Array.isArray(header) ? header[0] : header;
  if (!key || key.length < 8) {
    throw new AppError("IDEMPOTENCY_KEY_REQUIRED");
  }
  return key;
}

export async function registerDongfuRoutes(
  app: FastifyInstance,
  deps: { db: Db; now: () => Date },
): Promise<void> {
  app.post("/me/dongfu/garden/plant", async (request) => {
    const playerId = request.actor!.actorId;
    const body = (request.body ?? {}) as { slot?: unknown; seedSlug?: unknown };
    if (!Number.isInteger(body.slot) || typeof body.seedSlug !== "string" || !body.seedSlug) {
      throw new AppError("INVALID_INPUT", "请选择地块和种子");
    }
    return withIdempotency(deps.db, playerId, idempotencyKey(request.headers["idempotency-key"]), "dongfu-plant", deps.now(), (tx, world) =>
      plantSeed(tx, world, playerId, { slot: body.slot as number, seedSlug: body.seedSlug as string }, deps.now()),
    );
  });


  app.post("/me/dongfu/garden/buy-seed", async (request) => {
    const playerId = request.actor!.actorId;
    const body = (request.body ?? {}) as { seedSlug?: unknown };
    if (typeof body.seedSlug !== "string" || !body.seedSlug) {
      throw new AppError("INVALID_INPUT", "请选择要兑换的种子");
    }
    return withIdempotency(deps.db, playerId, idempotencyKey(request.headers["idempotency-key"]), "dongfu-buy-seed", deps.now(), (tx, world) =>
      buySeed(tx, world, playerId, { seedSlug: body.seedSlug as string }, deps.now()),
    );
  });

  app.post("/me/dongfu/garden/claim", async (request) => {
    const playerId = request.actor!.actorId;
    const body = (request.body ?? {}) as { slot?: unknown };
    if (body.slot !== undefined && !Number.isInteger(body.slot)) {
      throw new AppError("INVALID_INPUT", "地块编号不正确");
    }
    return withIdempotency(deps.db, playerId, idempotencyKey(request.headers["idempotency-key"]), "dongfu-garden-claim", deps.now(), (tx, world) =>
      claimGarden(tx, world, playerId, { slot: body.slot as number | undefined }, deps.now()),
    );
  });


  app.post("/me/dongfu/alchemy/trial", async (request) => {
    const playerId = request.actor!.actorId;
    const body = (request.body ?? {}) as { materials?: unknown; buyExtra?: unknown };
    if (!Array.isArray(body.materials)) {
      throw new AppError("INVALID_INPUT", "请选择试炼材料");
    }
    const materials: { itemSlug: string; count: number }[] = [];
    for (const row of body.materials) {
      if (!row || typeof row !== "object") {
        throw new AppError("INVALID_INPUT", "试炼材料格式不正确");
      }
      const itemSlug = (row as { itemSlug?: unknown }).itemSlug;
      const count = (row as { count?: unknown }).count;
      if (typeof itemSlug !== "string" || !itemSlug || !Number.isInteger(count) || (count as number) <= 0) {
        throw new AppError("INVALID_INPUT", "试炼材料格式不正确");
      }
      materials.push({ itemSlug, count: count as number });
    }
    return withIdempotency(deps.db, playerId, idempotencyKey(request.headers["idempotency-key"]), "dongfu-alchemy-trial", deps.now(), (tx, world) =>
      trialAlchemy(tx, world, playerId, { materials, buyExtra: body.buyExtra === true }, deps.now()),
    );
  });

  app.post("/me/dongfu/alchemy/start", async (request) => {
    const playerId = request.actor!.actorId;
    const body = (request.body ?? {}) as { recipeSlug?: unknown };
    if (typeof body.recipeSlug !== "string" || !body.recipeSlug) {
      throw new AppError("INVALID_INPUT", "请选择配方");
    }
    return withIdempotency(deps.db, playerId, idempotencyKey(request.headers["idempotency-key"]), "dongfu-alchemy-start", deps.now(), (tx, world) =>
      startAlchemy(tx, world, playerId, { recipeSlug: body.recipeSlug as string }, deps.now()),
    );
  });

  app.post("/me/dongfu/allocate", async (request) => {
    const playerId = request.actor!.actorId;
    const body = (request.body ?? {}) as { garden?: unknown; alchemy?: unknown };
    if (!Number.isInteger(body.garden) || !Number.isInteger(body.alchemy)) {
      throw new AppError("INVALID_INPUT", "请填写药园和炼丹的灵仆数量");
    }
    return withIdempotency(deps.db, playerId, idempotencyKey(request.headers["idempotency-key"]), "dongfu-allocate", deps.now(), (tx, world) =>
      allocateServants(tx, world, playerId, { garden: body.garden as number, alchemy: body.alchemy as number }, deps.now()),
    );
  });

  app.post("/me/dongfu/upgrade", async (request) => {
    const playerId = request.actor!.actorId;
    const body = (request.body ?? {}) as { facility?: unknown };
    if (body.facility !== "garden" && body.facility !== "alchemy") {
      throw new AppError("INVALID_INPUT", "请选择要升级的药园或炼丹");
    }
    return withIdempotency(deps.db, playerId, idempotencyKey(request.headers["idempotency-key"]), "dongfu-upgrade", deps.now(), (tx, world) =>
      upgradeFacility(tx, world, playerId, body.facility as "garden" | "alchemy", deps.now()),
    );
  });

  app.post("/me/dongfu/alchemy/claim", async (request) => {
    const playerId = request.actor!.actorId;
    const body = (request.body ?? {}) as { jobId?: unknown };
    if (body.jobId !== undefined && (typeof body.jobId !== "string" || !body.jobId)) {
      throw new AppError("INVALID_INPUT", "炼丹任务编号不正确");
    }
    return withIdempotency(deps.db, playerId, idempotencyKey(request.headers["idempotency-key"]), "dongfu-alchemy-claim", deps.now(), (tx, world) =>
      claimAlchemy(tx, world, playerId, { jobId: body.jobId as string | undefined }, deps.now()),
    );
  });

  app.post("/me/dongfu/array/complete", async (request) => {
    const playerId = request.actor!.actorId;
    const body = (request.body ?? {}) as { puzzleId?: unknown; dayKey?: unknown; rots?: unknown };
    if (typeof body.puzzleId !== "string" || !body.puzzleId) {
      throw new AppError("INVALID_INPUT", "请选择阵图");
    }
    return withIdempotency(
      deps.db,
      playerId,
      idempotencyKey(request.headers["idempotency-key"]),
      "dongfu-array-complete",
      deps.now(),
      (tx, world) =>
        completeArrayDaily(
          tx,
          world,
          playerId,
          {
            puzzleId: body.puzzleId as string,
            dayKey: typeof body.dayKey === "string" ? body.dayKey : undefined,
            rots: body.rots,
          },
          deps.now(),
        ),
    );
  });


  app.post("/me/dongfu/puppet/assign", async (request) => {
    const playerId = request.actor!.actorId;
    const body = (request.body ?? {}) as Record<string, unknown>;
    const input: Partial<Record<DongfuPuppetLineId, number>> = {};
    for (const key of ["meat", "wood", "herb", "stone"] as const) {
      if (body[key] !== undefined) {
        if (!Number.isInteger(body[key])) throw new AppError("INVALID_INPUT", "请填写正确的傀儡数量");
        input[key] = body[key] as number;
      }
    }
    return withIdempotency(deps.db, playerId, idempotencyKey(request.headers["idempotency-key"]), "dongfu-puppet-assign", deps.now(), (tx, world) =>
      assignPuppetLines(tx, world, playerId, input, deps.now()),
    );
  });

  app.post("/me/dongfu/puppet/upgrade", async (request) => {
    const playerId = request.actor!.actorId;
    const body = (request.body ?? {}) as { line?: unknown };
    if (body.line !== "meat" && body.line !== "wood" && body.line !== "herb" && body.line !== "stone") {
      throw new AppError("INVALID_INPUT", "请选择产线");
    }
    return withIdempotency(deps.db, playerId, idempotencyKey(request.headers["idempotency-key"]), "dongfu-puppet-upgrade", deps.now(), (tx, world) =>
      upgradePuppetLine(tx, world, playerId, body.line as DongfuPuppetLineId, deps.now()),
    );
  });

  app.post("/me/dongfu/puppet/hire", async (request) => {
    const playerId = request.actor!.actorId;
    return withIdempotency(deps.db, playerId, idempotencyKey(request.headers["idempotency-key"]), "dongfu-puppet-hire", deps.now(), (tx, world) =>
      hirePuppet(tx, world, playerId, deps.now()),
    );
  });

  // 已废弃：各产线仓库存量不进背包、无手动取出。保留路由防旧客户端误调。
  app.post("/me/dongfu/puppet/withdraw", async () => {
    throw new AppError("DISABLED", "该操作已关闭");
  });

  app.post("/me/dongfu/forge/start", async (request) => {
    const playerId = request.actor!.actorId;
    const body = (request.body ?? {}) as { blueprintSlug?: unknown };
    if (typeof body.blueprintSlug !== "string" || !body.blueprintSlug) {
      throw new AppError("INVALID_INPUT", "请选择图纸");
    }
    return withIdempotency(deps.db, playerId, idempotencyKey(request.headers["idempotency-key"]), "dongfu-forge-start", deps.now(), (tx, world) =>
      startForge(tx, world, playerId, { blueprintSlug: body.blueprintSlug as string }, deps.now()),
    );
  });

  app.post("/me/dongfu/forge/claim", async (request) => {
    const playerId = request.actor!.actorId;
    const body = (request.body ?? {}) as { jobId?: unknown };
    if (body.jobId !== undefined && (typeof body.jobId !== "string" || !body.jobId)) {
      throw new AppError("INVALID_INPUT", "炼器任务编号不正确");
    }
    return withIdempotency(deps.db, playerId, idempotencyKey(request.headers["idempotency-key"]), "dongfu-forge-claim", deps.now(), (tx, world) =>
      claimForge(tx, world, playerId, { jobId: body.jobId as string | undefined }, deps.now()),
    );
  });

  app.post("/me/dongfu/scripture/start", async (request) => {
    const playerId = request.actor!.actorId;
    const body = (request.body ?? {}) as { skillSlug?: unknown };
    if (typeof body.skillSlug !== "string" || !body.skillSlug) {
      throw new AppError("INVALID_INPUT", "请选择要研修的功法");
    }
    return withIdempotency(deps.db, playerId, idempotencyKey(request.headers["idempotency-key"]), "dongfu-scripture-start", deps.now(), async (tx, world) => {
      await startScripture(tx, world, playerId, body.skillSlug as string, deps.now());
      return { dongfu: await readDongfuState(tx, world, playerId, deps.now()) };
    });
  });

  app.post("/me/dongfu/scripture/cancel", async (request) => {
    const playerId = request.actor!.actorId;
    const body = (request.body ?? {}) as { jobId?: unknown };
    if (typeof body.jobId !== "string" || !body.jobId) {
      throw new AppError("INVALID_INPUT", "请选择要取消的研修");
    }
    return withIdempotency(deps.db, playerId, idempotencyKey(request.headers["idempotency-key"]), "dongfu-scripture-cancel", deps.now(), async (tx, world) => {
      await cancelScripture(tx, world, playerId, body.jobId as string, deps.now());
      return { dongfu: await readDongfuState(tx, world, playerId, deps.now()) };
    });
  });

  app.post("/me/dongfu/scripture/claim", async (request) => {
    const playerId = request.actor!.actorId;
    const body = (request.body ?? {}) as { jobId?: unknown };
    if (body.jobId !== undefined && (typeof body.jobId !== "string" || !body.jobId)) {
      throw new AppError("INVALID_INPUT", "研修编号不正确");
    }
    return withIdempotency(deps.db, playerId, idempotencyKey(request.headers["idempotency-key"]), "dongfu-scripture-claim", deps.now(), async (tx, world) => {
      const names = await claimScripture(tx, world, playerId, body.jobId as string | undefined, deps.now());
      return { dongfu: await readDongfuState(tx, world, playerId, deps.now()), names };
    });
  });
}
