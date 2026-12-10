import {
  Application,
  Container,
  Graphics,
  Text,
  TextStyle,
} from 'pixi.js';
import {
  CHUNK_SIZE,
  Chunk,
  GameSnapshot,
  Poi,
  PoiKind,
  TileKind,
  chunkKey,
} from '@precious/core';
import { HALF_TILE_H, HALF_TILE_W, tileToWorld, worldToTile } from './isoMath';

const MIN_ZOOM = 0.55;
const MAX_ZOOM = 2.0;
const TAP_THRESHOLD_PX = 12;

const TILE_COLORS: Record<TileKind, { fill: number; stroke: number }> = {
  grass: { fill: 0x3b6e4c, stroke: 0x325e40 },
  park: { fill: 0x2f7d57, stroke: 0x266948 },
  sidewalk: { fill: 0x94a3b8, stroke: 0x7c8ca1 },
  road: { fill: 0x334155, stroke: 0x273244 },
  building: { fill: 0x475569, stroke: 0x334155 },
  floor_wood: { fill: 0x9c6b43, stroke: 0x7c5332 },
  floor_tile: { fill: 0xd8dee9, stroke: 0xbac4d4 },
};

const POI_STYLE: Record<
  PoiKind,
  { top: number; left: number; right: number; badge: string; height: number }
> = {
  home: {
    top: 0x38bdf8,
    left: 0x0284c7,
    right: 0x0369a1,
    badge: 'CASA',
    height: 30,
  },
  work: {
    top: 0xfbbf24,
    left: 0xd97706,
    right: 0xb45309,
    badge: 'TRABALHO',
    height: 38,
  },
  market: {
    top: 0x34d399,
    left: 0x059669,
    right: 0x047857,
    badge: 'MERCADO',
    height: 26,
  },
};

const LABEL_TEXT_STYLE = new TextStyle({
  fontFamily: 'system-ui, -apple-system, sans-serif',
  fontSize: 10,
  fontWeight: '700',
  fill: 0xf8fafc,
  stroke: { color: 0x0f172a, width: 3 },
});

function drawIsoDiamond(g: Graphics, cx: number, cy: number, fill: number, stroke: number): void {
  g.poly([
    cx,
    cy - HALF_TILE_H,
    cx + HALF_TILE_W,
    cy,
    cx,
    cy + HALF_TILE_H,
    cx - HALF_TILE_W,
    cy,
  ])
    .fill(fill)
    .stroke({ color: stroke, width: 1 });
}

function drawIsoBox(
  g: Graphics,
  cx: number,
  cy: number,
  height: number,
  topColor: number,
  leftColor: number,
  rightColor: number,
): void {
  const insetW = HALF_TILE_W * 0.84;
  const insetH = HALF_TILE_H * 0.84;

  // Top face
  g.poly([
    cx,
    cy - insetH - height,
    cx + insetW,
    cy - height,
    cx,
    cy + insetH - height,
    cx - insetW,
    cy - height,
  ]).fill(topColor);

  // Left face
  g.poly([
    cx - insetW,
    cy - height,
    cx,
    cy + insetH - height,
    cx,
    cy + insetH,
    cx - insetW,
    cy,
  ]).fill(leftColor);

  // Right face
  g.poly([
    cx + insetW,
    cy - height,
    cx,
    cy + insetH - height,
    cx,
    cy + insetH,
    cx + insetW,
    cy,
  ]).fill(rightColor);
}

export interface IsometricRendererCallbacks {
  onTileTap: (tx: number, ty: number) => void;
}

export class IsometricRenderer {
  private readonly app = new Application();
  private readonly worldContainer = new Container();
  private readonly chunkLayer = new Container();
  private readonly pathLayer = new Graphics();
  private readonly playerLayer = new Container();
  private readonly playerGraphic = new Graphics();
  private readonly nightOverlay = new Graphics();

  private readonly chunkContainers = new Map<string, Container>();
  private readonly callbacks: IsometricRendererCallbacks;

  private containerEl: HTMLElement | null = null;
  private initialized = false;
  private destroyed = false;

  private camX = 0;
  private camY = 0;
  private zoom = 1.0;
  private followPlayer = true;
  private animTime = 0;
  private lastSeed = '';

  // Pointer & touch gesture tracking
  private activePointers = new Map<number, { x: number; y: number }>();
  private dragStart: { x: number; y: number } | null = null;
  private dragMoved = false;
  private lastPanPoint: { x: number; y: number } | null = null;
  private lastPinchDist: number | null = null;

  constructor(callbacks: IsometricRendererCallbacks) {
    this.callbacks = callbacks;
  }

  public async mount(container: HTMLElement): Promise<void> {
    this.containerEl = container;
    await this.app.init({
      resizeTo: container,
      backgroundColor: 0x0f172a,
      antialias: true,
      resolution: Math.min(window.devicePixelRatio || 1, 2),
      autoDensity: true,
    });

    if (this.destroyed) {
      this.app.destroy(true);
      return;
    }

    container.appendChild(this.app.canvas);
    this.app.canvas.style.display = 'block';
    this.app.canvas.style.width = '100%';
    this.app.canvas.style.height = '100%';
    this.app.canvas.style.touchAction = 'none';

    this.chunkLayer.sortableChildren = true;
    this.worldContainer.addChild(this.chunkLayer);
    this.worldContainer.addChild(this.pathLayer);
    this.playerLayer.addChild(this.playerGraphic);
    this.worldContainer.addChild(this.playerLayer);

    this.app.stage.addChild(this.worldContainer);
    this.app.stage.addChild(this.nightOverlay);

    this.bindInputEvents(this.app.canvas);
    this.initialized = true;
  }

  public destroy(): void {
    this.destroyed = true;
    if (this.initialized) {
      this.unbindInputEvents(this.app.canvas);
      this.app.destroy(true, { children: true });
      this.initialized = false;
    }
    this.chunkContainers.clear();
    this.containerEl = null;
  }

  public zoomIn(): void {
    this.zoom = Math.min(MAX_ZOOM, this.zoom * 1.2);
  }

  public zoomOut(): void {
    this.zoom = Math.max(MIN_ZOOM, this.zoom / 1.2);
  }

  public recenterOnPlayer(): void {
    this.followPlayer = true;
  }

  public render(snapshot: GameSnapshot, visibleChunks: Chunk[], dtSeconds: number): void {
    if (!this.initialized || this.destroyed) {
      return;
    }

    this.animTime += dtSeconds;

    if (this.lastSeed !== snapshot.seed) {
      this.clearAllChunks();
      this.lastSeed = snapshot.seed;
      this.followPlayer = true;
    }

    this.syncChunks(visibleChunks);
    this.renderPath(snapshot);
    this.renderPlayer(snapshot);
    this.updateCamera(snapshot);
    this.renderDayNightOverlay(snapshot);
  }

  private clearAllChunks(): void {
    for (const c of this.chunkContainers.values()) {
      c.destroy({ children: true });
    }
    this.chunkContainers.clear();
    this.chunkLayer.removeChildren();
  }

  private syncChunks(visibleChunks: Chunk[]): void {
    const activeKeys = new Set<string>();

    for (const chunk of visibleChunks) {
      const key = chunkKey(chunk.cx, chunk.cy);
      activeKeys.add(key);
      if (!this.chunkContainers.has(key)) {
        const container = this.buildChunkContainer(chunk);
        this.chunkContainers.set(key, container);
        this.chunkLayer.addChild(container);
      }
    }

    for (const [key, container] of this.chunkContainers.entries()) {
      if (!activeKeys.has(key)) {
        this.chunkLayer.removeChild(container);
        container.destroy({ children: true });
        this.chunkContainers.delete(key);
      }
    }
  }

  private buildChunkContainer(chunk: Chunk): Container {
    const container = new Container();
    container.zIndex = chunk.cx + chunk.cy;

    const groundGraphics = new Graphics();
    const structureGraphics = new Graphics();
    const poiMap = new Map<string, Poi>();
    for (const poi of chunk.pois) {
      poiMap.set(`${poi.tx},${poi.ty}`, poi);
    }

    const originTx = chunk.cx * CHUNK_SIZE;
    const originTy = chunk.cy * CHUNK_SIZE;

    for (let ly = 0; ly < CHUNK_SIZE; ly += 1) {
      for (let lx = 0; lx < CHUNK_SIZE; lx += 1) {
        const tx = originTx + lx;
        const ty = originTy + ly;
        const kind = chunk.tiles[ly * CHUNK_SIZE + lx] ?? 'grass';
        const pos = tileToWorld(tx, ty);
        const palette = TILE_COLORS[kind];

        drawIsoDiamond(groundGraphics, pos.x, pos.y, palette.fill, palette.stroke);

        if (kind === 'building') {
          const poi = poiMap.get(`${tx},${ty}`);
          if (poi) {
            const style = POI_STYLE[poi.kind];
            drawIsoBox(
              structureGraphics,
              pos.x,
              pos.y,
              style.height,
              style.top,
              style.left,
              style.right,
            );
            const label = new Text({
              text: style.badge,
              style: LABEL_TEXT_STYLE,
            });
            label.anchor.set(0.5, 1);
            label.position.set(pos.x, pos.y - style.height - HALF_TILE_H - 2);
            container.addChild(label);
          } else {
            drawIsoBox(structureGraphics, pos.x, pos.y, 20, 0x64748b, 0x475569, 0x334155);
          }
        }
      }
    }

    container.addChildAt(structureGraphics, 0);
    container.addChildAt(groundGraphics, 0);
    return container;
  }

  private renderPath(snapshot: GameSnapshot): void {
    this.pathLayer.clear();
    const path = snapshot.player.path;
    if (path.length === 0) {
      return;
    }

    for (let i = 0; i < path.length; i += 1) {
      const node = path[i]!;
      const pos = tileToWorld(node.tx, node.ty);
      const isLast = i === path.length - 1;
      if (isLast) {
        this.pathLayer
          .poly([
            pos.x,
            pos.y - HALF_TILE_H * 0.65,
            pos.x + HALF_TILE_W * 0.65,
            pos.y,
            pos.x,
            pos.y + HALF_TILE_H * 0.65,
            pos.x - HALF_TILE_W * 0.65,
            pos.y,
          ])
          .stroke({ color: 0x38bdf8, width: 2, alpha: 0.9 });
      } else {
        this.pathLayer.circle(pos.x, pos.y, 3.5).fill({ color: 0x38bdf8, alpha: 0.65 });
      }
    }
  }

  private renderPlayer(snapshot: GameSnapshot): void {
    const pos = tileToWorld(snapshot.player.x, snapshot.player.y);
    const isMoving = snapshot.player.path.length > 0 && snapshot.speed > 0;
    const bob = isMoving ? Math.abs(Math.sin(this.animTime * 11)) * 4 : 0;

    this.playerGraphic.clear();

    // Ground shadow
    this.playerGraphic.ellipse(pos.x, pos.y + 2, 11, 5.5).fill({ color: 0x020617, alpha: 0.45 });

    // Body
    const bodyColor = snapshot.status === 'dead' ? 0x94a3b8 : 0xf43f5e;
    this.playerGraphic
      .roundRect(pos.x - 7, pos.y - 22 - bob, 14, 20, 6)
      .fill(bodyColor)
      .stroke({ color: 0xffffff, width: 1.5 });

    // Head
    this.playerGraphic
      .circle(pos.x, pos.y - 28 - bob, 6.5)
      .fill(0xfde68a)
      .stroke({ color: 0x0f172a, width: 1.2 });

    // Action progress ring above player
    const action = snapshot.player.activeAction;
    if (action && action.totalMinutes > 0) {
      const progress = 1 - action.remainingMinutes / action.totalMinutes;
      const barW = 32;
      const barH = 5;
      const bx = pos.x - barW / 2;
      const by = pos.y - 44;
      this.playerGraphic.roundRect(bx, by, barW, barH, 2.5).fill({ color: 0x0f172a, alpha: 0.85 });
      this.playerGraphic
        .roundRect(bx + 1, by + 1, Math.max(2, (barW - 2) * progress), barH - 2, 2)
        .fill(0x38bdf8);
    }

    // Active random event NPC (e.g., hostile stranger)
    const eventNpc = snapshot.activeEvent?.npc;
    if (eventNpc) {
      const npcPos = tileToWorld(eventNpc.tx, eventNpc.ty);
      const pulse = Math.sin(this.animTime * 8) * 2.5;

      this.playerGraphic
        .ellipse(npcPos.x, npcPos.y + 2, 12, 6)
        .fill({ color: 0x020617, alpha: 0.55 });

      // Dark crimson hostile silhouette
      this.playerGraphic
        .roundRect(npcPos.x - 8, npcPos.y - 24, 16, 22, 6)
        .fill(eventNpc.hostile ? 0x991b1b : 0x64748b)
        .stroke({ color: 0xfef08a, width: 1.8 });

      this.playerGraphic
        .circle(npcPos.x, npcPos.y - 30, 6.5)
        .fill(0x1e293b)
        .stroke({ color: 0xef4444, width: 1.5 });

      // Alert indicator badge above hostile NPC
      this.playerGraphic
        .circle(npcPos.x, npcPos.y - 46 + pulse, 8)
        .fill(0xef4444)
        .stroke({ color: 0xffffff, width: 1.5 });
      this.playerGraphic
        .rect(npcPos.x - 1.2, npcPos.y - 50 + pulse, 2.4, 5)
        .fill(0xffffff);
      this.playerGraphic
        .circle(npcPos.x, npcPos.y - 42.5 + pulse, 1.3)
        .fill(0xffffff);
    }
  }

  private updateCamera(snapshot: GameSnapshot): void {
    const viewW = this.app.screen.width;
    const viewH = this.app.screen.height;

    if (this.followPlayer) {
      const target = tileToWorld(snapshot.player.x, snapshot.player.y);
      this.camX += (target.x - this.camX) * 0.14;
      this.camY += (target.y - this.camY) * 0.14;
    }

    this.worldContainer.scale.set(this.zoom);
    this.worldContainer.position.set(
      viewW / 2 - this.camX * this.zoom,
      viewH / 2 - this.camY * this.zoom,
    );
  }

  private renderDayNightOverlay(snapshot: GameSnapshot): void {
    const hour = snapshot.clock.hour + snapshot.clock.minute / 60;
    let alpha = 0;
    if (hour < 6 || hour >= 21) {
      alpha = 0.24;
    } else if (hour >= 18 && hour < 21) {
      alpha = ((hour - 18) / 3) * 0.24;
    } else if (hour >= 6 && hour < 8) {
      alpha = ((8 - hour) / 2) * 0.24;
    }

    this.nightOverlay.clear();
    if (alpha > 0.005) {
      this.nightOverlay
        .rect(0, 0, this.app.screen.width, this.app.screen.height)
        .fill({ color: 0x0b1120, alpha });
    }
  }

  // --- Pointer / Touch Input ---

  private readonly handlePointerDown = (e: PointerEvent) => {
    this.app.canvas.setPointerCapture(e.pointerId);
    this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (this.activePointers.size === 1) {
      this.dragStart = { x: e.clientX, y: e.clientY };
      this.lastPanPoint = { x: e.clientX, y: e.clientY };
      this.dragMoved = false;
      this.lastPinchDist = null;
    } else if (this.activePointers.size === 2) {
      this.dragMoved = true;
      this.lastPinchDist = this.computePinchDistance();
    }
  };

  private readonly handlePointerMove = (e: PointerEvent) => {
    if (!this.activePointers.has(e.pointerId)) {
      return;
    }
    this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (this.activePointers.size === 2) {
      const dist = this.computePinchDistance();
      if (this.lastPinchDist && this.lastPinchDist > 0 && dist > 0) {
        const factor = dist / this.lastPinchDist;
        this.zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, this.zoom * factor));
      }
      this.lastPinchDist = dist;
      return;
    }

    if (this.activePointers.size === 1 && this.dragStart && this.lastPanPoint) {
      const totalDist = Math.hypot(e.clientX - this.dragStart.x, e.clientY - this.dragStart.y);
      if (totalDist > TAP_THRESHOLD_PX) {
        this.dragMoved = true;
        this.followPlayer = false;
      }

      if (this.dragMoved) {
        const dx = e.clientX - this.lastPanPoint.x;
        const dy = e.clientY - this.lastPanPoint.y;
        this.camX -= dx / this.zoom;
        this.camY -= dy / this.zoom;
      }
      this.lastPanPoint = { x: e.clientX, y: e.clientY };
    }
  };

  private readonly handlePointerUp = (e: PointerEvent) => {
    const wasSingleTap = this.activePointers.size === 1 && !this.dragMoved;
    this.activePointers.delete(e.pointerId);

    if (wasSingleTap && this.containerEl) {
      const rect = this.app.canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const wx = (sx - this.worldContainer.position.x) / this.zoom;
      const wy = (sy - this.worldContainer.position.y) / this.zoom;
      const tile = worldToTile(wx, wy);
      this.callbacks.onTileTap(tile.tx, tile.ty);
    }

    if (this.activePointers.size === 0) {
      this.dragStart = null;
      this.lastPanPoint = null;
      this.lastPinchDist = null;
      this.dragMoved = false;
    } else if (this.activePointers.size === 1) {
      const remaining = Array.from(this.activePointers.values())[0]!;
      this.lastPanPoint = { ...remaining };
      this.lastPinchDist = null;
    }
  };

  private readonly handleWheel = (e: WheelEvent) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
    this.zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, this.zoom * factor));
  };

  private computePinchDistance(): number {
    const pts = Array.from(this.activePointers.values());
    if (pts.length < 2) {
      return 0;
    }
    return Math.hypot(pts[0]!.x - pts[1]!.x, pts[0]!.y - pts[1]!.y);
  }

  private bindInputEvents(canvas: HTMLCanvasElement): void {
    canvas.addEventListener('pointerdown', this.handlePointerDown);
    canvas.addEventListener('pointermove', this.handlePointerMove);
    canvas.addEventListener('pointerup', this.handlePointerUp);
    canvas.addEventListener('pointercancel', this.handlePointerUp);
    canvas.addEventListener('wheel', this.handleWheel, { passive: false });
  }

  private unbindInputEvents(canvas: HTMLCanvasElement): void {
    canvas.removeEventListener('pointerdown', this.handlePointerDown);
    canvas.removeEventListener('pointermove', this.handlePointerMove);
    canvas.removeEventListener('pointerup', this.handlePointerUp);
    canvas.removeEventListener('pointercancel', this.handlePointerUp);
    canvas.removeEventListener('wheel', this.handleWheel);
  }
}
