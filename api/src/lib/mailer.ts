import { withDeadline } from "./deadline";
import type { Config } from "./config";
import { randomToken } from "./crypto";
import { ledgerStatement } from "./ledger";
import { consumeQuota, refundQuota } from "./quota";
import { utcDay } from "./time";

export type Email = { to: string; subject: string; text: string };
/** What the email is for, and whose it is, for the ledger. */
export type EmailMeta = { feature: string; userId: string | null };

export class EmailUnavailableError extends Error {
  constructor(message = "Email is not configured") {
    super(message);
  }
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
}

/** Plain, readable HTML version of a text email. */
function toHtml(text: string): string {
  const paragraphs = text
    .split(/\n{2,}/)
    .map((block) => `<p style="margin:0 0 16px">${escapeHtml(block).replace(/\n/g, "<br>")}</p>`)
    .join("");
  return `<div style="font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.55;color:#1e1533;max-width:520px">${paragraphs}</div>`;
}

/**
 * Sends an email. In development it is recorded in the dev outbox (and only goes out
 * through Resend when EMAIL_SEND_IN_DEV=1); in production it goes through Resend.
 */
export async function sendEmail(db: D1Database, config: Config, email: Email, meta: EmailMeta): Promise<void> {
  if (!config.email) throw new EmailUnavailableError();

  if (config.isDev) {
    await db
      .prepare("INSERT INTO dev_outbox (id, to_email, subject, body, created_at) VALUES (?1, ?2, ?3, ?4, ?5)")
      .bind(randomToken(16), email.to, email.subject, email.text, Date.now())
      .run();
    if (!config.email.sendInDev) return;
  }

  const { resendKey, from } = config.email;
  if (!resendKey) throw new EmailUnavailableError();
  // Global daily cap under Resend's free 100 per day. Email is not stopped by Pause: sign-in needs it.
  const day = utcDay();
  const cap = [{ subject: "global", limit: config.limits.emailsPerDay }];
  if (!(await consumeQuota(db, "emails", cap, day)).ok) throw new EmailUnavailableError("Daily email limit reached");
  // No answer in time counts as a refusal: the email is not counted and the caller is told.
  const response = await withDeadline((signal) => fetch("https://api.resend.com/emails", {
    method: "POST",
    signal,
    headers: {
      Authorization: `Bearer ${resendKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from,
      to: [email.to],
      subject: email.subject,
      text: email.text,
      html: toHtml(email.text),
    }),
  }), 15_000).catch(() => null);
  const subject = meta.userId ? `user:${meta.userId}` : "system";
  if (!response?.ok) {
    await refundQuota(db, "emails", cap, day);
    await ledgerStatement(db, { userId: meta.userId, subject, feature: meta.feature, provider: "resend", units: 0, costUsd: 0, status: "error" }).run();
    // Never log the address or the message; the status is enough to debug.
    console.error(`Resend refused the email: ${response?.status ?? "no answer"}`);
    throw new EmailUnavailableError("Email could not be sent");
  }
  // Resend's free plan has no per-email price; the count is what is limited.
  await ledgerStatement(db, { userId: meta.userId, subject, feature: meta.feature, provider: "resend", units: 1, costUsd: 0, status: "ok" }).run();
}
