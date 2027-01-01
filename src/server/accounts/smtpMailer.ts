import { createPrivateKey, createPublicKey } from "node:crypto";
import nodemailer, { type Transporter } from "nodemailer";
import { AppError } from "../errors.js";
import { describeError, log } from "../logger.js";
import type { AlertMailer } from "../alerts/service.js";
import { codeMail, alertMail } from "../alerts/mail.js";
import type { AccountMailer } from "./service.js";

export const dkimSelector = "spacetravel";

export interface SmtpOptions {
  readonly smtpUrl: string;
  readonly from: string;
  /** PKCS#8 as PEM in Base64, so that it fits on one line of the settings. */
  readonly dkimKey?: string;
}

const isLocal = (host: string) => ["localhost", "127.0.0.1", "[::1]"].includes(host);

export function mailDomain(address: string): string {
  return address.slice(address.lastIndexOf("@") + 1).toLowerCase();
}

/** The TXT record that lets other mail servers check the signature. */
export function dkimRecord(from: string, dkimKey: string): { name: string; value: string } {
  const key = createPublicKey(createPrivateKey(Buffer.from(dkimKey, "base64")));
  const value = key.export({ type: "spki", format: "der" }).toString("base64");
  return {
    name: `${dkimSelector}._domainkey.${mailDomain(from)}`,
    value: `v=DKIM1; k=rsa; p=${value}`,
  };
}

const escapeHtml = (text: string) =>
  text.replace(/[&<>"]/g, (character) => `&#${character.charCodeAt(0)};`);

/** Hands messages to a mail server, usually to Postfix on the same machine, which keeps trying. */
export class SmtpAccountMailer implements AccountMailer, AlertMailer {
  private readonly transport: Transporter;

  constructor(private readonly options: SmtpOptions) {
    const url = new URL(options.smtpUrl);
    const local = isLocal(url.hostname);
    const secure = url.protocol === "smtps:";
    this.transport = nodemailer.createTransport({
      host: url.hostname.replace(/^\[|\]$/g, ""),
      port: Number(url.port || (secure ? 465 : local ? 25 : 587)),
      secure,
      // Postfix signs its own certificate, and the connection never leaves this machine.
      ...(secure ? {} : local ? { ignoreTLS: true } : { requireTLS: true }),
      ...(url.username
        ? {
            auth: {
              user: decodeURIComponent(url.username),
              pass: decodeURIComponent(url.password),
            },
          }
        : {}),
      ...(options.dkimKey
        ? {
            dkim: {
              domainName: mailDomain(options.from),
              keySelector: dkimSelector,
              privateKey: Buffer.from(options.dkimKey, "base64").toString("utf8"),
            },
          }
        : {}),
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 15_000,
      disableFileAccess: true,
      disableUrlAccess: true,
    });
  }

  private async deliver(
    to: string,
    subject: string,
    paragraphs: string[],
    link?: { label: string; url: string; expiresAt?: Date },
    closing: string[] = [],
  ): Promise<void> {
    const end = link?.expiresAt
      ? `Der Link gilt bis ${link.expiresAt.toLocaleString("de-DE", { dateStyle: "long", timeStyle: "short", timeZone: "Europe/Berlin" })} Uhr und nur einmal.`
      : "";
    const last = [...(end ? [end] : []), ...closing];
    const text = [...paragraphs, ...(link ? [`${link.label}:\n${link.url}`] : []), ...last];
    const html = [
      ...paragraphs.map((part) => escapeHtml(part).replaceAll("\n", "<br>")),
      ...(link ? [`<a href="${escapeHtml(link.url)}">${escapeHtml(link.label)}</a>`] : []),
      ...last.map(escapeHtml),
    ];
    try {
      await this.transport.sendMail({
        from: { name: "SpaceTravel", address: this.options.from },
        to: { name: "", address: to },
        subject,
        text: text.join("\n\n") + "\n",
        html: html.map((part) => `<p>${part}</p>`).join("\n"),
        headers: { "Auto-Submitted": "auto-generated" },
      });
    } catch (error) {
      log("error", "mail.delivery.failed", describeError(error));
      throw new AppError("Email delivery failed", 502, "MAIL_DELIVERY_FAILED");
    }
  }

  sendInvite(input: { to: string; url: string; expiresAt: Date }): Promise<void> {
    return this.deliver(
      input.to,
      "Deine Einladung zu SpaceTravel",
      ["Hallo,", "du bist zu SpaceTravel eingeladen. Lege über den Link dein Konto an."],
      { label: "Einladung annehmen", ...input },
    );
  }

  sendPasswordReset(input: { to: string; url: string; expiresAt: Date }): Promise<void> {
    return this.deliver(
      input.to,
      "Neues Passwort für SpaceTravel",
      [
        "Hallo,",
        "für dein Konto bei SpaceTravel wurde ein neues Passwort angefordert. Warst du das nicht, ignoriere diese Nachricht.",
      ],
      { label: "Neues Passwort festlegen", ...input },
    );
  }

  sendCode(input: Parameters<AlertMailer["sendCode"]>[0]): Promise<void> {
    const { subject, paragraphs } = codeMail(input);
    return this.deliver(input.to, subject, paragraphs);
  }

  sendAlerts(input: Parameters<AlertMailer["sendAlerts"]>[0]): Promise<void> {
    const { subject, paragraphs, label, closing } = alertMail(input);
    return this.deliver(input.to, subject, paragraphs, { label, url: input.url }, closing);
  }

  sendTest(to: string): Promise<void> {
    return this.deliver(to, "Testnachricht von SpaceTravel", [
      "Hallo,",
      "der Mailversand von SpaceTravel funktioniert.",
    ]);
  }
}
