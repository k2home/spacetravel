import { Application, Container, Graphics } from "pixi.js";
import { useEffect, useRef } from "react";

type PixiSystem = {
  id: string;
  localX: number;
  localY: number;
  star: { type: string; luminosity: number };
};
type PixiStarFieldProps = {
  systems: PixiSystem[];
  selectedId: string | null;
  discoveredIds: string[];
  zoom: number;
  pan: { x: number; y: number };
  onReady(ready: boolean): void;
};
type RenderState = Omit<PixiStarFieldProps, "discoveredIds"> & {
  discoveredIds: ReadonlySet<string>;
};
const starColors: Record<string, number> = {
  "red-dwarf": 0xe77b63,
  yellow: 0xf3d37a,
  blue: 0x83c9ff,
  giant: 0xffad72,
  neutron: 0xb8a4ff,
};

export function PixiStarField({
  systems,
  selectedId,
  discoveredIds,
  zoom,
  pan,
  onReady,
}: PixiStarFieldProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<Container | null>(null);
  const drawRef = useRef<() => void>(() => undefined);
  const stateRef = useRef<RenderState>({
    systems,
    selectedId,
    discoveredIds: new Set(discoveredIds),
    zoom,
    pan,
    onReady,
  });
  stateRef.current = {
    systems,
    selectedId,
    discoveredIds: new Set(discoveredIds),
    zoom,
    pan,
    onReady,
  };

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let disposed = false;
    let canvas: HTMLCanvasElement | null = null;
    const app = new Application();
    void app
      .init({
        background: "#091421",
        antialias: true,
        autoDensity: true,
        resolution: Math.min(window.devicePixelRatio || 1, 2),
        width: 800,
        height: 600,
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

        const background = new Graphics();
        background.rect(0, 0, 800, 600).fill({ color: 0x091421 });
        background
          .ellipse(400, 300, 340, 210)
          .fill({ color: 0x28547a, alpha: 0.18 });
        background
          .moveTo(0, 300)
          .lineTo(800, 300)
          .moveTo(400, 0)
          .lineTo(400, 600)
          .stroke({ color: 0x7094b4, alpha: 0.18, width: 1 });
        background
          .ellipse(400, 300, 200, 140)
          .stroke({ color: 0x7094b4, alpha: 0.18, width: 1 });
        background
          .ellipse(400, 300, 300, 210)
          .stroke({ color: 0x7094b4, alpha: 0.18, width: 1 });
        app.stage.addChild(background);

        const scene = new Container();
        app.stage.addChild(scene);
        sceneRef.current = scene;

        drawRef.current = () => {
          scene.removeChildren().forEach((child) => child.destroy());
          const current = stateRef.current;
          scene.position.set(400 + current.pan.x, 300 + current.pan.y);
          scene.pivot.set(400, 300);
          scene.scale.set(current.zoom);

          for (const system of current.systems) {
            const x = 400 + system.localX / 300;
            const y = 300 - system.localY / 400;
            const radius = Math.max(
              2.5,
              Math.min(8, 2 + Math.sqrt(system.star.luminosity) * 1.6),
            );
            const color = starColors[system.star.type] ?? 0xd4e5f4;
            if (current.discoveredIds.has(system.id)) {
              const discoveryRing = new Graphics();
              discoveryRing
                .circle(x, y, radius + 7)
                .stroke({ color: 0x78d8ac, width: 1.5, alpha: 0.85 });
              scene.addChild(discoveryRing);
            }
            const glow = new Graphics();
            glow.circle(x, y, radius + 3).fill({ color, alpha: 0.12 });
            scene.addChild(glow);

            const star = new Graphics();
            star.circle(x, y, radius).fill({ color });
            if (current.selectedId === system.id) {
              star.circle(x, y, radius + 3).stroke({ color: 0xffffff, width: 2 });
            } else {
              star.circle(x, y, radius + 1).stroke({ color: 0x263c50, width: 1 });
            }
            scene.addChild(star);
          }
        };
        drawRef.current();
        stateRef.current.onReady(true);
      })
      .catch(() => {
        if (!disposed) {
          host.dataset.rendererFallback = "true";
          stateRef.current.onReady(false);
        }
      });

    return () => {
      disposed = true;
      drawRef.current = () => undefined;
      sceneRef.current = null;
      stateRef.current.onReady(false);
      if (canvas?.parentElement === host) host.removeChild(canvas);
      if (canvas) app.destroy();
    };
  }, []);

  useEffect(() => {
    if (sceneRef.current) drawRef.current();
  }, [systems, selectedId, discoveredIds, zoom, pan, onReady]);

  return <div ref={hostRef} className="pixi-starfield" aria-hidden="true" />;
}
