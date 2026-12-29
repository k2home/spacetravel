import { createPersistenceConnection } from "../persistence/client.js";
import { PostgresAuditSink } from "../persistence/audit.js";
import { AuditLogger } from "../audit.js";
import { systemClock } from "../clock.js";
import { bootstrapFirstAdmin } from "./service.js";

const connectionString = process.env.DATABASE_URL;
const email = process.env.BOOTSTRAP_ADMIN_EMAIL;
const playerName = process.env.BOOTSTRAP_ADMIN_NAME;
const password = process.env.BOOTSTRAP_ADMIN_PASSWORD;

if (!connectionString || !email || !playerName || !password) {
  throw new Error(
    "DATABASE_URL, BOOTSTRAP_ADMIN_EMAIL, BOOTSTRAP_ADMIN_NAME and BOOTSTRAP_ADMIN_PASSWORD are required",
  );
}
const connection = createPersistenceConnection(connectionString, 1);
try {
  const audit = new AuditLogger(new PostgresAuditSink(connection.client), systemClock);
  const accountId = await bootstrapFirstAdmin(
    connection.client,
    email,
    playerName,
    password,
    audit,
  );
  process.stdout.write("Initial administrator created: " + accountId + "\n");
} finally {
  await connection.close();
}
