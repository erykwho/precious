import { useEffect, useRef } from 'react';
import {
  FIXED_CITIES,
  GameSnapshot,
  WORLD_SIZE_TILES,
  getFixedWorld,
  isResidentialBuildingKind,
} from '@precious/core';
import { BUILDING_MAP_COLORS } from './buildingMapColors';
import { IconGlobe, IconX } from './icons';

interface WorldMapModalProps {
  snapshot: GameSnapshot;
  onClose: () => void;
}

export const WORLD_MAP_CANVAS_PX = 384;

export function computeWorldMapScale(
  worldSizeTiles: number = WORLD_SIZE_TILES,
  targetCanvasPx: number = WORLD_MAP_CANVAS_PX,
): number {
  const safeSize = Number.isFinite(worldSizeTiles) && worldSizeTiles > 0 ? worldSizeTiles : 1;
  return targetCanvasPx / safeSize;
}

export function tileToWorldMapPx(
  tileCoord: number,
  worldSizeTiles: number = WORLD_SIZE_TILES,
  targetCanvasPx: number = WORLD_MAP_CANVAS_PX,
): number {
  const scale = computeWorldMapScale(worldSizeTiles, targetCanvasPx);
  return (tileCoord + 0.5) * scale;
}

const TILE_RGB: Record<string, readonly [number, number, number]> = {
  grass: [34, 73, 51],
  park: [21, 128, 61],
  forest: [20, 83, 45],
  water: [2, 132, 199],
  bridge: [203, 213, 225],
  sidewalk: [100, 116, 139],
  road: [51, 65, 85],
  building: [71, 85, 105],
  floor_wood: [146, 64, 14],
  floor_tile: [120, 113, 108],
  floor_carpet: [138, 126, 114],
  floor_concrete: [113, 113, 122],
  floor_checkered: [203, 213, 225],
  floor_parquet: [180, 83, 9],
};

const DEFAULT_TILE_RGB: readonly [number, number, number] = [34, 73, 51];

export function WorldMapModal({ snapshot, onClose }: WorldMapModalProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const staticLayerRef = useRef<HTMLCanvasElement | null>(null);
  const staticLayerKeyRef = useRef<string>('');

  const containingCity =
    snapshot.currentContainingCityId !== null
      ? (FIXED_CITIES.find((c) => c.id === snapshot.currentContainingCityId) ?? null)
      : null;

  const populationByCity = new Map<string, number>();
  for (const summary of snapshot.cityPopulations ?? []) {
    populationByCity.set(summary.cityId, summary.totalResidents);
  }

  const containingCityPop = containingCity ? populationByCity.get(containingCity.id) : undefined;
  const locationLabel = containingCity
    ? containingCityPop !== undefined
      ? `${containingCity.name} · ${containingCityPop} hab.`
      : containingCity.name
    : 'Estrada / Área Rural';

  const playerX = snapshot.player.x;
  const playerY = snapshot.player.y;
  const carX = snapshot.car.x;
  const carY = snapshot.car.y;
  const inCar = snapshot.car.inCar;
  const playerPath = snapshot.player.path;
  const minimapMarkers = snapshot.minimap.markers;
  const popKey = (snapshot.cityPopulations ?? [])
    .map((c) => `${c.cityId}:${c.totalResidents}`)
    .join(',');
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

    const scale = computeWorldMapScale(WORLD_SIZE_TILES, WORLD_MAP_CANVAS_PX);

    // 1. Pre-render static terrain via single-pass ImageData (< 2ms on mobile) + buildings + city labels
    if (!staticLayerRef.current || staticLayerKeyRef.current !== popKey) {
      const offscreen = document.createElement('canvas');
      offscreen.width = WORLD_MAP_CANVAS_PX;
      offscreen.height = WORLD_MAP_CANVAS_PX;
      const octx = offscreen.getContext('2d');
      if (octx) {
        const world = getFixedWorld();
        const rawCanvas = document.createElement('canvas');
        rawCanvas.width = world.width;
        rawCanvas.height = world.height;
        const rctx = rawCanvas.getContext('2d');
        if (rctx) {
          const img = rctx.createImageData(world.width, world.height);
          const data = img.data;
          const total = world.width * world.height;
          for (let i = 0; i < total; i += 1) {
            const kind = world.tiles[i] ?? 'grass';
            const rgb = TILE_RGB[kind] ?? DEFAULT_TILE_RGB;
            const p = i * 4;
            data[p] = rgb[0];
            data[p + 1] = rgb[1];
            data[p + 2] = rgb[2];
            data[p + 3] = 255;
          }
          rctx.putImageData(img, 0, 0);
          octx.imageSmoothingEnabled = false;
          octx.drawImage(rawCanvas, 0, 0, WORLD_MAP_CANVAS_PX, WORLD_MAP_CANVAS_PX);
          octx.imageSmoothingEnabled = true;
        }

        for (const b of world.buildings) {
          const bx = b.minTx * scale;
          const by = b.minTy * scale;
          const bw = Math.max(2, (b.maxTx - b.minTx + 1) * scale);
          const bh = Math.max(2, (b.maxTy - b.minTy + 1) * scale);

          if (b.kind === 'neighbor_house' && b.style) {
            octx.fillStyle = `#${b.style.roofColor.toString(16).padStart(6, '0')}`;
          } else {
            octx.fillStyle = BUILDING_MAP_COLORS[b.kind];
          }
          octx.fillRect(bx, by, bw, bh);

          if (!isResidentialBuildingKind(b.kind)) {
            octx.strokeStyle = '#0d0f12';
            octx.lineWidth = 0.9;
            octx.strokeRect(bx + 0.5, by + 0.5, bw - 1, bh - 1);
          }
        }

        octx.font = 'bold 10.5px "Plus Jakarta Sans", system-ui, sans-serif';
        octx.textAlign = 'center';
        for (const city of FIXED_CITIES) {
          const cx = city.centerTx * scale;
          const cy = city.centerTy * scale;
          const pop = populationByCity.get(city.id);
          const labelText = pop !== undefined ? `${city.name} · ${pop} hab.` : city.name;
          octx.fillStyle = 'rgba(13, 15, 18, 0.84)';
          const w = octx.measureText(labelText).width + 12;
          const clampedCx = Math.max(w / 2 + 4, Math.min(WORLD_MAP_CANVAS_PX - w / 2 - 4, cx));
          const clampedCy = Math.max(14, Math.min(WORLD_MAP_CANVAS_PX - 10, cy));
          octx.beginPath();
          octx.roundRect(clampedCx - w / 2, clampedCy - 11, w, 16, 6);
          octx.fill();
          octx.fillStyle = '#f4efe6';
          octx.fillText(labelText, clampedCx, clampedCy + 1);
        }
      }
      staticLayerRef.current = offscreen;
      staticLayerKeyRef.current = popKey;
    }

    ctx.clearRect(0, 0, WORLD_MAP_CANVAS_PX, WORLD_MAP_CANVAS_PX);
    if (staticLayerRef.current) {
      ctx.drawImage(staticLayerRef.current, 0, 0);
    }

    // 2. Active travel route (walking or driving)
    if (playerPath.length > 0) {
      ctx.strokeStyle = inCar ? '#e8b25c' : '#f4efe6';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(tileToWorldMapPx(playerX), tileToWorldMapPx(playerY));
      for (const node of playerPath) {
        ctx.lineTo(tileToWorldMapPx(node.tx), tileToWorldMapPx(node.ty));
      }
      ctx.stroke();
    }

    // 3. Key Markers: Home, Work, Parked Car, and Player
    const drawPin = (tx: number, ty: number, fill: string, label: string) => {
      const px = tileToWorldMapPx(tx);
      const py = tileToWorldMapPx(ty);
      ctx.beginPath();
      ctx.arc(px, py, 5.5, 0, Math.PI * 2);
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#0d0f12';
      ctx.stroke();

      ctx.font = 'bold 9px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#f4efe6';
      ctx.strokeStyle = '#0d0f12';
      ctx.lineWidth = 2.5;
      ctx.strokeText(label, px, py - 8);
      ctx.fillText(label, px, py - 8);
    };

    for (const marker of minimapMarkers) {
      if (marker.kind === 'home') {
        drawPin(marker.tx, marker.ty, '#6aa9c9', 'Casa');
      } else if (marker.kind === 'work') {
        drawPin(marker.tx, marker.ty, '#e8b25c', 'Trabalho');
      }
    }

    if (!inCar) {
      drawPin(carX, carY, '#6aa9c9', 'Carro');
    }

    drawPin(playerX, playerY, '#f4efe6', inCar ? 'Você (carro)' : 'Você');
  }, [playerX, playerY, carX, carY, inCar, pathKey, playerPath, minimapMarkers, popKey]);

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
        <div className="memorial-header worldmap-header">
          <div className="worldmap-header-meta">
            <h2 className="ui-heading-inline">
              <IconGlobe size={18} />
              <span>Mapa das Cidades</span>
            </h2>
            <span className="changelog-current-pill">Você está em: {locationLabel}</span>
          </div>
          <button
            type="button"
            className="icon-btn small-icon"
            onClick={onClose}
            aria-label="Fechar mapa"
          >
            <IconX size={18} />
          </button>
        </div>

        <div className="worldmap-canvas-wrap">
          <canvas
            ref={canvasRef}
            width={WORLD_MAP_CANVAS_PX}
            height={WORLD_MAP_CANVAS_PX}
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
            <span className="minimap-dot" style={{ background: '#0284c7' }} />
            Rios
          </span>
          <span className="minimap-legend-item">
            <span className="minimap-dot" style={{ background: '#14532d' }} />
            Florestas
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
