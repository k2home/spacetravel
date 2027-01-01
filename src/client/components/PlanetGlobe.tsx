import { useEffect, useRef } from "react";
import { usePreferences } from "../preferences/PreferencesProvider.js";
import { paintGlobe } from "./planetPictures.js";
import type { PlanetLook } from "./planetVisuals.js";
import "./PlanetGlobe.css";

const secondsPerTurn = 90;
const frameMs = 50;

/** A lit globe. It is decoration: the name and the kind of the planet always stand next to it. */
export function PlanetGlobe({
  planet: { id, type, trait = null },
  size,
  spinning = false,
}: {
  planet: PlanetLook;
  size: number;
  spinning?: boolean;
}) {
  const { motion } = usePreferences();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const turning = spinning && motion;
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const planet = { id, type, trait };
    const pixels = Math.round(size * Math.min(2, window.devicePixelRatio || 1));
    if (!paintGlobe(canvas, planet, pixels) || !turning) return;
    let frame = 0;
    let painted = 0;
    const started = performance.now();
    const paint = (now: number) => {
      if (now - painted >= frameMs) {
        painted = now;
        paintGlobe(canvas, planet, pixels, (now - started) / 1_000 / secondsPerTurn);
      }
      frame = requestAnimationFrame(paint);
    };
    frame = requestAnimationFrame(paint);
    return () => cancelAnimationFrame(frame);
  }, [id, type, trait, size, turning]);
  return (
    <canvas
      ref={canvasRef}
      className="planet-globe"
      style={{ width: size, height: size }}
      aria-hidden="true"
    />
  );
}
