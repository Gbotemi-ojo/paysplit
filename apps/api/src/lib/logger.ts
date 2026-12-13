import pino from "pino";
import { env } from "../config/env.js";

export const logger = pino({
  level: env.NODE_ENV === "test" ? "silent" : process.env.LOG_LEVEL ?? "info",
  redact: {
    paths: [
      "req.headers.authorization",
      "req.headers.cookie",
      "req.headers.appid",
      "*.password",
      "*.passwordHash",
      "*.nin",
      "*.bvn",
      "*.selfieImage",
      "*.secretKey",
      "*.DOJAH_SECRET_KEY",
      "*.HEPAID_SECRET_KEY",
    ],
    censor: "[REDACTED]",
  },
  transport:
    env.NODE_ENV === "development"
      ? {
          target: "pino-pretty",
          options: {
            colorize: true,
            translateTime: "SYS:standard",
          },
        }
      : undefined,
});
