# SPRITES.md — Guia de Sprites Pixel Art Isométrico

Todos os sprites do jogo ficam em `apps/web/public/assets/sprites/` e são carregados automaticamente por [`spriteRegistry.ts`](../apps/web/src/assets/spriteRegistry.ts) com filtro `nearest-neighbor` (`scaleMode: 'nearest'`).

Para substituir qualquer sprite por arte desenhada à mão (ex: no **Aseprite**), basta sobrescrever o PNG correspondente mantendo as mesmas dimensões e âncora abaixo — **nenhuma linha de código precisa ser alterada**.

## Especificação de Dimensões e Âncoras (Projeção 2:1)

| Categoria | Arquivos | Dimensão (px) | Âncora `(x, y)` | Centro do Tile (px) |
| :--- | :--- | :---: | :---: | :---: |
| **Pisos** | `floor_grass`, `floor_park`, `floor_sidewalk`, `floor_road`, `floor_wood`, `floor_tile` | `64 × 32` | `(0.5, 0.5)` | `(32, 16)` |
| **Paredes / Portas / Janelas** | `wall_n/w`, `wall_cut_n/w`, `window_n/w`, `door_closed_n/w`, `door_open_n/w` | `64 × 96` | `(0.5, 0.8333)` | `(32, 80)` |
| **Telhado** | `roof_terracotta`, `roof_slate`, `roof_brick` | `64 × 48` | `(0.5, 0.6667)` | `(32, 32)` |
| **Móveis** | `prop_bed`, `prop_fridge`, `prop_sofa`, `prop_table`, `prop_shower` | `64 × 64` | `(0.5, 0.75)` | `(32, 48)` |
| **Personagens** | `player_ne/se/sw/nw`, `npc_hostile` | `48 × 64` | `(0.5, 0.875)` | `(24, 56)` |

## Regenerando o Kit Inicial

```bash
python3 apps/web/scripts/generate_sprites.py
```
