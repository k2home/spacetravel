import type { ApiPath, ApiResponses } from "../../shared/contracts.js";
import type { AccountRole, AccountService } from "../accounts/service.js";
import { AppError } from "../errors.js";
import { objectSchema, reply, sectorField, send, stringField, uuidField } from "../http.js";
import type { HttpRouter } from "../router.js";
import { readJsonBody, type HttpContext, type Middleware } from "../security.js";
import { feedbackKinds, type FeedbackKind, type FeedbackService } from "../feedback/service.js";
import type { SettingsService } from "../settings/service.js";
import { balancePeriods, type BalanceService } from "./balance.js";
import {
  crisisKinds,
  reportReasons,
  type AdminService,
  type ReportReason,
  type TriggerKind,
} from "./service.js";

function oneOf<T extends string>(value: unknown, name: string, allowed: readonly T[]): T {
  const text = stringField(value, name, 32);
  if (!(allowed as readonly string[]).includes(text)) {
    throw new AppError("Invalid " + name, 400, "VALIDATION_FAILED");
  }
  return text as T;
}

/** New values by key. Null stands for the default. */
function settingValues(value: unknown): Map<string, number | null> {
  const entries = typeof value === "object" && value !== null ? Object.entries(value) : [];
  if (
    entries.length === 0 ||
    entries.length > 2_000 ||
    entries.some(([, entry]) => entry !== null && typeof entry !== "number")
  ) {
    throw new AppError("Invalid values", 400, "VALIDATION_FAILED");
  }
  return new Map(entries as Array<[string, number | null]>);
}

/** An action without a reason cannot be understood later. */
function reasonField(value: unknown): string {
  const reason = stringField(value, "reason", 300).trim();
  if (reason.length < 3) throw new AppError("A reason is required", 400, "REASON_REQUIRED");
  return reason;
}

export function registerAdminRoutes(
  router: HttpRouter,
  accounts: AccountService,
  admin: AdminService,
  settings: SettingsService | undefined,
  balance: BalanceService,
  feedback: FeedbackService,
  access: {
    readonly authenticated: Middleware;
    readonly requirePermission: (permission: string) => Middleware;
  },
): void {
  const need = (permission: string) => [access.authenticated, access.requirePermission(permission)];
  const query = ({ request }: HttpContext) =>
    new URL(request.url ?? "/", "http://localhost").searchParams;
  const read = <Path extends ApiPath>(
    path: Path,
    permission: string,
    load: (context: HttpContext) => Promise<ApiResponses[Path]>,
  ) =>
    router.add(
      "GET",
      path,
      async (context) => reply(context.response, path, await load(context)),
      need(permission),
    );
  const write = <T>(
    path: string,
    permission: string,
    parse: (value: Record<string, unknown>) => T,
    run: (actorId: string, input: T) => Promise<void>,
  ) =>
    router.add(
      "POST",
      path,
      async (context) => {
        const input = await readJsonBody(context.request, objectSchema(parse), 131_072);
        await run(context.principal!.subject, input);
        send(context.response, 200, { status: "ok" });
      },
      need(permission),
    );

  read("/api/admin/players", "player:read", async (context) => ({
    players: await admin.players(
      (query(context).get("search") ?? "").slice(0, 254),
      context.principal!.permissions.has("account:manage"),
    ),
  }));
  read("/api/admin/player", "player:read", async (context) =>
    admin.player(uuidField(query(context).get("id"), "id")),
  );
  write(
    "/api/admin/accounts/role",
    "account:manage",
    (value) => ({
      accountId: uuidField(value.accountId, "accountId"),
      role: oneOf<AccountRole>(value.role, "role", ["player", "moderator", "admin"]),
      reason: reasonField(value.reason),
    }),
    (actorId, { accountId, role, reason }) => accounts.setRole(actorId, accountId, role, reason),
  );

  read("/api/admin/invites", "invite:create", async () => ({
    invites: await accounts.listInvites(),
  }));
  write(
    "/api/admin/invites/revoke",
    "invite:create",
    (value) => uuidField(value.id, "id"),
    (actorId, id) => accounts.revokeInvite(actorId, id),
  );

  write(
    "/api/social/report",
    "profile:write",
    (value) => ({
      playerId: uuidField(value.playerId, "playerId"),
      reason: oneOf<ReportReason>(value.reason, "reason", reportReasons),
      note: stringField(value.note, "note", 500),
    }),
    (reporterId, input) => admin.report({ reporterId, ...input }),
  );
  read("/api/admin/reports", "report:handle", async () => ({ reports: await admin.reports() }));
  write(
    "/api/admin/reports/close",
    "report:handle",
    (value) => ({ id: uuidField(value.id, "id"), reason: reasonField(value.reason) }),
    (actorId, { id, reason }) => admin.closeReport(actorId, id, reason),
  );

  router.add(
    "GET",
    "/api/feedback",
    async ({ principal, response }) =>
      reply(response, "/api/feedback", { feedback: await feedback.own(principal!.subject) }),
    [access.authenticated],
  );
  write(
    "/api/feedback",
    "profile:write",
    (value) => ({
      kind: oneOf<FeedbackKind>(value.kind, "kind", feedbackKinds),
      text: stringField(value.text, "text", 1_000),
      page: stringField(value.page, "page", 200),
    }),
    (playerId, input) => feedback.send({ playerId, ...input }),
  );
  read("/api/admin/feedback", "report:handle", async () => ({ feedback: await feedback.list() }));
  write(
    "/api/admin/feedback/answer",
    "report:handle",
    (value) => ({ id: uuidField(value.id, "id"), reason: reasonField(value.reason) }),
    (actorId, { id, reason }) => feedback.answer(actorId, id, reason),
  );
  read("/api/admin/balance", "economy:manage", async (context) => {
    const days = Number(query(context).get("days") ?? 30);
    const period = balancePeriods.find((known) => known === days);
    if (!period) throw new AppError("Invalid days", 400, "VALIDATION_FAILED");
    return balance.overview(period);
  });
  read("/api/admin/economy", "economy:manage", async (context) => {
    const playerId = query(context).get("playerId");
    return admin.economy(playerId === null ? null : uuidField(playerId, "playerId"));
  });
  write(
    "/api/admin/economy/correct",
    "economy:manage",
    (value) => ({
      id: uuidField(value.id, "id"),
      playerId: uuidField(value.playerId, "playerId"),
      amountMinorUnits: stringField(value.amountMinorUnits, "amountMinorUnits", 16),
      reason: reasonField(value.reason),
    }),
    (actorId, input) => admin.correctMoney({ actorId, ...input }),
  );

  if (settings) {
    router.add(
      "GET",
      "/api/rules",
      async (context) => reply(context.response, "/api/rules", settings.rules()),
      [access.authenticated],
    );
    read("/api/admin/settings", "settings:manage", () => settings.overview());
    write(
      "/api/admin/settings",
      "settings:manage",
      (value) => ({ values: settingValues(value.values), reason: reasonField(value.reason) }),
      (actorId, { values, reason }) => settings.change(actorId, values, reason),
    );
  }

  read("/api/admin/world", "world:manage", async (context) =>
    admin.world((query(context).get("search") ?? "").slice(0, 96)),
  );
  write(
    "/api/admin/world/station",
    "world:manage",
    (value) => ({
      stationId: uuidField(value.stationId, "stationId"),
      name: stringField(value.name, "name", 96),
      open: oneOf(value.status, "status", ["operational", "disabled"]) === "operational",
      reason: reasonField(value.reason),
    }),
    (actorId, input) => admin.editStation({ actorId, ...input }),
  );
  write(
    "/api/admin/world/trigger",
    "world:manage",
    (value) => ({
      kind: oneOf<TriggerKind>(value.kind, "kind", ["war", "raid", "anomaly", ...crisisKinds]),
      sector: sectorField((key) => value[key]),
      reason: reasonField(value.reason),
    }),
    (actorId, input) => admin.trigger({ actorId, ...input }),
  );
  write(
    "/api/admin/world/stop",
    "world:manage",
    (value) => ({ id: stringField(value.id, "id", 128), reason: reasonField(value.reason) }),
    (actorId, { id, reason }) => admin.stopIncident(actorId, id, reason),
  );
  write(
    "/api/admin/world/relation",
    "world:manage",
    (value) => {
      const relation = value.value;
      if (typeof relation !== "number" || !Number.isInteger(relation)) {
        throw new AppError("Invalid value", 400, "VALIDATION_FAILED");
      }
      return {
        factionIds: [
          stringField(value.first, "first", 64),
          stringField(value.second, "second", 64),
        ] as const,
        value: relation,
        reason: reasonField(value.reason),
      };
    },
    (actorId, input) => admin.setRelation({ actorId, ...input }),
  );

  read("/api/admin/status", "server:read", () => admin.status());
  write(
    "/api/admin/work/retry",
    "server:update",
    (value) => ({
      job: stringField(value.job, "job", 64),
      itemId: stringField(value.itemId, "itemId", 400),
      reason: reasonField(value.reason),
    }),
    (actorId, { job, itemId, reason }) => admin.retryWork(actorId, job, itemId, reason),
  );
  read("/api/admin/diagnostics", "server:read", () => admin.diagnose());
  read("/api/admin/audit", "audit:read", async (context) => {
    const params = query(context);
    const before = Number(params.get("before") ?? 0);
    const targetId = params.get("playerId");
    if (!Number.isSafeInteger(before) || before < 0) {
      throw new AppError("Invalid before", 400, "VALIDATION_FAILED");
    }
    return {
      events: await admin.audit({
        before,
        ...(targetId === null ? {} : { targetId: uuidField(targetId, "playerId") }),
      }),
    };
  });
}
