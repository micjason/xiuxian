import type { FastifyInstance } from "fastify";
import { AppError } from "../../shared/errors.js";
import { withTransaction } from "../../db/tx.js";
import type { Db } from "../operations/record.js";
import { withIdempotency } from "../loop/actions.js";
import { actAcquaintance, readAcquaintance, type AcquaintanceAct } from "./service.js";

function idempotencyKey(header: string | string[] | undefined): string {
  const key = Array.isArray(header) ? header[0] : header;
  if (!key || key.length < 8) throw new AppError("IDEMPOTENCY_KEY_REQUIRED");
  return key;
}

function actBody(body: unknown): AcquaintanceAct {
  const raw = (body ?? {}) as { kind?: unknown; visitorId?: unknown; optionId?: unknown; errandId?: unknown };
  return {
    kind: typeof raw.kind === "string" ? raw.kind : "",
    visitorId: typeof raw.visitorId === "string" ? raw.visitorId : undefined,
    optionId: typeof raw.optionId === "string" ? raw.optionId : undefined,
    errandId: typeof raw.errandId === "string" ? raw.errandId : undefined,
  };
}

export async function registerAcquaintanceRoutes(app: FastifyInstance, deps: { db: Db; now: () => Date }): Promise<void> {
  app.get("/me/acquaintance", async (request) => withTransaction(deps.db, (tx) => readAcquaintance(tx, request.actor!.actorId, deps.now())));

  app.post("/me/acquaintance/act", async (request) => {
    const playerId = request.actor!.actorId;
    const input = actBody(request.body);
    return withIdempotency(deps.db, playerId, idempotencyKey(request.headers["idempotency-key"]), "acquaintance-act", deps.now(), (tx) =>
      actAcquaintance(tx, playerId, input, deps.now()),
    );
  });
}
