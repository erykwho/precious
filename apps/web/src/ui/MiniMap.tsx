import { memo } from 'react';
import {
  ActiveDelivery,
  MinimapSnapshot,
  getFixedWorld,
  isResidentialBuildingKind,
} from '@precious/core';
import { BUILDING_MAP_COLORS } from './buildingMapColors';
import {
  ISO_DEFAULT_YAW as DEFAULT_YAW,
  projectDeltaToMinimap as projectTileDeltaToMinimap,
} from '../engine3d/worldCoords';
import { IconCompass, IconX } from './icons';

interface MiniMapProps {
  minimap: MinimapSnapshot;
  activeDelivery?: ActiveDelivery | null;
  cameraYaw?: number;
  inCar?: boolean;
  visible: boolean;
  disableWorldMap?: boolean;
  onToggleVisible: () => void;
  onOpenWorldMap?: () => void;
}

const SIZE = 74;
const CENTER = SIZE / 2;
const MAX_PLOT_RADIUS = CENTER - 8;
/** Number of projected tiles visible from center to edge */
export const MINIMAP_WALK_RANGE_TILES = 16;
export const MINIMAP_DRIVE_RANGE_TILES = 22;

interface StaticMinimapLandmark {
  id: string;
  cx: number;
  cy: number;
  mapColor: string;
}

let cachedStaticLandmarks: ReadonlyArray<StaticMinimapLandmark> | null = null;

function getStaticMinimapLandmarks(): ReadonlyArray<StaticMinimapLandmark> {
  if (!cachedStaticLandmarks) {
    cachedStaticLandmarks = getFixedWorld()
      .buildings.filter((b) => !isResidentialBuildingKind(b.kind) && b.kind !== 'work_building')
      .map((b) => ({
        id: b.id,
        cx: (b.minTx + b.maxTx) / 2,
        cy: (b.minTy + b.maxTy) / 2,
        mapColor: BUILDING_MAP_COLORS[b.kind],
      }));
  }
  return cachedStaticLandmarks;
}

function projectToRadar(
  dx: number,
  dy: number,
  cameraYaw: number,
  viewRangeTiles: number,
): {
  x: number;
  y: number;
  clamped: boolean;
} {
  const projected = projectTileDeltaToMinimap(dx, dy, cameraYaw);

  const scale = MAX_PLOT_RADIUS / viewRangeTiles;
  let px = projected.x * scale;
  let py = projected.y * scale;

  const dist = Math.hypot(px, py);
  let clamped = false;
  if (dist > MAX_PLOT_RADIUS) {
    px = (px / dist) * MAX_PLOT_RADIUS;
    py = (py / dist) * MAX_PLOT_RADIUS;
    clamped = true;
  }

  return {
    x: CENTER + px,
    y: CENTER + py,
    clamped,
  };
}

function areMinimapMarkersEqual(
  a: MinimapSnapshot['markers'],
  b: MinimapSnapshot['markers'],
): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    const ma = a[i]!;
    const mb = b[i]!;
    if (ma.kind !== mb.kind || ma.tx !== mb.tx || ma.ty !== mb.ty || ma.label !== mb.label) {
      return false;
    }
  }
  return true;
}

function areMiniMapPropsEqual(prev: MiniMapProps, next: MiniMapProps): boolean {
  if (prev.visible !== next.visible) return false;
  if (!next.visible) return true;
  if (prev.inCar !== next.inCar || prev.disableWorldMap !== next.disableWorldMap) return false;
  if (
    prev.activeDelivery?.id !== next.activeDelivery?.id ||
    prev.activeDelivery?.pickedUp !== next.activeDelivery?.pickedUp
  ) {
    return false;
  }
  if (Math.abs((prev.cameraYaw ?? DEFAULT_YAW) - (next.cameraYaw ?? DEFAULT_YAW)) > 0.008) {
    return false;
  }
  const pm = prev.minimap;
  const nm = next.minimap;
  if (pm === nm) return true;
  if (
    Math.abs(pm.playerX - nm.playerX) > 0.05 ||
    Math.abs(pm.playerY - nm.playerY) > 0.05 ||
    Math.abs(pm.facingX - nm.facingX) > 0.02 ||
    Math.abs(pm.facingY - nm.facingY) > 0.02
  ) {
    return false;
  }
  return areMinimapMarkersEqual(pm.markers, nm.markers);
}

export const MiniMap = memo(function MiniMap({
  minimap,
  activeDelivery = null,
  cameraYaw = DEFAULT_YAW,
  inCar = false,
  visible,
  disableWorldMap = false,
  onToggleVisible,
  onOpenWorldMap,
}: MiniMapProps) {
  if (!visible) {
    return (
      <div className="minimap-anchor">
        <button
          type="button"
          className="minimap-restore-btn"
          onClick={onToggleVisible}
          aria-label="Mostrar mini mapa"
          title="Mostrar mini mapa"
        >
          <IconCompass size={19} />
        </button>
      </div>
    );
  }

  const viewRangeTiles = inCar ? MINIMAP_DRIVE_RANGE_TILES : MINIMAP_WALK_RANGE_TILES;
  const landmarkCullRadius = viewRangeTiles * 1.45;

  // Player facing direction projected to camera-aligned minimap orientation
  const facingProj = projectTileDeltaToMinimap(minimap.facingX, minimap.facingY, cameraYaw);
  const fLen = Math.hypot(facingProj.x, facingProj.y) || 1;
  const dirX = CENTER + (facingProj.x / fLen) * 7;
  const dirY = CENTER + (facingProj.y / fLen) * 7;

  // World North (0, -1) badge projected inside the radar rim with clear separation from the hide button
  const northProj = projectTileDeltaToMinimap(0, -1, cameraYaw);
  const northLen = Math.hypot(northProj.x, northProj.y) || 1;
  const northRadius = MAX_PLOT_RADIUS - 3;
  const northX = CENTER + (northProj.x / northLen) * northRadius;
  const northY = CENTER + (northProj.y / northLen) * northRadius;

  const staticLandmarks = getStaticMinimapLandmarks();

  let deliveryTarget: { x: number; y: number; clamped: boolean } | null = null;
  if (activeDelivery) {
    let tx = activeDelivery.pickedUp ? activeDelivery.toDoorTx : activeDelivery.fromDoorTx;
    let ty = activeDelivery.pickedUp ? activeDelivery.toDoorTy : activeDelivery.fromDoorTy;
    if (tx === undefined || ty === undefined) {
      const bId = activeDelivery.pickedUp
        ? activeDelivery.toBuildingId
        : activeDelivery.fromBuildingId;
      const found = getFixedWorld().buildings.find((b) => b.id === bId);
      if (found) {
        tx = found.doorTile.tx;
        ty = found.doorTile.ty;
      }
    }
    if (tx !== undefined && ty !== undefined) {
      deliveryTarget = projectToRadar(
        tx - minimap.playerX,
        ty - minimap.playerY,
        cameraYaw,
        viewRangeTiles,
      );
    }
  }

  return (
    <div className="minimap-anchor">
      <div className="minimap-wrapper">
        <button
          type="button"
          className="minimap-card"
          disabled={disableWorldMap}
          onClick={onOpenWorldMap}
          aria-label="Abrir mapa completo das 3 cidades"
          title="Toque para abrir o mapa completo"
        >
          <svg
            className="minimap-svg"
            width={SIZE}
            height={SIZE}
            viewBox={`0 0 ${SIZE} ${SIZE}`}
            aria-hidden="true"
          >
            {/* Subtle radar rings & crosshairs */}
            <circle className="minimap-ring" cx={CENTER} cy={CENTER} r={MAX_PLOT_RADIUS} />
            <circle className="minimap-ring" cx={CENTER} cy={CENTER} r={MAX_PLOT_RADIUS * 0.5} />
            <line className="minimap-axis" x1={CENTER} y1={6} x2={CENTER} y2={SIZE - 6} />
            <line className="minimap-axis" x1={6} y1={CENTER} x2={SIZE - 6} y2={CENTER} />

            {/* Nearby commercial & civic landmarks (fast bounding-box filter before projection) */}
            {staticLandmarks.map((b) => {
              const dx = b.cx - minimap.playerX;
              const dy = b.cy - minimap.playerY;
              if (Math.abs(dx) > landmarkCullRadius || Math.abs(dy) > landmarkCullRadius) {
                return null;
              }
              const pos = projectToRadar(dx, dy, cameraYaw, viewRangeTiles);
              if (pos.clamped) {
                return null;
              }
              return (
                <circle
                  key={b.id}
                  cx={pos.x}
                  cy={pos.y}
                  r={2.1}
                  fill={b.mapColor}
                  fillOpacity={0.85}
                  stroke="#0d0f12"
                  strokeWidth={0.6}
                />
              );
            })}

            {/* Landmarks: Home & Work */}
            {minimap.markers.map((marker) => {
              const pos = projectToRadar(
                marker.tx - minimap.playerX,
                marker.ty - minimap.playerY,
                cameraYaw,
                viewRangeTiles,
              );
              const isHome = marker.kind === 'home';
              const color = isHome ? '#6aa9c9' : '#e8b25c';
              const stroke = '#0d0f12';

              return (
                <g
                  key={marker.kind}
                  transform={`translate(${pos.x.toFixed(1)}, ${pos.y.toFixed(1)})`}
                >
                  {pos.clamped && (
                    <circle
                      r={5.8}
                      fill="none"
                      stroke={color}
                      strokeWidth={1}
                      strokeOpacity={0.55}
                    />
                  )}
                  {isHome ? (
                    <path
                      d="M0 -4.8 L4.4 -0.8 L3.2 -0.8 L3.2 3.6 L-3.2 3.6 L-3.2 -0.8 L-4.4 -0.8 Z"
                      fill={color}
                      stroke={stroke}
                      strokeWidth={1}
                      strokeLinejoin="round"
                    />
                  ) : (
                    <rect
                      x={-3.6}
                      y={-3.6}
                      width={7.2}
                      height={7.2}
                      rx={1.5}
                      fill={color}
                      stroke={stroke}
                      strokeWidth={1}
                    />
                  )}
                </g>
              );
            })}

            {/* Active delivery dashed amber route line + pulsing gold pin */}
            {deliveryTarget && (
              <g className="minimap-delivery-group">
                <line
                  x1={CENTER}
                  y1={CENTER}
                  x2={deliveryTarget.x}
                  y2={deliveryTarget.y}
                  stroke="#e8b25c"
                  strokeWidth={1.35}
                  strokeDasharray="3 2.5"
                  strokeOpacity={0.85}
                  strokeLinecap="round"
                />
                <circle
                  className="minimap-delivery-pulse"
                  cx={deliveryTarget.x}
                  cy={deliveryTarget.y}
                  r={4.2}
                  fill="none"
                  stroke="#f5c96b"
                  strokeWidth={1.2}
                />
                <circle
                  cx={deliveryTarget.x}
                  cy={deliveryTarget.y}
                  r={2.9}
                  fill="#f5b942"
                  stroke="#0d0f12"
                  strokeWidth={0.9}
                />
              </g>
            )}

            {/* Rotating North (N) badge synced to cameraYaw */}
            <g transform={`translate(${northX.toFixed(1)}, ${northY.toFixed(1)})`}>
              <circle
                r={4.5}
                fill="rgba(13, 15, 18, 0.92)"
                stroke="rgba(217, 107, 107, 0.85)"
                strokeWidth={0.85}
              />
              <text
                x={0}
                y={2.2}
                textAnchor="middle"
                fill="#f3b2b2"
                fontSize="6.3"
                fontWeight="800"
                fontFamily="var(--font-sans)"
              >
                N
              </text>
            </g>

            {/* Player facing indicator & center dot */}
            <line
              x1={CENTER}
              y1={CENTER}
              x2={dirX}
              y2={dirY}
              stroke="#f4efe6"
              strokeWidth={1.6}
              strokeLinecap="round"
            />
            <circle
              cx={CENTER}
              cy={CENTER}
              r={3.2}
              fill="#f4efe6"
              stroke="#0d0f12"
              strokeWidth={1.2}
            />
          </svg>
        </button>
        <button
          type="button"
          className="minimap-hide-btn"
          onClick={onToggleVisible}
          aria-label="Esconder mini mapa"
          title="Esconder mini mapa"
        >
          <IconX size={13} />
        </button>
      </div>
    </div>
  );
}, areMiniMapPropsEqual);
