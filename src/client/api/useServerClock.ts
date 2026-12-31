import { useEffect, useState } from "react";

/** The current time on the server, refreshed every second. */
export function useServerClock(serverTime: string | undefined): number {
  const [now, setNow] = useState(() => (serverTime ? Date.parse(serverTime) : Date.now()));
  useEffect(() => {
    if (!serverTime) return;
    const offset = Date.parse(serverTime) - Date.now();
    const tick = () => setNow(Date.now() + offset);
    tick();
    const clock = window.setInterval(tick, 1_000);
    return () => window.clearInterval(clock);
  }, [serverTime]);
  return now;
}
