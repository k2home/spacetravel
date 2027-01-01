import { Resolver } from "node:dns/promises";
import { AppError } from "../errors.js";
import { dkimRecord, type SmtpAccountMailer, type SmtpOptions } from "./smtpMailer.js";

export interface MailServerState {
  /** Another mail server that was already there stays as it is. */
  readonly postfix: "own" | "existing" | "missing";
  readonly outgoing: { readonly open: boolean; readonly address: string | null };
  readonly waiting: ReadonlyArray<{ to: string; reason: string }>;
  readonly rejected: ReadonlyArray<{ to: string; reason: string }>;
}
export interface MailStatus {
  readonly configured: boolean;
  /** Without a domain there is no sender that others would accept. */
  readonly domainKnown: boolean;
  readonly from: string | null;
  readonly dkim: {
    readonly name: string;
    readonly value: string;
    readonly state: "ok" | "missing" | "different" | "unknown";
  } | null;
  readonly server: MailServerState | null;
}
type LookUp = (name: string) => Promise<string[][]>;

const lookUpTxt: LookUp = (name) => new Resolver({ timeout: 3_000, tries: 2 }).resolveTxt(name);

const publicKey = (record: string) => /(?:^|;)\s*p=([^;]*)/.exec(record)?.[1]?.replace(/\s/g, "");

/** Tells administrators why messages do not arrive. */
export class MailStatusService {
  constructor(
    private readonly smtp: SmtpOptions | undefined,
    private readonly mailer: SmtpAccountMailer | undefined,
    private readonly agent: { url: string; token: string } | undefined,
    private readonly publicAppUrl: string | undefined,
    private readonly lookUp: LookUp = lookUpTxt,
  ) {}

  async status(): Promise<MailStatus> {
    const [dkim, server] = await Promise.all([this.dkim(), this.server()]);
    return {
      configured: this.smtp !== undefined,
      domainKnown: this.publicAppUrl?.startsWith("https://") ?? false,
      from: this.smtp?.from ?? null,
      dkim,
      server,
    };
  }

  async sendTest(to: string): Promise<void> {
    if (!this.mailer)
      throw new AppError("The mail server is not set up", 503, "MAIL_DELIVERY_UNAVAILABLE");
    await this.mailer.sendTest(to);
  }

  private async dkim(): Promise<MailStatus["dkim"]> {
    if (!this.smtp?.dkimKey) return null;
    const record = dkimRecord(this.smtp.from, this.smtp.dkimKey);
    try {
      const found = (await this.lookUp(record.name)).map((parts) => publicKey(parts.join("")));
      const state = found.includes(publicKey(record.value)) ? "ok" : "different";
      return { ...record, state };
    } catch (error) {
      const code = (error as { code?: string }).code ?? "";
      return { ...record, state: ["ENOTFOUND", "ENODATA"].includes(code) ? "missing" : "unknown" };
    }
  }

  private async server(): Promise<MailServerState | null> {
    // An update agent from before this feature does not know the path yet.
    if (!this.agent) return null;
    try {
      const response = await fetch(this.agent.url + "/mail", {
        headers: { Authorization: "Bearer " + this.agent.token },
        signal: AbortSignal.timeout(20_000),
      });
      return response.ok ? ((await response.json()) as MailServerState) : null;
    } catch {
      return null;
    }
  }
}
