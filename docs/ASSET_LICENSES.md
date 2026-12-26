# ASSET_LICENSES.md — Manifesto de Licenças de Assets 3D, Texturas & Áudio

Este documento é o registro obrigatório e auditável de **todos os assets externos** integrados em `apps/web/public/assets/` (modelos `.glb`, animações esqueléticas, texturas PBR `.webp`/`.ktx2`, ambientes `.hdr` e eventuais decoders `.wasm`).

---

## 1. Política Estrita de Licenciamento Comercial

Somente assets sob licenças **comercialmente permissivas e verificadas diretamente na fonte oficial** são permitidos neste repositório:

- **Permitidas (Whitelist):**
  - `CC0-1.0` (Creative Commons Zero 1.0 Universal / Public Domain)
  - `MIT`
  - `Apache-2.0`
- **Estritamente Proibidas (Blacklist):**
  - Quaternius Asset License (`QAL`) ou qualquer licença proprietária/restritiva de redistribuição em repositório aberto
  - Licenças Non-Commercial (`CC-BY-NC`, `CC-BY-NC-SA`, `CC-BY-NC-ND`)
  - Licenças Share-Alike (`CC-BY-SA`) ou Copyleft forte (`GPL-3.0`, `AGPL-3.0`) para assets/scripts empacotados
  - **Mixamo** (Termos de Uso da Adobe proíbem redistribuição direta de malhas/animações em repositórios públicos)
  - Qualquer asset de origem incerta, sem arquivo `LICENSE` verificável ou sem registro completo na tabela abaixo.

---

## 2. Regras de Otimização & PWA Offline

1. **Malhas `.glb`:** otimizadas via `@gltf-transform/cli` (dedup + prune + Meshopt/quantize) respeitando orçamento de memória/VRAM e draw calls para WebGL 2 Desktop & Mobile.
2. **Texturas PBR:** redimensionadas para `512×512` (ou `1024×1024` máximo para terreno/asfalto) em `WebP` (ou `KTX2`), preferindo mapas `ARM` empacotados por canal (`R=AO`, `G=Roughness`, `B=Metallic`) + normal map OpenGL (`nor_gl`).
3. **Cache Offline PWA:** servidos sob `apps/web/public/assets/` e cacheados via estratégia Workbox `CacheFirst` (`precious-3d-assets-v1`, `maxEntries: 200`, `30d`) em `apps/web/vite.config.ts`, com fallback procedural determinístico em `apps/web/src/engine3d/assetLoader3d.ts` para testes headless (Vitest).

---

## 3. Manifesto de Assets Integrados

> **Estado atual (Época 1 — Entrega M1A):** Infraestrutura de carregamento (`AssetLoader3D`), cache PWA Workbox e registro de licenças estabelecidos. Os primeiros assets CC0 rigados (`characters/*.glb` e biblioteca de animações esqueléticas) serão integrados e registrados nesta tabela na entrega **M1B**, seguidos pelos assets de mundo/veículos/flora/mobília/PBR na **Época 6**.

| Asset Path | Original Name | Author / Creator | Source URL | License (SPDX) | Verification Date | Modifications / Notes |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| *(nenhum asset externo empacotado ainda — apenas fallback procedural interno em `assetLoader3d.ts`)* | — | — | — | — | 2026-12-25 | Infraestrutura inicial M1A; novas entradas obrigatórias no mesmo PR de cada asset adicionado em `apps/web/public/assets/`. |
