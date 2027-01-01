/** Messages that the browser shows while the game is closed. */
import { apiRequest } from "../api/http.js";

/** Browsers only allow this on pages with HTTPS. */
export const pushSupported = () =>
  window.isSecureContext &&
  "serviceWorker" in navigator &&
  "PushManager" in window &&
  "Notification" in window;

const report = (endpoint: string, active: boolean, csrfToken: string) =>
  apiRequest("/api/alerts/browser", { method: "POST", body: { endpoint, active }, csrfToken });

async function currentSubscription(): Promise<PushSubscription | null> {
  if (!pushSupported()) return null;
  const registration = await navigator.serviceWorker.getRegistration();
  return (await registration?.pushManager.getSubscription()) ?? null;
}

export const pushActive = async () =>
  (await currentSubscription()) !== null && Notification.permission === "granted";

/** The server forgets a browser when its session ends, so every new session tells it again. */
export async function renewPush(csrfToken: string): Promise<void> {
  const subscription = await currentSubscription();
  if (subscription) await report(subscription.endpoint, true, csrfToken);
}

/** Answers false if the player does not allow messages. */
export async function startPush(publicKey: string, csrfToken: string): Promise<boolean> {
  if ((await Notification.requestPermission()) !== "granted") return false;
  const registration = await navigator.serviceWorker.ready;
  const options = { userVisibleOnly: true, applicationServerKey: publicKey };
  let subscription: PushSubscription;
  try {
    subscription = await registration.pushManager.subscribe(options);
  } catch (cause) {
    // A subscription with the key of an earlier installation is in the way.
    const old = await registration.pushManager.getSubscription();
    if (!old) throw cause;
    await old.unsubscribe();
    subscription = await registration.pushManager.subscribe(options);
  }
  await report(subscription.endpoint, true, csrfToken);
  return true;
}

export async function stopPush(csrfToken: string): Promise<void> {
  const subscription = await currentSubscription();
  if (!subscription) return;
  await report(subscription.endpoint, false, csrfToken);
  await subscription.unsubscribe();
}
