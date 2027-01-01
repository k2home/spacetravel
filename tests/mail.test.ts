import { generateKeyPairSync } from "node:crypto";
import { createServer, type AddressInfo, type Server } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MailStatusService } from "../src/server/accounts/mailStatus.js";
import { dkimRecord, SmtpAccountMailer } from "../src/server/accounts/smtpMailer.js";
import { loadConfig } from "../src/server/config.js";

const dkimKey = Buffer.from(
  generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({
    type: "pkcs8",
    format: "pem",
  }),
).toString("base64");
const from = "spiel@space.example.org";

describe("mail delivery", () => {
  const messages: string[] = [];
  let refuse = false;
  let server: Server;
  let smtpUrl = "";

  beforeAll(async () => {
    server = createServer((socket) => {
      let content: string | null = null;
      const answer = (line: string) => socket.write(line + "\r\n");
      answer("220 test");
      socket.on("data", (chunk) => {
        const text = chunk.toString("utf8");
        if (content !== null) {
          content += text;
          if (!content.endsWith("\r\n.\r\n")) return;
          messages.push(content);
          content = null;
          answer("250 queued");
        } else if (text.startsWith("EHLO")) {
          // Postfix offers encryption with a certificate that nobody has signed.
          socket.write("250-test\r\n250 STARTTLS\r\n");
        } else if (text.startsWith("RCPT") && refuse) answer("554 refused");
        else if (text.startsWith("DATA")) {
          content = "";
          answer("354 go on");
        } else if (text.startsWith("STARTTLS")) answer("454 unavailable");
        else answer("250 ok");
      });
      socket.on("error", () => {});
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    smtpUrl = "smtp://127.0.0.1:" + (server.address() as AddressInfo).port;
  });
  afterAll(() => new Promise((resolve) => server.close(resolve)));

  it("signs an invitation and includes its link", async () => {
    const mailer = new SmtpAccountMailer({ smtpUrl, from, dkimKey });
    const url = "https://space.example.org/#/invite/accept?token=abc";
    await mailer.sendInvite({ to: "player@example.net", url, expiresAt: new Date() });
    const message = messages.at(-1)!;
    const unfolded = message.replace(/\r\n[ \t]+/g, " ");
    expect(unfolded).toMatch(/^DKIM-Signature: .*d=space\.example\.org;.*s=spacetravel;/m);
    expect(unfolded).toContain("From: SpaceTravel <spiel@space.example.org>");
    expect(unfolded).toContain("To: player@example.net");
    const readable = message
      .replace(/=\r\n/g, "")
      .replace(/=([0-9A-F]{2})/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));
    expect(readable).toContain(url);
  });

  it("reports a message that the mail server refuses", async () => {
    refuse = true;
    const mailer = new SmtpAccountMailer({ smtpUrl, from });
    await expect(mailer.sendTest("player@example.net")).rejects.toMatchObject({
      code: "MAIL_DELIVERY_FAILED",
    });
    refuse = false;
  });

  it("compares the DNS record with the key", async () => {
    const options = { smtpUrl, from, dkimKey };
    const record = dkimRecord(from, dkimKey);
    expect(record.name).toBe("spacetravel._domainkey.space.example.org");
    const state = async (lookUp: () => Promise<string[][]>) =>
      (await new MailStatusService(options, undefined, undefined, undefined, lookUp).status()).dkim
        ?.state;
    const failure = (code: string) => () => Promise.reject(Object.assign(new Error(), { code }));
    // Long records arrive in several parts.
    const parts = [record.value.slice(0, 255), record.value.slice(255)];
    expect(await state(() => Promise.resolve([parts]))).toBe("ok");
    expect(await state(() => Promise.resolve([["v=DKIM1; p="]]))).toBe("different");
    expect(await state(failure("ENOTFOUND"))).toBe("missing");
    expect(await state(failure("ETIMEOUT"))).toBe("unknown");
  });

  it("checks the settings at the start", () => {
    const settings = { MAIL_SMTP_URL: "smtp://127.0.0.1:25", MAIL_FROM: from };
    expect(loadConfig({ ...settings, MAIL_DKIM_KEY: dkimKey }).smtp).toEqual({
      smtpUrl: settings.MAIL_SMTP_URL,
      from,
      dkimKey,
    });
    expect(() => loadConfig({ ...settings, MAIL_FROM: "a@b.c, d@e.f" })).toThrow("MAIL_FROM");
    expect(() => loadConfig({ ...settings, MAIL_DKIM_KEY: "broken" })).toThrow("MAIL_DKIM_KEY");
    expect(() => loadConfig({ ...settings, MAIL_SMTP_URL: "http://localhost" })).toThrow(
      "MAIL_SMTP_URL",
    );
  });
});
