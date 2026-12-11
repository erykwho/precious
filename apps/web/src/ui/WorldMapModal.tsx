import { useEffect, useRef } from 'react';
import {
  FIXED_CITIES,
  GameSnapshot,
  WORLD_SIZE_TILES,
  getCityAtTile,
  getFixedWorld,
  isResidentialBuildingKind,
} from '@precious/core';
import { BUILDING_ARCHETYPE_THEME } from '../engine/buildingExteriorRenderer';

interface WorldMapModalProps {
  snapshot: GameSnapshot;
  onClose: () => void;
}

const CANVAS_SCALE = 3; // 96 * 3 = 288px crisp map
const CANVAS_PX = WORLD_SIZE_TILES * CANVAS_SCALE;

const TILE_COLORS: Record<string, string> = {
  grass: '#1e3a2f',
  park: '#15803d',
  forest: '#14532d',
  water: '#0284c7',
  bridge: '#94a3b8',
  sidewalk: '#64748b',
  road: '#334155',
  building: '#475569',
  floor_wood: '#92400e',
  floor_tile: '#78716c',
  floor_carpet: '#8a7e72',
  floor_concrete: '#71717a',
  floor_checkered: '#cbd5e1',
  floor_parquet: '#b45309',
};

export function WorldMapModal({ snapshot, onClose }: WorldMapModalProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const staticLayerRef = useRef<HTMLCanvasElement | null>(null);
  const currentCity = getCityAtTile(snapshot.player.tileX, snapshot.player.tileY);

  const playerX = snapshot.player.x;
  const playerY = snapshot.player.y;
  const carX = snapshot.car.x;
  const carY = snapshot.car.y;
  const inCar = snapshot.car.inCar;
  const playerPath = snapshot.player.path;
  const minimapMarkers = snapshot.minimap.markers;
  const pathKey =
    playerPath.length === 0
      ? ''
      : `${playerPath.length}:${playerPath[0]?.tx},${playerPath[0]?.ty}:${playerPath[playerPath.length - 1]?.tx},${playerPath[playerPath.length - 1]?.ty}`;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return;
    }

    // 1. Pre-render static terrain + buildings + city labels once into an offscreen canvas
    if (!staticLayerRef.current) {
      const offscreen = document.createElement('canvas');
      offscreen.width = CANVAS_PX;
      offscreen.height = CANVAS_PX;
      const octx = offscreen.getContext('2d');
      if (octx) {
        const world = getFixedWorld();
        for (let ty = 0; ty < world.height; ty += 1) {
          for (let tx = 0; tx < world.width; tx += 1) {
            const kind = world.tiles[ty * world.width + tx] ?? 'grass';
            octx.fillStyle = TILE_COLORS[kind] ?? '#1e3a2f';
            octx.fillRect(tx * CANVAS_SCALE, ty * CANVAS_SCALE, CANVAS_SCALE, CANVAS_SCALE);
          }
        }

        for (const b of world.buildings) {
          const bx = b.minTx * CANVAS_SCALE;
          const by = b.minTy * CANVAS_SCALE;
          const bw = (b.maxTx - b.minTx + 1) * CANVAS_SCALE;
          const bh = (b.maxTy - b.minTy + 1) * CANVAS_SCALE;

          if (b.kind === 'neighbor_house' && b.style) {
            octx.fillStyle = `#${b.style.roofColor.toString(16).padStart(6, '0')}`;
          } else {
            octx.fillStyle = BUILDING_ARCHETYPE_THEME[b.kind].mapColor;
          }
          octx.fillRect(bx, by, bw, bh);

          if (!isResidentialBuildingKind(b.kind)) {
            octx.strokeStyle = '#0f172a';
            octx.lineWidth = 1;
            octx.strokeRect(bx + 0.5, by + 0.5, bw - 1, bh - 1);
          }
        }

        octx.font = 'bold 11px system-ui, -apple-system, sans-serif';
        octx.textAlign = 'center';
        for (const city of FIXED_CITIES) {
          const cx = city.centerTx * CANVAS_SCALE;
          const cy = city.centerTy * CANVAS_SCALE;
          octx.fillStyle = 'rgba(2, 6, 23, 0.72)';
          const w = octx.measureText(city.name).width + 12;
          octx.beginPath();
          octx.roundRect(cx - w / 2, cy - 11, w, 16, 6);
          octx.fill();
          octx.fillStyle = '#f8fafc';
          octx.fillText(city.name, cx, cy + 1);
        }
      }
      staticLayerRef.current = offscreen;
    }

    ctx.clearRect(0, 0, CANVAS_PX, CANVAS_PX);
    if (staticLayerRef.current) {
      ctx.drawImage(staticLayerRef.current, 0, 0);
    }

    // 2. Active travel route (walking or driving)
    if (playerPath.length > 0) {
      ctx.strokeStyle = inCar ? '#38bdf8' : '#e0f2fe';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(playerX * CANVAS_SCALE + 1.5, playerY * CANVAS_SCALE + 1.5);
      for (const node of playerPath) {
        ctx.lineTo(node.tx * CANVAS_SCALE + 1.5, node.ty * CANVAS_SCALE + 1.5);
      }
      ctx.stroke();
    }

    // 3. Key Markers: Home, Work, Parked Car, and Player
    const drawPin = (tx: number, ty: number, fill: string, label: string) => {
      const px = tx * CANVAS_SCALE + 1.5;
      const py = ty * CANVAS_SCALE + 1.5;
      ctx.beginPath();
      ctx.arc(px, py, 5.5, 0, Math.PI * 2);
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#0f172a';
      ctx.stroke();

      ctx.font = 'bold 9px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 2.5;
      ctx.strokeText(label, px, py - 8);
      ctx.fillText(label, px, py - 8);
    };

    for (const marker of minimapMarkers) {
      if (marker.kind === 'home') {
        drawPin(marker.tx, marker.ty, '#38bdf8', 'Casa');
      } else if (marker.kind === 'work') {
        drawPin(marker.tx, marker.ty, '#fbbf24', 'Trabalho');
      }
    }

    if (!inCar) {
      drawPin(carX, carY, '#60a5fa', 'Carro');
    }

    drawPin(playerX, playerY, '#ffffff', inCar ? 'Você (🚗)' : 'Você');
  }, [playerX, playerY, carX, carY, inCar, pathKey, playerPath, minimapMarkers]);

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Mapa das 3 Cidades"
      onClick={onClose}
    >
      <div
        className="modal-card memorial-card worldmap-card"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="memorial-header">
          <div>
            <h2>🌍 Mapa das Cidades</h2>
            <span className="changelog-current-pill">Você está em: {currentCity.name}</span>
          </div>
          <button
            type="button"
            className="icon-btn small-icon"
            onClick={onClose}
            aria-label="Fechar mapa"
          >
            ✕
          </button>
        </div>

        <div className="worldmap-canvas-wrap">
          <canvas
            ref={canvasRef}
            width={CANVAS_PX}
            height={CANVAS_PX}
            className="worldmap-canvas"
          />
        </div>

        <div className="worldmap-legend">
          <span className="minimap-legend-item">
            <span className="minimap-dot" style={{ background: '#ffffff' }} />
            Você
          </span>
          <span className="minimap-legend-item">
            <span className="minimap-dot minimap-dot-home" />
            Casa
          </span>
          <span className="minimap-legend-item">
            <span className="minimap-dot minimap-dot-work" />
            Trabalho
          </span>
          <span className="minimap-legend-item">
            <span className="minimap-dot" style={{ background: '#34d399' }} />
            Mercados
          </span>
          <span className="minimap-legend-item">
            <span className="minimap-dot" style={{ background: '#f59e0b' }} />
            Café/Padaria
          </span>
          <span className="minimap-legend-item">
            <span className="minimap-dot" style={{ background: '#f43f5e' }} />
            Clínica
          </span>
          <span className="minimap-legend-item">
            <span className="minimap-dot" style={{ background: '#ef4444' }} />
            Posto
          </span>
          <span className="minimap-legend-item">
            <span className="minimap-dot" style={{ background: '#60a5fa' }} />
            Cívico/Comercial
          </span>
          <span className="minimap-legend-item">
            <span className="minimap-dot" style={{ background: '#a78bfa' }} />
            Livraria
          </span>
        </div>
      </div>
    </div>
  );
}
