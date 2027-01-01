/** Installing the game as an app. The browser decides when it offers this. */

interface InstallPrompt extends Event {
  prompt(): Promise<unknown>;
}

let offered: InstallPrompt | null = null;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((listener) => listener());

/** Has to run before the browser makes its offer, so right at the start. */
export function prepareApp(): void {
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    offered = event as InstallPrompt;
    changed();
  });
  window.addEventListener("appinstalled", () => {
    offered = null;
    changed();
  });
  if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return;
  navigator.serviceWorker.addEventListener("message", (event) => {
    if (event.data === "open-events") window.location.hash = "/events";
  });
  // Without it only the messages of the browser are missing.
  navigator.serviceWorker.register("/sw.js").catch(() => undefined);
}

export const installOffer = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
  available: () => offered !== null,
  async accept(): Promise<void> {
    const prompt = offered;
    offered = null;
    changed();
    await prompt?.prompt();
  },
};

export const runsAsApp = () =>
  window.matchMedia("(display-mode: standalone)").matches ||
  ("standalone" in navigator && navigator.standalone === true);
