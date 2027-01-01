import { useEffect, useRef } from "react";
import { surfacePixels, type PlanetLook, type SurfacePicture } from "./planetVisuals.js";
import "./PlanetGlobe.css";

const fieldPixels = 12;

/** The ground seen from above, with a sign at every landing zone. */
export function PlanetSurfaceMap({
  planet: { id, type, trait = null },
  surface,
}: {
  planet: PlanetLook;
  surface: SurfacePicture & { landingZones: ReadonlyArray<{ id: string; x: number; y: number }> };
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const { width, height, landingZones } = surface;
  const drawable = [width, height].every(
    (value) => Number.isSafeInteger(value) && value > 0 && value <= 128,
  );
  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context || !drawable) return;
    canvas.width = width * fieldPixels;
    canvas.height = height * fieldPixels;
    const pixels = surfacePixels({ id, type, trait }, surface, fieldPixels);
    context.putImageData(new ImageData(pixels, canvas.width, canvas.height), 0, 0);
  }, [id, type, trait, surface, width, height, drawable]);
  return (
    <>
      <canvas ref={canvasRef} className="planet-surface-map" aria-hidden="true" />
      <svg
        className="surface-zones"
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        {landingZones.map((zone) => (
          <path
            key={zone.id}
            d={`M${zone.x - 0.5} ${zone.y + 0.5}h.6M${zone.x + 0.9} ${zone.y + 0.5}h.6M${zone.x + 0.5} ${zone.y - 0.5}v.6M${zone.x + 0.5} ${zone.y + 0.9}v.6`}
          />
        ))}
      </svg>
    </>
  );
}
