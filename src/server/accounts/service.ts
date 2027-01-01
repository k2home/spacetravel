import { randomUUID } from "node:crypto";
import type { Row, Sql, TransactionSql } from "postgres";
import { AppError } from "../errors.js";
import type { AuditLogger } from "../audit.js";
import { recordWithin } from "../persistence/audit.js";
import { systemClock, type Clock } from "../clock.js";
import {
  decryptSecret,
  encryptSecret,
  generateTotpSecret,
  hashPassword,
  randomToken,
  safeEqual,
  tokenHash,
  verifyPassword,
  verifyTotp,
} from "./crypto.js";

export type AccountRole = "player" | "moderator" | "admin";
export type AccountStatus = "active" | "suspended" | "disabled";

const rolePermissions: Record<AccountRole, readonly string[]> = {
  player: ["profile:read", "profile:write", "session:read", "session:revoke", "world:discover"],
  moderator: [
    "profile:read",
    "profile:write",
    "session:read",
    "session:revoke",
    "account:suspend",
    "audit:read",
    "player:read",
    "report:handle",
    "world:discover",
  ],
  admin: [
    "profile:read",
    "profile:write",
    "session:read",
    "session:revoke",
    "account:suspend",
    "audit:read",
    "invite:create",
    "account:manage",
    "server:update",
    "chat:moderate",
    "player:read",
    "report:handle",
    "economy:manage",
    "world:manage",
    "settings:manage",
    "server:read",
    "world:discover",
  ],
};

export interface InviteView {
  readonly id: string;
  readonly email: string;
  readonly role: AccountRole;
  readonly createdAt: string;
  readonly expiresAt: string;
  readonly creatorName: string | null;
  readonly state: "open" | "used" | "revoked" | "expired";
}

export interface AccountMailer {
  sendInvite(input: { to: string; url: string; expiresAt: Date }): Promise<void>;
  sendPasswordReset(input: { to: string; url: string; expiresAt: Date }): Promise<void>;
}

export interface SessionCredentials {
  readonly sessionToken: string;
  readonly csrfToken: string;
  readonly expiresAt: Date;
  readonly account: AccountProfile;
}

export interface AccountProfile {
  readonly id: string;
  readonly playerName: string;
  readonly roles: readonly AccountRole[];
  readonly status: AccountStatus;
  readonly twoFactorEnabled: boolean;
}

export interface AuthenticatedSession {
  readonly sessionId: string;
  readonly accountId: string;
  readonly permissions: ReadonlySet<string>;
}

/** Registration without an invitation. */
export const registrationConfig = {
  /** Protects a public server against floods of accounts. Zero closes the registration. */
  newAccountsPerDay: 100,
};

const SESSION_LIFETIME_MS = 30 * 24 * 60 * 60 * 1000;
const SESSION_IDLE_MS = 7 * 24 * 60 * 60 * 1000;
const SESSION_TOUCH_MS = 5 * 60 * 1000;
const INVITE_LIFETIME_MS = 7 * 24 * 60 * 60 * 1000;
const RESET_LIFETIME_MS = 30 * 60 * 1000;

export function normalizeEmail(email: string): string {
  const value = email.trim().toLowerCase();
  if (value.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
    throw new AppError("A valid email address is required", 400, "INVALID_EMAIL");
  }
  return value;
}

function validatePassword(password: string): void {
  if (password.length < 12 || password.length > 128 || password.trim() !== password) {
    throw new AppError(
      "Password must contain 12–128 characters without surrounding whitespace",
      400,
      "INVALID_PASSWORD",
    );
  }
}

function validatePlayerName(name: string): string {
  const value = name.trim();
  if (value.length < 3 || value.length > 24 || !/^[\p{L}\p{N}_ -]+$/u.test(value)) {
    throw new AppError(
      "Player name must be 3–24 letters, numbers, spaces, underscores or hyphens",
      400,
      "INVALID_PLAYER_NAME",
    );
  }
  return value;
}

function roleList(rows: Array<{ role: string }>): AccountRole[] {
  return rows
    .map((row) => row.role)
    .filter(
      (role): role is AccountRole => role === "player" || role === "moderator" || role === "admin",
    );
}

export class AccountService {
  constructor(
    private readonly sql: Sql,
    private readonly audit: AuditLogger,
    private readonly mailer?: AccountMailer,
    private readonly publicAppUrl?: string,
    private readonly totpEncryptionKey?: string,
    private readonly clock: Clock = systemClock,
    /** Only while the key is being changed. */
    private readonly previousTotpKey?: string,
  ) {}

  private async profileWith(executor: Sql, accountId: string): Promise<AccountProfile> {
    const [account] =
      await executor`SELECT id, player_name, status, totp_enabled_at FROM accounts WHERE id = ${accountId}::uuid`;
    if (!account) throw new AppError("Account not found", 404, "ACCOUNT_NOT_FOUND");
    const roles = roleList(
      await executor`SELECT role FROM account_roles WHERE account_id = ${accountId}::uuid ORDER BY role`,
    );
    return {
      id: account.id as string,
      playerName: account.player_name as string,
      status: account.status as AccountStatus,
      roles,
      twoFactorEnabled: account.totp_enabled_at !== null,
    };
  }

  private async profile(accountId: string): Promise<AccountProfile> {
    return this.profileWith(this.sql, accountId);
  }

  private async createSession(executor: Sql, accountId: string): Promise<SessionCredentials> {
    const sessionToken = randomToken();
    const csrfToken = tokenHash("spacetravel-csrf-v1:" + sessionToken);
    const now = this.clock.now();
    const expiresAt = new Date(now.getTime() + SESSION_LIFETIME_MS);
    await executor`
      INSERT INTO account_sessions (id, account_id, token_hash, csrf_hash, created_at, last_seen_at, expires_at)
      VALUES (${randomUUID()}::uuid, ${accountId}::uuid, ${tokenHash(sessionToken)}, ${tokenHash(csrfToken)}, ${now.toISOString()}, ${now.toISOString()}, ${expiresAt.toISOString()})
    `;
    return {
      sessionToken,
      csrfToken,
      expiresAt,
      account: await this.profileWith(executor, accountId),
    };
  }

  async issueInvite(
    emailInput: string,
    role: AccountRole,
    createdBy: string,
  ): Promise<{ token: string; expiresAt: Date }> {
    const email = normalizeEmail(emailInput);
    if (!this.mailer || !this.publicAppUrl)
      throw new AppError(
        "Invitation email delivery is not configured",
        503,
        "MAIL_DELIVERY_UNAVAILABLE",
      );
    const existing = await this.sql`SELECT id FROM accounts WHERE lower(email) = ${email}`;
    if (existing.length > 0)
      throw new AppError("An account already exists for this email", 409, "ACCOUNT_EXISTS");
    if (!["player", "moderator", "admin"].includes(role)) {
      throw new AppError("Invalid account role", 400, "INVALID_ROLE");
    }
    const token = randomToken();
    const expiresAt = new Date(this.clock.now().getTime() + INVITE_LIFETIME_MS);
    await this.sql.begin(async (tx) => {
      await tx`UPDATE account_invites SET revoked_at = ${this.clock.now().toISOString()} WHERE lower(email) = ${email} AND used_at IS NULL AND revoked_at IS NULL`;
      await tx`
        INSERT INTO account_invites (id, email, role, token_hash, created_by, created_at, expires_at)
        VALUES (${randomUUID()}::uuid, ${email}, ${role}, ${tokenHash(token)}, ${createdBy}::uuid, ${this.clock.now().toISOString()}, ${expiresAt.toISOString()})
      `;
    });
    const url = new URL(this.publicAppUrl);
    url.hash = "/invite/accept?token=" + encodeURIComponent(token);
    try {
      await this.mailer.sendInvite({ to: email, url: url.toString(), expiresAt });
    } catch (error) {
      await this
        .sql`UPDATE account_invites SET revoked_at = ${this.clock.now().toISOString()} WHERE token_hash = ${tokenHash(token)} AND used_at IS NULL`;
      throw error;
    }
    await this.audit.record(
      createdBy,
      "account.invite.created",
      "account-invite",
      tokenHash(token),
      { role },
    );
    return { token, expiresAt };
  }

  /** Whether players can create an account without an invitation. */
  async registrationStatus(): Promise<{ open: boolean }> {
    // The first account belongs to the administrator and comes from the setup.
    const { setupRequired } = await this.getSetupStatus();
    return { open: registrationConfig.newAccountsPerDay > 0 && !setupRequired };
  }

  private async assertRegistrationOpen(tx: TransactionSql): Promise<void> {
    // One after another, so parallel requests cannot exceed the limit.
    await tx`SELECT pg_advisory_xact_lock(hashtext('spacetravel-registration'))`;
    const dayAgo = new Date(this.clock.now().getTime() - 24 * 60 * 60 * 1000);
    const [counts] = await tx`SELECT count(*)::integer AS total,
        count(*) FILTER (WHERE created_at > ${dayAgo.toISOString()})::integer AS recent
      FROM accounts`;
    const limit = registrationConfig.newAccountsPerDay;
    if (limit === 0 || Number(counts!.total) === 0) {
      throw new AppError(
        "Registration without an invitation is closed",
        403,
        "REGISTRATION_CLOSED",
      );
    }
    if (Number(counts!.recent) >= limit) {
      throw new AppError(
        "Too many new accounts were created today. Please try again later",
        429,
        "REGISTRATION_LIMIT",
      );
    }
  }

  /**
   * Without an invitation the account belongs to a player and its email address stays unconfirmed.
   * The address is confirmed as soon as somebody uses a link that was sent to it.
   */
  async register(input: {
    inviteToken?: string;
    email: string;
    password: string;
    playerName: string;
  }): Promise<SessionCredentials> {
    const email = normalizeEmail(input.email);
    const playerName = validatePlayerName(input.playerName);
    validatePassword(input.password);
    const { inviteToken } = input;
    if (inviteToken !== undefined && !/^[A-Za-z0-9_-]{32,64}$/.test(inviteToken)) {
      throw new AppError("Invitation is invalid or expired", 400, "INVALID_INVITE");
    }
    const passwordHash = await hashPassword(input.password);
    let accountId = "";
    let session: SessionCredentials;
    try {
      session = await this.sql.begin(async (tx) => {
        const invite =
          inviteToken === undefined ? null : await this.openInvite(tx, inviteToken, email);
        if (!invite) await this.assertRegistrationOpen(tx);
        const now = this.clock.now().toISOString();
        accountId = randomUUID();
        await tx`
        INSERT INTO accounts (id, email, player_name, password_hash, status, created_at, updated_at, email_verified_at)
        VALUES (${accountId}::uuid, ${email}, ${playerName}, ${passwordHash}, 'active', ${now}, ${now}, ${invite ? now : null})
      `;
        await tx`INSERT INTO account_roles (account_id, role) VALUES (${accountId}::uuid, ${invite?.role ?? "player"})`;
        if (invite) {
          await tx`UPDATE account_invites SET used_at = ${now} WHERE id = ${invite.id}::uuid`;
        }
        return this.createSession(tx as unknown as Sql, accountId);
      });
    } catch (error) {
      const constraint =
        typeof error === "object" && error !== null && "constraint_name" in error
          ? error.constraint_name
          : undefined;
      if (constraint === "accounts_email_lower_uq")
        throw new AppError("An account already exists for this email", 409, "ACCOUNT_EXISTS");
      if (constraint === "accounts_player_name_lower_uq")
        throw new AppError("Player name is already in use", 409, "PLAYER_NAME_TAKEN");
      throw error;
    }
    await this.audit.record(accountId, "account.registered", "account", accountId, {});
    return session;
  }

  private async openInvite(
    tx: TransactionSql,
    token: string,
    email: string,
  ): Promise<{ id: string; role: AccountRole }> {
    const [invite] = await tx`
      SELECT id, email, role, expires_at, used_at, revoked_at
      FROM account_invites WHERE token_hash = ${tokenHash(token)} FOR UPDATE`;
    if (
      !invite ||
      invite.used_at ||
      invite.revoked_at ||
      new Date(invite.expires_at as string) <= this.clock.now() ||
      invite.email !== email
    ) {
      throw new AppError("Invitation is invalid or expired", 400, "INVALID_INVITE");
    }
    return { id: invite.id as string, role: invite.role as AccountRole };
  }

  async login(
    emailInput: string,
    password: string,
    totpCode?: string,
  ): Promise<SessionCredentials> {
    const email = normalizeEmail(emailInput);
    let result: { accountId: string; credentials: SessionCredentials };
    try {
      result = await this.sql.begin(async (tx) => {
        const [account] = await tx`
        SELECT id, password_hash, status, totp_secret_encrypted, totp_enabled_at, last_totp_step
        FROM accounts WHERE lower(email) = ${email} FOR UPDATE
      `;
        if (!account) {
          await hashPassword(password);
          throw new AppError(
            "Invalid email, password or verification code",
            401,
            "INVALID_CREDENTIALS",
          );
        }
        const validPassword = await verifyPassword(password, account.password_hash as string);
        if (!validPassword || account.status !== "active") {
          throw new AppError(
            "Invalid email, password or verification code",
            401,
            "INVALID_CREDENTIALS",
          );
        }
        if (!(await this.acceptSecondFactor(tx, account, totpCode))) {
          throw new AppError(
            "Invalid email, password or verification code",
            401,
            "INVALID_CREDENTIALS",
          );
        }
        const accountId = account.id as string;
        return {
          accountId,
          credentials: await this.createSession(tx as unknown as Sql, accountId),
        };
      });
    } catch (error) {
      if (error instanceof AppError && error.code === "INVALID_CREDENTIALS") {
        await this.audit.record(
          "anonymous",
          "account.login.failed",
          "account-email-hash",
          tokenHash(email),
          {},
        );
      }
      throw error;
    }
    await this.audit.record(result.accountId, "account.login", "account", result.accountId, {});
    return result.credentials;
  }

  /** Asks again for the password, and for a code if the account uses one. */
  async confirmIdentity(accountId: string, password: string, totpCode?: string): Promise<void> {
    await this.sql.begin(async (tx) => {
      const [account] = await tx`
        SELECT id, password_hash, totp_secret_encrypted, totp_enabled_at
        FROM accounts WHERE id = ${accountId}::uuid AND status = 'active' FOR UPDATE`;
      if (
        !account ||
        !(await verifyPassword(password, account.password_hash as string)) ||
        !(await this.acceptSecondFactor(tx, account, totpCode))
      ) {
        throw new AppError("Invalid credentials or verification code", 401, "INVALID_CREDENTIALS");
      }
    });
  }

  /** Every code works once. Accounts without a second factor pass. */
  private async acceptSecondFactor(
    tx: TransactionSql,
    account: Row,
    totpCode: string | undefined,
  ): Promise<boolean> {
    if (account.totp_enabled_at === null) return true;
    if (!totpCode || !account.totp_secret_encrypted) return false;
    const secret = this.openSecret(account.totp_secret_encrypted as string);
    const step = verifyTotp(secret, totpCode, this.clock.now().getTime());
    if (step !== null) {
      const updated = await tx`UPDATE accounts SET last_totp_step = ${step}
        WHERE id = ${account.id}::uuid
          AND totp_secret_encrypted = ${account.totp_secret_encrypted}
          AND totp_enabled_at IS NOT NULL
          AND (last_totp_step IS NULL OR last_totp_step < ${step})
        RETURNING id`;
      return updated.length === 1;
    }
    const recovery = await tx`
      UPDATE account_recovery_codes SET used_at = ${this.clock.now().toISOString()}
      WHERE account_id = ${account.id}::uuid
        AND code_hash = ${tokenHash(totpCode.toUpperCase())} AND used_at IS NULL
      RETURNING account_id`;
    return recovery.length === 1;
  }

  /** Reads secrets of both keys while the key is being changed. */
  private openSecret(encrypted: string): string {
    if (!this.totpEncryptionKey) {
      throw new AppError("Two-factor authentication is not configured", 503, "TOTP_UNAVAILABLE");
    }
    try {
      return decryptSecret(encrypted, this.totpEncryptionKey);
    } catch (error) {
      if (!this.previousTotpKey) throw error;
      return decryptSecret(encrypted, this.previousTotpKey);
    }
  }

  /**
   * Encrypts all secrets with the current key. Returns how many still used the previous one.
   * Fails if a secret fits neither key, so that nobody removes a key that is still needed.
   */
  async rotateTotpSecrets(): Promise<number> {
    if (!this.totpEncryptionKey || !this.previousTotpKey) return 0;
    const rows = await this.sql<Array<{ id: string; secret: string }>>`
      SELECT id, totp_secret_encrypted AS secret FROM accounts
      WHERE totp_secret_encrypted IS NOT NULL ORDER BY id`;
    let rotated = 0;
    for (const { id, secret } of rows) {
      try {
        decryptSecret(secret, this.totpEncryptionKey);
        continue;
      } catch {
        // Written with the previous key.
      }
      const renewed = encryptSecret(
        decryptSecret(secret, this.previousTotpKey),
        this.totpEncryptionKey,
      );
      const updated = await this.sql`UPDATE accounts SET totp_secret_encrypted = ${renewed}
        WHERE id = ${id}::uuid AND totp_secret_encrypted = ${secret} RETURNING id`;
      rotated += updated.length;
    }
    return rotated;
  }

  async authenticateSession(token: string): Promise<AuthenticatedSession | null> {
    if (!/^[A-Za-z0-9_-]{32,64}$/.test(token)) return null;
    const [session] = await this.sql`
      SELECT s.id, s.account_id, s.created_at, s.last_seen_at, s.expires_at, s.revoked_at, a.status
      FROM account_sessions s JOIN accounts a ON a.id = s.account_id
      WHERE s.token_hash = ${tokenHash(token)}
    `;
    if (!session || session.revoked_at || session.status !== "active") return null;
    const now = this.clock.now();
    const lastSeen = new Date(session.last_seen_at as string);
    if (
      new Date(session.expires_at as string) <= now ||
      lastSeen.getTime() + SESSION_IDLE_MS <= now.getTime()
    ) {
      await this
        .sql`UPDATE account_sessions SET revoked_at = ${now.toISOString()} WHERE id = ${session.id}::uuid AND revoked_at IS NULL`;
      return null;
    }
    if (lastSeen.getTime() + SESSION_TOUCH_MS <= now.getTime()) {
      await this
        .sql`UPDATE account_sessions SET last_seen_at = ${now.toISOString()} WHERE id = ${session.id}::uuid AND revoked_at IS NULL`;
    }
    const roles = roleList(
      await this.sql`SELECT role FROM account_roles WHERE account_id = ${session.account_id}::uuid`,
    );
    const permissions = new Set(roles.flatMap((role) => rolePermissions[role]));
    return {
      sessionId: session.id as string,
      accountId: session.account_id as string,
      permissions,
    };
  }

  /** The given sessions that are still valid. Unlike a request, this does not extend them. */
  async activeSessions(sessionIds: readonly string[]): Promise<ReadonlySet<string>> {
    const now = this.clock.now();
    const rows = await this.sql<Array<{ id: string }>>`SELECT s.id
      FROM account_sessions s JOIN accounts a ON a.id = s.account_id
      WHERE s.id = ANY(${[...sessionIds]}::uuid[]) AND s.revoked_at IS NULL
        AND a.status = 'active' AND s.expires_at > ${now.toISOString()}
        AND s.last_seen_at > ${new Date(now.getTime() - SESSION_IDLE_MS).toISOString()}`;
    return new Set(rows.map((row) => row.id));
  }

  async issueCsrfToken(sessionToken: string, accountId: string): Promise<string> {
    if (!/^[A-Za-z0-9_-]{32,64}$/.test(sessionToken)) {
      throw new AppError("Session is invalid or expired", 401, "UNAUTHENTICATED");
    }
    const csrfToken = tokenHash("spacetravel-csrf-v1:" + sessionToken);
    const updated = await this.sql`
      UPDATE account_sessions
      SET csrf_hash = ${tokenHash(csrfToken)}
      WHERE token_hash = ${tokenHash(sessionToken)}
        AND account_id = ${accountId}::uuid
        AND revoked_at IS NULL
        AND expires_at > ${this.clock.now().toISOString()}
      RETURNING id
    `;
    if (updated.length !== 1) {
      throw new AppError("Session is invalid or expired", 401, "UNAUTHENTICATED");
    }
    return csrfToken;
  }

  async verifyCsrf(sessionToken: string, csrfToken: string | undefined): Promise<boolean> {
    if (!csrfToken || csrfToken.length < 24 || csrfToken.length > 128) return false;
    const [row] = await this
      .sql`SELECT csrf_hash FROM account_sessions WHERE token_hash = ${tokenHash(sessionToken)} AND revoked_at IS NULL`;
    return Boolean(row && safeEqual(row.csrf_hash as string, tokenHash(csrfToken)));
  }

  async logout(sessionToken: string, accountId: string): Promise<void> {
    await this
      .sql`UPDATE account_sessions SET revoked_at = ${this.clock.now().toISOString()} WHERE token_hash = ${tokenHash(sessionToken)} AND account_id = ${accountId}::uuid AND revoked_at IS NULL`;
    await this.audit.record(accountId, "account.logout", "account", accountId, {});
  }

  async getProfile(accountId: string): Promise<AccountProfile> {
    return this.profile(accountId);
  }

  async updatePlayerName(accountId: string, name: string): Promise<AccountProfile> {
    const playerName = validatePlayerName(name);
    try {
      await this
        .sql`UPDATE accounts SET player_name = ${playerName}, updated_at = ${this.clock.now().toISOString()} WHERE id = ${accountId}::uuid`;
    } catch (error) {
      if (
        typeof error === "object" &&
        error !== null &&
        "constraint_name" in error &&
        error.constraint_name === "accounts_player_name_lower_uq"
      ) {
        throw new AppError("Player name is already in use", 409, "PLAYER_NAME_TAKEN");
      }
      throw error;
    }
    await this.audit.record(accountId, "account.profile.updated", "account", accountId, {});
    return this.profile(accountId);
  }

  async listSessions(
    accountId: string,
  ): Promise<Array<{ id: string; createdAt: Date; lastSeenAt: Date; expiresAt: Date }>> {
    const rows = await this.sql`
      SELECT id, created_at, last_seen_at, expires_at FROM account_sessions
      WHERE account_id = ${accountId}::uuid AND revoked_at IS NULL AND expires_at > ${this.clock.now().toISOString()}
      ORDER BY last_seen_at DESC
    `;
    return rows.map((row) => ({
      id: row.id as string,
      createdAt: new Date(row.created_at as string),
      lastSeenAt: new Date(row.last_seen_at as string),
      expiresAt: new Date(row.expires_at as string),
    }));
  }

  async revokeSession(accountId: string, sessionId: string): Promise<void> {
    const rows = await this.sql`
      UPDATE account_sessions SET revoked_at = ${this.clock.now().toISOString()}
      WHERE id = ${sessionId}::uuid AND account_id = ${accountId}::uuid AND revoked_at IS NULL
      RETURNING id
    `;
    if (rows.length === 0) throw new AppError("Session not found", 404, "SESSION_NOT_FOUND");
    await this.audit.record(accountId, "account.session.revoked", "session", sessionId, {});
  }

  async requestPasswordReset(emailInput: string): Promise<void> {
    const email = normalizeEmail(emailInput);
    if (!this.mailer || !this.publicAppUrl)
      throw new AppError(
        "Password reset delivery is unavailable",
        503,
        "MAIL_DELIVERY_UNAVAILABLE",
      );
    const [account] = await this
      .sql`SELECT id FROM accounts WHERE lower(email) = ${email} AND status = 'active'`;
    if (!account) return;
    const token = randomToken();
    const expiresAt = new Date(this.clock.now().getTime() + RESET_LIFETIME_MS);
    await this.sql.begin(async (tx) => {
      await tx`UPDATE password_reset_tokens SET used_at = ${this.clock.now().toISOString()} WHERE account_id = ${account.id}::uuid AND used_at IS NULL`;
      await tx`
        INSERT INTO password_reset_tokens (id, account_id, token_hash, created_at, expires_at)
        VALUES (${randomUUID()}::uuid, ${account.id}::uuid, ${tokenHash(token)}, ${this.clock.now().toISOString()}, ${expiresAt.toISOString()})
      `;
    });
    const url = new URL(this.publicAppUrl);
    url.hash = "/password/reset?token=" + encodeURIComponent(token);
    try {
      await this.mailer.sendPasswordReset({ to: email, url: url.toString(), expiresAt });
    } catch (error) {
      await this
        .sql`UPDATE password_reset_tokens SET used_at = ${this.clock.now().toISOString()} WHERE token_hash = ${tokenHash(token)} AND used_at IS NULL`;
      throw error;
    }
    await this.audit.record(
      account.id as string,
      "account.password_reset.requested",
      "account",
      account.id as string,
      {},
    );
  }

  async resetPassword(token: string, password: string): Promise<void> {
    validatePassword(password);
    if (!/^[A-Za-z0-9_-]{32,64}$/.test(token))
      throw new AppError("Reset link is invalid or expired", 400, "INVALID_RESET_TOKEN");
    const passwordHash = await hashPassword(password);
    const accountId = await this.sql.begin(async (tx) => {
      const [reset] =
        await tx`SELECT id, account_id, expires_at, used_at FROM password_reset_tokens WHERE token_hash = ${tokenHash(token)} FOR UPDATE`;
      if (!reset || reset.used_at || new Date(reset.expires_at as string) <= this.clock.now()) {
        throw new AppError("Reset link is invalid or expired", 400, "INVALID_RESET_TOKEN");
      }
      await tx`UPDATE accounts SET password_hash = ${passwordHash}, updated_at = ${this.clock.now().toISOString()}, email_verified_at = COALESCE(email_verified_at, ${this.clock.now().toISOString()}::timestamptz) WHERE id = ${reset.account_id}::uuid`;
      await tx`UPDATE password_reset_tokens SET used_at = ${this.clock.now().toISOString()} WHERE id = ${reset.id}::uuid`;
      await tx`UPDATE account_sessions SET revoked_at = ${this.clock.now().toISOString()} WHERE account_id = ${reset.account_id}::uuid AND revoked_at IS NULL`;
      return reset.account_id as string;
    });
    await this.audit.record(
      accountId,
      "account.password_reset.completed",
      "account",
      accountId,
      {},
    );
  }

  async setupTotp(accountId: string): Promise<{ secret: string; otpauthUrl: string }> {
    if (!this.totpEncryptionKey)
      throw new AppError("Two-factor authentication is not configured", 503, "TOTP_UNAVAILABLE");
    const [existing] = await this
      .sql`SELECT totp_enabled_at FROM accounts WHERE id = ${accountId}::uuid`;
    if (!existing) throw new AppError("Account not found", 404, "ACCOUNT_NOT_FOUND");
    if (existing.totp_enabled_at)
      throw new AppError(
        "Disable two-factor authentication before reconfiguring it",
        409,
        "TOTP_ALREADY_ENABLED",
      );
    const secret = generateTotpSecret();
    await this
      .sql`UPDATE accounts SET totp_secret_encrypted = ${encryptSecret(secret, this.totpEncryptionKey)}, totp_enabled_at = NULL, last_totp_step = NULL WHERE id = ${accountId}::uuid`;
    const [row] = await this.sql`SELECT email FROM accounts WHERE id = ${accountId}::uuid`;
    if (!row) throw new AppError("Account not found", 404, "ACCOUNT_NOT_FOUND");
    const label = encodeURIComponent("SpaceTravel:" + String(row.email));
    return {
      secret,
      otpauthUrl:
        "otpauth://totp/" +
        label +
        "?secret=" +
        secret +
        "&issuer=SpaceTravel&algorithm=SHA1&digits=6&period=30",
    };
  }

  async enableTotp(accountId: string, code: string): Promise<string[]> {
    if (!this.totpEncryptionKey)
      throw new AppError("Two-factor authentication is not configured", 503, "TOTP_UNAVAILABLE");
    const [account] = await this
      .sql`SELECT totp_secret_encrypted, totp_enabled_at FROM accounts WHERE id = ${accountId}::uuid`;
    if (!account?.totp_secret_encrypted)
      throw new AppError("Start two-factor setup first", 409, "TOTP_SETUP_REQUIRED");
    if (account.totp_enabled_at)
      throw new AppError(
        "Two-factor authentication is already enabled",
        409,
        "TOTP_ALREADY_ENABLED",
      );
    const secret = this.openSecret(account.totp_secret_encrypted as string);
    const step = verifyTotp(secret, code, this.clock.now().getTime());
    if (step === null) throw new AppError("Verification code is invalid", 400, "INVALID_TOTP");
    const recoveryCodes = Array.from({ length: 10 }, () => randomToken(8).toUpperCase());
    await this.sql.begin(async (tx) => {
      const updated =
        await tx`UPDATE accounts SET totp_enabled_at = ${this.clock.now().toISOString()}, last_totp_step = ${step} WHERE id = ${accountId}::uuid AND totp_secret_encrypted = ${account.totp_secret_encrypted} AND totp_enabled_at IS NULL RETURNING id`;
      if (updated.length !== 1)
        throw new AppError("Two-factor setup changed; try again", 409, "TOTP_STATE_CONFLICT");
      await tx`DELETE FROM account_recovery_codes WHERE account_id = ${accountId}::uuid`;
      for (const codeValue of recoveryCodes) {
        await tx`INSERT INTO account_recovery_codes (account_id, code_hash, created_at) VALUES (${accountId}::uuid, ${tokenHash(codeValue)}, ${this.clock.now().toISOString()})`;
      }
    });
    await this.audit.record(accountId, "account.2fa.enabled", "account", accountId, {});
    return recoveryCodes;
  }

  async disableTotp(accountId: string, password: string, code: string): Promise<void> {
    const [account] = await this
      .sql`SELECT password_hash, totp_secret_encrypted, totp_enabled_at, last_totp_step FROM accounts WHERE id = ${accountId}::uuid`;
    if (
      !account ||
      !account.totp_enabled_at ||
      !account.totp_secret_encrypted ||
      !this.totpEncryptionKey ||
      !(await verifyPassword(password, account.password_hash as string))
    ) {
      throw new AppError("Invalid credentials or verification code", 401, "INVALID_CREDENTIALS");
    }
    const secret = this.openSecret(account.totp_secret_encrypted as string);
    const step = verifyTotp(secret, code, this.clock.now().getTime());
    if (
      step === null ||
      (account.last_totp_step !== null && step <= Number(account.last_totp_step))
    ) {
      throw new AppError("Invalid credentials or verification code", 401, "INVALID_CREDENTIALS");
    }
    await this.sql.begin(async (tx) => {
      const updated =
        await tx`UPDATE accounts SET totp_secret_encrypted = NULL, totp_enabled_at = NULL, last_totp_step = NULL WHERE id = ${accountId}::uuid AND totp_secret_encrypted = ${account.totp_secret_encrypted} AND totp_enabled_at IS NOT NULL AND (last_totp_step IS NULL OR last_totp_step < ${step}) RETURNING id`;
      if (updated.length !== 1)
        throw new AppError("Verification code was already used", 401, "INVALID_CREDENTIALS");
      await tx`DELETE FROM account_recovery_codes WHERE account_id = ${accountId}::uuid`;
    });
    await this.audit.record(accountId, "account.2fa.disabled", "account", accountId, {});
  }

  /** Moderators only decide about players, never about other moderators or administrators. */
  private async assertMayManage(
    tx: TransactionSql,
    actorId: string,
    targetId: string,
  ): Promise<void> {
    const roles = await tx<Array<{ account_id: string; role: string }>>`
      SELECT account_id, role FROM account_roles
      WHERE account_id IN (${actorId}::uuid, ${targetId}::uuid)`;
    const has = (id: string, role: string) =>
      roles.some((row) => row.account_id === id && row.role === role);
    if (!has(actorId, "admin") && (has(targetId, "admin") || has(targetId, "moderator"))) {
      throw new AppError("Insufficient permissions", 403, "FORBIDDEN");
    }
  }

  /** Every account has one role. Nobody changes the own one, so an administrator always stays. */
  async setRole(
    actorId: string,
    targetId: string,
    role: AccountRole,
    reason: string,
  ): Promise<void> {
    if (actorId === targetId) {
      throw new AppError("Nobody can change the own role", 409, "SELF_ROLE_CHANGE");
    }
    await this.sql.begin(async (tx) => {
      // Two administrators cannot take the role from each other at the same time.
      await tx`SELECT pg_advisory_xact_lock(hashtext('spacetravel-last-admin'))`;
      const [actor] = await tx`SELECT 1 FROM account_roles
        WHERE account_id = ${actorId}::uuid AND role = 'admin'`;
      if (!actor) throw new AppError("Insufficient permissions", 403, "FORBIDDEN");
      const [target] = await tx`SELECT 1 FROM accounts WHERE id = ${targetId}::uuid FOR UPDATE`;
      if (!target) throw new AppError("Account not found", 404, "ACCOUNT_NOT_FOUND");
      await tx`DELETE FROM account_roles WHERE account_id = ${targetId}::uuid`;
      await tx`INSERT INTO account_roles (account_id, role) VALUES (${targetId}::uuid, ${role})`;
      await recordWithin(tx, this.clock, actorId, "account.role.changed", "account", targetId, {
        role,
        reason,
      });
    });
  }

  async listInvites(): Promise<InviteView[]> {
    const rows = await this.sql`SELECT invite.id, invite.email, invite.role, invite.created_at,
        invite.expires_at, invite.used_at, invite.revoked_at, creator.player_name
      FROM account_invites invite LEFT JOIN accounts creator ON creator.id = invite.created_by
      ORDER BY invite.created_at DESC LIMIT 100`;
    const now = this.clock.now();
    return rows.map((row) => ({
      id: row.id as string,
      email: row.email as string,
      role: row.role as AccountRole,
      createdAt: new Date(row.created_at as string).toISOString(),
      expiresAt: new Date(row.expires_at as string).toISOString(),
      creatorName: row.player_name as string | null,
      state: row.used_at
        ? "used"
        : row.revoked_at
          ? "revoked"
          : new Date(row.expires_at as string) <= now
            ? "expired"
            : "open",
    }));
  }

  async revokeInvite(actorId: string, inviteId: string): Promise<void> {
    const revoked = await this.sql`UPDATE account_invites
      SET revoked_at = ${this.clock.now().toISOString()}
      WHERE id = ${inviteId}::uuid AND used_at IS NULL AND revoked_at IS NULL RETURNING id`;
    if (revoked.length === 0) {
      throw new AppError("This invitation is no longer open", 409, "INVITE_CLOSED");
    }
    await this.audit.record(actorId, "account.invite.revoked", "account-invite", inviteId, {});
  }

  async setAccountStatus(
    actorId: string,
    targetId: string,
    status: AccountStatus,
    reason: string,
  ): Promise<void> {
    if (!["active", "suspended", "disabled"].includes(status))
      throw new AppError("Invalid account status", 400, "INVALID_ACCOUNT_STATUS");
    if (actorId === targetId && status !== "active")
      throw new AppError(
        "Administrators cannot suspend or disable their own account",
        409,
        "SELF_SUSPENSION_BLOCKED",
      );
    await this.sql.begin(async (tx) => {
      await this.assertMayManage(tx, actorId, targetId);
      const rows =
        await tx`UPDATE accounts SET status = ${status}, updated_at = ${this.clock.now().toISOString()} WHERE id = ${targetId}::uuid RETURNING id`;
      if (rows.length === 0) throw new AppError("Account not found", 404, "ACCOUNT_NOT_FOUND");
      if (status !== "active")
        await tx`UPDATE account_sessions SET revoked_at = ${this.clock.now().toISOString()} WHERE account_id = ${targetId}::uuid AND revoked_at IS NULL`;
      await recordWithin(tx, this.clock, actorId, "account.status.changed", "account", targetId, {
        status,
        reason,
      });
    });
  }

  async bootstrapAdmin(input: {
    email: string;
    playerName: string;
    password: string;
  }): Promise<string> {
    return bootstrapFirstAdmin(this.sql, input.email, input.playerName, input.password, this.audit);
  }

  async getSetupStatus(): Promise<{ setupRequired: boolean }> {
    const rows = await this.sql`SELECT count(*)::integer AS count FROM accounts`;
    return { setupRequired: Number(rows[0]?.count ?? 0) === 0 };
  }
}

export async function bootstrapFirstAdmin(
  sql: Sql,
  emailInput: string,
  playerNameInput: string,
  password: string,
  audit: AuditLogger,
): Promise<string> {
  const email = normalizeEmail(emailInput);
  const playerName = validatePlayerName(playerNameInput);
  validatePassword(password);
  const passwordHash = await hashPassword(password);
  const accountId = randomUUID();
  await sql.begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(hashtext('spacetravel-bootstrap-admin'))`;
    const rows = await tx`SELECT count(*)::integer AS count FROM accounts`;
    if (Number(rows[0]?.count ?? 0) !== 0)
      throw new AppError(
        "Bootstrap is only allowed before the first account exists",
        409,
        "BOOTSTRAP_ALREADY_USED",
      );
    await tx`INSERT INTO accounts (id, email, player_name, password_hash, status, created_at, updated_at, email_verified_at) VALUES (${accountId}::uuid, ${email}, ${playerName}, ${passwordHash}, 'active', now(), now(), now())`;
    await tx`INSERT INTO account_roles (account_id, role) VALUES (${accountId}::uuid, 'admin')`;
  });
  await audit.record(accountId, "account.bootstrap_admin.created", "account", accountId, {});
  return accountId;
}
