import { useEffect } from "react";
import { onCommand } from "../api/http.js";
import { usePreferences } from "../preferences/PreferencesProvider.js";
import { audioEngine } from "./engine.js";
import { effectFor, sceneFor } from "./model.js";

/** Connects pages, commands and settings with the sounds. Used once, by the shell. */
export function useGameAudio(path: string, signedIn: boolean): void {
  const { soundEnabled, musicVolume, effectsVolume, ambienceVolume } = usePreferences();
  useEffect(() => {
    audioEngine.apply({ soundEnabled, musicVolume, effectsVolume, ambienceVolume });
  }, [soundEnabled, musicVolume, effectsVolume, ambienceVolume]);

  const scene = signedIn ? sceneFor(path) : null;
  useEffect(() => audioEngine.enter(scene), [scene]);
  useEffect(() => () => audioEngine.enter(null), []);

  useEffect(() => {
    const unlock = () => audioEngine.unlock();
    const click = (event: MouseEvent) => {
      if (event.target instanceof Element && event.target.closest("a, button, summary")) {
        audioEngine.play("click");
      }
    };
    const visibility = () => audioEngine.setHidden(document.hidden);
    const stop = onCommand((commandPath, accepted) => {
      const effect = effectFor(commandPath);
      if (effect) audioEngine.play(accepted ? effect : "error");
    });
    document.addEventListener("pointerdown", unlock);
    document.addEventListener("keydown", unlock);
    document.addEventListener("click", click);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      stop();
      document.removeEventListener("pointerdown", unlock);
      document.removeEventListener("keydown", unlock);
      document.removeEventListener("click", click);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, []);
}
