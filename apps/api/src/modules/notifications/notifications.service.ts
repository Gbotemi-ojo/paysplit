import { and, desc, eq } from "drizzle-orm";
import { v4 as uuidv4 } from "uuid";
import type { NotificationType } from "@paysplit/shared";
import type { Database } from "../../db/client.js";
import { notifications, users } from "../../db/schema.js";
import { EmailService } from "./email.service.js";

export class NotificationsService {
  constructor(
    private readonly db: Database,
    private readonly emailService: EmailService = new EmailService(),
  ) {}

  async notify(input: {
    userId: string;
    type: NotificationType;
    title: string;
    message: string;
    highlight?: string;
    metadata?: Record<string, unknown>;
  }) {
    const id = uuidv4();
    await this.db.insert(notifications).values({
      id,
      userId: input.userId,
      type: input.type,
      title: input.title,
      message: input.message,
      isRead: false,
      metadata: input.metadata ?? null,
    });

    const [user] = await this.db
      .select({ email: users.email })
      .from(users)
      .where(eq(users.id, input.userId))
      .limit(1);

    if (user?.email) {
      await this.emailService.sendTransactional({
        to: user.email,
        subject: `[PaySplit] ${input.title}`,
        title: input.title,
        bodyText: input.message,
        highlight: input.highlight,
      });
    }

    return id;
  }

  async list(userId: string) {
    const rows = await this.db
      .select()
      .from(notifications)
      .where(eq(notifications.userId, userId))
      .orderBy(desc(notifications.createdAt))
      .limit(50);

    const items = rows.map((r) => ({
      id: r.id,
      type: r.type,
      title: r.title,
      message: r.message,
      isRead: r.isRead,
      metadata: r.metadata ?? null,
      createdAt: r.createdAt.toISOString(),
    }));

    return {
      notifications: items,
      unreadCount: items.filter((n) => !n.isRead).length,
    };
  }

  async markRead(userId: string, notificationId: string) {
    await this.db
      .update(notifications)
      .set({ isRead: true })
      .where(and(eq(notifications.id, notificationId), eq(notifications.userId, userId)));
  }

  async markAllRead(userId: string) {
    await this.db
      .update(notifications)
      .set({ isRead: true })
      .where(eq(notifications.userId, userId));
  }
}
