/*
 * Runs in the background of the browser. It shows messages about the game and says so when the
 * server cannot be reached. It stores nothing: the game always comes fresh from the server.
 */
const german = !/^en\b/i.test(self.navigator.language);
const say = (de, en) => (german ? de : en);

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

const offlinePage = () => `<!doctype html><html lang="${say("de", "en")}"><meta charset="utf-8">
<meta name="viewport" content="width=device-width"><title>SpaceTravel</title>
<style>body{display:grid;min-height:90vh;place-content:center;gap:12px;padding:20px;text-align:center;
color:#edf4ff;background:#0b1220;font-family:system-ui,sans-serif}a{color:#7fe3ff}</style>
<h1>SpaceTravel</h1><p>${say("Der Server ist gerade nicht erreichbar.", "The server cannot be reached right now.")}</p>
<p><a href="/">${say("Erneut versuchen", "Try again")}</a></p></html>`;

self.addEventListener("fetch", (event) => {
  if (event.request.mode !== "navigate") return;
  event.respondWith(
    fetch(event.request).catch(
      () =>
        new Response(offlinePage(), {
          status: 503,
          headers: { "content-type": "text/html; charset=utf-8" },
        }),
    ),
  );
});

/** The message itself is empty, so the game server is asked what has happened. */
async function showNews() {
  const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  // Somebody who is playing sees the events in the game.
  if (windows.some((client) => client.focused)) return;
  let news = { count: 0, lines: [] };
  try {
    const response = await fetch("/api/alerts/waiting", { credentials: "same-origin" });
    if (response.ok) news = await response.json();
  } catch {
    // The short message below is still true.
  }
  const { count, lines } = news;
  const single = count === 1;
  await self.registration.showNotification(
    single
      ? lines[0]
      : count > 1
        ? say(`${count} neue Ereignisse`, `${count} new events`)
        : say("Neues bei SpaceTravel", "News from SpaceTravel"),
    {
      body: single ? "" : lines.slice(0, 4).join("\n"),
      icon: "/icon-192.png",
      tag: "spacetravel",
      renotify: true,
    },
  );
}

self.addEventListener("push", (event) => event.waitUntil(showNews()));

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const open = windows[0];
      if (!open) return self.clients.openWindow("/#/events");
      await open.focus();
      open.postMessage("open-events");
    })(),
  );
});
