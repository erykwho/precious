import { MinimapSnapshot } from '@precious/core';

interface MiniMapProps {
  minimap: MinimapSnapshot;
  onOpenWorldMap?: () => void;
}

const SIZE = 104;
const CENTER = SIZE / 2;
const MAX_PLOT_RADIUS = CENTER - 11;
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

export function MiniMap({ minimap, onOpenWorldMap }: MiniMapProps) {
  // Player facing direction projected to minimap screen orientation
  const fIsoX = minimap.facingX - minimap.facingY;
  const fIsoY = minimap.facingX + minimap.facingY;
  const fLen = Math.hypot(fIsoX, fIsoY) || 1;
  const dirX = CENTER + (fIsoX / fLen) * 9;
  const dirY = CENTER + (fIsoY / fLen) * 9;

  return (
    <button
      type="button"
      className="minimap-card"
      onClick={onOpenWorldMap}
      aria-label="Abrir mapa completo das 3 cidades"
      title="Toque para abrir o mapa das 3 cidades"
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
        <line
          className="minimap-axis"
          x1={CENTER}
          y1={8}
          x2={CENTER}
          y2={SIZE - 8}
        />
        <line
          className="minimap-axis"
          x1={8}
          y1={CENTER}
          x2={SIZE - 8}
          y2={CENTER}
        />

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
            <g key={marker.kind} transform={`translate(${pos.x.toFixed(1)}, ${pos.y.toFixed(1)})`}>
              {pos.clamped && (
                <circle r={7.5} fill="none" stroke={color} strokeWidth={1.2} strokeOpacity={0.6} />
              )}
              {isHome ? (
                /* House roof + square icon */
                <path
                  d="M0 -6 L5.5 -1 L4 -1 L4 4.5 L-4 4.5 L-4 -1 L-5.5 -1 Z"
                  fill={color}
                  stroke={stroke}
                  strokeWidth={1.2}
                  strokeLinejoin="round"
                />
              ) : (
                /* Work diamond/briefcase marker */
                <rect
                  x={-4.5}
                  y={-4.5}
                  width={9}
                  height={9}
                  rx={2}
                  fill={color}
                  stroke={stroke}
                  strokeWidth={1.2}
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
          strokeWidth={2}
          strokeLinecap="round"
        />
        <circle cx={CENTER} cy={CENTER} r={4.2} fill="#f8fafc" stroke="#0f172a" strokeWidth={1.5} />
      </svg>

      <div className="minimap-legend">
        <span className="minimap-legend-item">
          <span className="minimap-dot minimap-dot-home" />
          Casa
        </span>
        <span className="minimap-legend-item">
          <span className="minimap-dot minimap-dot-work" />
          Trab.
        </span>
      </div>
    </button>
  );
}
