import { AppError } from "../errors.js";
import { alertMail, codeMail } from "../alerts/mail.js";
import type { AlertMailer } from "../alerts/service.js";
import type { AccountMailer } from "./service.js";

export class WebhookAccountMailer implements AccountMailer, AlertMailer {
  constructor(
    private readonly endpoint: string,
    private readonly bearerToken: string,
    private readonly fetcher: typeof fetch = fetch,
  ) {
    const url = new URL(endpoint);
    if (url.protocol !== "https:" && url.hostname !== "localhost" && url.hostname !== "127.0.0.1") {
      throw new Error("MAIL_WEBHOOK_URL must use HTTPS");
    }
    if (bearerToken.length < 24)
      throw new Error("MAIL_WEBHOOK_TOKEN must contain at least 24 characters");
  }

  private deliver(input: {
    to: string;
    template: "invite" | "password-reset";
    url: string;
    expiresAt: Date;
  }): Promise<void> {
    return this.send({
      to: input.to,
      template: input.template,
      actionUrl: input.url,
      expiresAt: input.expiresAt.toISOString(),
    });
  }

  private async send(body: Record<string, string>): Promise<void> {
    let response: Response;
    try {
      response = await this.fetcher(this.endpoint, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: "Bearer " + this.bearerToken,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      throw new AppError("Email delivery failed", 502, "MAIL_DELIVERY_FAILED");
    }
    if (!response.ok) throw new AppError("Email delivery failed", 502, "MAIL_DELIVERY_FAILED");
  }

  sendInvite(input: { to: string; url: string; expiresAt: Date }): Promise<void> {
    return this.deliver({ ...input, template: "invite" });
  }

  sendCode(input: Parameters<AlertMailer["sendCode"]>[0]): Promise<void> {
    const { subject, paragraphs } = codeMail(input);
    return this.send({
      to: input.to,
      template: "confirmation-code",
      subject,
      text: paragraphs.join("\n\n"),
    });
  }

  sendAlerts(input: Parameters<AlertMailer["sendAlerts"]>[0]): Promise<void> {
    const { subject, paragraphs, closing } = alertMail(input);
    return this.send({
      to: input.to,
      template: "notifications",
      subject,
      text: [...paragraphs, ...closing].join("\n\n"),
      actionUrl: input.url,
    });
  }

  sendPasswordReset(input: { to: string; url: string; expiresAt: Date }): Promise<void> {
    return this.deliver({ ...input, template: "password-reset" });
  }
}
