import type { FastifyInstance } from "fastify";
import { AppError } from "../../shared/errors.js";
import { withTransaction } from "../../db/tx.js";
import type { Db } from "../operations/record.js";
import { withIdempotency } from "../loop/actions.js";
import { buyGuard, buySweep, fightTower, pickBlessing, readTower, sweepTower } from "./service.js";

function idempotencyKey(header: string | string[] | undefined): string {
  const key = Array.isArray(header) ? header[0] : header;
  if (!key || key.length < 8) throw new AppError("IDEMPOTENCY_KEY_REQUIRED");
  return key;
}

export async function registerTowerRoutes(app: FastifyInstance, deps: { db: Db; now: () => Date }): Promise<void> {
  const run = (request: { actor?: { actorId: string }; headers: Record<string, string | string[] | undefined> }, endpoint: string, fn: (tx: Parameters<Parameters<typeof withIdempotency>[5]>[0], world: Parameters<Parameters<typeof withIdempotency>[5]>[1]) => Promise<unknown>) => {
    const playerId = request.actor!.actorId;
    return withIdempotency(deps.db, playerId, idempotencyKey(request.headers["idempotency-key"]), endpoint, deps.now(), fn);
  };

  app.get("/me/tower", async (request) => withTransaction(deps.db, (tx) => readTower(tx, request.actor!.actorId, deps.now())));

  app.post("/me/tower/fight", async (request) => run(request, "tower-fight", (tx, world) => fightTower(tx, world, request.actor!.actorId, deps.now())));

  app.post("/me/tower/blessing", async (request) => {
    const optionId = String((request.body as { optionId?: unknown } | undefined)?.optionId ?? "");
    return run(request, "tower-blessing", (tx) => pickBlessing(tx, request.actor!.actorId, optionId, deps.now()));
  });

  app.post("/me/tower/sweep", async (request) => run(request, "tower-sweep", (tx) => sweepTower(tx, request.actor!.actorId, deps.now())));

  app.post("/me/tower/buy-sweep", async (request) => run(request, "tower-buy", (tx) => buySweep(tx, request.actor!.actorId, deps.now())));

  app.post("/me/tower/guard", async (request) => run(request, "tower-guard", (tx) => buyGuard(tx, request.actor!.actorId, deps.now())));
}
