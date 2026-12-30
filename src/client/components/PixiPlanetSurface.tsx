import { Application, Graphics } from "pixi.js";
import { useEffect, useRef } from "react";
type SurfaceTerrain =
  "rock" | "dust" | "crater" | "ice" | "snow" | "water" | "sand" | "vegetation" | "cloud";
type SurfaceView = {
  width: number;
  height: number;
  terrain: SurfaceTerrain[];
  landingZones: Array<{ id: string; x: number; y: number; terrain: SurfaceTerrain }>;
};
type PixiPlanetSurfaceProps = {
  surface: SurfaceView;
  onReady(ready: boolean): void;
};
const terrainColors: Record<SurfaceTerrain, number> = {
  rock: 0x777b83,
  dust: 0x9b8064,
  crater: 0x4c505a,
  ice: 0xb9d9e8,
  snow: 0xe7f1f5,
  water: 0x245d83,
  sand: 0xc5a16b,
  vegetation: 0x557c58,
  cloud: 0x8292a8,
};
export function PixiPlanetSurface({ surface, onReady }: PixiPlanetSurfaceProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let disposed = false;
    let canvas: HTMLCanvasElement | null = null;
    const tileSize = 16;
    const app = new Application();
    void app
      .init({
        width: surface.width * tileSize,
        height: surface.height * tileSize,
        background: "#0b1725",
        antialias: false,
        autoDensity: true,
        resolution: Math.min(window.devicePixelRatio || 1, 2),
      })
      .then(() => {
        if (disposed) {
          app.destroy();
          return;
        }
        canvas = app.canvas;
        canvas.style.display = "block";
        canvas.style.width = "100%";
        canvas.style.height = "100%";
        host.appendChild(canvas);
        const terrainLayer = new Graphics();
        surface.terrain.forEach((terrain, index) => {
          const x = (index % surface.width) * tileSize;
          const y = Math.floor(index / surface.width) * tileSize;
          terrainLayer.rect(x, y, tileSize, tileSize).fill({ color: terrainColors[terrain] });
        });
        app.stage.addChild(terrainLayer);
        const grid = new Graphics();
        for (let x = 0; x <= surface.width; x += 1) {
          grid.moveTo(x * tileSize, 0).lineTo(x * tileSize, surface.height * tileSize);
        }
        for (let y = 0; y <= surface.height; y += 1) {
          grid.moveTo(0, y * tileSize).lineTo(surface.width * tileSize, y * tileSize);
        }
        grid.stroke({ color: 0x0b1725, alpha: 0.22, width: 0.5 });
        app.stage.addChild(grid);
        const sites = new Graphics();
        for (const zone of surface.landingZones) {
          const x = (zone.x + 0.5) * tileSize;
          const y = (zone.y + 0.5) * tileSize;
          sites.circle(x, y, 5).fill({ color: 0x78d8ac });
          sites.circle(x, y, 7).stroke({ color: 0xffffff, width: 1.2 });
        }
        app.stage.addChild(sites);
        onReady(true);
      })
      .catch(() => {
        if (!disposed) onReady(false);
      });
    return () => {
      disposed = true;
      onReady(false);
      if (canvas?.parentElement === host) host.removeChild(canvas);
      if (canvas) app.destroy();
    };
  }, [surface, onReady]);
  return <div ref={hostRef} className="pixi-planet-surface" aria-hidden="true" />;
}
