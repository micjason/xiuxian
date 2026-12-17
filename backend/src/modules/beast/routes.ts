import type { FastifyInstance } from "fastify";
import { AppError } from "../../shared/errors.js";
import { withTransaction } from "../../db/tx.js";
import type { Db } from "../operations/record.js";
import { withIdempotency } from "../loop/actions.js";
import { buyYin, claimSoul, coffinBeast, deployBeast, equipBeast, feedBeast, readBeasts, seekBeast, skillBeast, starBeast, upgradeCoffin } from "./service.js";

function idempotencyKey(header: string | string[] | undefined): string {
  const key = Array.isArray(header) ? header[0] : header;
  if (!key || key.length < 8) throw new AppError("IDEMPOTENCY_KEY_REQUIRED");
  return key;
}

function bodyOf(request: { body?: unknown }): Record<string, unknown> {
  return (request.body ?? {}) as Record<string, unknown>;
}

export async function registerBeastRoutes(app: FastifyInstance, deps: { db: Db; now: () => Date; randomInt: (min: number, max: number) => number }): Promise<void> {
  const run = (request: { actor?: { actorId: string }; headers: Record<string, string | string[] | undefined> }, endpoint: string, fn: (tx: Parameters<Parameters<typeof withIdempotency>[5]>[0]) => Promise<unknown>) => {
    const playerId = request.actor!.actorId;
    return withIdempotency(deps.db, playerId, idempotencyKey(request.headers["idempotency-key"]), endpoint, deps.now(), (tx) => fn(tx));
  };

  app.get("/me/beasts", async (request) => withTransaction(deps.db, (tx) => readBeasts(tx, request.actor!.actorId, deps.now())));

  app.post("/me/beasts/claim-soul", async (request) => run(request, "beast-claim", (tx) => claimSoul(tx, request.actor!.actorId, deps.now())));

  app.post("/me/beasts/seek", async (request) => run(request, "beast-seek", (tx) => seekBeast(tx, request.actor!.actorId, deps.now(), deps.randomInt)));

  app.post("/me/beasts/buy-yin", async (request) => run(request, "beast-yin", (tx) => buyYin(tx, request.actor!.actorId, deps.now())));

  app.post("/me/beasts/coffin-upgrade", async (request) => run(request, "beast-coffin-up", (tx) => upgradeCoffin(tx, request.actor!.actorId, deps.now())));

  app.post("/me/beasts/feed", async (request) => {
    const body = bodyOf(request);
    const beastId = String(body.beastId ?? "");
    const count = typeof body.count === "number" ? body.count : 1;
    return run(request, "beast-feed", (tx) => feedBeast(tx, request.actor!.actorId, beastId, count, deps.now()));
  });

  app.post("/me/beasts/star", async (request) => {
    const beastId = String(bodyOf(request).beastId ?? "");
    return run(request, "beast-star", (tx) => starBeast(tx, request.actor!.actorId, beastId, deps.now()));
  });

  app.post("/me/beasts/deploy", async (request) => {
    const body = bodyOf(request);
    const beastId = String(body.beastId ?? "");
    const slot = typeof body.slot === "number" ? body.slot : 0;
    return run(request, "beast-deploy", (tx) => deployBeast(tx, request.actor!.actorId, beastId, slot, deps.now()));
  });

  app.post("/me/beasts/coffin", async (request) => {
    const beastId = String(bodyOf(request).beastId ?? "");
    return run(request, "beast-coffin", (tx) => coffinBeast(tx, request.actor!.actorId, beastId, deps.now()));
  });

  app.post("/me/beasts/equip", async (request) => {
    const body = bodyOf(request);
    const beastId = String(body.beastId ?? "");
    const slot = String(body.slot ?? "");
    const itemId = typeof body.itemId === "string" && body.itemId ? body.itemId : null;
    return run(request, "beast-equip", (tx) => equipBeast(tx, request.actor!.actorId, beastId, slot, itemId, deps.now()));
  });

  app.post("/me/beasts/skill", async (request) => {
    const body = bodyOf(request);
    const beastId = String(body.beastId ?? "");
    const skillSlug = typeof body.skillSlug === "string" ? body.skillSlug : "";
    return run(request, "beast-skill", (tx) => skillBeast(tx, request.actor!.actorId, beastId, skillSlug, deps.now()));
  });
}
