import { Router } from "express";
import type { Database } from "../../db/client.js";
import { createRequireAuth, type AuthenticatedRequest } from "../../middleware/auth.js";
import type { NotificationsService } from "./notifications.service.js";

export function createNotificationsRouter(
  db: Database,
  notificationsService: NotificationsService,
): Router {
  const router = Router();
  const requireAuth = createRequireAuth(db);
  router.use(requireAuth);

  router.get("/", async (req: AuthenticatedRequest, res, next) => {
    try {
      const data = await notificationsService.list(req.user!.id);
      res.json(data);
    } catch (err) {
      next(err);
    }
  });

  router.patch("/:id/read", async (req: AuthenticatedRequest, res, next) => {
    try {
      await notificationsService.markRead(req.user!.id, String(req.params.id));
      res.json({ updated: true });
    } catch (err) {
      next(err);
    }
  });

  router.post("/read-all", async (req: AuthenticatedRequest, res, next) => {
    try {
      await notificationsService.markAllRead(req.user!.id);
      res.json({ updated: true });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
