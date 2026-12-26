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

> **Estado atual (Época 1 — Entrega M1B):** Infraestrutura de carregamento (`AssetLoader3D`), cache PWA Workbox (`precious-3d-assets-v1`) e **9 assets `CC0-1.0` otimizados via Meshopt** (`8` arquétipos humanoides rigados em T-pose FK + biblioteca esquelética de `20` clipes life-sim, total `~1.43 MB`) integrados e verificados diretamente nas fontes oficiais. Os assets de mundo/veículos/flora/mobília/PBR serão adicionados e registrados nesta tabela na **Época 6**.

| Asset Path | Original Name | Author / Creator | Source URL | License (SPDX) | Verification Date | Modifications / Notes |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `apps/web/public/assets/characters/male_casual.glb` | `Ultimate Modular Men — Casual.glb` | Quaternius (Tomás Laulhé) via `trebeljahr/quaternius-showcase` | `https://raw.githubusercontent.com/trebeljahr/quaternius-showcase/main/public/glb/modular_men/Casual.glb` (upstream: `https://quaternius.com/packs/ultimatemodularcharacters.html`) | `CC0-1.0` | 2026-12-26 | Otimizado via `@gltf-transform/cli optimize --compress meshopt --simplify false --palette false --join false` (`785 KB → 159 KB`, 49 ossos FK, 6.206 tris); normalização de altura/escala e recolorização PBR fosca em runtime. |
| `apps/web/public/assets/characters/male_casual2.glb` | `Ultimate Modular Men — Casual2.glb` | Quaternius (Tomás Laulhé) via `trebeljahr/quaternius-showcase` | `https://raw.githubusercontent.com/trebeljahr/quaternius-showcase/main/public/glb/modular_men/Casual2.glb` (upstream: `https://quaternius.com/packs/ultimatemodularcharacters.html`) | `CC0-1.0` | 2026-12-26 | Otimizado via `@gltf-transform/cli` Meshopt (`759 KB → 150 KB`, 49 ossos FK); preservação de slots semânticos de material. |
| `apps/web/public/assets/characters/male_suit.glb` | `Ultimate Modular Men — Suit.glb` | Quaternius (Tomás Laulhé) via `trebeljahr/quaternius-showcase` | `https://raw.githubusercontent.com/trebeljahr/quaternius-showcase/main/public/glb/modular_men/Suit.glb` (upstream: `https://quaternius.com/packs/ultimatemodularcharacters.html`) | `CC0-1.0` | 2026-12-26 | Otimizado via `@gltf-transform/cli` Meshopt (`858 KB → 164 KB`, 49 ossos FK); arquétipo formal/escritório/clínica. |
| `apps/web/public/assets/characters/male_worker.glb` | `Ultimate Modular Men — Worker.glb` | Quaternius (Tomás Laulhé) via `trebeljahr/quaternius-showcase` | `https://raw.githubusercontent.com/trebeljahr/quaternius-showcase/main/public/glb/modular_men/Worker.glb` (upstream: `https://quaternius.com/packs/ultimatemodularcharacters.html`) | `CC0-1.0` | 2026-12-26 | Otimizado via `@gltf-transform/cli` Meshopt (`673 KB → 148 KB`, 49 ossos FK); arquétipo trabalhador/serviços. |
| `apps/web/public/assets/characters/female_casual.glb` | `Ultimate Modular Women — Casual.glb` | Quaternius (Tomás Laulhé) via `trebeljahr/quaternius-showcase` | `https://raw.githubusercontent.com/trebeljahr/quaternius-showcase/main/public/glb/modular_women/Casual.glb` (upstream: `https://quaternius.com/packs/ultimatemodularwomen.html`) | `CC0-1.0` | 2026-12-26 | Otimizado via `@gltf-transform/cli` Meshopt (`805 KB → 162 KB`, 51 ossos FK); preservação de slots semânticos de material. |
| `apps/web/public/assets/characters/female_formal.glb` | `Ultimate Modular Women — Formal.glb` | Quaternius (Tomás Laulhé) via `trebeljahr/quaternius-showcase` | `https://raw.githubusercontent.com/trebeljahr/quaternius-showcase/main/public/glb/modular_women/Formal.glb` (upstream: `https://quaternius.com/packs/ultimatemodularwomen.html`) | `CC0-1.0` | 2026-12-26 | Otimizado via `@gltf-transform/cli` Meshopt (`772 KB → 157 KB`, 51 ossos FK); classificação por par `(meshPart, materialName)` separando cabelo e sapatos. |
| `apps/web/public/assets/characters/female_suit.glb` | `Ultimate Modular Women — Suit.glb` | Quaternius (Tomás Laulhé) via `trebeljahr/quaternius-showcase` | `https://raw.githubusercontent.com/trebeljahr/quaternius-showcase/main/public/glb/modular_women/Suit.glb` (upstream: `https://quaternius.com/packs/ultimatemodularwomen.html`) | `CC0-1.0` | 2026-12-26 | Otimizado via `@gltf-transform/cli` Meshopt (`815 KB → 166 KB`, 51 ossos FK); arquétipo formal/escritório/clínica. |
| `apps/web/public/assets/characters/female_worker.glb` | `Ultimate Modular Women — Worker.glb` | Quaternius (Tomás Laulhé) via `trebeljahr/quaternius-showcase` | `https://raw.githubusercontent.com/trebeljahr/quaternius-showcase/main/public/glb/modular_women/Worker.glb` (upstream: `https://quaternius.com/packs/ultimatemodularwomen.html`) | `CC0-1.0` | 2026-12-26 | Otimizado via `@gltf-transform/cli` Meshopt (`772 KB → 163 KB`, 51 ossos FK); arquétipo trabalhador/serviços. |
| `apps/web/public/assets/characters/anims/ual_life_sim_clips.glb` | `Universal Animation Library — AnimationLibrary_Godot_Standard.gltf` | Quaternius / J-Ponzo (`J-Ponzo/gltf-universal-animation-library`, `LICENSE` CC0-1.0 Universal) | `https://raw.githubusercontent.com/J-Ponzo/gltf-universal-animation-library/main/glTF/AnimationLibrary_Godot_Standard.gltf` (+ `.bin`) | `CC0-1.0` | 2026-12-26 | Removida malha `Mannequin`, filtrados 20 clipes life-sim essenciais (`Idle_Loop`, `Idle_Talking_Loop`, `Walk_Loop`, `Walk_Formal_Loop`, `Jog_Fwd_Loop`, `Sprint_Loop`, `Sitting_Enter`, `Sitting_Idle_Loop`, `Sitting_Talking_Loop`, `Sitting_Exit`, `Driving_Loop`, `Interact`, `PickUp_Table`, `Fixing_Kneeling`, `Crouch_Idle_Loop`, `Dance_Loop`, `Punch_Jab`, `Hit_Chest`, `Death01`, `A_TPose`), podados para 21 ossos centrais e comprimidos via `@gltf-transform/cli` Meshopt (`4.05 MB → 188 KB`). |
