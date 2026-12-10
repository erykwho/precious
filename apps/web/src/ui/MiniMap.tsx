import { MinimapSnapshot, getFixedWorld, isResidentialBuildingKind } from '@precious/core';
import { BUILDING_ARCHETYPE_THEME } from '../engine/buildingExteriorRenderer';

interface MiniMapProps {
  minimap: MinimapSnapshot;
  visible: boolean;
  onToggleVisible: () => void;
  onOpenWorldMap?: () => void;
}

const SIZE = 74;
const CENTER = SIZE / 2;
const MAX_PLOT_RADIUS = CENTER - 8;
/** Number of isometric-projected tiles visible from center to edge */
const VIEW_RANGE_TILES = 16;

function projectDeltaToMinimap(dx: number, dy: number): {
  x: number;
  y: number;
  clamped: boolean;
} {
  // Align minimap axes with isometric screen axes:
  // screenX ~ (dx - dy), screenY ~ (dx + dy)
  const isoX = (dx - dy) * 0.7071;
  const isoY = (dx + dy) * 0.7071;

  const scale = MAX_PLOT_RADIUS / VIEW_RANGE_TILES;
  let px = isoX * scale;
  let py = isoY * scale;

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

export function MiniMap({ minimap, visible, onToggleVisible, onOpenWorldMap }: MiniMapProps) {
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
          ⌖
        </button>
      </div>
    );
  }

  // Player facing direction projected to minimap screen orientation
  const fIsoX = minimap.facingX - minimap.facingY;
  const fIsoY = minimap.facingX + minimap.facingY;
  const fLen = Math.hypot(fIsoX, fIsoY) || 1;
  const dirX = CENTER + (fIsoX / fLen) * 7;
  const dirY = CENTER + (fIsoY / fLen) * 7;

  return (
    <div className="minimap-anchor">
      <div className="minimap-wrapper">
        <button
          type="button"
          className="minimap-card"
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

            {/* Nearby commercial & civic landmarks */}
            {getFixedWorld().buildings.map((b) => {
              if (isResidentialBuildingKind(b.kind) || b.kind === 'work_building') {
                return null;
              }
              const cx = (b.minTx + b.maxTx) / 2;
              const cy = (b.minTy + b.maxTy) / 2;
              const pos = projectDeltaToMinimap(cx - minimap.playerX, cy - minimap.playerY);
              if (pos.clamped) {
                return null;
              }
              return (
                <circle
                  key={b.id}
                  cx={pos.x}
                  cy={pos.y}
                  r={2.1}
                  fill={BUILDING_ARCHETYPE_THEME[b.kind].mapColor}
                  fillOpacity={0.85}
                  stroke="#0f172a"
                  strokeWidth={0.6}
                />
              );
            })}

            {/* Landmarks: Home & Work */}
            {minimap.markers.map((marker) => {
              const pos = projectDeltaToMinimap(
                marker.tx - minimap.playerX,
                marker.ty - minimap.playerY,
              );
              const isHome = marker.kind === 'home';
              const color = isHome ? '#38bdf8' : '#fbbf24';
              const stroke = '#0f172a';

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

            {/* Player facing indicator & center dot */}
            <line
              x1={CENTER}
              y1={CENTER}
              x2={dirX}
              y2={dirY}
              stroke="#f8fafc"
              strokeWidth={1.6}
              strokeLinecap="round"
            />
            <circle
              cx={CENTER}
              cy={CENTER}
              r={3.2}
              fill="#f8fafc"
              stroke="#0f172a"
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
          ✕
        </button>
      </div>
    </div>
  );
}
