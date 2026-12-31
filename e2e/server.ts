import { createServer } from "node:http";
import { addresses, databases, freshDatabase, startServer } from "./environment.js";

await freshDatabase(databases.browser);

/** Takes the place of the mail service and shows what was sent to an address. */
const mails: Array<{ to: string; actionUrl: string }> = [];
const mailServer = createServer((request, response) => {
  if (request.method === "GET") {
    const to = new URL(request.url ?? "/", addresses.mail).searchParams.get("to");
    response.end(JSON.stringify(mails.filter((mail) => mail.to === to)));
    return;
  }
  let body = "";
  request.on("data", (part) => (body += part));
  request.on("end", () => {
    mails.push(JSON.parse(body) as (typeof mails)[number]);
    response.end();
  });
}).listen(Number(new URL(addresses.mail).port), "127.0.0.1");

const server = startServer(databases.browser, addresses.app);
server.on("exit", (code) => {
  mailServer.close();
  process.exit(code ?? 1);
});
for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.on(signal, () => server.kill(signal));
}
