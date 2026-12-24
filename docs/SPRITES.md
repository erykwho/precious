# SPRITES.md — Guia Histórico de Sprites 2D Isométrico (Legado Removido)

> **Nota (Época 2 / PR 2A):** o pipeline 2D PixiJS (`sprites-v2/`, `spriteRegistry.ts` e `apps/web/scripts/generate_sprites.py`) foi **removido**. O cliente `apps/web` agora usa exclusivamente **Three.js / WebGL** (`apps/web/src/engine3d/`). Este documento é mantido apenas como referência histórica.

Todos os sprites do jogo ficavam em `apps/web/public/assets/sprites-v2/` e eram carregados por `spriteRegistry.ts` com filtro `linear` (`scaleMode: 'linear'`) em resolução **2× HiDPI** (renderizados com dimensões lógicas fixas sobre o grid `64 × 32` para máxima nitidez em telas Retina mobile e desktop).

Para substituir qualquer sprite por arte final desenhada à mão (Photoshop, Krita, Procreate, Blender 2D render, etc.), basta sobrescrever o PNG correspondente mantendo as dimensões e âncoras abaixo — **nenhuma linha de código precisa ser alterada**.

## Especificação de Dimensões e Âncoras (2× HiDPI, Projeção 2:1)

| Categoria | Arquivos | Dimensão PNG (2×) | Tamanho Lógico | Âncora `(x, y)` |
| :--- | :--- | :---: | :---: | :---: |
| **Pisos** | `floor_grass`, `floor_park`, `floor_sidewalk`, `floor_road`, `floor_wood`, `floor_tile` | `128 × 64` | `64 × 32` | `(0.5, 0.5)` |
| **Paredes / Portas / Janelas** | `wall_n/w`, `wall_cut_n/w`, `window_n/w`, `door_closed_n/w`, `door_open_n/w` | `128 × 192` | `64 × 96` | `(0.5, 0.8333)` |
| **Telhados** | `roof_terracotta`, `roof_slate`, `roof_brick` | `128 × 96` | `64 × 48` | `(0.5, 0.6667)` |
| **Móveis** | `prop_bed`, `prop_fridge`, `prop_sofa`, `prop_table`, `prop_shower` | `128 × 128` | `64 × 64` | `(0.5, 0.75)` |
| **Personagens** | `player_ne/se/sw/nw`, `npc_hostile` | `96 × 128` | `48 × 64` | `(0.5, 0.875)` |
| **Animação de Caminhada** | `player_walk_sheet` (9 cols × 4 rows: `NE/SE/SW/NW`, col 0 = idle, 1..8 = passo) | `864 × 512` (`96×128`/célula) | `48 × 64` | `(0.5, 0.875)` |

## Regenerando o Kit HiDPI

```bash
python3 apps/web/scripts/generate_sprites.py
```
