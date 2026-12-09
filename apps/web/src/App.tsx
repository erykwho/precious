import { useEffect, useRef, useState } from 'react';
import { GameEngine, GameSnapshot } from '@precious/core';
import { IsometricRenderer } from './engine/IsometricRenderer';

function generateRandomSeed(): string {
  return `vida-${Math.random().toString(36).slice(2, 8)}`;
}

export function App() {
  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<GameEngine | null>(null);
  const rendererRef = useRef<IsometricRenderer | null>(null);

  const [snapshot, setSnapshot] = useState<GameSnapshot | null>(null);

  useEffect(() => {
    const host = canvasHostRef.current;
    if (!host) {
      return;
    }

    const engine = new GameEngine({ seed: generateRandomSeed() });
    engineRef.current = engine;
    setSnapshot(engine.getSnapshot());

    const renderer = new IsometricRenderer({
      onTileTap: (tx, ty) => {
        engine.setTargetTile(tx, ty);
      },
    });
    rendererRef.current = renderer;

    let rafId = 0;
    let lastTime = performance.now();
    let uiAccumulator = 0;

    void renderer.mount(host).then(() => {
      const loop = (now: number) => {
        const dt = Math.min((now - lastTime) / 1000, 0.25);
        lastTime = now;

        engine.step(dt);
        const current = engine.getSnapshot();
        renderer.render(current, engine.getVisibleChunks(1), dt);

        uiAccumulator += dt;
        if (uiAccumulator >= 0.15) {
          uiAccumulator = 0;
          setSnapshot(current);
        }

        rafId = requestAnimationFrame(loop);
      };
      rafId = requestAnimationFrame(loop);
    });

    return () => {
      cancelAnimationFrame(rafId);
      renderer.destroy();
      rendererRef.current = null;
      engineRef.current = null;
    };
  }, []);

  return (
    <div className="game-viewport">
      <div ref={canvasHostRef} className="canvas-host" />

      <div className="camera-controls">
        <button
          type="button"
          className="icon-btn"
          aria-label="Aumentar zoom"
          onClick={() => rendererRef.current?.zoomIn()}
        >
          +
        </button>
        <button
          type="button"
          className="icon-btn"
          aria-label="Diminuir zoom"
          onClick={() => rendererRef.current?.zoomOut()}
        >
          −
        </button>
        <button
          type="button"
          className="icon-btn"
          aria-label="Centralizar no personagem"
          onClick={() => rendererRef.current?.recenterOnPlayer()}
        >
          ◎
        </button>
      </div>

      {snapshot && (
        <div className="mini-coords">
          Tile ({snapshot.player.tileX}, {snapshot.player.tileY}) • Seed {snapshot.seed}
        </div>
      )}
    </div>
  );
}
