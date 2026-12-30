export interface ResumeEventTarget {
  addEventListener(type: string, listener: EventListener): void;
  removeEventListener(type: string, listener: EventListener): void;
}

export interface VisibilityEventTarget extends ResumeEventTarget {
  readonly visibilityState: DocumentVisibilityState;
}

/**
 * Revalidates server-backed client state when a visible page resumes.
 * The caller owns request cancellation and stale-response protection.
 */
export function subscribeToResumeEvents(
  refresh: () => void,
  windowTarget: ResumeEventTarget = window,
  documentTarget: VisibilityEventTarget = document,
): () => void {
  const onResume: EventListener = () => {
    if (documentTarget.visibilityState === "visible") refresh();
  };
  windowTarget.addEventListener("online", onResume);
  windowTarget.addEventListener("focus", onResume);
  windowTarget.addEventListener("pageshow", onResume);
  documentTarget.addEventListener("visibilitychange", onResume);

  return () => {
    windowTarget.removeEventListener("online", onResume);
    windowTarget.removeEventListener("focus", onResume);
    windowTarget.removeEventListener("pageshow", onResume);
    documentTarget.removeEventListener("visibilitychange", onResume);
  };
}
