import { describe, expect, it, vi } from "vitest";
import {
  subscribeToResumeEvents,
  type ResumeEventTarget,
  type VisibilityEventTarget,
} from "../src/client/api/subscribeToResumeEvents.js";

function createTargets() {
  const windowEvents = new EventTarget();
  const documentEvents = new EventTarget();
  let visibilityState: DocumentVisibilityState = "visible";
  const windowTarget = windowEvents as unknown as ResumeEventTarget;
  const documentTarget = {
    get visibilityState() {
      return visibilityState;
    },
    addEventListener: documentEvents.addEventListener.bind(documentEvents),
    removeEventListener: documentEvents.removeEventListener.bind(documentEvents),
  } as VisibilityEventTarget;
  return {
    windowTarget,
    documentTarget,
    dispatchWindow(type: string) {
      windowEvents.dispatchEvent(new Event(type));
    },
    dispatchDocument(type: string) {
      documentEvents.dispatchEvent(new Event(type));
    },
    setVisibility(value: DocumentVisibilityState) {
      visibilityState = value;
    },
  };
}

describe("browser resume subscriptions", () => {
  it("refreshes visible state after connectivity, focus and page restoration", () => {
    const targets = createTargets();
    const refresh = vi.fn();
    subscribeToResumeEvents(refresh, targets.windowTarget, targets.documentTarget);

    targets.dispatchWindow("online");
    targets.dispatchWindow("focus");
    targets.dispatchWindow("pageshow");
    targets.dispatchDocument("visibilitychange");

    expect(refresh).toHaveBeenCalledTimes(4);
  });

  it("waits until the document is visible before refreshing", () => {
    const targets = createTargets();
    const refresh = vi.fn();
    subscribeToResumeEvents(refresh, targets.windowTarget, targets.documentTarget);
    targets.setVisibility("hidden");

    targets.dispatchWindow("online");
    targets.dispatchWindow("focus");
    targets.dispatchWindow("pageshow");
    targets.dispatchDocument("visibilitychange");
    expect(refresh).not.toHaveBeenCalled();

    targets.setVisibility("visible");
    targets.dispatchDocument("visibilitychange");
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("removes all event listeners on cleanup", () => {
    const targets = createTargets();
    const refresh = vi.fn();
    const unsubscribe = subscribeToResumeEvents(
      refresh,
      targets.windowTarget,
      targets.documentTarget,
    );

    unsubscribe();
    targets.dispatchWindow("online");
    targets.dispatchWindow("focus");
    targets.dispatchWindow("pageshow");
    targets.dispatchDocument("visibilitychange");

    expect(refresh).not.toHaveBeenCalled();
  });
});
