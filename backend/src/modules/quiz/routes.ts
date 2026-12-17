import type { FastifyInstance } from "fastify";
import { AppError } from "../../shared/errors.js";
import { withTransaction } from "../../db/tx.js";
import type { Db } from "../operations/record.js";
import { withIdempotency } from "../loop/actions.js";
import { answerQuiz, readQuiz, startQuiz } from "./service.js";

function idempotencyKey(header: string | string[] | undefined): string {
  const key = Array.isArray(header) ? header[0] : header;
  if (!key || key.length < 8) throw new AppError("IDEMPOTENCY_KEY_REQUIRED");
  return key;
}

export async function registerQuizRoutes(app: FastifyInstance, deps: { db: Db; now: () => Date }): Promise<void> {
  app.get("/me/quiz", async (request) => withTransaction(deps.db, (tx) => readQuiz(tx, request.actor!.actorId, deps.now())));

  app.post("/me/quiz/start", async (request) => {
    const playerId = request.actor!.actorId;
    return withIdempotency(deps.db, playerId, idempotencyKey(request.headers["idempotency-key"]), "quiz-start", deps.now(), (tx) =>
      startQuiz(tx, playerId, deps.now()),
    );
  });

  app.post("/me/quiz/answer", async (request) => {
    const playerId = request.actor!.actorId;
    const body = (request.body ?? {}) as { choice?: unknown; timeout?: unknown };
    const timeout = body.timeout === true;
    const choice = typeof body.choice === "number" ? body.choice : -1;
    return withIdempotency(deps.db, playerId, idempotencyKey(request.headers["idempotency-key"]), "quiz-answer", deps.now(), (tx) =>
      answerQuiz(tx, playerId, choice, timeout, deps.now()),
    );
  });
}
