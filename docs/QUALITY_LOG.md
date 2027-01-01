# QUALITY_LOG.md — Registro Contínuo de Qualidade Comercial — Rubrica v2 (**Precious**)

Este documento acompanha a evolução contínua de **Precious** para **padrão comercial (`> 9.5 / 10.0`, ou seja, `>= 9.6 / 10.0` em TODAS as 12 Dimensões)**, validada por testes automatizados, perfilamento de performance e **auditoria adversarial dinâmica multi-frame ao vivo** em navegador real (**Desktop `1280×720`** + **Mobile `390×844 @2x`**).

> **Histórico Arquivado (Rubrica v1):** O ciclo anterior de 19 Épocas (`v3.0.0 → v3.41.0`, encerrado em `9.09/10` sob a Rubrica v1 de 10 dimensões) foi preservado intacto em [`docs/QUALITY_LOG_V1_ARCHIVE.md`](./QUALITY_LOG_V1_ARCHIVE.md). A recalibração para a Rubrica v2 abaixo corrige explicitamente a inflação de notas causada por avaliações baseadas em screenshots estáticos e atalhos destrutivos de realismo (como o proxy `CharacterLOD2Mesh` que congelava 100% dos membros de NPCs na Isométrica, lojas sem trabalhadores, carros deslizando lateralmente parados e "mãos de zumbi" em 1ª pessoa).

---

## 1. Protocolo Rubrica v2, Referências & Gate Estrito de Conclusão

### Referências de Barra Comercial
- **Simulação de Vida, Rotinas, Interiores, Necessidades e Expressividade:** *The Sims* (2/3/4).
- **Imersão Urbana, Visibilidade, Interação com Mundo/Móveis/Portas/Sobrevivência:** *Project Zomboid*.
- **Câmera em 3ª Pessoa (a pé e dirigindo), Direção, Tráfego Urbano e Cidade Viva:** *Grand Theft Auto (GTA IV / V)*.
- **Câmera em 1ª Pessoa (a pé, mira/raycast, movimento corporal e imersão):** *Cyberpunk 2077*, *Kingdom Come: Deliverance*, *Firewatch*, *GTA V 1P*.

### As 12 Dimensões Obrigatórias (`0.0 – 10.0`)
1. **D1 — Anatomia Humana 3D, Expressão e Retratos**
2. **D2 — Animação Esquelética e Locomoção (Jogador & NPCs em Todas as Câmeras/Distâncias)**
3. **D3 — Vida Urbana dos NPCs (Casas Reais, Rotinas 24h, Trabalhadores em Todos os Locais, Social)**
4. **D4 — Tráfego Realista, Pedestres em Calçadas/Faixas e Física Veicular**
5. **D5 — Profundidade de Gameplay, Simulação de Vida e Economia (*The Sims* / *Project Zomboid*)**
6. **D6 — Câmeras e Controles — Isométrica, 3ª Pessoa (*GTA*) e 1ª Pessoa (FPS / Cockpit)**
7. **D7 — Mundo 3D, Arquitetura, Interiores, Flora e Assets CC0/PBR**
8. **D8 — Iluminação, Atmosfera, Clima e Pós-Processamento**
9. **D9 — UI/UX Editorial, Ergonomia Desktop e Mobile-First (`>= 44px`, `safe-area-inset-*`)**
10. **D10 — Áudio, Soundscape e Game Feel**
11. **D11 — Performance, Otimização de Assets, Streaming e Estabilidade (Desktop & Mobile)**
12. **D12 — Arquitetura, Pureza do Core, Cobertura de Testes e Higiene do Repositório**

### 8 Kill-Switches de Veto Automático (Teto Rígido `<= 6.5` na Dimensão Afetada)

| Código | Defeito Veto | Dimensão Travada (`<= 6.5`) | Verificação Objetiva (`window.__preciousQaDebug()`) |
| :--- | :--- | :---: | :--- |
| **`KS-A`** | NPC deslizando sem articular membros em qualquer distância jogável (ex.: `LOD2` congelado) | **D2** | `characters.frozenLod2NpcCount > 0` ou `Δlimb == 0` andando |
| **`KS-B`** | Carro andando de lado ("caranguejo" parado ou em pista) ou subindo em calçada | **D4** | `movingSidewaysWhileStopped`, `onSidewalk`, ou `lateralRatio > 0.35` em 60s |
| **`KS-C`** | Pedestres vagando no asfalto fora de faixas ou divergência Core↔3D de faixas | **D4** | `pedestrians.onRoadOutsideCrosswalk > 0` (`< 95%` calçada/praça/interior) ou `crosswalkAlignmentMaxErrM > 1.5m` |
| **`KS-D`** | Estabelecimento comercial/cívico aberto sem funcionário em horário comercial (`08:00–18:00`) | **D3** | `interiors.openCommercialEmptyCount > 0` em `08:30` / `12:30` / `16:00` |
| **`KS-E`** | Câmera 3P bloqueada por parede ou colapsada no rosto/nuca em interior | **D6** | `camera.wallClipDetected === true` ou obstrução visual em 3P interior |
| **`KS-F`** | "Mãos de zumbi" permanentemente erguidas em 1ª Pessoa com mãos vazias | **D6** | `camera.mode === 'first_person' && !inCar && fpHandsVisible && !equippedWeaponId` |
| **`KS-G`** | Letreiro, toldo, cobertura ou porta flutuando no ar durante cutaway Isométrico | **D6** | `camera.cutawayBuildingId !== null && cutawayFloatingExteriorMeshes > 0` |
| **`KS-H`** | Falha em qualquer gate de CI (`pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm build`) | **D12** | Código de saída `!== 0` em qualquer gate |

### Protocolo Obrigatório de QA Adversarial (Anti-Screenshot-Bias)
Em **toda** Época, a auditoria ao vivo em navegador real (**Desktop `1280×720`** + **Mobile `390×844 @2x`**) deve executar:
1. **Sequência multi-frame de animação (6 frames @ ~0.3s + contact sheets)** em Isométrica e 3P comprovando articulação contínua de membros.
2. **Simulação contínua de tráfego e pedestres (60s / 120 amostras @ 0.5s)** verificando `0%` caranguejo/calçada, `>= 95%` pedestres em calçadas/praças/interiores e alinhamento Core↔3D de faixas.
3. **Auditoria de interiores em 4 horários (`08:30`, `12:30`, `16:00`, `22:30`)** entrando ao vivo em Mercado, Café, Padaria, Escritório, Clínica/Hospital, Centro Cívico e residências.
4. **Auditoria completa de câmeras, ergonomia, performance e áudio** (`Iso` cutaway, `3P` interior/exterior, `3P Chase Cam` órbita 360°, `1P` mira/raycast, `Cockpit`, `INV-ARCH-06`, toque mobile `>= 44px` + zero overlaps, `window.__preciousPerfDebug({ breakdown: true })`, `AnalyserNode` RMS/peak e `0` erros/warnings no console).

### Gate Estrito de Conclusão
1. **TODAS as 12 dimensões com nota `>= 9.6 / 10.0`** comprovadas por capturas multi-frame recentes (Desktop + Mobile).
2. **Zero P0, zero P1 e zero Kill-Switches (`KS-A`..`KS-H`) ativos.**
3. **CI 100% verde na `main`**, `docs/INVARIANTS.md` e `docs/ASSET_LICENSES.md` 100% atualizados e árvore git limpa.
4. **Época Final dedicada exclusivamente a Auditoria Total + Polimento.**

---

## 2. Ponte Histórica — Ciclo v1 (`v3.0.0 → v3.41.0`)

| Ciclo | Ref | Dimensões | Nota Declarada | Realidade Auditada na Rubrica v2 | Arquivo |
| :--- | :--- | :---: | :---: | :--- | :--- |
| **Rubrica v1 (Épocas 1–19)** | `9c347ae → cd9f4cc` (`v3.0.0 → v3.41.0`) | 10 | `3.7 → 9.09 / 10.0` | **~5.23 / 10.0 real** com **7/8 Kill-Switches ativos** (`KS-A`..`KS-G`) mascarados por fotos estáticas e pelo atalho `LOD2` congelado | [`docs/QUALITY_LOG_V1_ARCHIVE.md`](./QUALITY_LOG_V1_ARCHIVE.md) |

---

## 3. Tabela Evolutiva — Rubrica v2 (12 Dimensões)

| Época | Build / Ref | D1 Anat. | D2 Anim. | D3 Vida | D4 Tráf. | D5 Game. | D6 Câm. | D7 Mundo | D8 Luz | D9 UI | D10 Áud. | D11 Perf. | D12 Arq. | Média | Mín | Kill-Switches Ativos | Veredito |
| :--- | :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | :--- | :--- |
| **Época 1 — Baseline Honesto** | `v3.41.0` pré-correções (M1A) | 3.5 | 2.5 | 2.2 | 3.2 | 6.0 | 4.2 | 4.8 | 6.8 | 7.4 | 6.6 | 7.4 | 8.2 | **5.23** | **2.2** | **`KS-A`, `KS-B`, `KS-C`, `KS-D`, `KS-E`, `KS-F`, `KS-G`** | **BASELINE_VETO (7 KS ativos)** |
| **Época 1 — Pós-M1B** | `feat/epoch1-cc0-skinned-characters-and-portraits` (M1B) | 8.3 | 8.5 | 2.2 | 3.2 | 6.0 | 4.2 | 5.3 | 6.8 | 7.9 | 6.6 | 8.0 | 8.7 | **6.31** | **2.2** | **`KS-B`, `KS-C`, `KS-D`, `KS-E`, `KS-F`, `KS-G`** (`KS-A` & `KS-H` **RESOLVIDOS**) | **M1B_PASS (KS-A encerrado; 6 KS de M2–M4 pendentes)** |
| **Época 2 — Pós-M2A/M2B** | `v3.44.0` (`feat/epoch2-ackermann-traffic-and-gta-driving`) | 8.3 | 8.6 | 2.2 | 8.5 | 6.0 | 4.6 | 5.6 | 6.8 | 7.9 | 6.8 | 8.2 | 9.0 | **6.88** | **2.2** | **`KS-D`, `KS-E`, `KS-F`, `KS-G`** (`KS-A`, `KS-B`, `KS-C`, `KS-H` **RESOLVIDOS**) | **EPOCH_2_PASS (KS-B & KS-C encerrados; M3/M4 pendentes)** |
| **Época 3 — Pós-M3** | `v3.45.0` (`feat/epoch3-living-city`) | 8.3 | 8.8 | 8.6 | 8.5 | 6.2 | 4.6 | 5.9 | 7.0 | 7.9 | 6.8 | 8.3 | 9.2 | **7.51** | **4.6** | **`KS-E`, `KS-F`, `KS-G`** (`KS-A`, `KS-B`, `KS-C`, `KS-D`, `KS-H` **RESOLVIDOS**) | **EPOCH_3_PASS (KS-D encerrado; M4 câmeras pendente)** |

---

## 4. Época 1 — Baseline Honesto (`v3.41.0` pré-correções, entrega M1A)

- **Data da auditoria:** `2026-12-25`
- **Veredito:** **`BASELINE_VETO`** (`7/8` Kill-Switches ativos: `KS-A`, `KS-B`, `KS-C`, `KS-D`, `KS-E`, `KS-F`, `KS-G`; apenas `KS-H` verde)
- **Média aritmética (12 dimensões):** `62.8 / 12 =` **`5.23 / 10.0`** | **Nota mínima:** **`2.2 / 10.0` (D3)**
- **Ambiente ao vivo:** Vite `v6.4.6` preview (`http://127.0.0.1:4173/?qa=1`), Python `3.12.16` + Playwright `1.65.2` + Chromium `1255` (`ANGLE / SwiftShader Vulkan 1.3.0`, WebGL 2.0), Desktop `1280×720` (`dpr=1`) + Mobile `390×844` (`dpr=2`, touch).
- **Artefatos de evidência (fora do git):** `/home/antigravity/.gemini/jetski/scratch/teamwork_tmp/precious_qa/v2_epoch1_baseline/` (`iso_multiframe_sheet.png`, `3p_multiframe_sheet.png`, `traffic_ped_60s.json`, `interiors_4timestamps.json`, `desktop_part2_report.json`, `mobile_part3_report.json`, 24 capturas PNG Desktop + Mobile inspecionadas visualmente).

### 4.1 Evidências Dinâmicas Medidas Ao Vivo

1. **Sequência Multi-Frame de Animação (`iso_multiframe_sheet.png`, `3p_multiframe_sheet.png`, `desktop_part2_report.json`, `mobile_part3_report.json`):**
   - **Isométrica Desktop (`29.2m`):** `frozenLod2NpcCount = 5 / 5` (`100%` dos NPCs visíveis congelados em `LOD2` rígido em `home_outside`) e `1/1` (`100%`) em todos os 6 frames de `iso_multiframe_sheet.png`; `playerSkinned = false`, `skinnedNpcCount = 0`, `lHipRad = rHipRad = lShoulderRad = rShoulderRad = 0.0000` em 100% dos NPCs amostrados.
   - **Isométrica Mobile (`390×844 @2x`):** `frozenLod2NpcCount = 2 / 2` (`100%` congelados em `mobile_iso.png`).
   - **→ `KS-A` ATIVO** (trava **D2 <= 6.5**).
2. **Simulação Contínua de Tráfego & Pedestres (`traffic_ped_60s.json` — 120 amostras @ 0.5s, Vila Aurora + Porto Sol):**
   - **Tráfego (`1.223` observações de veículos):** **`219` ocorrências de caranguejo lateral (`17.91%`)**, **`122` ocorrências movendo-se de lado parados (`speed < 0.05`)**, `maxLateralRatio = 82.5`. Visualmente confirmado em `mobile_car_3p.png` (sedã marrom atravessado perpendicularmente no cruzamento + caminhão parado na contramão).
   - **Pedestres (`2.640` observações):** `2.392` em calçada/praça + `46` em interior = **`92.35%`** (`< 95%`), `181` em faixa, **`21` no asfalto fora de faixa (`0.80%`)**, e **divergência euclidiana máxima entre faixas Core (`zebra_crosswalk`, centradas via `tileToWorld3D(tx, ty)`) e faixas 3D (`roadRibbonBuilder3d`) = `53.4742 m`**!
   - **→ `KS-B` e `KS-C` ATIVOS** (travam **D4 <= 6.5**).
3. **Auditoria de Interiores em 4 Horários (`interiors_4timestamps.json` — `08:30`, `12:30`, `16:00`, `22:30`):**
   - Em **`08:30`, `12:30` e `16:00`:** **`15 / 15` estabelecimentos comerciais/cívicos abertos têm `0` funcionários e `0` clientes** (confirmado visualmente em `interior_market_1230.png`, `interior_cafe_1230.png`, `interior_bakery_1230.png`, `interior_work_1230.png`, `interior_clinic_1230.png`, `interior_civic_1230.png`).
   - Em **`22:30`:** `0` moradores visíveis dentro de casas (`at_home` oculta NPCs, `interior_home_2230.png`).
   - **→ `KS-D` ATIVO** (trava **D3 <= 6.5**).
4. **Auditoria de Todas as Câmeras, Controles & Ergonomia (Desktop + Mobile):**
   - **Cutaway Isométrico (`desktop_iso_cutaway_market.png`, `interior_cafe_1230.png`, `interior_bakery_1230.png`):** `cutawayFloatingExteriorMeshes = 4` em todos os prédios comerciais (letreiro, caixa do letreiro, toldo e porta frontal flutuando no ar sem parede) e `1` em `player_home` → **`KS-G` ATIVO**.
   - **3ª Pessoa Interior (`desktop_3p_interior_home.png`, `mobile_3p.png`):** ~40% do lado direito da tela em `player_home` Desktop tampado por uma divisória interna cinza; no Mobile na varanda, câmera colapsa atrás da nuca/capacete do personagem → **`KS-E` ATIVO**.
   - **3ª Pessoa Chase Cam (órbita 360°):** arraste com botão direito (`+240px`) alterou `lookYaw` de `1.5708 rad` para `2.8908 rad`, mas a câmera permaneceu travada atrás do carro (`desktop_car_3p_chase.png`) comprovando que a Chase Cam ignora `lookYaw`.
   - **1ª Pessoa a Pé (`desktop_1p_onfoot.png`, `mobile_1p.png`):** `fpHandsVisible = true` com mãos vazias (`equippedWeaponId = null`), `fpAimTarget = null` (sem retículo/raycast 3D ou Pointer Lock) → **`KS-F` ATIVO**.
   - **Cockpit 1ª Pessoa (`desktop_car_1p_cockpit.png`, `mobile_car_cockpit.png`):** sem espelhos laterais, capuz do cluster alto comendo visão inferior, mãos rígidas não-skinadas no volante.
   - **Bloqueio Estrito no Veículo (`INV-ARCH-06`):** **PASS** em Desktop e Mobile (`setCameraMode('isometric')` dentro do carro retorna `'third_person'`).
   - **Mobile Ergonomia (`390×844 @2x`):** **PASS** (`16` botões visíveis auditados, `0` abaixo de `44px`, `0` sobreposições).
   - **Defeito Adicional Descoberto Visualmente:** poste de madeira no meio da pista asfaltada observado em `interior_work_1230.png` (Porto Sol).
5. **Áudio (`AnalyserNode`), Performance & Console:**
   - **Sinal de Áudio Real (`rain`, `intensity 0.85`):** `contextState: "running"`, `masterRms: 0.008275`, `masterPeak: 0.017607`, `activeLoops: ["rain_cabin", "breeze", "vehicle_engine"]` (confirmando pipeline de áudio vivo mesmo em Chromium headless).
   - **Performance (`window.__preciousPerfDebug({ breakdown: true })`):**
     - Desktop: Iso `277` calls (`197` main / `80` shadow, `89.4k` tris, `135` progs) | 3P `576` calls (`166.6k` tris, `136` progs) | 1P `529` calls (`160.8k` tris, `141` progs) | Car 3P `757` calls (`211.1k` tris, `141` progs) | Cockpit `682` calls (`196.0k` tris, `143` progs).
     - Mobile: Iso `161` calls (`66.1k` tris, `135` progs) | Car 3P `562` calls (`148.1k` tris, `141` progs).
   - **Console:** `0` errors, `0` warnings, `0` pageErrors (Desktop e Mobile).
   - **CI Gates (`KS-H`):** `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm build` **100% verdes** → **`KS-H` INATIVO (PASS)**.

### 4.2 Tabela Detalhada da Rubrica v2 — Época 1 Baseline Honesto

| # | Dimensão | Nota | Cap KS | Diagnóstico Empírico Resumido |
| :--- | :--- | ---: | :---: | :--- |
| D1 | Anatomia Humana 3D, Expressão e Retratos | **3.5** | — | Zero `SkinnedMesh` (`0/5` NPCs, jogador rígido); primitivas geométricas rígidas, cabelo tipo capacete (`mobile_3p.png`), retrato 2D desconectado. |
| D2 | Animação Esquelética e Locomoção | **2.5** | `KS-A` (`<=6.5`) | `100%` dos NPCs na Isométrica congelados em `LOD2` (`0.0000 rad` em todos os membros); zero `AnimationMixer`. |
| D3 | Vida Urbana dos NPCs (Casas, Rotinas, Trabalhadores) | **2.2** | `KS-D` (`<=6.5`) | `15/15` estabelecimentos abertos com `0` funcionários e `0` clientes em `08:30`/`12:30`/`16:00`; `at_home` faz residentes sumirem às `22:30`. |
| D4 | Tráfego Realista, Pedestres em Calçadas/Faixas e Física | **3.2** | `KS-B`, `KS-C` (`<=6.5`) | `17.91%` caranguejo lateral (`122` parados andando de lado), `maxLateralRatio = 82.5`, carro atravessado em cruzamento (`mobile_car_3p.png`), pedestres `92.35%` (`<95%`), divergência Core↔3D de faixas de `53.47m` (centro exato de tile). |
| D5 | Profundidade de Gameplay, Simulação de Vida e Economia | **6.0** | — | Fundação sólida (3 cidades, 22 itens, hospital, entregas, multas), mas apenas 3 necessidades, sem moodlets, sem ciclo Seg–Dom e apenas 1 emprego passivo. |
| D6 | Câmeras e Controles (Iso / 3P *GTA* / 1P FPS & Cockpit) | **4.2** | `KS-E`, `KS-F`, `KS-G` (`<=6.5`) | `INV-ARCH-06` PASS, mas letreiros/toldos flutuam no cutaway (`4` anexos), parede bloqueia 40% da 3P interior, Chase Cam ignora `lookYaw`, mãos de zumbi em 1P sem raycast/Pointer Lock e cockpit sem retrovisores laterais. |
| D7 | Mundo 3D, Arquitetura, Interiores, Flora e Assets CC0/PBR | **4.8** | — | Flora em icosaedros/cones, veículos "caixa", móveis primitivos, zero assets CC0 `.glb` integrados ainda, e poste no meio do asfalto em Porto Sol (`interior_work_1230.png`). |
| D8 | Iluminação, Atmosfera, Clima e Pós-Processamento | **6.8** | — | Regimes diurno/noturno limpos e sombras estáveis; precisa de HDRIs/PBR CC0 e maior riqueza atmosférica/interior. |
| D9 | UI/UX Editorial, Ergonomia Desktop e Mobile-First | **7.4** | — | Tipografia editorial limpa, `0/16` alvos `< 44px` e `0` sobreposições no mobile; falta retículo 1P, HUD de necessidades/moodlets e retratos 3D. |
| D10 | Áudio, Soundscape e Game Feel | **6.6** | — | Web Audio procedural ativo comprovado por `AnalyserNode` (`RMS 0.008275`); faltam ambiências por estabelecimento, murmúrio de multidão e `PannerNode` 3D. |
| D11 | Performance, Otimização de Assets, Streaming e Estabilidade | **7.4** | — | `0` console errors/warnings, Iso leve (`277` desktop / `161` mobile), mas Car 3P chega a `757` calls desktop e economia de NPCs dependia de `LOD2` congelado. |
| D12 | Arquitetura, Pureza do Core, Testes e Higiene | **8.2** | — | `packages/core` 100% puro (guardas `Math.random` + `Date.now` no ESLint), cold-test corrigido (`55/55`), `AssetLoader3D` + Workbox `CacheFirst` + `docs/ASSET_LICENSES.md` prontos. |

---

## 5. Época 1 — Pós-M1B (`CC0-1.0` `SkinnedMesh`, `CharacterAnimator3D`, Zero `LOD2` Congelado & `PortraitStudio3D`)

- **Data da auditoria:** `2026-12-26`
- **Veredito:** **`M1B_PASS`** (**`KS-A` e `KS-H` RESOLVIDOS**; `6/8` Kill-Switches de escopo M2–M4 permanecem abertos conforme planejado: `KS-B`, `KS-C`, `KS-D`, `KS-E`, `KS-F`, `KS-G`)
- **Média aritmética (12 dimensões):** `75.7 / 12 =` **`6.31 / 10.0`** (`+1.08` sobre Baseline M1A) | **Nota mínima:** **`2.2 / 10.0` (D3 — M3)**
- **Ambiente ao vivo:** Vite `v6.4.6` preview (`http://127.0.0.1:4180/?qa=1`), Python `3.12.16` + Playwright `1.65.2` + Chromium `1255` (`ANGLE / SwiftShader Vulkan 1.3.0`, WebGL 2.0), Desktop `1280×720` (`dpr=1`) + Mobile `390×844` (`dpr=2`, touch).
- **Artefatos de evidência (fora do git):** `/home/antigravity/.gemini/jetski/scratch/teamwork_tmp/precious_qa/v2_epoch1_after/` (`desktop_new_life_portrait.png`, `iso_after_multiframe.png`, `desktop_iso_full.png`, `desktop_3p_player_closeup.png`, `3p_after_multiframe.png`, `desktop_rain_umbrella.png`, `desktop_npc_diversity_iso.png`, `desktop_car_3p_driver.png`, `mobile_iso_after_multiframe.png`, `mobile_3p_after.png`, `desktop_m1b_report.json`, `mobile_m1b_report.json`).

### 5.1 Evidências Dinâmicas Medidas Ao Vivo (Antes vs. Depois — `KS-A` Resolvido)

1. **Sequências Multi-Frame de Animação (`iso_after_multiframe.png`, `3p_after_multiframe.png`, `mobile_iso_after_multiframe.png`):**
   - **Isométrica Desktop (`23.4–26.8m`):** `playerSkinned = true`, `skinnedNpcCounts = [3, 3, 3, 3, 3, 2]` (`100%` dos NPCs visíveis em `THREE.SkinnedMesh`), **`frozenLod2NpcCount = 0`** em 100% dos quadros, **`ksA_frozenNpcLimbs = false`**, articulação real medida (`dRShoulder = 0.1456 rad`, `dLHip = 0.0516 rad` durante `idle`/`walk`).
   - **3ª Pessoa Desktop (caminhada/corrida + multidão até `43.4m`):** `playerSkinned = true`, `playerClips = ["idle", "sprint"]`, `skinnedNpcCounts = [13, 13, 13, 14, 13, 9]` (`100%` GPU-skinned), **`frozenLod2NpcCount = 0`**, **`ksA_frozenNpcLimbs = false`**, 13/13 NPCs articulando com `walk`/`walk_formal` (e.g. `dLShoulder = 0.3458 rad`, `dRShoulder = 0.3277 rad` a `43.37m`).
   - **Porto Sol (`desktop_npc_diversity_iso.png`):** `6 / 6` NPCs visíveis GPU-skinned (`0` congelados, `ksA = false`), exibindo simultaneamente ternos formais, casual com moletom/bermuda, idosa de cabelo prateado, e trabalhador com capacete amarelo — todos aterrados em `y = 0.00m`.
   - **Isométrica Mobile (`390×844 @2x`):** `playerSkinned = true`, **`frozenLod2NpcCount = 0`**, `ksA = false`, NPC caminhando a `28.35m` em `walk_formal` com **`dLHip = 0.3792 rad`**.
   - **Congelamento na Pausa (`INV-SIM-01`):** `pauseFrozenOk = true` — pose esquelética do jogador e de todos os NPCs congelada bit-a-bit ao pausar (`speed = 0`).
   - **→ `KS-A` ENCERRADO (INATIVO / PASS)!**
2. **Qualidade Visual Inspecionada & Defeito Capturado e Corrigido em QA:**
   - A 1ª captura ao vivo em 3P (`desktop_3p_player_closeup.png`) revelou que `@gltf-transform/cli optimize --flatten` eliminava o nó `CharacterArmature`, fazendo o retargeter cair no wrapper `CharacterModelPivot` (`rotation.y = +π/2`) e rotacionar braços em `90°`. A correção em `characterRetarget3d.ts` (extraindo `ArmatureHolder` pré-pivô em `+Z`, coberta por teste unitário direto nos `.glb` empacotados em `characterAnimator3d.test.ts`) restaurou braços relaxados ao longo do corpo, passada natural em `+X`, guarda-chuva estritamente vertical sob chuva (`desktop_rain_umbrella.png`) e motorista GPU-skinned sentado ao volante (`desktop_car_3p_driver.png`).
3. **Retratos 3D *The Sims* (`PortraitStudio3D`):**
   - `desktop_new_life_portrait.png` (`dataUrl len = 55.354`) e o retrato `sm` no HUD (`dataUrl len = 56.618`) renderizam bustos 3D telefoto `32°` a partir do mesmo modelo CC0 `SkinnedMesh` em cena (cabelo, óculos, barba, iluminação 3 pontos + rim), mantendo `<= 2` contextos WebGL totais.
4. **Assets `CC0-1.0`, Performance, Mobile & Console:**
   - **Rede `/assets/characters/`:** **`9 / 9` arquivos carregados com HTTP `200`** (`0` falhas/404s), `~1.43 MB` total em Meshopt, 100% registrados em `docs/ASSET_LICENSES.md`.
   - **Performance (`window.__preciousPerfDebug`):**
     - Desktop Iso: **`260` calls** (`173` main / `87` shadow, `113.0k` tris, `142` progs — **-17 calls vs. baseline `277`** mesmo sem LOD2 congelado!).
     - Desktop 3P: **`201` calls** (`104.4k` tris, `142` progs — **-375 calls vs. baseline `576`**!).
     - Mobile Iso: **`157` calls** (`87.6k` tris, `142` progs — **-4 calls vs. baseline `161`**!).
   - **Mobile Toque (`390×844 @2x`):** `15 / 15` botões visíveis `>= 44px` (`0` violações), `0` sobreposições (`mobile_3p_after.png`).
   - **Console:** **`0` errors, `0` warnings, `0` pageErrors** (Desktop e Mobile).

### 5.2 Tabela Detalhada da Rubrica v2 — Época 1 Pós-M1B

| # | Dimensão | Baseline | Pós-M1B | Δ | Cap KS | Diagnóstico Empírico Pós-M1B |
| :--- | :--- | ---: | ---: | ---: | :---: | :--- |
| D1 | Anatomia Humana 3D, Expressão e Retratos | 3.5 | **8.3** | `+4.8` | — | 8 arquétipos `CC0-1.0` `SkinnedMesh` (`<= 3` calls), paleta PBR fosca `16×1` cobrindo 14 campos + envelhecimento + óculos/barba + motorista skinado + retratos 3D `PortraitStudio3D` coesos. |
| D2 | Animação Esquelética e Locomoção | 2.5 | **8.5** | `+6.0` | — (`KS-A` **PASS**) | `0` NPCs congelados em Desktop Iso/3P/Porto Sol e Mobile (`43.4m` animado!), retargeting UAL 20 clipes com `0.0000m` de deslocamento pélvico, acoplamento de velocidade e pausa bit-a-bit. |
| D3 | Vida Urbana dos NPCs (Casas, Rotinas, Trabalhadores) | 2.2 | **2.2** | `0.0` | `KS-D` (`<=6.5`) | Escopo M3 (próxima entrega após M2). |
| D4 | Tráfego Realista, Pedestres em Calçadas/Faixas e Física | 3.2 | **3.2** | `0.0` | `KS-B`, `KS-C` (`<=6.5`) | Escopo M2 (próxima entrega). |
| D5 | Profundidade de Gameplay, Simulação de Vida e Economia | 6.0 | **6.0** | `0.0` | — | Escopo M5. |
| D6 | Câmeras e Controles (Iso / 3P *GTA* / 1P FPS & Cockpit) | 4.2 | **4.2** | `0.0` | `KS-E`, `KS-F`, `KS-G` (`<=6.5`) | Escopo M4. |
| D7 | Mundo 3D, Arquitetura, Interiores, Flora e Assets CC0/PBR | 4.8 | **5.3** | `+0.5` | — | Primeiros 9 assets `.glb` `CC0-1.0` (Meshopt) integrados e verificados; mundo/veículos/flora/mobília CC0 entram na M6. |
| D8 | Iluminação, Atmosfera, Clima e Pós-Processamento | 6.8 | **6.8** | `0.0` | — | Estável; HDRIs/PBR CC0 entram na M6. |
| D9 | UI/UX Editorial, Ergonomia Desktop e Mobile-First | 7.4 | **7.9** | `+0.5` | — | Retratos de busto 3D estilo *The Sims* no HUD/Nova Vida/Diálogos com atualização reativa; `15/15` botões mobile `>= 44px`. |
| D10 | Áudio, Soundscape e Game Feel | 6.6 | **6.6** | `0.0` | — | Escopo M6. |
| D11 | Performance, Otimização de Assets, Streaming e Estabilidade | 7.4 | **8.0** | `+0.6` | — | Menos draw calls em Iso (`260` desktop / `157` mobile) e 3P (`201`) mesmo com 100% dos NPCs skinados e animados; `USE_SKINNING` pré-aquecido; `0` console errors/warnings. |
| D12 | Arquitetura, Pureza do Core, Testes e Higiene | 8.2 | **8.7** | `+0.5` | — (`KS-H` **PASS**) | `packages/core` intocado (`0` mudanças); `46/46` suítes web (`292` testes) + `55/55` core verdes; teste real nos GLBs empacotados; `ASSET_LICENSES.md` e `INVARIANTS.md` atualizados. |

- **Polimento Rodada 2 (M1B — 4× P1 + 1× P2 resolvidos e verificados ao vivo em `<StrictMode>`):**
  - `P1-1` (`portraitStudio3d.ts`): mantida ação `idle` ativa durante `renderer.render()` (movendo `stopAllAction`/`uncacheRoot` para o `finally`), eliminando 100% do T-pose nos retratos 3D.
  - `P1-2` (`characterGeometry.ts`, `characterAssets.ts`, `characterBuilder3d.ts`, `portraitStudio3d.ts`): barba/cavanhaque/bigode (`beard`/`stubble`/`mustache`) esculpidos diretamente sobre os vértices medidos da mandíbula/queixo Quaternius (zero clipping em retratos e 3P).
  - `P1-3` (`characterAnimator3d.ts`, `characterBuilder3d.ts`): solver em espaço de personagem para `UpperArmR`/`LowerArmR`/`HandR` + flexão de dedos ao segurar guarda-chuva (cotovelo flexionado para frente/cima com pegada no cabo e haste vertical, eliminando o desvio lateral de 90°).
  - `P1-4` (`portraitRenderer.ts`, `portraitStudio3d.ts`): rastreamento por instância (`subscribedStudio`) com invalidação de cache, re-inscrição pós-`disposeSharedPortraitStudio3D()` em React `<StrictMode>` e descarte dos clones de `preloadCharacterAssets()`.
  - `P2` (`buzz` / `bald` feminino): `CharacterHair` oculto para `buzz` com calota craniana ajustada (`buildQuaterniusBuzzCapGeometry`), fechando o crânio sem furos em `buzz` e `bald`.

---

## 6. Época 2 — Pós-M2A + M2B (`v3.44.0` — Faixas Unificadas, Pedestres em Calçadas, Tráfego Ackermann & Direção Progressiva)

- **Data da auditoria:** `2026-12-30` (Rodada 3 — endurecimento completo de deadlocks multi-cidade/multi-horário e telemetria QA por fatia física)
- **Veredito:** **`EPOCH_2_PASS`** (**`KS-A`, `KS-B`, `KS-C` e `KS-H` RESOLVIDOS / PASS**; todos os 4 Kill-Switches de escopo M3–M4 permanecem abertos de forma honesta: `KS-D` em M3 e `KS-E`/`KS-F`/`KS-G` em M4 — embora o probe automatizado pontual em `player_home` tenha registrado `wallClipDetected = false`, `KS-E` permanece explicitamente ATIVO até a correção visual de câmera 3P em interiores na M4)
- **Média aritmética (12 dimensões):** `82.5 / 12 =` **`6.88 / 10.0`** (`+0.57` sobre Pós-M1B `6.31`, `+1.65` sobre Baseline `5.23`) | **Nota mínima:** **`2.2 / 10.0` (D3 — escopo M3)**
- **Ambiente ao vivo:** Vite `v6.4.6` (`http://127.0.0.1/?qa=1`), Python `3.12.16` + Playwright `1.65.2` + Chromium `1255` (`ANGLE / SwiftShader Vulkan 1.3.0`, WebGL 2.0), Desktop `1280×720` (`dpr=1`) + Mobile `390×844` (`dpr=2`, touch).
- **Artefatos de evidência (fora do git):** `/home/antigravity/.gemini/jetski/scratch/teamwork_tmp/precious_qa/v2_epoch2_r3_after/` (`live_qa_report.json`, `contact_sheets/anim_desktop_iso.png`, `contact_sheets/anim_desktop_3p.png`, `contact_sheets/anim_mobile_iso.png`, `contact_sheets/cameras_and_cutaway.png`, `contact_sheets/mobile_ergonomics.png`, `e2e_t1_t2_f10_f11/e2e_report.json`).

### 6.1 Evidências Dinâmicas Medidas Ao Vivo (Antes vs. Depois — `KS-B` & `KS-C` Encerrados)

1. **Simulação Contínua de 60s de Tráfego & Pedestres (`v2_epoch2_r3_after/live_qa_report.json` P2 — 60,02s reais, 51 amostras QA sob telemetria por fatia física):**
   - **Tráfego (`599` observações de veículos):**
     - Caranguejo lateral (`lateralRatio > 0.35`): **`0 / 599` (`0,00%`)** (vs. `219 / 1.223 = 17,91%` no Baseline!).
     - Deslizamento lateral parado (`movingSidewaysWhileStopped`): **`0 / 599` (`0,00%`)** (vs. `122` no Baseline!).
     - Invasões de calçada (centro + 4 cantos OBB por modelo): **`0 / 599` (`0,00%`)**.
     - Travamentos/deadlocks (`stuckSeconds > 8.0s`): **`0 / 599`** (**`max_stuck_seconds = 5,50s`**), com `TRAFFIC_DEADLOCK_SECONDS = 12.0` exclusivamente fora de tela (`dist > TRAFFIC_DEADLOCK_OFFSCREEN_DIST = 26` tiles) e **`0` stuck-despawns** na matriz completa de 60s (`GameEngine` completo com carro estacionado + NPCs em faixas) nas 3 cidades × seeds (`qa-traffic-1`, `m2b-alpha`, `m2b-beta`) × horários (`08:30`, `12:00`, `18:00`) × velocidades (`1x`/`2x`/`20x`) × passos (`dt = 1/60, 0.05, 0.10, 0.25`, `maxStuck <= 7,60s`).
     - Razão lateral máxima medida ao vivo: **`max_lateral_ratio = 0,0694`** (redução de **1.189×** frente aos `82,5` do Baseline!).
     - **→ `KS-B` ENCERRADO (PASS)!**
   - **Pedestres & Faixas Canônicas (`1.122` observações):**
     - Conformidade em calçada/praça/interior/faixa: **`1.122 / 1.122` (`100,0%` >= `95%`)**, **`0` jaywalking** (vs. `92,35%` e `21` no asfalto no Baseline!).
     - Erro máximo de alinhamento Core↔3D das faixas de pedestres: **`0,000 m`** (vs. `53,4742 m` no Baseline!).
     - **→ `KS-C` ENCERRADO (PASS)!**
2. **Suíte Opaque-Box E2E Tiers 1 & 2 (`F10, F11`, `e2e_t1_t2_f10_f11/e2e_report.json`):**
   - **Tier 1 (`T1-F10..T1-F11`):** **`10 / 10 PASS`** (`100%`, `KS-B: PASS`).
   - **Tier 2 (`T2-F10..T2-F11`):** **`10 / 10 PASS`** (`0 FAIL`, `0 ERROR` — `T2-F10-01..05` **`5/5 PASS`** incluindo `T2-F10-02` e `T2-F10-05` em **`20x` sob SwiftShader** com telemetria por fatia física `TrafficSliceObserver` → `QaTelemetryTracker.recordTrafficSlice` sem relaxar nenhum limiar de `KS-B`; `T2-F11-01..05` **`5/5 PASS`** incluindo `T2-F11-04` após correção cirúrgica de seletor para `<button class="settings-row">` e `T2-F11-05` mobile `carHealth=0%`).
   - *(Tier 1 & Tier 2 `F8` e `F9` mantidos `20/20 PASS` com `KS-C: PASS` e `0` regressões.)*
3. **Regressão Zero em `KS-A`, Performance, Áudio, Pausa & Console (`v2_epoch2_r3_after/live_qa_report.json` P1 + P4):**
   - **Animação (`KS-A` PASS):** `0` NPCs congelados em Desktop Iso (`anim_desktop_iso.png`), Desktop 3P (`anim_desktop_3p.png`) e Mobile Iso (`anim_mobile_iso.png`); `12/12` NPCs em movimento articulando (`30` únicos amostrados, `player_max_limb_delta = 6,1215 rad`).
   - **Estabilidade de Memória GPU em 60s:** `geometries = 382..387`, `textures = 181..185`, `programs_max = 144`, `active_calls = 307` (`202` main), `paused_calls = 0` com **`pause_freeze_diff = 0,0` (`exact_file_match: true`)**.
   - **Áudio Real (`AnalyserNode`):** `contextState: "running"`, `masterRms: 0,007946`, `masterPeak: 0,014505` ativo (`breeze`, `vehicle_engine`) e **`0,0` exato na pausa**.
   - **Console & Rede:** **`0` console errors, `0` warnings, `0` pageErrors, `0` HTTP errors** (Desktop e Mobile).
   - **Achado Honesto de Ergonomia Mobile P2 (`mobile_ergonomics.png`):** Desktop (`17/17`) e Mobile Iso/3P (`13/13`) passaram com `0` sobreposições; em `Mobile Driving Pedals` (`390×844`), `car_touch_audit` registrou `1` sobreposição pré-existente de `24×24px` entre `Colocar cinto de segurança` e `Esconder mini mapa` (catalogada para limpeza de HUD em M4/M6).
   - **CI Gates (`KS-H` PASS):** `pnpm typecheck`, `pnpm lint`, `pnpm test` (`105/105` arquivos, `642/642` testes — `58` core [`344`] + `47` web [`298`]) e `pnpm build` (`PWA 32 entries`) **100% verdes**.

### 6.2 Tabela Detalhada da Rubrica v2 — Época 2 Pós-M2A/M2B (`v3.44.0` — Rodada 3)

| # | Dimensão | Pós-M1B | Pós-M2B | Δ | Cap KS | Diagnóstico Empírico Pós-M2B (Rodada 3) |
| :--- | :--- | ---: | ---: | ---: | :---: | :--- |
| D1 | Anatomia Humana 3D, Expressão e Retratos | 8.3 | **8.3** | `0.0` | — | Mantido sem regressão (8 arquétipos `CC0-1.0` + `PortraitStudio3D`). |
| D2 | Animação Esquelética e Locomoção | 8.5 | **8.6** | `+0.1` | — (`KS-A` **PASS**) | `0` NPCs congelados, `12/12` articulando (`6,12 rad`), espera natural na guia de faixas e desobstrução rápida de grupos em faixas. |
| D3 | Vida Urbana dos NPCs (Casas, Rotinas, Trabalhadores) | 2.2 | **2.2** | `0.0` | `KS-D` (`<=6.5`) | Escopo M3 (próxima entrega). |
| D4 | Tráfego Realista, Pedestres em Calçadas/Faixas e Física | 3.2 | **8.5** | `+5.3` | — (`KS-B`, `KS-C` **PASS**) | `0/599` caranguejo (`maxLateralRatio 0,0694`), `0` parados de lado, `0` calçadas, `0` deadlocks (`maxStuck 5,50s` ao vivo; `<= 7,60s` e `0` stuck-despawns em 33/33 cenários multi-cidade/multi-seed/multi-horário/multi-dt com `TRAFFIC_DEADLOCK_SECONDS = 12.0` off-screen `dist > 26`), `100%` pedestres (`1.122/1.122`), `0,000m` erro de faixas, 16 semáforos, controlador de cruzamentos com exclusão mútua de conversões, telemetria por fatia física (`1x..20x`), setas `LOD0`/`LOD1` e direção *GTA* progressiva. Modelos PBR CC0 de carros entram na M6. |
| D5 | Profundidade de Gameplay, Simulação de Vida e Economia | 6.0 | **6.0** | `0.0` | — | Escopo M5. |
| D6 | Câmeras e Controles (Iso / 3P *GTA* / 1P FPS & Cockpit) | 4.2 | **4.6** | `+0.4` | `KS-E`, `KS-F`, `KS-G` (`<=6.5`) | Direção manual progressiva em teclado/toque (micro-correções `80ms`, guinada rodoviária controlada `~80°/s`, contra-esterço); `KS-E` (enquadramento 3P em interiores), `KS-F` (mãos 1P) e `KS-G` (cutaway `1/4`) permanecem abertos para M4. |
| D7 | Mundo 3D, Arquitetura, Interiores, Flora e Assets CC0/PBR | 5.3 | **5.6** | `+0.3` | — | Faixas 3D unificadas (`0,000m`), coroamento de rodovia, 16 postes semafóricos e setas âmbar `LOD1`; assets CC0 de mundo/veículos/flora entram na M6. |
| D8 | Iluminação, Atmosfera, Clima e Pós-Processamento | 6.8 | **6.8** | `0.0` | — | Estável; HDRIs/PBR CC0 entram na M6. |
| D9 | UI/UX Editorial, Ergonomia Desktop e Mobile-First | 7.9 | **7.9** | `0.0` | — | Desktop (`17/17`) e Mobile Iso/3P (`13/13`) limpos; overlap `24×24px` em `Mobile Driving Pedals` (cinto × fechar minimapa) anotado para M4/M6. |
| D10 | Áudio, Soundscape e Game Feel | 6.6 | **6.8** | `+0.2` | — | `AnalyserNode` ativo (`RMS 0,007946`, `0,0` pausado) e game feel de direção significativamente mais suave; ambiências de interiores e `PannerNode` 3D entram na M6. |
| D11 | Performance, Otimização de Assets, Streaming e Estabilidade | 8.0 | **8.2** | `+0.2` | — | Memória estável em 60s (`382..387` geoms, `144` programas máx., `307` calls ativos, `0` na pausa), `0` console/page/HTTP errors; telemetria por fatia zero-alloc (`TrafficManager.getSliceTelemetry()`). |
| D12 | Arquitetura, Pureza do Core, Testes e Higiene | 8.7 | **9.0** | `+0.3` | — (`KS-H` **PASS**) | `packages/core` 100% puro e determinístico; `105/105` suítes (`642` testes) verdes; **`20/20`** E2E Tier 1/2 `F10–F11` verdes (`10/10` T1 + `10/10` T2); `INVARIANTS.md`, `changelogData.ts` (`v3.44.0`) e `QUALITY_LOG.md` atualizados. |

---

## 7. Época 3 — Pós-M3 (`v3.45.0` — Cidade Viva em 2 Camadas, Casas Reais, Funcionários em Todos os 15 Estabelecimentos e Vida Social)

- **Data da auditoria:** `2027-01-01`
- **Veredito:** **`EPOCH_3_PASS`** (**`KS-A`, `KS-B`, `KS-C`, `KS-D` e `KS-H` RESOLVIDOS / PASS**; os 3 Kill-Switches de escopo M4 permanecem abertos de forma honesta: `KS-E` [mantido explicitamente ATIVO até o polimento visual de 3P interior na M4 mesmo com `wallClipDetected === false` no probe pontual], `KS-F` e `KS-G`)
- **Média aritmética (12 dimensões):** `90.1 / 12 =` **`7.51 / 10.0`** (`+0.63` sobre Pós-M2B `6.88`, `+2.28` sobre Baseline `5.23`) | **Nota mínima:** **`4.6 / 10.0` (D6 — escopo M4)**
- **Ambiente ao vivo:** Vite `v6.4.6` (`http://127.0.0.1/?qa=1`), Python `3.12.16` + Playwright `1.65.2` + Chromium `1255` (`ANGLE / SwiftShader Vulkan 1.3.0`, WebGL 2.0), Desktop `1280×720` (`dpr=1`) + Mobile `390×844` (`dpr=2`, touch).
- **Artefatos de evidência (fora do git):** `/home/antigravity/.gemini/jetski/scratch/teamwork_tmp/precious_qa/epoch3_m3_r2_final/` (`live_qa_report.json`, `live_qa_summary.md`, `contact_sheets/interiors_4hour_audit.png`, `contact_sheets/anim_desktop_iso.png`, `contact_sheets/anim_desktop_3p.png`, `contact_sheets/anim_mobile_iso.png`, `contact_sheets/cameras_and_cutaway.png`, `contact_sheets/mobile_ergonomics.png`) e `/home/antigravity/.gemini/jetski/scratch/teamwork_tmp/precious_qa/epoch3_m3_r2_e2e_t1/e2e_report.json`.

### 7.1 Evidências Dinâmicas Medidas Ao Vivo (Antes vs. Depois — `KS-D` Encerrado)

1. **Auditoria de Interiores em 4 Horários (`epoch3_m3_r2_final/live_qa_report.json` P3 + `contact_sheets/interiors_4hour_audit.png` — 100% NPCs físicos em `isInteriorFloorTile`, zero macro-faking):**
   - **`08:30` (Vila Aurora — `openCommercialEmptyCount = 0`):** `market_building:16,4` (`2` funcionários, `1` cliente), `bakery:24,6` (`2` funcionários, `1` cliente), `cafe:18,27` (`2` funcionários, `1` cliente), `civic_hall:31,7` (`2` funcionários, `1` cliente), `gas_station:42,11` (`2` funcionários, `1` cliente); todas as `8` casas vizinhas ocupadas contabilizadas estritamente sob `residents` (`workers = 0` mesmo durante café da manhã/cozinha residencial).
   - **`12:30` (Porto Sol — `openCommercialEmptyCount = 0`):** `work_building:232,26` (`1` funcionário, `1` cliente), `clinic:249,23` (`1` funcionário, `1` cliente), `office_plaza:258,24` (`1` funcionário, `1` cliente), `market_building:232,44` (`1` funcionário, `1` cliente), `cafe:258,56` (`1` funcionário, `1` cliente) — com turnos secundários em pausa escalonada de almoço `12:00–13:00` sem nunca esvaziar o atendimento!
   - **`16:00` (Serra Verde — `openCommercialEmptyCount = 0`):** `bookstore:122,202` (`1` funcionário, `1` cliente), `cafe:156,218` (`2` funcionários, `1` cliente), `civic_hall:164,218` (`2` funcionários, `1` cliente), `market_building:158,240` (`2` funcionários, `1` cliente), `gas_station:190,174` (`2` funcionários, `1` cliente).
   - **`22:30` (`home_interior`):** **`6` moradores fisicamente dormindo dentro de casas vizinhas próximas** (`neighbor_house:10,4`: `2`, `neighbor_house:3,21`: `2`, `neighbor_house:3,27`: `2`) mais plantonista 24h em `gas_station:42,11` (`1` funcionário), com zero desaparecimento artificial em `at_home` (vs. `15/15` comércios vazios e `0` moradores em casa no Baseline!).
   - **Hidratação Natural em Fronteiras de Relógio/Turnos (`M3-ADV-01` encerrado):** testes determinísticos comprovam `0` comércios vazios na progressão natural `step()` `06:50 → 08:40` nas 3 cidades com jogador parado, `0` lacunas de transição de turno em `06:55 → 07:03` e `18:50 → 19:30` (incluindo jogador parado e andando dentro da `clinic:249,23` 24h) e reidratação imediata ao acordar de sono real-time `20x` (`23:30 → 08:30`, sem `fastForwardActiveAction`).
   - **→ `KS-D` ENCERRADO (PASS)!**
2. **Suíte Opaque-Box E2E Tier 1 (`F12–F15`):**
   - **Tier 1 (`T1-F12-01..T1-F15-05`, `epoch3_m3_r2_e2e_t1/e2e_report.json`):** **`20 / 20 PASS` (`100%`, `0 FAIL`, `0 ERROR`, `186,55s`, `KS-D: PASS`)** — incluindo `T1-F14-01..05` (todos os 9 arquétipos comerciais nas 3 cidades + clientes internos às `16:00`), `T1-F13-01..05` (`schedule.ts` re-exportado e moradores em casa às `22:30`) e `T1-F15-02` (`conversing_npc` em `animatedNpcSamples` às `12:30`).
3. **Regressão Zero em `KS-A`, `KS-B`, `KS-C`, `KS-H`, Performance, Áudio, Pausa & Console (`epoch3_m3_r2_final/live_qa_report.json` P1 + P2 + P4):**
   - **Animação (`KS-A` PASS):** `0` NPCs congelados em Desktop Iso (`anim_desktop_iso.png`), Desktop 3P (`anim_desktop_3p.png`) e Mobile Iso (`anim_mobile_iso.png`); `11/11` NPCs em movimento articulando (`21` únicos amostrados, `player_max_limb_delta = 5,8554 rad`, `npc_max_limb_delta = 6,2787 rad`), com grupos `conversing_npc` visíveis na calçada em `cameras_and_cutaway.png`.
   - **Tráfego (`KS-B` PASS — 60,15s, `49` amostras, `566` obs):** `0` caranguejo (`max_lateral_ratio = 0,0378`), `0` deslizando parado, `0` invasões de calçada, `0` deadlocks (`max_stuck_seconds = 6,5s`).
   - **Pedestres (`KS-C` PASS — `1.666` obs):** **`1.666 / 1.666` (`100,0%` >= `95%`)**, `0` jaywalking, `crosswalk_alignment_max_err_m = 0,000 m`.
   - **Performance & Pausa (`INV-SIM-01`):** `active_calls = 291` (`191` main — redução de `-16` draw calls vs. Epoch 2 mesmo com `MAX_ACTIVE_NPCS = 34` graças ao culling de NPCs em prédios fechados não-ativos), `paused_calls = 0`, **`pause_freeze_diff = 0,0` (`exact_file_match: true`)**, memória estável em 60s (`geometries = 205..221`, `textures = 123..127`, `programs_max = 142`).
   - **Áudio Real (`AnalyserNode`):** `contextState: "running"`, `masterRms: 0,008788`, `masterPeak: 0,012621` ativo (`breeze`, `vehicle_engine`) e **`0,0` exato na pausa**.
   - **Console & Rede:** **`0` console errors, `0` warnings, `0` pageErrors, `0` HTTP errors** (Desktop e Mobile). *(Overlap pré-existente `24×24px` em `Mobile Driving Pedals` permanece catalogado para M4/M6.)*
   - **CI Gates (`KS-H` PASS):** `pnpm typecheck`, `pnpm lint`, `pnpm test` (`106/106` arquivos, `657/657` testes — `59` core [`354`] + `47` web [`303`]) e `pnpm build` (`PWA 32 entries`) **100% verdes** (inclusive executados dentro do Protocolo 4 `--check-ci`).

### 7.2 Tabela Detalhada da Rubrica v2 — Época 3 Pós-M3 (`v3.45.0`)

| # | Dimensão | Pós-M2B | Pós-M3 | Δ | Cap KS | Diagnóstico Empírico Pós-M3 |
| :--- | :--- | ---: | ---: | ---: | :---: | :--- |
| D1 | Anatomia Humana 3D, Expressão e Retratos | 8.3 | **8.3** | `0.0` | — | Mantido sem regressão (8 arquétipos `CC0-1.0` + `PortraitStudio3D`). |
| D2 | Animação Esquelética e Locomoção | 8.6 | **8.8** | `+0.2` | — (`KS-A` **PASS**) | Novos estados `browse`, `lie_sleep`, `sit_talk`, `work_counter`/`work_desk`/`cook`, precedência de locomoção contra *foot-sliding*, acessórios carregados (`bag`, `cup`, `tray`) e guarda-chuva estritamente externo (`!npc.buildingId`); `0` congelados. |
| D3 | Vida Urbana dos NPCs (Casas, Rotinas, Trabalhadores) | 2.2 | **8.6** | `+6.4` | — (`KS-D` **PASS**) | Simulação em 2 camadas (`schedule.ts` + `interiorStations.ts` + `socialGroups.ts`), `15/15` comércios com funcionários físicos em `08:30`/`12:30`/`16:00` + tempestade + plantão 24h em `clinic`/`gas_station`, hidratação natural em fronteiras de relógio/turnos e reidratação ao acordar de sono real-time `20x`, clientes internos reais, `108` casas habitadas à noite (`6` dormindo no raio às `22:30`, fim do `at_home`), portas automáticas transitórias, luzes ambientes e grupos `conversing_npc`. Ciclo semanal/eventos entram em M5 e murmúrio espacial em M6. |
| D4 | Tráfego Realista, Pedestres em Calçadas/Faixas e Física | 8.5 | **8.5** | `0.0` | — (`KS-B`, `KS-C` **PASS**) | Zero regressão com 34 NPCs + interiores: `0/566` caranguejo (`maxLateralRatio 0,0378`), `0` calçadas/deadlocks, `1.666/1.666` (`100%`) pedestres, `0,000m` erro de faixas, separação particionada por prédio e guarda pós-A* anti-jaywalk. |
| D5 | Profundidade de Gameplay, Simulação de Vida e Economia | 6.0 | **6.2** | `+0.2` | — | `door_knock` sensível aos moradores reais, diálogos contextuais por atividade/turno, restauração do expediente pós-diálogo e reidratação da cidade ao acordar de sono/trabalho (tanto em fast-forward quanto em tempo real); necessidades expandidas e empregos ativos entram na M5. |
| D6 | Câmeras e Controles (Iso / 3P *GTA* / 1P FPS & Cockpit) | 4.6 | **4.6** | `0.0` | `KS-E`, `KS-F`, `KS-G` (`<=6.5`) | Escopo M4 (próxima entrega): `KS-E` (3P interior), `KS-F` (mãos 1P) e `KS-G` (cutaway `1/4`) permanecem abertos. |
| D7 | Mundo 3D, Arquitetura, Interiores, Flora e Assets CC0/PBR | 5.6 | **5.9** | `+0.3` | — | Interiores povoados em todos os 15 comércios e casas, portas abrindo/fechando com NPCs e âncoras de luz interna adicionadas a `office_plaza`, `civic_hall`, `gas_station` e `neighbor_house`; assets CC0 de mundo/mobília/veículos entram na M6. |
| D8 | Iluminação, Atmosfera, Clima e Pós-Processamento | 6.8 | **7.0** | `+0.2` | — | Iluminação ambiente transitória `npcLitRooms` acendendo casas ocupadas e comércios abertos ao entardecer/noite sem poluir o pool de luzes nem o save; HDRIs/PBR CC0 entram na M6. |
| D9 | UI/UX Editorial, Ergonomia Desktop e Mobile-First | 7.9 | **7.9** | `0.0` | — | Changelog `v3.45.0` (`01/01/2027`) editorial em PT-BR impecável; overlap pré-existente `24×24px` em `Mobile Driving Pedals` mantido catalogado para M4/M6. |
| D10 | Áudio, Soundscape e Game Feel | 6.8 | **6.8** | `0.0` | — | `AnalyserNode` ativo (`RMS 0,008788`, `0,0` na pausa); ambiências espaciais por comércio/multidão entram na M6. |
| D11 | Performance, Otimização de Assets, Streaming e Estabilidade | 8.2 | **8.3** | `+0.1` | — | `291` calls ativos (`191` main, abaixo dos `307` da Época 2!), `0` calls na pausa (`0,0` pixel diff), otimizações de hot-loop em `collision.ts`/`npcManager.ts`/`fastForwardActiveAction` (`2,5×` mais rápido), `0` console/page/HTTP errors. |
| D12 | Arquitetura, Pureza do Core, Testes e Higiene | 9.0 | **9.2** | `+0.2` | — (`KS-H` **PASS**) | `packages/core` 100% puro (`interiorStations.ts`, `schedule.ts`, `socialGroups.ts` via `index.ts`); `106/106` suítes (`657` testes) verdes incluindo provas de honestidade física de `KS-D`, classificação residencial-primeiro em `qaDiagnostics3d.ts` e regressão de fronteiras naturais `M3-ADV-01`; E2E T1 `20/20` (`KS-D` PASS); `INVARIANTS.md`, `changelogData.ts` (`v3.45.0`, `01/01/2027`) e `QUALITY_LOG.md` atualizados. |





