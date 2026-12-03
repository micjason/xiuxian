import type { FastifyInstance } from "fastify";
import { AppError } from "../../shared/errors.js";
import type { Db } from "../operations/record.js";
import { readState } from "../loop/actions.js";
import { claimAllMail, claimMail, deleteMail, deleteSettledMail, listCampaigns, listMail, mailItemCatalog, previewMail, readMail, revokeUnclaimed, sendMail, stopMail } from "./service.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function registerMailRoutes(app: FastifyInstance, deps: { db: Db; now: () => Date }): Promise<void> {
  app.addHook("onRoute", (route) => {
    if (!route.url.includes("/me/mail")) {
      return;
    }
    route.config = {
      ...route.config,
      rateLimit: {
        max: process.env.VITEST ? 1000 : 8,
        timeWindow: "1 second",
        keyGenerator: (request) => request.headers.authorization ?? request.ip,
      },
    };
  });

  app.get("/admin/mails/catalog", async () => ({ items: await mailItemCatalog(deps.db) }));
  app.get("/admin/mails", async () => listCampaigns(deps.db));
  app.post("/admin/mails/preview", async (request) => previewMail(deps.db, (request.body ?? {}) as Record<string, unknown>, deps.now()));
  app.post("/admin/mails", async (request) => sendMail(deps.db, (request.body ?? {}) as Record<string, unknown>, request.actor!.actorName, deps.now()));
  app.post("/admin/mails/:id/stop", async (request) => stopMail(deps.db, (request.params as { id: string }).id));
  app.post("/admin/mails/:id/revoke", async (request) => revokeUnclaimed(deps.db, (request.params as { id: string }).id, deps.now()));

  app.get("/me/mail", async (request) => listMail(deps.db, request.actor!.actorId, deps.now()));
  app.post("/me/mail/claim-all", async (request) => withState(deps, request.actor!.actorId, await claimAllMail(deps.db, request.actor!.actorId, deps.now())));
  app.post("/me/mail/delete-read", async (request) => deleteSettledMail(deps.db, request.actor!.actorId, deps.now()));
  app.get("/me/mail/:id", async (request) => {
    const id = (request.params as { id: string }).id;
    if (!UUID.test(id)) {
      throw new AppError("NOT_FOUND", "这封传书不在了");
    }
    return readMail(deps.db, request.actor!.actorId, id, deps.now());
  });
  app.post("/me/mail/:id/claim", async (request) => {
    const id = (request.params as { id: string }).id;
    const playerId = request.actor!.actorId;
    return withState(deps, playerId, await claimMail(deps.db, playerId, id, deps.now()));
  });
  app.post("/me/mail/:id/delete", async (request) => deleteMail(deps.db, request.actor!.actorId, (request.params as { id: string }).id, deps.now()));
}

async function withState<T extends object>(deps: { db: Db; now: () => Date }, playerId: string, body: T) {
  const state = await readState(deps.db, playerId, deps.now());
  return { ...body, state };
}
