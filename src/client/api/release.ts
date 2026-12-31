/**
 * Client and server are always installed together. A page that was open during an update still runs
 * the old client, so it has to learn that the server now expects a newer one.
 */
export function createReleaseWatch() {
  let loaded: string | null = null;
  let outdated = false;
  const listeners = new Set<() => void>();
  return {
    /** The first answer after loading belongs to the client that is running. */
    notice(version: string | null): void {
      if (!version || outdated) return;
      loaded ??= version;
      if (version === loaded) return;
      outdated = true;
      for (const listener of listeners) listener();
    },
    isOutdated: () => outdated,
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

export const release = createReleaseWatch();
export const noticeRelease = (version: string | null) => release.notice(version);
