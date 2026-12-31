import { useCallback, useEffect, useRef, useState } from "react";
import type { ApiUrl } from "../../shared/contracts.js";
import { readApi } from "./http.js";
import { subscribeToResumeEvents } from "./subscribeToResumeEvents.js";

export interface ApiResourceState<T> {
  data: T | null;
  loading: boolean;
  error: Error | null;
  reload(): Promise<void>;
}

/**
 * Loads an authoritative read model and refreshes it after connectivity returns.
 * Previous confirmed data remains visible while a refresh is in progress.
 * Requests are abortable and stale responses cannot overwrite newer state.
 */
export function useApiResource<T>(path: ApiUrl<T> | null): ApiResourceState<T> {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(path !== null);
  const [error, setError] = useState<Error | null>(null);
  const generation = useRef(0);
  const activeRequest = useRef<AbortController | null>(null);
  const previousPath = useRef(path);

  const reload = useCallback(async () => {
    const requestPath = path;
    const requestGeneration = ++generation.current;
    activeRequest.current?.abort();
    activeRequest.current = null;

    if (!requestPath) {
      setData(null);
      setError(null);
      setLoading(false);
      return;
    }

    const controller = new AbortController();
    activeRequest.current = controller;
    setLoading(true);
    setError(null);
    try {
      const result = await readApi<T>(requestPath, {
        signal: controller.signal,
      });
      if (generation.current === requestGeneration && !controller.signal.aborted) {
        setData(result);
      }
    } catch (cause) {
      if (generation.current === requestGeneration && !controller.signal.aborted) {
        setError(
          cause instanceof Error ? cause : new Error("The requested data could not be loaded."),
        );
      }
    } finally {
      if (generation.current === requestGeneration) {
        activeRequest.current = null;
        setLoading(false);
      }
    }
  }, [path]);

  useEffect(() => {
    if (previousPath.current !== path) {
      previousPath.current = path;
      setData(null);
      setError(null);
    }
    void reload();
    const unsubscribeFromResume = subscribeToResumeEvents(() => void reload());
    return () => {
      generation.current++;
      activeRequest.current?.abort();
      activeRequest.current = null;
      unsubscribeFromResume();
    };
  }, [reload]);

  return { data, loading, error, reload };
}
