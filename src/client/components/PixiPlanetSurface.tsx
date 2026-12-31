import "pixi.js/unsafe-eval";
import { Application, Graphics } from "pixi.js";
import { useEffect, useRef } from "react";
import { getTerrainVisualSeed, shadeTerrainColor } from "./planetSurfaceVisuals.js";

type SurfaceTerrain =
  "rock" | "dust" | "crater" | "ice" | "snow" | "water" | "sand" | "vegetation" | "cloud";
type SurfaceView = {
  planetId: string;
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

function drawTerrainDetail(
  details: Graphics,
  terrain: SurfaceTerrain,
  x: number,
  y: number,
  size: number,
  seed: number,
) {
  const offsetX = 3 + ((seed >>> 4) % 8);
  const offsetY = 3 + ((seed >>> 9) % 8);
  const light = seed % 2 === 0 ? 0xeff6ff : 0x263c50;
  const alpha = 0.18 + ((seed >>> 12) % 4) * 0.07;

  switch (terrain) {
    case "rock":
      details
        .moveTo(x + offsetX, y + offsetY)
        .lineTo(x + offsetX + 4, y + offsetY - 2)
        .lineTo(x + offsetX + 7, y + offsetY + 2)
        .stroke({ color: light, alpha, width: 1.2 });
      break;
    case "dust":
      details.circle(x + offsetX, y + offsetY, 1.2).fill({ color: light, alpha });
      details.circle(x + ((offsetX + 7) % size), y + ((offsetY + 5) % size), 0.8).fill({
        color: light,
        alpha: alpha * 0.8,
      });
      break;
    case "crater":
      details
        .circle(x + offsetX, y + offsetY, 2 + (seed % 3))
        .fill({ color: 0x252a32, alpha: 0.35 })
        .stroke({ color: 0xa2a8b2, alpha: 0.4, width: 0.8 });
      break;
    case "ice":
    case "snow":
      details
        .moveTo(x + 2, y + offsetY)
        .lineTo(x + size - 3, y + offsetY - 2)
        .stroke({ color: 0xffffff, alpha: 0.42, width: 1.1 });
      details
        .moveTo(x + offsetX, y + 3)
        .lineTo(x + offsetX + 3, y + size - 3)
        .stroke({ color: 0x6e9eb8, alpha: 0.24, width: 0.8 });
      break;
    case "water":
    case "cloud":
      details
        .moveTo(x + 2, y + offsetY)
        .lineTo(x + 6, y + offsetY - 2)
        .lineTo(x + 10, y + offsetY)
        .lineTo(x + 14, y + offsetY - 2)
        .stroke({
          color: terrain === "water" ? 0x9ad8f2 : 0xe5eff8,
          alpha: 0.4,
          width: 1,
        });
      break;
    case "sand":
      details
        .moveTo(x + 1, y + offsetY + 2)
        .lineTo(x + 7, y + offsetY)
        .lineTo(x + 14, y + offsetY + 2)
        .stroke({ color: 0xefd39a, alpha: 0.45, width: 1 });
      break;
    case "vegetation":
      details.circle(x + offsetX, y + offsetY, 2).fill({ color: 0x2d593c, alpha: 0.8 });
      details.circle(x + offsetX + 3, y + offsetY - 2, 1.5).fill({
        color: 0x91b879,
        alpha: 0.8,
      });
      break;
  }
}

export function PixiPlanetSurface({ surface, onReady }: PixiPlanetSurfaceProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    if (
      !Number.isSafeInteger(surface.width) ||
      !Number.isSafeInteger(surface.height) ||
      surface.width < 1 ||
      surface.height < 1 ||
      surface.width > 128 ||
      surface.height > 128
    ) {
      onReady(false);
      return;
    }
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
        const detailsLayer = new Graphics();
        const tileCount = Math.min(surface.terrain.length, surface.width * surface.height);
        for (let index = 0; index < tileCount; index += 1) {
          const terrain = surface.terrain[index]!;
          const x = (index % surface.width) * tileSize;
          const y = Math.floor(index / surface.width) * tileSize;
          const seed = getTerrainVisualSeed(surface.planetId, index);
          const shade = (seed % 13) - 6;
          terrainLayer
            .rect(x, y, tileSize, tileSize)
            .fill({ color: shadeTerrainColor(terrainColors[terrain], shade) });
          if (seed % 5 !== 0) drawTerrainDetail(detailsLayer, terrain, x, y, tileSize, seed);
        }
        app.stage.addChild(terrainLayer);
        app.stage.addChild(detailsLayer);
        const grid = new Graphics();
        for (let x = 0; x <= surface.width; x += 1) {
          grid.moveTo(x * tileSize, 0).lineTo(x * tileSize, surface.height * tileSize);
        }
        for (let y = 0; y <= surface.height; y += 1) {
          grid.moveTo(0, y * tileSize).lineTo(surface.width * tileSize, y * tileSize);
        }
        grid.stroke({ color: 0x0b1725, alpha: 0.12, width: 0.5 });
        app.stage.addChild(grid);
        const sites = new Graphics();
        for (const zone of surface.landingZones) {
          if (
            !Number.isInteger(zone.x) ||
            !Number.isInteger(zone.y) ||
            zone.x < 0 ||
            zone.y < 0 ||
            zone.x >= surface.width ||
            zone.y >= surface.height
          ) {
            continue;
          }
          const x = (zone.x + 0.5) * tileSize;
          const y = (zone.y + 0.5) * tileSize;
          sites.circle(x, y, 9).fill({ color: 0x78d8ac, alpha: 0.16 });
          sites.circle(x, y, 5).fill({ color: 0x78d8ac });
          sites.circle(x, y, 8).stroke({ color: 0xffffff, width: 1.2 });
          sites
            .moveTo(x - 11, y)
            .lineTo(x - 6, y)
            .moveTo(x + 6, y)
            .lineTo(x + 11, y)
            .moveTo(x, y - 11)
            .lineTo(x, y - 6)
            .moveTo(x, y + 6)
            .lineTo(x, y + 11)
            .stroke({ color: 0xe8f7ff, alpha: 0.8, width: 1 });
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
