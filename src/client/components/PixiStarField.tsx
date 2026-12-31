import "pixi.js/unsafe-eval";
import { Application, Container, Graphics, Sprite, Texture, TilingSprite } from "pixi.js";
import { useEffect, useRef } from "react";
import { createRandom, nebulaPixels, sceneSeed, starColors, starRadius } from "./starMapVisuals.js";

type PixiSystem = {
  id: string;
  /** Position on the 800 × 600 map. */
  x: number;
  y: number;
  star: { type: string; luminosity: number };
};
type PixiStarFieldProps = {
  systems: PixiSystem[];
  sector: { x: number; y: number; z: number };
  region: string;
  /** Visible part of the map at a zoom of 1. */
  view: { width: number; height: number };
  zoom: number;
  pan: { x: number; y: number };
  onReady(ready: boolean): void;
};
type Scene = { drawSky(): void; drawStars(): void; drawView(): void };

/** Half the edge of a star image, measured in radii of the star. */
const starExtent = 7;
/** Far layers follow the map more slowly, which gives it depth. */
const parallax = { nebula: 0.12, far: 0.25, near: 0.45 };

function paint(size: number, draw: (context: CanvasRenderingContext2D) => void): Texture {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("No 2D canvas");
  draw(context);
  return Texture.from(canvas);
}

/** Each type has its own shape of light, not only its own colour. */
function starTexture(type: string): Texture {
  const size = 256;
  const color = starColors[type] ?? "#d4e5f4";
  return paint(size, (context) => {
    const half = size / 2;
    const core = half / starExtent;
    context.translate(half, half);
    context.globalCompositeOperation = "lighter";
    const light = (radius: number, stops: Array<[number, string, number]>) => {
      const gradient = context.createRadialGradient(0, 0, 0, 0, 0, radius);
      for (const [at, tone, alpha] of stops) {
        const value = Math.round(alpha * 255);
        gradient.addColorStop(at, tone + value.toString(16).padStart(2, "0"));
      }
      context.fillStyle = gradient;
      context.fillRect(-radius, -radius, 2 * radius, 2 * radius);
    };
    const rays = (count: number, length: number, width: number, alpha: number, turn = 0) => {
      for (let index = 0; index < count; index += 1) {
        context.save();
        context.rotate(turn + (index / count) * Math.PI);
        context.scale(1, width / length);
        light(length, [
          [0, "#ffffff", alpha],
          [0.35, color, alpha * 0.5],
          [1, color, 0],
        ]);
        context.restore();
      }
    };
    const halo = type === "giant" ? 1 : type === "red-dwarf" ? 0.7 : 0.8;
    light(half * halo, [
      [0, color, 0.5],
      [0.22, color, 0.24],
      [0.5, color, 0.07],
      [1, color, 0],
    ]);
    if (type === "blue") rays(2, half * 0.95, core * 0.4, 0.8);
    if (type === "yellow") rays(4, half * 0.5, core * 0.5, 0.45, Math.PI / 8);
    if (type === "neutron") rays(1, half, core * 0.75, 0.95, Math.PI / 4);
    // The surface: hot in the middle, coloured towards the rim.
    const hot = type === "giant" || type === "red-dwarf" ? "#ffc79a" : "#ffffff";
    const radius = core * (type === "giant" ? 1.6 : type === "neutron" ? 0.8 : 1.2);
    context.globalCompositeOperation = "source-over";
    light(radius, [
      [0, hot, 1],
      [type === "giant" || type === "red-dwarf" ? 0.2 : 0.5, hot, 1],
      [0.78, color, 1],
      [1, color, 0],
    ]);
  });
}

/** Seamless tile with small distant stars. */
function dustTexture(seed: number, count: number, largest: number): Texture {
  const size = 512;
  const tones = ["#ffffff", "#cfe2ff", "#a9cbff", "#ffe9cf", "#ffd0ae"];
  return paint(size, (context) => {
    const random = createRandom(seed);
    for (let index = 0; index < count; index += 1) {
      const radius = 0.35 + random() ** 4 * largest;
      context.globalAlpha = 0.2 + random() * 0.6;
      context.fillStyle = tones[Math.floor(random() * tones.length)]!;
      context.beginPath();
      context.arc(
        2 + random() * (size - 4),
        2 + random() * (size - 4),
        Math.min(radius, 2),
        0,
        2 * Math.PI,
      );
      context.fill();
    }
  });
}

function nebulaTexture(region: string, seed: number): Texture {
  const size = 256;
  return paint(size, (context) =>
    context.putImageData(new ImageData(nebulaPixels(region, seed, size), size, size), 0, 0),
  );
}

/** Frame of the sector with emphasised corners. */
function sectorFrame(): Graphics {
  const frame = new Graphics();
  frame.rect(0, 0, 800, 600).stroke({ color: 0x8fb8de, alpha: 0.16, pixelLine: true });
  for (const [x, y] of [
    [0, 0],
    [800, 0],
    [0, 600],
    [800, 600],
  ] as const) {
    const inwardX = x === 0 ? 1 : -1;
    const inwardY = y === 0 ? 1 : -1;
    frame
      .moveTo(x + inwardX * 26, y)
      .lineTo(x, y)
      .lineTo(x, y + inwardY * 26);
  }
  return frame.stroke({ color: 0x8fb8de, alpha: 0.65, width: 1.5 });
}

/** Sky and stars below the interactive map. Nothing moves, so it only renders after a change. */
export function PixiStarField(props: PixiStarFieldProps) {
  const { systems, sector, region, view, zoom, pan } = props;
  const hostRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<Scene | null>(null);
  const stateRef = useRef(props);
  stateRef.current = props;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let disposed = false;
    let canvas: HTMLCanvasElement | null = null;
    const app = new Application();
    const textures = new Map<string, Texture>();
    const { width, height } = stateRef.current.view;
    const density = (window.devicePixelRatio || 1) * (host.clientWidth / width || 1);
    const render = () => {
      if (!disposed) app.render();
    };
    // The browser may take the graphics memory away while the page is in the background.
    const restore = () => window.setTimeout(render);
    void app
      .init({
        background: "#060b15",
        antialias: true,
        autoStart: false,
        resolution: Math.min(3, Math.max(1, density)),
        width,
        height,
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
        canvas.addEventListener("webglcontextrestored", restore);
        host.appendChild(canvas);

        const sky = new Container();
        const map = new Container();
        const stars = new Container();
        map.addChild(sectorFrame(), stars);
        app.stage.addChild(sky, map);
        let layers: Array<{ sprite: TilingSprite; speed: number }> = [];

        const drawView = () => {
          const current = stateRef.current;
          app.renderer.resize(current.view.width, current.view.height);
          const middle = { x: current.view.width / 2, y: current.view.height / 2 };
          map.position.set(middle.x + current.pan.x, middle.y + current.pan.y);
          map.pivot.set(400, 300);
          map.scale.set(current.zoom);
          for (const { sprite, speed } of layers) {
            sprite.setSize(current.view.width, current.view.height);
            sprite.tilePosition.set(
              middle.x + current.pan.x * speed,
              middle.y + current.pan.y * speed,
            );
          }
          render();
        };
        const drawSky = () => {
          const current = stateRef.current;
          const seed = sceneSeed(current.sector);
          for (const { sprite } of layers) sprite.destroy({ texture: true, textureSource: true });
          layers = [
            { texture: nebulaTexture(current.region, seed), scale: 4, speed: parallax.nebula },
            { texture: dustTexture(seed + 3, 420, 0.9), scale: 1, speed: parallax.far },
            { texture: dustTexture(seed + 4, 90, 1.7), scale: 1.3, speed: parallax.near },
          ].map(({ texture, scale, speed }) => {
            const sprite = new TilingSprite({ texture, tileScale: { x: scale, y: scale } });
            sky.addChild(sprite);
            return { sprite, speed };
          });
          drawView();
        };
        const drawStars = () => {
          for (const child of stars.removeChildren()) child.destroy();
          for (const { x, y, star } of stateRef.current.systems) {
            let texture = textures.get(star.type);
            if (!texture) textures.set(star.type, (texture = starTexture(star.type)));
            const sprite = new Sprite({ texture, anchor: 0.5, blendMode: "add" });
            sprite.position.set(x, y);
            sprite.setSize(2 * starExtent * starRadius(star.luminosity));
            stars.addChild(sprite);
          }
          render();
        };
        drawSky();
        drawStars();
        sceneRef.current = { drawSky, drawStars, drawView };
        stateRef.current.onReady(true);
      })
      .catch(() => {
        if (disposed) return;
        canvas?.remove();
        host.dataset.rendererFallback = "true";
        stateRef.current.onReady(false);
      });

    return () => {
      disposed = true;
      sceneRef.current = null;
      stateRef.current.onReady(false);
      if (!canvas) return;
      canvas.removeEventListener("webglcontextrestored", restore);
      canvas.remove();
      app.destroy(undefined, { children: true, texture: true, textureSource: true });
      for (const texture of textures.values()) texture.destroy(true);
    };
  }, []);

  // A refresh delivers the same sector again, which needs no new sky.
  useEffect(() => sceneRef.current?.drawSky(), [sector.x, sector.y, sector.z, region]);
  useEffect(() => sceneRef.current?.drawStars(), [systems]);
  useEffect(() => sceneRef.current?.drawView(), [view, zoom, pan]);

  return <div ref={hostRef} className="pixi-starfield" aria-hidden="true" />;
}
