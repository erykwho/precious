# ARCHITECTURE.md — Arquitetura e Guia de Expansão

## 1. Visão de Alto Nível

O projeto é organizado como um monorepo leve (`pnpm workspaces`) para manter a simulação totalmente isolada da camada de apresentação e infraestrutura:

```text
packages/core   <── Lógica pura do jogo (seed, chunks, A*, relógio, necessidades, permadeath)
apps/web        <── Cliente Web Mobile-First (Three.js / WebGL + React HUD + Vite + StorageAdapter local)
```

## 2. Fluxo de Dados

1. **Input (Touch / Mouse / Teclado)** em `apps/web` converte coordenadas de tela → mundo 3D (`TILE_WORLD_SIZE = 2.0m`) → tile `(tx, ty)`.
2. O cliente despacha intenções para `@precious/core` (ex: `setTargetTile`, `setSpeed`, `triggerPoiAction`, `startNewLife`).
3. A cada frame (`requestAnimationFrame`), o loop do cliente chama `engine.step(dt)` com `dt` clamped.
4. O renderizador **Three.js** (`apps/web/src/engine3d/`) lê o estado atual (chunks ativos ao redor da câmera, posição interpolada do jogador, veículos, NPCs, POIs) e atualiza a cena 3D.
5. O **HUD React** recebe snapshots leves do estado (via assinatura controlada, evitando re-renders desnecessários a 60fps).

## 3. Caminhos de Expansão Futura

### Backend Online (Vercel + Neon)
- Criar `packages/db` com Drizzle ORM conectado ao Neon Postgres (`DATABASE_URL`).
- Expor Vercel Serverless Functions em `apps/web/api/` (ex: `POST /api/lives`, `GET /api/lives`).
- Implementar `RemoteStorageAdapter` em `apps/web/src/storage/` seguindo a mesma interface `StorageAdapter` já usada no cliente local.

### Port para PC / Steam
- Criar `apps/desktop` usando Tauri (ou Electron) servindo o build de `apps/web`.
- Implementar adaptadores nativos para filesystem local e integração com Steamworks SDK (conquistas, Steam Cloud) sem modificar `packages/core`.
