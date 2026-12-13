import nodemailer, { type Transporter } from "nodemailer";
import { env } from "../../config/env.js";
import { logger } from "../../lib/logger.js";

export interface SendEmailInput {
  to: string;
  subject: string;
  title: string;
  bodyText: string;
  highlight?: string;
}

export class EmailService {
  private readonly transporter: Transporter;
  private readonly fromAddress: string;
  public readonly isRealSmtpEnabled: boolean;
  public readonly sentLog: SendEmailInput[] = [];

  constructor() {
    this.fromAddress = env.SMTP_FROM;
    const hasRealSmtp =
      env.NODE_ENV !== "test" &&
      Boolean(env.SMTP_USER && env.SMTP_PASS && !env.SMTP_PASS.startsWith("your_"));
    this.isRealSmtpEnabled = hasRealSmtp;

    if (hasRealSmtp) {
      this.transporter = nodemailer.createTransport({
        host: env.SMTP_HOST,
        port: env.SMTP_PORT,
        secure: env.SMTP_PORT === 465 ? true : env.SMTP_SECURE,
        auth: {
          user: env.SMTP_USER,
          pass: env.SMTP_PASS,
        },
      });
    } else {
      this.transporter = nodemailer.createTransport({ jsonTransport: true });
    }
  }

  async sendTransactional(input: SendEmailInput): Promise<void> {
    this.sentLog.push(input);
    const html = `
      <div style="font-family:Inter,Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px;background:#f8fafc;border-radius:12px;">
        <div style="background:#0f172a;color:#fff;padding:18px 24px;border-radius:10px 10px 0 0;">
          <h2 style="margin:0;font-size:18px;letter-spacing:-0.02em;">PaySplit</h2>
        </div>
        <div style="background:#ffffff;padding:24px;border:1px solid #e2e8f0;border-top:0;border-radius:0 0 10px 10px;">
          <h3 style="margin:0 0 12px;color:#0f172a;font-size:16px;">${escapeHtml(input.title)}</h3>
          <p style="margin:0 0 16px;color:#334155;line-height:1.6;font-size:14px;">${escapeHtml(input.bodyText)}</p>
          ${
            input.highlight
              ? `<div style="background:#ecfdf5;border:1px solid #a7f3d0;color:#065f46;padding:12px 16px;border-radius:8px;font-weight:600;font-size:14px;">${escapeHtml(input.highlight)}</div>`
              : ""
          }
          <p style="margin:20px 0 0;color:#94a3b8;font-size:12px;">Automated notification from PaySplit Salary Automation.</p>
        </div>
      </div>
    `;

    try {
      await this.transporter.sendMail({
        from: this.fromAddress,
        to: input.to,
        subject: input.subject,
        text: `${input.title}\n\n${input.bodyText}${input.highlight ? `\n\n${input.highlight}` : ""}`,
        html,
      });
    } catch (err) {
      logger.warn({ err, to: input.to, subject: input.subject }, "Transactional email dispatch failed");
    }
  }
}

function escapeHtml(str: string): string {
  return str
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
