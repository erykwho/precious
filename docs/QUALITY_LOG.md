# QUALITY_LOG.md — Registro Contínuo de Qualidade Steam (**Precious**)

Este documento acompanha a evolução iterativa de **Precious** rumo à qualidade visual, física, sonora, arquitetural e de experiência de jogo de um título indie comercial pronto para publicação na Steam.

---

## 1. Protocolo de Evolução e Gate Estrito de Conclusão

O trabalho ocorre em **Épocas Iterativas** sequenciais e coordenadas na branch `main` (sempre via PRs dedicados com `pnpm typecheck`, `pnpm lint`, `pnpm test` e `pnpm build` verdes), seguindo a rubrica de 10 dimensões abaixo (notas de `0.0` a `10.0`).

- **Princípio Anti-Afoiteza:** verificações técnicas verdes são apenas o **piso mínimo** — nunca critério de encerramento. Cada Época ataca profundamente os 1 a 2 gargalos de menor nota.
- **Avaliação Adversarial Obrigatória:** em toda Época, um Crítico/QA independente roda o jogo ao vivo em navegador real nos viewports **Desktop (`1280×720`)** e **Mobile (`390×844 @2x`, toque)**, captura screenshots reais e aplica a pergunta:
  > *"Se isso estivesse na página da Steam hoje, pareceria um jogo indie comercial ou um projeto amador?"*
- **Gate Estrito de Conclusão (todas as condições simultâneas):**
  1. Mínimo de **10 Épocas completas** registradas neste log.
  2. **Todas as 10 dimensões com nota `>= 9.0 / 10.0`** comprovada por inspeção visual ao vivo (screenshots recentes desktop + mobile) aprovada pelo Crítico/QA Adversarial.
  3. Uma **Época final dedicada exclusivamente a Auditoria + Polimento** com **zero defeitos críticos ou de aspecto amador** no jogo rodando ao vivo.

### Referência da Rubrica (0.0 – 10.0)

1. **Personagens 3D e Animação Humana**
2. **Mundo 3D, Materiais e Escala Urbana**
3. **Iluminação, Atmosfera, Clima e Pós-Processamento**
4. **Câmeras (Iso / 3ª / 1ª Pessoa) + Cockpit 3D** *(inclui bloqueio estrito da isométrica no carro)*
5. **Física, Direção e Colisão de Veículos**
6. **Profundidade de Gameplay e Loop Viciante**
7. **UI/UX Editorial e Apresentação Comercial**
8. **Áudio e Game Feel**
9. **Performance e Estabilidade**
10. **Saúde Arquitetural e Cobertura**

---

## 2. Tabela Evolutiva de Notas

| Época | Build / Ref | 1. Pers. | 2. Mundo | 3. Luz/Clima | 4. Câmeras | 5. Física | 6. Gameplay | 7. UI/UX | 8. Áudio | 9. Perf. | 10. Arq. | Média | Veredito |
| :--- | :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | :--- |
| **Época 1 — Baseline** | `main` @ `9c347ae` (`v3.0.0`) | 1.8 | 2.5 | 2.8 | 3.0 | 4.2 | 5.5 | 3.8 | 3.0 | 4.5 | 5.5 | **3.7** | **VETO** |
| **Época 1 — Pós-Correção** | `main` @ `31470f0` (PR #86, #87) | 5.6 | 2.5 | 3.1 | 3.1 | 4.2 | 5.9 | 3.9 | 3.0 | 5.0 | 5.9 | **4.2** | **EPOCH_1_PASS** *(VETO geral)* |
| **Época 2 — Pós-Correção** | `main` @ `f4068fc` (PR #88, #89, #90) | 5.9 | 5.1 | 3.5 | 3.4 | 4.9 | 6.0 | 4.0 | 3.0 | 5.6 | 7.2 | **4.9** | **EPOCH_2_PASS** *(VETO geral)* |
| **Época 3 — Pós-Correção** | `main` @ `a45f8b0` (PR #91, #92) | 5.9 | 6.1 | 6.4 | 3.5 | 5.0 | 6.0 | 3.8 | 3.4 | 4.7 | 7.4 | **5.2** | **EPOCH_3_PASS** *(VETO geral)* |
| **Época 4 — Pós-Correção** | `main` @ `539314a` (PR #93, #94) | 6.1 | 6.2 | 7.1 | 6.1 | 5.1 | 6.1 | 3.6 | 3.6 | 4.5 | 7.6 | **5.6** | **EPOCH_4_PASS** *(VETO geral)* |
| **Época 5 — Pós-Correção** | `main` @ `5b89d1b` (PR #95, #96) | 6.1 | 6.1 | 7.3 | 6.5 | 5.1 | 6.3 | 7.4 | 3.8 | 5.4 | 7.8 | **6.2** | **EPOCH_5_PASS** *(VETO geral)* |
| **Época 6 — Pós-Correção** | `main` @ `30619b1` (PR #97, #98) | 6.4 | 5.8 | 7.6 | 7.1 | 6.6 | 6.5 | 7.5 | 4.0 | 5.1 | 8.0 | **6.5** | **EPOCH_6_PASS** *(VETO geral)* |
| **Época 7 — Pós-Correção** | `main` @ `03bfbb2` (PR #99, #100, `v3.10.0`) | 6.4 | 5.8 | 7.7 | 7.3 | 7.2 | 6.8 | 7.8 | 7.2 | 5.1 | 8.3 | **7.0** | **EPOCH_7_PASS** *(VETO geral)* |
| **Época 8 — Pós-Correção** | `main` @ `f5638f1` (PR #101–#106, `v3.11.0–v3.16.0`) | 6.6 | 6.6 | 7.9 | 8.0 | 7.7 | 7.6 | 8.3 | 7.7 | 4.8 | 8.4 | **7.4** | **EPOCH_8_PASS** *(VETO geral)* |
| **Época 9 — Pós-Correção** | `main` @ `8221332` (PR #107–#115, `v3.17.0–v3.25.0`) | 6.9 | 7.4 | 8.3 | 8.3 | 7.9 | 7.6 | 8.6 | 7.7 | 7.0 | 8.4 | **7.81** | **EPOCH_9_PASS** *(VETO geral)* |
| **Época 10 — Pós-Correção** | `main` @ `e02f48c` (PR #116–#119, `v3.26.0–v3.29.0`) | 7.7 | 7.9 | 8.7 | 8.5 | 8.0 | 8.0 | 9.0 | 7.8 | 7.6 | 8.9 | **8.21** | **EPOCH_10_PASS** *(VETO geral)* |
| **Época 11 — Pós-Correção** | `main` @ `d5e0179` (PR #120–#123, `v3.30.0–v3.33.0`) | 8.3 | 8.4 | 8.6 | 8.9 | 8.2 | 8.6 | 9.1 | 8.1 | 8.1 | 9.0 | **8.53** | **EPOCH_11_PASS** *(VETO geral)* |
| **Época 12 — Pós-Correção** | `main` @ `ce851a5` (PR #124, `v3.34.0`) | 8.5 | 8.8 | 8.8 | 9.1 | 8.3 | 8.7 | 9.2 | 8.2 | 8.5 | 9.1 | **8.72** | **EPOCH_12_PASS** *(VETO geral)* |
| **Época 13 — Pós-Correção** | `main` @ `070df75` (PR #125, `v3.35.0`) | 8.7 | 9.1 | 9.1 | 9.2 | 8.5 | 8.9 | 9.3 | 8.2* | 8.7 | 9.2 | **8.89** | **EPOCH_13_PASS** *(VETO geral)* |
| **Época 14 — Auditoria Final** | `main` @ `6cb6a76` (PR #126, `v3.36.0`) | 8.8 | 9.3 | 9.3 | 9.3 | 8.9 | 9.2 | 9.5 | 8.2* | 8.5 | 9.2 | **9.02** | **EPOCH_14_PASS_WITH_P2_REGRESSION** *(VETO geral)* |
| **Época 15 — Remoção da Regressão de Shaders & Polimento Final** | `main` @ `43b3fa6` (PR #127, `v3.37.0`) | 8.8 | 9.3 | 9.4 | 9.3 | 9.0 | 9.3 | 9.5 | 8.2* | 8.8 | 9.3 | **9.09** | **EPOCH_15_PASS** *(VETO geral)* |
| **Época 16 — Pré-Aquecimento Cirúrgico, Calhas, Logs Limpos & Close-Ups** | `main` @ `81211de` (PR #128, `v3.38.0`) | 8.9 | 8.9 | 9.4 | 9.3 | 9.0 | 9.3 | 9.5 | 8.2* | 8.9 | 9.3 | **9.07** | **EPOCH_16_PASS_WITH_NEW_P1_FINDS** *(VETO geral)* |
| **Época 17 — Cercas/Muros 90°, Telhados L/U/T, Desobstrução & Polimento** | `main` @ `f9fc2c6` (PR #129, `v3.39.0`) | 8.9 | 8.6 | 9.4 | 9.3 | 9.0 | 9.3 | 9.5 | 8.2* | 8.9 | 9.3 | **9.04** | **EPOCH_17_PASS_WITH_NEW_P1_FINDS** *(VETO geral)* |
| **Época 18 — Empenas SV, Arcos, Telhados de Pátio, NPCs & Balizadores** | `main` @ `49ed14e` (PR #130, `v3.40.0`) | 8.9 | 8.9 | 9.4 | 9.3 | 9.0 | 9.3 | 9.5 | 8.2* | 8.9 | 9.3 | **9.07** | **EPOCH_18_PR18A_PASS_WITH_NEW_POLISH_FINDS** *(VETO geral)* |
| **Época 19 — Limpeza Final de Colisões, Rodapés & Cantos SV** | `main` @ `9edb3bd` (PR #131, `v3.41.0`) | 8.9 | 9.1 | 9.4 | 9.3 | 9.0 | 9.3 | 9.5 | 8.2* | 8.9 | 9.3 | **9.09** | **EPOCH_19_PR19A_PASS** *(0 P0 / 0 P1; VETO geral)* |

---

## 3. Época 1 — Baseline (`main` @ `9c347ae`, `v3.0.0`)

- **Veredito:** **`VETO`**
- **Média aritmética:** `36.6 / 10 = 3.66` → **`3.7 / 10.0`**
- **Data da auditoria:** `2026-12-24`
- **Pasta de evidências:** `teamwork_tmp/precious_qa/epoch1_before/` (50 screenshots PNG inspecionados + JSONs `metrics_desktop.json`, `metrics_desktop_p2.json`, `metrics_mobile.json`, `metrics_real_fixtures.json`, `metrics_fixtures.json`).

### 3.1 Resposta Obrigatória — Página da Steam

> *"Se isso estivesse na página da Steam hoje, pareceria um jogo indie comercial ou um projeto amador?"*
>
> **Pareceria um projeto estudantil / protótipo amador de fim de semana em Unity/Three.js — eu pediria reembolso em menos de 10 minutos se tivesse pago qualquer valor por ele.**
>
> Os screenshots mostram personagens que parecem bonecos quadrados de Roblox/Minecraft (torso de caixa com retângulo vermelho colado, braços de cilindro desconectados, barba de tijolo flutuando, mãos em 1ª pessoa como dois blocos de papelão, NPCs carregando guarda-chuvas enfiados de lado nas costas), um carro azul que é literalmente um tijolo de Playmobil sem dano externo visível mesmo a 38–65% HP, um cockpit de papelão preto com uma barra preta flutuante tampando o para-brisa (totalmente injogável no mobile, cobrindo ~65% da tela), fumaça feita de octógonos cinzas chapados, sombras serrilhadas por uso de API removida do Three.js (`PCFSoftShadowMap`), UI com cara de dashboard SaaS genérico (fonte do sistema + emojis Unicode) e bugs gritantes como botões sobrepostos, modais cortados, câmera atravessando paredes e retrato do HUD mostrando uma pessoa completamente diferente do avatar 3D.

### 3.2 Ambiente de Teste

| Item | Valor |
| :--- | :--- |
| SO / Shell | Linux (`bash`) |
| Servidor Dev | Vite `v6.4.6` (`pnpm --filter @precious/web dev --strictPort --host 127.0.0.1`) |
| Automação | Python `3.12.16` + Playwright `1.65.2` |
| Navegador | Chromium `headless_shell-1255` (`ANGLE / SwiftShader Vulkan 1.3.0`) |
| Contexto WebGL | `WebGL 2.0 (OpenGL ES 3.0 Chromium)`, `contextLost: false` |
| Viewports | Desktop `1280×720` (`dpr=1`) e Mobile `390×844` (`dpr=2`, `has_touch=True`, `is_mobile=True`) |
| Nota de alcançabilidade | Sob carga SwiftShader, `20x` avançou apenas ~9 min de jogo em 4.5s reais (~2 min/s). Sem controles dev de tempo/clima/teleporte na `v3.0.0`, o interior de `player_home` (`10:00 clear`) e a cena noturna com tempestade (`23:15 storm`, `intensity 0.95`, `carHealth 38`, `windshield 22`) foram capturados via fixtures de save isoladas (`r01`–`r06`). |

### 3.3 Rubrica Detalhada da Época 1 — Baseline

| # | Dimensão | Nota | Justificativa com Base em Screenshots |
| :--- | :--- | ---: | :--- |
| 1 | **Personagens 3D e Animação Humana** | **1.8 / 10** | Bonecos em primitivas rígidas: torso caixa com faixa vermelha chapada, braços cilíndricos desconectados, pernas palito, barba de tijolo flutuando e olhos de ponto preto sem sobrancelhas/boca/orelhas (`d05b_3p_walk_south.png`, `m04_foot_3p_joystick.png`). Mãos em 1ª pessoa são blocos quadrados (`d06_clean_1p.png`, `f03_interior_1p.png`, `r03_interior_1p.png`). Guarda-chuvas cravados de lado nas costas/quadril dos NPCs (`r04_night_storm_car_3p.png`, `r05_night_storm_cockpit.png`, `r06_night_storm_foot_iso.png`). **Bug P0:** retrato do HUD ≠ avatar 3D após "Nova Vida" em Desktop (`d03`/`d05b`) e Mobile (`m02`→`m03`/`m04`). |
| 2 | **Mundo 3D, Materiais e Escala Urbana** | **2.5 / 10** | Primitivas sem textura PBR: carros tijolo, árvores pirulito (`d09_car_3p_chase.png`), placas de rua verdes em branco (`d06_clean_1p.png`), ATM/vending de caixas chapadas (`d12_car_collision_impact.png`, `d12c_car_cockpit_after_crash.png`), toldo do Mercado flutuando sem suportes (`d12`), emendas visíveis de grama (`d06_clean_1p.png`), manchas abruptas de tijolo no reboco (`d03_clean_iso.png`), colinas verdes vazias (`d05`, `d06`). Interior (`r01_interior_iso.png`) com fogão cubo preto, geladeira caixa cinza e piso xadrez cru; teto em 3P mostra telhas vermelhas invertidas (`r02_interior_3p.png`). Zero diferenciação 3D clara entre as 3 cidades. |
| 3 | **Iluminação, Atmosfera, Clima e Pós-Processamento** | **2.8 / 10** | Warning em runtime por uso de `PCFSoftShadowMap` removido no `three@0.188.0`, com fallback e **shadow acne diagonal serrilhado sob beirais** (`d04_clean_3p.png`, `f02_interior_3p.png`, `r02_interior_3p.png`). Céu liso sem nuvens, sol/lua, estrelas, bloom ou SSAO. Às `23:15 storm` (`r04`, `r05`, `r06`) com faróis ligados (`💡 [L]`): zero cones volumétricos, zero poças/reflexos molhados, chuva em riscos brancos de `1px`, pontinhos brancos no para-brisa (`r05`), **octógonos cinza chapados** como fumaça do motor e círculos amarelos como faíscas (`d12`). Lâmpada interna estourando o teto (`r02`). |
| 4 | **Câmeras (Iso / 3ª / 1ª Pessoa) + Cockpit 3D** | **3.0 / 10** | **PASS** no bloqueio estrito da isométrica no carro. **FALHAS:** câmera 3P atravessa a parede externa da casa (`d05_3p_orbited_side.png`). Cockpit Desktop (`d10`, `d12c`, `r05`) tem **barra preta flutuando no meio do para-brisa**, painel de papelão, retrovisor retangular cinza, marcha `P` divergindo de `N`, zero mãos/portas/limpadores. **Cockpit Mobile (`m07_car_1p_cockpit.png`) é injogável** (~65% da tela ocupada). Em 1P diante de portas, o viewport vira uma chapa marrom lisa (`m05_foot_1p.png`, `f03_interior_1p.png`). Botão `↺` aparece na câmera padrão (`d03`, `m03`) por divergência `35°` vs `30°`. |
| 5 | **Física, Direção e Colisão de Veículos** | **4.2 / 10** | Colisão real registrou zonas (`front: 62.3`, `engine: 71.4`, `windshield: 75.3`), 1 prop destruído e trauma sem cinto com trinca no para-brisa (`d12c`). **Porém:** zero dano externo visual na lataria em `38%–65% HP` (`d12b`, `r04`); caminhão de entrega colide/atravessa o carro estacionado logo no spawn (`d03c`, `m03`) e forma filas travadas (`d09`, `m06`); log reporta `-11 saúde` enquanto save gravou `94` (`-6`) e `carHealth` `80.655` vs HUD `65%` (segundo impacto + autosave atrasado). Auditoria estática também apontou sinal de deriva centrífuga invertido, amortecimento `exp(-14h)` matando spin-out e dessincronia desgaste/`damageZones`. |
| 6 | **Profundidade de Gameplay e Loop Viciante** | **5.5 / 10** | Base sólida verificada ao vivo: 3 cidades (`Vila Aurora 260`, `Porto Sol 420`, `Serra Verde 300`), CareerHub, inventário, portas/correio/tranca/porta-malas/luzes e toast de marco (`"Primeira Reserva"` em `r01`). Fragilidades: `"Acender Luz (Sala)"` continua oferecido com luz já acesa (`r02`), ausência de controles dev de tempo/clima/teleporte, economia rasa de 1 emprego, multas sem cobrança coercitiva, exploit em entregas infinitas e marco `road_trip` bloqueado (auditoria de core). |
| 7 | **UI/UX Editorial e Apresentação Comercial** | **3.8 / 10** | Boa hierarquia no menu principal (`d01`, `m01`) e controles móveis de direção bem dimensionados (`m06`, `>= 48px`). **Defeitos severos:** estética genérica Tailwind/SaaS (`system-ui` + emojis Unicode), **`CameraCompass` sobrepõe botão `Iso` (`23×39px` desktop, `21×39px` mobile)**, **`Iso` fica acima do texto do Onboarding (`m02b`)**, **`ContextActionBar` vaza à direita (`r:394>390`) atrás do dock (`44×30px`) e do `×` do MiniMap (`44×8px`) (`m03`/`m04`)**, botões `Auto/Sempre/Oculto` têm **`28px` (`< 44px`)**, texto `"2 dedos: girar e inclinar"` não corresponde a gesto real, mapa mundial com cara de MS Paint (`d08d`) e scrim escuro demais no menu (`d01`, `m01`). |
| 8 | **Áudio e Game Feel** | **3.0 / 10** | *(Ressalva honesta: Chromium headless rodou com `--mute-audio`; zero audição acústica ao vivo.)* Game feel visual fraco (fumaça octogonal, faíscas circulares, sem marcas de pneu/estilhaços visíveis na batida, locomoção rígida). Auditoria estática identificou motor em dente-de-serra único, derrapagem sem loop, ausência de chiado de hidrante e falta de abafamento passa-baixa na cabine. |
| 9 | **Performance e Estabilidade** | **4.5 / 10** | **Saúde de runtime limpa:** `0` pageerrors, `0` console errors, `0` falhas de rede, `contextLost: false`, persistência save/reload confirmada. **Defeitos:** warning repetido de `PCFSoftShadowMap` em todo boot; tempos altos sob SwiftShader CPU (causando timeout de `25s` em `d15`); hardware GPU 60 FPS ainda não comprovado; leaks de rigs NPC/tráfego/armas sem dispose e corrida de autosave atrasado no reload. |
| 10 | **Saúde Arquitetural e Cobertura** | **5.5 / 10** | Núcleo `packages/core` exemplar em pureza (zero DOM/browser/`Math.random`/`Date.now`), `339/339` testes verdes. Dívida técnica relevante: `22.821` linhas legadas de PixiJS 2D (`engine/` + `assets/` + 30 PNGs), monolitos (`engine.ts` 6.035 LOC, `styles.css` 3.929 LOC, `App.tsx` 1.697 LOC, `ThreeWorldRenderer.ts` 924 LOC), divergência `isoMath.ts 30°` vs `cameraController.ts 35°` e ausência de ferramentas dev de QA. |

### 3.4 Bloqueio Estrito da Câmera Isométrica no Carro

- **Desktop `1280×720`:** **`PASS`** (`inCar: true`, `compassInCar: 0`, `isoEverEntered: false`). Sequência: `enter → 3ª P. → V → Cockpit → V → 3ª P. → V → Cockpit → C → 3ª P. → botão → Cockpit → botão → 3ª P.`.
- **Mobile `390×844`:** **`PASS`** (`isoSeen: false`). Sequência: `tap_0 → 3ª P. → tap_1 → Cockpit → tap_2 → 3ª P. → tap_3 → Cockpit`.
- **Reload dentro do carro:** iniciou em `3ª P.` (não vazou para Isométrica).

### 3.5 Saúde de Console, Warnings e Rede

- `pageerrors`: **`0`**
- `console.error`: **`0`**
- Requisições falhas: **`0`**
- **`console.warning` (repetido em todo boot/reload):**
  ```text
  THREE.WebGLShadowMap: PCFSoftShadowMap has been removed. Using PCFShadowMap instead.
  ```

### 3.6 Medições de Frame Time (SwiftShader Vulkan CPU)

> **Ressalva:** medições capturadas em Chromium headless usando rasterização em software **SwiftShader Vulkan CPU** (sem GPU dedicada). Não representam FPS real em GPU, mas evidenciam custo relativo e picos (`>700ms–1s`).

| Cenário | Viewport | Frames | Delta Médio | Delta Máx | FPS Est. (SwiftShader) |
| :--- | :--- | ---: | ---: | ---: | ---: |
| A pé — Isométrica (padrão) | `1280×720` (`dpr=1`) | 6 | `341.65 ms` | `716.6 ms` | **`2.93 FPS`** |
| A pé — 3ª Pessoa | `1280×720` (`dpr=1`) | 2 | `566.65 ms` | `1083.3 ms` | **`1.76 FPS`** |
| A pé — Isométrica (padrão) | `390×844` (`dpr=2`) | 6 | `288.8 ms` | `733.4 ms` | **`3.46 FPS`** |

### 3.7 Top 8 Piores Defeitos da Época 1 (Por Severidade)

1. **[CRÍTICO / P0] Avatar 3D ≠ Retrato do HUD após "Nova Vida" + Anatomia de Boneco + Guarda-chuvas de Lado**
   - *Evidências:* `m02_new_life_preview.png`, `m03_foot_iso.png`, `m04_foot_3p_joystick.png`, `d03_clean_iso.png`, `d05b_3p_walk_south.png`, `f05_night_storm_cockpit.png`, `r04_night_storm_car_3p.png`, `r05_night_storm_cockpit.png`, `r06_night_storm_foot_iso.png`.
2. **[CRÍTICO / P0] Cockpit 3D Quebrado (Barra Preta no Para-brisa) e Injogável no Mobile (~65% obstruído)**
   - *Evidências:* `d10_car_1p_cockpit.png`, `d12c_car_cockpit_after_crash.png`, `r05_night_storm_cockpit.png`, `m07_car_1p_cockpit.png`.
3. **[CRÍTICO / P0] Overlaps / Clipping Severos de UI e Touch Targets `< 44px`**
   - *Evidências:* `d03c_camera_compass_open.png` (`23×39px`), `m03b_compass_open.png` (`21×39px`), `m02b_onboarding.png` (`Iso` sobre o texto), `m03_foot_iso.png`/`m04_foot_3p_joystick.png`/`m05_foot_1p.png` (`ContextActionBar` `r:394>390`, dock `44×30px`, MiniMap `×` `44×8px`), `m08b_modal_settings.png` (`Auto/Sempre/Oculto` com `28px`).
4. **[MAJOR / P1] Zero PBR / IBL / Céu / Pós-Processamento + Warning `PCFSoftShadowMap` e Shadow Acne**
   - *Evidências:* `d04_clean_3p.png`, `r02_interior_3p.png`, `r04_night_storm_car_3p.png`, `r05_night_storm_cockpit.png`, `r06_night_storm_foot_iso.png`, `d12_car_collision_impact.png`.
5. **[MAJOR / P1] Câmera 3P Atravessa Parede da Casa e 1P Bloqueada em Porta Lisa**
   - *Evidências:* `d05_3p_orbited_side.png`, `f03_interior_1p.png`, `r03_interior_1p.png`, `m05_foot_1p.png`.
6. **[MAJOR / P1] Arquitetura, Veículos, Props e Interiores com Aspecto de Protótipo / Blocos**
   - *Evidências:* `d03_clean_iso.png`, `d06_clean_1p.png`, `d09_car_3p_chase.png`, `d12_car_collision_impact.png`, `r01_interior_iso.png`, `r02_interior_3p.png`, `d08d_modal_world_map.png`.
7. **[MAJOR / P1] Tráfego Colide com Carro Estacionado no Spawn + Desync de Log/Dano/Autosave/Marcha (`P` vs `N`)**
   - *Evidências:* `d03c_camera_compass_open.png`, `d09_car_3p_chase.png`, `m03_foot_iso.png`, `m06_car_3p_controls.png`, `d12_car_collision_impact.png`, `d12b_car_after_crash.png`.
8. **[MINOR / P2] Identidade Editorial Genérica + Bússola `↺` Falsa (`35°` vs `30°`) + Ausência de Ferramentas Dev de QA**
   - *Evidências:* `d01_main_menu.png`, `d03_clean_iso.png`, `d08_modal_career_hub_settled.png`, `d08d_modal_world_map.png`, `d13_settings_dev_mode.png`.

---

## 4. Época 1 — Pós-Correção (`main` @ `31470f0`, PR #86 + PR #87)

- **Veredito da Época 1:** **`EPOCH_1_PASS`** *(salto visual inegável nos personagens humanos, retratos sincronizados, guarda-chuvas verticais, `0` warnings no console e ferramentas Dev de QA operacionais — liberado para avançar para a **Época 2**).*
- **Veredito Geral Steam-Ready:** **`VETO`** *(Média: **`4.2 / 10.0`**, **`+0.56`** sobre o baseline `3.7 / 10.0` — ainda distante do gate `>= 9.0 / 10.0`.)*
- **Data da auditoria:** `2026-12-24`
- **Pasta de evidências:** `teamwork_tmp/precious_qa/epoch1_after/` (**55 PNGs** inspecionados + JSONs `metrics_chars.json`, `metrics_world_car.json`, `metrics_seeds.json`, `metrics_final_gaps.json`, `metrics_mobile_car.json`).
- **PRs entregues na Época 1:**
  - **PR #86 (`55a3830`, `chore/epoch1-quality-log-and-qa-tools`):** criação deste `QUALITY_LOG.md`, migração de `THREE.PCFSoftShadowMap` para `THREE.PCFShadowMap` e controles determinísticos de QA no Modo Dev (`devSetTimeOfDay`, `devAdvanceHour`, `devSetWeather`, `devTeleport`).
  - **PR #87 (`31470f0`, `feat(3d): overhaul human characters, upright umbrella, portrait sync & 1P hands`):** reformulação anatômica 3D `1:7.25`, sincronização retrato ↔ avatar, guarda-chuvas verticais com cabo em J e mãos 1P esculpidas com `clearDepth()`.

### 4.1 Resposta Obrigatória — Página da Steam

> *"Se isso estivesse na página da Steam hoje, pareceria um jogo indie comercial ou um projeto amador?"*
>
> **Ainda pareceria claramente um projeto amador em estágio pré-alpha / protótipo acadêmico — não pronto para venda na Steam.**
>
> Os **personagens** deram um salto enorme e deixaram de ser bonecos de blocos: agora possuem proporção humana estilizada (`1:7.25`), sincronizam 100% com o retrato em todas as seeds testadas, seguram guarda-chuvas na vertical com brilho úmido, exibem mãos esculpidas com relógio em 1ª pessoa no desktop e rodam com `0` erros e `0` warnings. Porém o mundo ao redor ainda denuncia protótipo: carro tijolo azul sem dano externo, cockpit com barra preta flutuante (e ~65% obstruído no mobile), rodovia zigue-zague em *Serra Verde*, parede frontal ausente em *Porto Sol*, tráfego colidindo com o carro estacionado, chuva noturna sem cones de farol nem poças refletivas, câmera 3P atravessando paredes e sobreposições de UI (`Multas $30` × `1 ferimento`, `CameraCompass` × `Iso`, `Iso` acima do Onboarding, `Trancar Porta` cortado no mobile).

### 4.2 Tabela Comparativa Antes vs Depois (10 Dimensões — 0.0 a 10.0)

| # | Dimensão | Antes (`9c347ae`) | Depois (`31470f0`) | Delta | Evidência / Justificativa |
| :--- | :--- | ---: | ---: | ---: | :--- |
| 1 | **Personagens 3D e Animação Humana** | 1.8 | **5.6** | **+3.8** | **Salto principal:** humanos `1:7.25`, sync 100% retrato ↔ avatar em 5 seeds + mobile, guarda-chuvas verticais com cabo em J, mãos 1P esculpidas com relógio (`e1a_d02c`, `e1a_d04b`, `e1a_d08_s9`, `e1a_m04`). Pendências: ombros "ombreira", tocos sem braços no busto do motorista (`e1a_m07b_real_car_cockpit`), pele brilhosa na tempestade e mãos 1P cortadas fora do FOV no mobile (`e1a_m05`). |
| 2 | **Mundo 3D, Materiais e Escala Urbana** | 2.5 | **2.5** | **0.0** | Fora do escopo da Época 1. Novos teleportes expuseram defeitos graves: escada zigue-zague em *Serra Verde* (`e1a_d06e`), parede frontal ausente/telhado flutuante em *Porto Sol* (`e1a_d06d`), carro tijolo azul, árvores pirulito, fogão cubo preto, ATM caixa preta, toldo flutuante e teto de telhas invertidas. |
| 3 | **Iluminação, Atmosfera, Clima e Pós-Processamento** | 2.8 | **3.1** | **+0.3** | Warning `PCFSoftShadowMap` **100% eliminado** (`0` warnings!). Ainda há manchas serrilhadas de shadow-acne sob beirais, e faltam bloom, IBL, sky dome/nuvens/estrelas, cones volumétricos de farol às `23:15` e poças refletivas. |
| 4 | **Câmeras (Iso / 3ª / 1ª Pessoa) + Cockpit 3D** | 3.0 | **3.1** | **+0.1** | Bloqueio estrito da isométrica no carro **`PASS`** (Desktop/Mobile/Reload) e `clearDepth()` evita clipping das mãos 1P no desktop. Falhas graves persistem: câmera 3P atravessa paredes, câmera do menu presa dentro da casa, barra preta flutuante no cockpit, `P` vs `N`, cockpit mobile ~65% obstruído, mãos 1P fora do FOV mobile e `↺` falsa na Iso `35°`. |
| 5 | **Física, Direção e Colisão de Veículos** | 4.2 | **4.2** | **0.0** | Batida aciona trauma (`-24 saúde`), trinca no para-brisa, `HP 79%` e multa `$30`. Sem dano externo visível na lataria; caminhão continua atingindo o carro estacionado no spawn, há clipping lateral entre veículos e filas bumper-to-bumper. |
| 6 | **Profundidade de Gameplay e Loop Viciante** | 5.5 | **5.9** | **+0.4** | Ferramentas Dev QA (`06:00`/`12:00`/`17:30`/`23:15`, `+1h` virando Dia 2, 4 climas e 6 teleportes seguros) funcionando ao vivo e marco `"Viajante do Vale"` acionado (`e1a_d06e`). Restam `"Acender Luz (Sala)"` com luz acesa, teleporte `Porto Sol` atrás do ponto de ônibus e `Meu Carro` atrás do porta-malas. |
| 7 | **UI/UX Editorial e Apresentação Comercial** | 3.8 | **3.9** | **+0.1** | Badges precisos de barba/bigode (`"Barba"`, `"Bigode"`, `"Barba por fazer"`) e controles Dev QA `36/36 >= 44px`. Overlaps severos permanecem: **`Multas $30` sobre `1 ferimento` (`e1a_d07c`–`f`)**, `CameraCompass` × `Iso`, `Iso` acima do Onboarding, `Trancar Porta` cortado no mobile (`right: 394 > 390`), `Auto`/`Sempre`/`Oculto` com `28px` (`< 44px`) e dica falsa `"2 dedos: girar e inclinar"`. |
| 8 | **Áudio e Game Feel** | 3.0 | **3.0** | **0.0** | Sem alterações (ressalva: `--mute-audio` em headless Chromium). |
| 9 | **Performance e Estabilidade** | 4.5 | **5.0** | **+0.5** | **`0` erros de console, `0` warnings, `0` pageerrors e `0` falhas de rede** nas 5 execuções (`contextLost: false`, save/reload OK). FPS em software SwiftShader caiu ligeiramente no desktop pela geometria humana mais rica; 60 FPS em GPU real segue sem comprovação. |
| 10 | **Saúde Arquitetural e Cobertura** | 5.5 | **5.9** | **+0.4** | Modularização limpa do PR #87 (`characterTextures.ts`, `characterGeometry.ts`, `characterAssets.ts`, `characterBuilder3d.ts`), zero edições em `packages/core`, `QUALITY_LOG.md` criado e CI verde. Dívida aberta: código legado 2D PixiJS (~22,8k LOC) e divergência `30°` vs `35°` *(ambos atacados no PR 2A da Época 2)*. |

**Média aritmética:** `42.2 / 10 = 4.22` → **`4.2 / 10.0`** *(Baseline: `36.6 / 10 = 3.66` → `3.7 / 10.0`; **Delta: `+0.56`**).*

### 4.3 Checklist de Verificações Aprovadas (PASS)

- **Sincronização Retrato ↔ Avatar 3D (P0):** **PASS** em 5 seeds desktop (`qa-seed-7`, `qa-seed-9`, `qa-seed-13`, `qa-seed-19`, `qa-seed-22`) + mobile (`qa-seed-9`), com labels exatos (`"Barba"`, `"Bigode"` + `"Óculos"`, `"Barba por fazer"`).
- **Guarda-chuvas Verticais na Chuva/Tempestade (P0):** **PASS** — jogador e NPCs seguram guarda-chuvas acima da cabeça com cabo em J na mão direita, varetas e brilho úmido.
- **Mãos 1P com `clearDepth()` (P0):** **PASS (com dívida de enquadramento)** — zero clipping contra portas/carros/paredes no desktop, dedos esculpidos, punho branco e relógio analógico (pendente: mangas cortadas no desktop e mãos fora do FOV no mobile `390×844`).
- **Console / Warnings / Rede:** **PASS** — `0` `pageerrors`, `0` `console.error`, `0` `console.warning` (`PCFSoftShadowMap` eliminado), `0` `failed_requests` nas 5 execuções.
- **Controles Dev QA (PR #86):** **PASS** — `36/36` botões `>= 44×44px` no Desktop e no Mobile; tempo, clima e 6 teleportes verificados ao vivo.
- **Bloqueio Estrito da Isométrica no Carro:** **PASS** — Desktop (`compass_in_car: 0`, `V`/`C`/botão alternando apenas `3ª P. ↔ Cockpit`, `iso_ever: false`), Mobile (`compass_in_car: 0`, `iso_ever: false`) e Reload dentro do carro (`3ª P.`).

### 4.4 Medições de Frame Time (SwiftShader Vulkan CPU)

> **Ressalva:** medições em Chromium headless com rasterização em software **SwiftShader Vulkan CPU** (sem GPU dedicada). 60 FPS em hardware GPU real permanece pendente.

| Cenário | Viewport | Antes Avg | Depois Avg | Delta Máx | FPS Est. (SwiftShader) |
| :--- | :--- | ---: | ---: | ---: | ---: |
| A pé — Isométrica (padrão) | `1280×720` (`dpr=1`) | `341.65 ms` | **`411.95 ms`** | `883.3 ms` | **`2.43 FPS`** (`-0.50`) |
| A pé — 3ª Pessoa | `1280×720` (`dpr=1`) | `566.65 ms` | **`658.25 ms`** | `1399.9 ms` | **`1.52 FPS`** (`-0.24`) |
| A pé — Isométrica (padrão) | `390×844` (`dpr=2`) | `288.80 ms` | **`291.50 ms`** | `633.4 ms` | **`3.43 FPS`** (`-0.03`) |

### 4.5 Top 7 Defeitos Remanescentes Priorizados (de `qa_epoch1_after/report.md`)

1. **[CRÍTICO / P0] Cockpit 3D quebrado (barra preta flutuando no para-brisa, `P` vs `N`, retrovisor plano) & injogável no mobile (~65% obstruído)** (`e1a_d07b`, `e1a_d07d`, `e1a_d07f`, `e1a_m07b_real_car_cockpit`).
2. **[CRÍTICO / P0] Overlaps / clipping severos de UI e touch targets `< 44px`** (`Multas $30` sobre `1 ferimento` em `e1a_d07c`–`f`, `CameraCompass` × `Iso`, `Iso` acima do Onboarding, `Trancar Porta` `right: 394 > 390` no mobile, `Auto`/`Sempre`/`Oculto` com `28px`, dica falsa `"2 dedos: girar e inclinar"`).
3. **[CRÍTICO / P0] Arquitetura, estradas e interiores de protótipo** (rodovia em escada zigue-zague em *Serra Verde*, parede frontal ausente/telhado flutuante em *Porto Sol*, carro tijolo azul sem dano externo, fogão cubo com 4 discos, ATM caixa preta, toldo flutuante, árvores pirulito e teto de telhas invertidas).
4. **[MAJOR / P1] Câmera 3P atravessa paredes (e câmera do menu presa dentro da casa) + mãos 1P cortadas no mobile / mangas cortadas no desktop** (`e1a_d02e`, `e1a_d06b`, `e1a_d08_s19_long_sq_preview`, `e1a_m05_foot_1p`, `e1a_d08_s9_1p_down`).
5. **[MAJOR / P1] Zero atmosfera / PBR noturno-chuvoso / pós-processamento + shadow-acne residual sob beirais** (sem bloom, IBL, sky dome/nuvens/estrelas, cones volumétricos de farol às `23:15`, poças refletivas nem gotas realistas no para-brisa).
6. **[MAJOR / P1] Tráfego colide com carro estacionado no spawn / clipping entre veículos / filas bumper-to-bumper** (`e1a_m03b`, `e1a_m07b`, `e1a_d04a`, `e1a_d04d`, `e1a_d07c`, `e1a_d07e`, `e1a_d07f`).
7. **[MINOR / P2] Polimento anatômico residual e inconsistências menores de teleporte/contexto/bússola** (ombros "ombreira"/tocos sem braços no busto do motorista, pele brilhosa na tempestade, esclera muito branca; `"Acender Luz (Sala)"` com luz acesa, teleporte `Porto Sol` atrás do ponto de ônibus, `Meu Carro` atrás do porta-malas e `↺` falsa na Iso `35°` — *bússola `35°`/`80°` unificada no PR 2A*).

---

## 5. Época 2 — Pós-Correção (`main` @ `f4068fc`, PR #88 + PR #89 + PR #90)

- **Veredito da Época 2:** **`EPOCH_2_PASS`** *(remoção do PixiJS legado, unificação `35°`/`80°` da câmera, arquitetura PBR das 3 cidades, rodovias spline suaves, mobiliário/cozinha esculpidos, veículos esculpidos com placas Mercosul e motoristas com braços/mãos segurando o volante entregaram saltos visuais e arquiteturais inegáveis, FPS melhorado em todos os benchmarks SwiftShader e `0` erros/warnings — liberado para avançar para a **Época 3**. **Regressão P1 registrada honestamente:** PR #89 introduziu uma vala/meio-fio escuro cortando lajes de calçada ao lado do carro do jogador, acostamento serrote em *Serra Verde*, asfalto com relevo exagerado e grama com pontinhos brancos — atacados imediatamente no PR 3A.)*
- **Veredito Geral Steam-Ready:** **`VETO`** *(Média aritmética: `48.6 / 10 = 4.86` → **`4.9 / 10.0`**, **`+0.64`** vs Época 1 Pós-Correção `4.22` (`4.2`) e **`+1.20`** vs Época 1 Baseline `3.66` (`3.7`) — ainda **4.1+ pontos abaixo** do gate `>= 9.0 / 10.0`.)*
- **Data da auditoria:** `2026-12-24`
- **Pasta de evidências:** `teamwork_tmp/precious_qa/epoch2_after/` (**40 PNGs** inspecionados: `29` desktop + `11` mobile; JSONs `metrics_suite_a.json`, `metrics_suite_a2.json`, `metrics_world_rest.json`, `metrics_suite_b2.json`, `metrics_night_reload.json`, `metrics_suite_c.json`, `metrics_reload.json`).
- **PRs entregues na Época 2:**
  - **PR #88 (`24a54f9`, `chore/epoch2-log-and-remove-legacy-pixi`):** fechamento da Época 1, unificação das constantes de câmera (`ISO_DEFAULT_YAW = 45°`, `ISO_DEFAULT_PITCH = 35°`, `ISO_MAX_PITCH = 80°`) em `worldCoords.ts`, extração de `BUILDING_MAP_COLORS` e remoção de `27.122` linhas do renderizador legado 2D PixiJS (`pixi.js` / `vendor-pixi` removidos, `123` módulos Vite vs `880`, precache PWA `-29,7%`).
  - **PR #89 (`fbde5f1`, `feat(3d): PBR world materials, 3-city architecture, smooth spline roads & prop overhaul`):** materiais PBR procedurais para o mundo, resolução cross-chunk de todas as edificações (restaurando paredes frontais de *Porto Sol*), rodovias spline suaves com pontes/acostamentos, árvores instanciadas com vento GPU, mobiliário completo (25 tipos incluindo cozinha esculpida) e placas/mobiliário urbano legíveis.
  - **PR #90 (`f4068fc`, `feat(3d): sculpted vehicles, shared GPU pool, damage zone visuals & armed driver bust`):** frota 3D esculpida (`compact_sedan`, `pickup`, `taxi`, `van`, `delivery_truck`) com placas Mercosul, rodas de liga leve, para-choques arredondados, pool GPU compartilhado, dano visual de vidro/painel `ENG` e **motoristas com braços e mãos contínuos segurando o volante** (zero tocos de bola).

### 5.1 Resposta Obrigatória — Página da Steam

> *"Se isso estivesse na página da Steam hoje, pareceria um jogo indie comercial ou um projeto amador?"*
>
> **Pareceria um projeto indie em pré-alpha promissor — evoluiu muito desde o protótipo de blocos da Época 1, mas ainda parece amador em screenshots de gameplay real e não está pronto para venda na Steam.**
>
> *Porto Sol* recuperou 100% das paredes frontais com revestimento em ardósia costeira, a rodovia em escada de *Serra Verde* virou asfalto curvo suave ao lado de um chalé de pedra e cedro, a cozinha em 1ª pessoa ganhou fogão/geladeira/armários/rodapés/pisos reais, os veículos têm placas legíveis (`AUR-1042`, `BRS-4820`) e motoristas com braços segurando o volante, o botão `↺` falso sumiu nos `35°` e o FPS em software subiu até 20%. Porém, o cockpit ainda exibe barra preta flutuando no para-brisa (`P` vs `N`, ~65% obstruído no mobile), a câmera 3P atravessa paredes e telhados, há vala/meio-fio cortando a calçada, o tráfego faz T-bone/clipping e estaciona em grama/calçada, a fumaça ainda são octógonos cinza chapados, a chuva noturna carece de IBL/bloom/nuvens/estrelas/poças e persistem sobreposições/alvos `< 44px` no HUD.

### 5.2 Tabela Comparativa E1 Base → E1 After → E2 After (10 Dimensões — 0.0 a 10.0)

| # | Dimensão | E1 Base (`9c347ae`) | E1 After (`31470f0`) | E2 After (`f4068fc`) | Delta (E1→E2) | Delta (Base→E2) | Evidência / Justificativa |
| :--- | :--- | ---: | ---: | ---: | ---: | ---: | :--- |
| 1 | **Personagens 3D e Animação Humana** | 1.8 | 5.6 | **5.9** | **+0.3** | **+4.1** | Tocos de bola do motorista **100% eliminados** (`e2a_d16`, `d18`, `d19`); retrato↔3D e guarda-chuvas verticais mantidos. Pendências: ombros "ombreira", esclera larga, cotovelo rígido no guarda-chuva, mãos 1P fora do FOV mobile e mangas cortadas no desktop. |
| 2 | **Mundo 3D, Materiais e Escala Urbana** | 2.5 | 2.5 | **5.1** | **+2.6** | **+2.6** | **Salto principal:** paredes de *Porto Sol* 100% restauradas (`e2a_d09`), rodovia curva suave em *Serra Verde* (`e2a_d11`), PBR em *Vila Aurora* (`e2a_d03`, `d05b`) e cozinha/móveis esculpidos (`e2a_d06`, `d08`, `d08b`). Dívidas: vala/meio-fio escuro cortando calçada (`d03`, `d13`–`d19`, `d22`–`d24`, `m04`, `m10`), acostamento serrote (`d11`), asfalto vulcanizado (`d16`, `d22`), grama com pontinhos brancos (`d04`), *Porto Sol* sem mar (`d10`), stub viário (`d05b`). |
| 3 | **Iluminação, Atmosfera, Clima e Pós-Processamento** | 2.8 | 3.1 | **3.5** | **+0.4** | **+0.7** | Shadow-acne sob beirais limpo (`e2a_d03`, `d05b`, `d09`); janelas acesas, arandelas e postes valorizam `23:15` storm (`e2a_d22`, `d24`). Faltam `PMREM` IBL, bloom seletivo, SSAO, sky dome com nuvens/sol/lua/estrelas/relâmpagos, poças refletivas, cones volumétricos de farol, chuva em riscos suaves e fumaça billboard (hoje octógonos cinza). |
| 4 | **Câmeras (Iso / 3ª / 1ª Pessoa) + Cockpit 3D** | 3.0 | 3.1 | **3.4** | **+0.3** | **+0.4** | Bloqueio estrito da Iso no carro **`PASS`** (Desktop/Mobile); `↺` falso eliminado nos `35°` (`e2a_d03`, `m04`); capô azul no cockpit. Graves: 4× clips 3P em parede/telhado (`d05c`, `d07`, `d10`, `d12`), barra preta no para-brisa, retrovisor plano, `P` vs `N`, cockpit mobile ~65% obstruído (`m11`) e 1P mobile sem mãos (`m07`). |
| 5 | **Física, Direção e Colisão de Veículos** | 4.2 | 4.2 | **4.9** | **+0.7** | **+0.7** | Frota esculpida com placas Mercosul, caçamba oca, táxi com luminoso, rodas de liga e pneus rentes ao solo (`e2a_d13`–`d16`, `d19`, `m05`, `m10`); vidro trincado e luz `ENG` em `35% HP` (`d20`, `d21`). Pendências: zero amassado externo em `35% HP`, tráfego bloqueando faixa/fazendo T-bone (`d15`–`d19`), carros na grama/calçada e divergência `dano 7%` vs `95%`. |
| 6 | **Profundidade de Gameplay e Loop Viciante** | 5.5 | 5.9 | **6.0** | **+0.1** | **+0.5** | Controles Dev QA operacionais, marco `"Viajante do Vale"` (`d11`) e save/reload `PASS` (`len=2824`). Pendências: teleporte atrás do ponto de ônibus/porta-malas, `"Acender Luz (Sala)"` em cutaway e falta seletor dev de tier veicular. |
| 7 | **UI/UX Editorial e Apresentação Comercial** | 3.8 | 3.9 | **4.0** | **+0.1** | **+0.2** | `↺` falso eliminado (`e2a_d03`, `m04`). Demais bugs intocados: `CameraCompass` × `Iso` (`80×44px`/`78×44px`), `Iso` sobre Onboarding (`m03`), `Trancar Porta` cortado (`right: 394 > 390`), `Auto`/`Sempre`/`Oculto` com `28px`, 36/36 botões `.dev-panel` com `43px` no mobile, dica falsa de 2 dedos e card SaaS escuro no menu. |
| 8 | **Áudio e Game Feel** | 3.0 | 3.0 | **3.0** | **0.0** | **0.0** | Sem mudanças (`--mute-audio` em headless Chromium). Fumaça octogonal e partículas circulares prejudicam game feel. |
| 9 | **Performance e Estabilidade** | 4.5 | 5.0 | **5.6** | **+0.6** | **+1.1** | **`0` erros, `0` warnings, `0` pageerrors e `0` falhas de rede em todas as 7 execuções!** FPS SwiftShader subiu em todos os benchmarks (Desktop Iso `2.43 → 2.76`, Desktop 3P `1.52 → 1.76`, Mobile Iso `3.43 → 4.29`). GPU real 60 FPS segue pendente. |
| 10 | **Saúde Arquitetural e Cobertura** | 5.5 | 5.9 | **7.2** | **+1.3** | **+1.7** | **`27.122` linhas de PixiJS 2D removidas**, `123` módulos Vite vs `880`, precache PWA `-29,7%`, câmera unificada (`35°`/`80°`), builders 3D modulares com pool compartilhado `userData.shared` e `packages/core` puro/determinístico. Dívida: `vehicleAssets3d.ts` (`2001` LOC), `worldTextures.ts` (`1508` LOC), `engine.ts`, `styles.css`, `App.tsx`. |

**Média aritmética:** `48.6 / 10 = 4.86` → **`4.9 / 10.0`** *(E1 Base `3.7` → E1 After `4.2` → E2 After `4.9`; **`+0.64`** vs E1 After, **`+1.20`** vs E1 Base).*

### 5.3 Checklist de Verificações Aprovadas (PASS)

- **Console / Warnings / Rede (`7` execuções):** **PASS** — `0` `pageerrors`, `0` `console.error`, `0` `console.warning`, `0` `failed_requests`, `contextLost: false`.
- **Performance SwiftShader (melhora universal após PR #88):** **PASS** — Desktop Iso `411.95 ms → 362.49 ms` (`2.43 → 2.76 FPS`, **`-12%`**), Desktop 3P `658.25 ms → 566.63 ms` (`1.52 → 1.76 FPS`, **`-14%`**), Mobile Iso `291.50 ms → 233.32 ms` (`3.43 → 4.29 FPS`, **`-20%`**). *(Ressalva: rasterização CPU SwiftShader; 60 FPS em GPU real ainda não comprovado.)*
- **`↺` falso removido na Iso padrão `35°` (PR #88):** **PASS** (`e2a_d03`, `e2a_m04`).
- **Paredes frontais de *Porto Sol* restauradas (PR #89):** **PASS** (`e2a_d09`).
- **Rodovia curva suave em *Serra Verde* + ponto de ônibus desobstruído (PR #89):** **PASS** *(dívida de acabamento no acostamento serrote em `e2a_d11`)*.
- **Cozinha/mobiliário esculpidos & veículos com placas Mercosul (PR #89 / #90):** **PASS** (`e2a_d06`, `d08`, `d08b`, `d13`–`d16`, `d19`, `m05`, `m10`).
- **Braços e mãos no busto do motorista (PR #90):** **PASS** — tocos de bola eliminados (`e2a_d16`, `d18`, `d19`).
- **Guarda-chuvas verticais na tempestade `23:15`:** **PASS** (`e2a_d22`, `d24`, `e2a_m09`).
- **Bloqueio estrito da câmera isométrica no carro:** **PASS** — Desktop e Mobile (`compass_in_car: 0`, `iso_ever: false`, alternando exclusivamente `3ª P. ↔ Cockpit`).
- **Save / Reload:** **PASS** (`saved: true`, `save_len: 2824`, `continue_visible: true`, `cam_after: "◈ Iso V"`).

### 5.4 Top 8 Defeitos Remanescentes (Direcionando a Época 3)

1. **[CRÍTICO / P0] Cockpit 3D quebrado (barra preta flutuando no para-brisa, `P` vs `N`, retrovisor plano) e injogável no mobile (~65% obstruído)** (`e2a_d18`, `d21`, `d23`, `m11`).
2. **[CRÍTICO / P0] Overlaps / clipping de UI e touch targets `< 44px` intocados na Época 2** (`CameraCompass` × `Iso`, `Iso` acima do Onboarding, `Trancar Porta` `right: 394 > 390`, `Auto`/`Sempre`/`Oculto` `28px`, `36/36` botões `.dev-panel` `43px` no mobile, `Multas $30` × `1 ferimento`, dica falsa de 2 dedos).
3. **[CRÍTICO / P0] Câmera 3P atravessa paredes e telhados (4× reproduzidos) + 1P mobile sem mãos** (`e2a_d05c`, `d07`, `d10`, `d12`, `m07`).
4. **[MAJOR / P1] Iluminação, clima e partículas amadoras** (zero `PMREM` IBL, bloom, SSAO, céu/nuvens/sol/lua/estrelas/raios, poças refletivas e cones volumétricos de farol; chuva palito `1px`, gotas em bolinhas e **fumaça em octógonos cinza**).
5. **[MAJOR / P1] Regressão de costura urbana (PR #89): vala/meio-fio escuro cortando calçada + acostamento serrote em *Serra Verde* + stub viário** (`e2a_d03`, `d05b`, `d11`, `d13`–`d19`, `d22`–`d24`, `m04`, `m10`) — *corrigido no PR 3A*.
6. **[MAJOR / P1] Tráfego em engavetamento/T-bone + carros na grama/calçada + zero amassado externo em `35% HP`** (`e2a_d05`, `d15`–`d20b`, `m05`).
7. **[MINOR / P2] Ambientação/materiais residuais em *Porto Sol*, *Vila Aurora* e *Serra Verde*** (*Porto Sol* sem mar/praia, colina lisa, casas gêmeas, muros soltos, asfalto vulcanizado e grama com pontinhos brancos — *asfalto e grama ajustados no PR 3A*).
8. **[MINOR / P2] Polimento anatômico residual e teleportes/contexto** (ombros "ombreira", esclera larga, cotovelo rígido no guarda-chuva, teleporte atrás do ponto de ônibus/porta-malas, `"Acender Luz (Sala)"` em cutaway e card SaaS escuro no menu).

---

## 6. Época 3 — Pós-Correção (`main` @ `a45f8b0`, PR #91 + PR #92)

- **Veredito da Época 3:** **`EPOCH_3_PASS`** *(com dívida explícita de calibração visual/perf do PR #92 levada para a Época 4: reflexos brancos estourados no teto dos carros sob postes, clarão branco acima da porta interna ao meio-dia, poças com borda leitosa parecendo seixos cinzas, lanternas traseiras rosa-coral chapadas, faróis do carro pouco visíveis atrás do tráfego e regressão de ~2× em SwiftShader 3P sem toggle de Bloom na UI. As entregas **PR #91** e **PR #92** geraram saltos visuais ao vivo inegáveis, `0` erros/warnings/pageerrors/falhas de rede, bloqueio estrito da isométrica no carro **`PASS`**, pausa congelando **`0.0%`** e save/reload **`PASS`**.)*
- **Veredito Geral Steam-Ready:** **`VETO`** *(Média aritmética: `52.2 / 10 = 5.22` → **`5.2 / 10.0`**, **`+0.36`** vs Época 2 Pós-Correção `4.86` [`4.9`] e **`+1.56`** vs Época 1 Baseline `3.66` [`3.7`] — ainda **3.8 pontos abaixo** do gate `>= 9.0 / 10.0`.)*
- **Data da auditoria:** `2026-12-24`
- **Pasta de evidências:** `teamwork_tmp/precious_qa/epoch3_after/` (**38 PNGs** inspecionados via `view_file`: `29` desktop + `9` mobile; JSONs `metrics_suite_a.json`, `metrics_suite_a2.json`, `metrics_suite_b2.json`, `metrics_suite_c2.json`, `metrics_reload.json`).
- **PRs entregues na Época 3:**
  - **PR #91 (`8329dbb`, `chore/epoch3-log-and-curb-fixes`):** fechamento da Época 2 neste log, eliminação da vala/meio-fio escuro na calçada (`115` tiles), acostamentos suaves com *alpha feather* em *Serra Verde*, acabamento de ponta viária, normal/rugosidade de asfalto sem efeito "lava" e suavização da grama.
  - **PR #92 (`a45f8b0`, `feat(3d): dynamic sky dome, PMREM IBL, selective bloom, wet weather & soft particles`):** sky dome Rayleigh/Mie com nuvens e estrelas redondas, `PMREM` IBL em buckets de 20 min, `EffectComposer` + `UnrealBloomPass` seletivo + `ViewmodelRenderPass` 1P, clima úmido GPU (chuva em fitas diagonais, poças com ondulações, respingos), fumaça billboard macia (zero octógonos!) e congelamento estrito na pausa (`INV-SIM-01`).

### 6.1 Resposta Obrigatória — Página da Steam

> *"Se isso estivesse na página da Steam hoje, pareceria um jogo indie comercial ou um projeto amador?"*
>
> **Em cenas abertas noturnas/tempestuosas e no pôr do sol isométrico (`d12`, `d14`, `d15`, `d16a`, `d22`), já começou a flertar com um indie atmosférico de verdade — mas no conjunto das screenshots de gameplay ainda parece um projeto amador em pré-alpha e eu NÃO compraria na Steam hoje.**
>
> A dupla **PR #91 + PR #92** entregou um salto visual brutal: vala preta na calçada **100% eliminada**, acostamento serrote de *Serra Verde* suavizado em fita de cascalho, asfalto/grama orgânicos, céu com gradiente Rayleigh + nuvens + névoa de montanha (`06:00`, `12:00`, `17:30`), estrelas redondas finas à noite, `MERCADO`/janelas/arandelas acendendo com bloom seletivo e halos no chão, tempestade com fitas de chuva diagonais (zero estrelas vazando nas nuvens!) + asfalto molhado + guarda-chuvas em pé, **fumaça volumosa macia a 35% HP (zero octógonos cinzas!)**, mãos 1P nítidas no `ViewmodelRenderPass` e pausa congelando **`0.0%`**. Porém, o Cockpit 3D segue quebrado (barra preta flutuando, `P` vs `N`, ~65% bloqueado no mobile), há **novo P0 de UI (`♦ Iso V` cobrindo 70% de `🩹 1 ferimento` em `d16a`)**, 3P dentro de casa atravessa a porta (`d10b`), 1P mobile mostra chapa marrom sem mãos (`m05`), zero dano externo em `35%`/`67% HP`, engavetamentos de tráfego e efeitos novos do PR #92 exigindo calibração (glare no teto/parede, poças leitosas, lanternas rosa-coral, poste estourado e custo ~2× em SwiftShader 3P).

### 6.2 Tabela Comparativa E1 Base → E1 After → E2 After → E3 After (10 Dimensões — 0.0 a 10.0)

| # | Dimensão | E1 Base (`9c347ae`) | E1 After (`31470f0`) | E2 After (`f4068fc`) | E3 After (`a45f8b0`) | Delta (E2→E3) | Evidência ao Vivo (`epoch3_after/`) |
| :--- | :--- | ---: | ---: | ---: | ---: | ---: | :--- |
| 1 | **Personagens 3D e Animação Humana** | 1.8 | 5.6 | 5.9 | **5.9** | **0.0** | Sync retrato↔3D, busto do motorista com braços e guarda-chuvas verticais mantidos (`d02`, `d15`, `d16a`, `d21`, `m02`, `m07`, `m08`). Pendências: ombros "ombreira" (`d04`, `m04`), esclera larga (`m01`), punho azul-cinza vs jaqueta escura (`d07` vs `d09`) e mãos 1P fora do FOV mobile (`m05`). |
| 2 | **Mundo 3D, Materiais e Escala Urbana** | 2.5 | 2.5 | 5.1 | **6.1** | **+1.0** | **PR #91 PASS:** vala/meio-fio na calçada **100% eliminada** (`d02`, `d03b`, `d10`, `d13`, `d15`, `d17`, `d22`, `m02`, `m08`), acostamento serrote em *Serra Verde* eliminado (`d04`, `d04b`), asfalto liso e grama orgânica. Pendências: pontas retas de asfalto, *Porto Sol* sem mar (`d05`, `d05b`), muros soltos, colina lisa, ATM preto (`d16a`, `d21`), listras na geladeira (`d11`). |
| 3 | **Iluminação, Atmosfera, Clima e Pós-Processamento** | 2.8 | 3.1 | 3.5 | **6.4** | **+2.9** | **PR #92 salto principal:** sky dome Rayleigh + nuvens + névoa (`d04`, `d06`, `d08`, `d18`, `d22`, `m08`), estrelas redondas (`d12`), zero estrelas na tempestade (`d14`, `m07`), bloom seletivo + halos (`MERCADO`, `TAXI`, arandelas, postes), chuva em fitas + ondulações + pólen, **fumaça macia sem octógonos** (`d16a`–`d19`), pausa `0.0%` diff. Dívidas: glare branco no teto (`d12`, `d14`), clarão branco acima da porta às `12:00` (`d11`), poças leitosas (`d15`, `d16a`), lanternas rosa-coral (`d12`, `d14`), poste estourado (`d14`), cones de farol fracos (`d12`, `d14`). |
| 4 | **Câmeras (Iso / 3ª / 1ª Pessoa) + Cockpit 3D** | 3.0 | 3.1 | 3.4 | **3.5** | **+0.1** | `ViewmodelRenderPass` **`PASS`** (mãos 1P nítidas fora e dentro de casa em `d09`, `d11`); bloqueio estrito da Iso no carro **`PASS`** (Desktop/Mobile). P0s para Época 4: Cockpit (barra preta, `P` vs `N`, retrovisor cinza, bolinhas "neve", ~65% bloqueado no mobile em `d19`, `d20`, `m09`), 3P dentro de casa saindo pela porta (`d10b`), 1P mobile chapa marrom sem mãos (`m05`). |
| 5 | **Física, Direção e Colisão de Veículos** | 4.2 | 4.2 | 4.9 | **5.0** | **+0.1** | Colisão registrou `Impacto sem cinto! Você se feriu (-19 saúde).` + `67% HP` + `99%` combustível + `1 ferimento` (`d21`) e fumaça macia em `35% HP` (`d17`–`d19`). Pendências: zero amassado/risco externo em `35%`/`67% HP`, engavetamentos frontais (`d12`, `d14`–`d16a`, `d20`), carros sobre faixa/calçada (`d12`, `d14`, `d18`, `d19`) e clipping com poste pós-batida (`d21`). |
| 6 | **Profundidade de Gameplay e Loop Viciante** | 5.5 | 5.9 | 6.0 | **6.0** | **0.0** | Dev Mode QA estável, marco `"Viajante do Vale"` (`d05`, `d05b`) e save/reload `17:30 D1 18a $40` (`d22`). Pendências: `"Fechar Cortina"`/`"Abrir Janela"` ao ar livre (`d04`, `d04b`), `"Porta-Malas"` padrão perto do carro, `"Acender Luz (Sala)"` em sala clara e teleportes atrás de pontos de ônibus. |
| 7 | **UI/UX Editorial e Apresentação Comercial** | 3.8 | 3.9 | 4.0 | **3.8** | **-0.2** | **Novo P0 (`d16a`):** no desktop `1280×720` em `Iso`, **`♦ Iso V` cobre 70% de `🩹 1 ferimento`** (sobra só `"ento"`). Demais bugs E2 seguem abertos: `Iso V` × `.orbit-pad` (`80×44`/`78×44`) e `▲` (`23×39`/`21×39`), `Iso` sobre Onboarding (`78×44`), `Trancar Porta` cortado (`394 > 390`), `Auto`/`Sempre`/`Oculto` `28px`, 36/36 botões `.dev-panel` `43px` no mobile, dica falsa de 2 dedos e menu SaaS escuro (`d01`, `m01`). |
| 8 | **Áudio e Game Feel** | 3.0 | 3.0 | 3.0 | **3.4** | **+0.4** | *(`--mute-audio` em headless — sem audição acústica ao vivo.)* Game feel visual subiu com fumaça macia (`d17`–`d19`), tempestade/chuva/poças (`d14`–`d16a`) e partículas sutis de pólen (`d08`). |
| 9 | **Performance e Estabilidade** | 4.5 | 5.0 | 5.6 | **4.7** | **-0.9** | **`0` erros, `0` warnings, `0` pageerrors e `0` falhas de rede em TODAS as 7 execuções**, `contextLost: false`, pausa `0.0%`, save/reload `PASS`. **Regressão SwiftShader** por `EffectComposer` + `UnrealBloomPass`: Iso Desktop **`-22.8%` FPS** (`362.49 → 469.98 ms`), **3P Desktop `-48.9%` FPS** (`566.63 → 1112.45 ms`, ~2× mais pesado!), Iso Mobile **`-38.9%` FPS** (`233.32 → 381.24 ms`). GPU real 60 FPS segue não comprovada; sem toggle de Bloom na UI. |
| 10 | **Saúde Arquitetural e Cobertura** | 5.5 | 5.9 | 7.2 | **7.4** | **+0.2** | Módulos limpos do PR #92 (`skyDome3d.ts`, `postProcessing3d.ts`, `wetWeather3d.ts`, `particles3d.ts`), `packages/core` intacto/puro/determinístico (`0` linhas tocadas), `PMREM` em buckets, dispose explícito de passes e `INV-SIM-01` validado ao vivo. Dívida de monolitos (`ThreeWorldRenderer.ts`, `vehicleAssets3d.ts`, `worldTextures.ts`, `styles.css`, `App.tsx`, `engine.ts`). |

**Média aritmética:** `52.2 / 10 = 5.22` → **`5.2 / 10.0`** *(E1 Base `3.7` → E1 After `4.2` → E2 After `4.9` → E3 After `5.2`; **Delta E2→E3: `+0.36`**).*

### 6.3 Checklist de Verificações Aprovadas (PASS)

- **PR #91 — Vala na calçada, asfalto, grama e acostamento de *Serra Verde*:** **PASS** (`d02`, `d03b`, `d04`, `d04b`, `d05b`, `d10`, `d13`, `d15`, `d17`, `d18`, `d22`, `m02`, `m08`).
- **PR #92 — Céu dinâmico (`06:00`/`12:00`/`17:30`/`23:15` claro e tempestade):** **PASS** *(com dívida de calibração de glare/poças/lanternas)*.
- **PR #92 — Fumaça macia sem octógonos (`35% HP`):** **PASS** (`d16a`, `d17`, `d18`, `d19`).
- **PR #92 — `ViewmodelRenderPass` mãos 1P fora e dentro de casa:** **PASS** (`d09`, `d11`).
- **PR #92 — `INV-SIM-01` Congelamento na pausa (`23:15` storm):** **PASS** — `e3a_d16a_pause_t0.png` === `e3a_d16b_pause_t1.png` (`changed_px_pct: 0.0%`, `mean_abs_diff: 0.0`, `exact_file_match: true`).
- **Bloqueio estrito da isométrica no carro (Desktop & Mobile):** **PASS** (`compass_in_car: 0`, `iso_ever: false`).
- **Console / Warnings / Rede (`7` execuções):** **PASS** — `0` `pageerrors`, `0` `console.error`, `0` `console.warning`, `0` `failed_requests`, `contextLost: false`.
- **Save / Reload:** **PASS** (`precious:current-life:v1`, `len=2940`, `continue_visible: true`, `17:30 D1 18a $40` restaurado em `d22`).

### 6.4 Medições de Frame Time — Época 2 vs Época 3 (SwiftShader Vulkan CPU)

> **Ressalva honesta:** rasterização em software **SwiftShader Vulkan CPU** (sem GPU dedicada). `EffectComposer` + `UnrealBloomPass` em `HalfFloatType` adiciona passes de blur fullscreen custosos em CPU; **60 FPS em GPU de hardware permanece sem comprovação**.

| Cenário | Viewport | E2 Avg | E3 Avg | E3 Máx | E2 FPS | E3 FPS | Delta (E2→E3) |
| :--- | :--- | ---: | ---: | ---: | ---: | ---: | ---: |
| A pé — Isométrica (`12:00`, 10s) | `1280×720` (`dpr=1`) | `362.49 ms` | **`469.98 ms`** | `1383.2 ms` | `2.76 FPS` | **`2.13 FPS`** | **`-22.8%`** (`+29.7%` ms) |
| A pé — 3ª Pessoa (`12:00`, 8s) | `1280×720` (`dpr=1`) | `566.63 ms` | **`1112.45 ms`** | `1866.6 ms` | `1.76 FPS` | **`0.90 FPS`** | **`-48.9%`** (`+96.3%` ms) |
| A pé — Isométrica (`12:00`, 8s) | `390×844` (`dpr=2`) | `233.32 ms` | **`381.24 ms`** | `1216.6 ms` | `4.29 FPS` | **`2.62 FPS`** | **`-38.9%`** (`+63.4%` ms) |

*(Anotação: capturas em tempestade `23:15` levaram `31.2–70.7s` para 2–3 frames + captura CDP em SwiftShader.)*

### 6.5 Top 8 Defeitos Remanescentes (Direcionando a Época 4)

1. **[CRÍTICO / P0] Cockpit 3D quebrado & injogável no mobile (~65% obstruído)** (`e3a_d19`, `d20`, `m09`).
2. **[CRÍTICO / P0] Overlaps/clipping de UI (incl. NOVO `Iso V × 1 ferimento` em `d16a`!) & alvos `< 44px`** (`Iso V × .orbit-pad`/`▲`, Onboarding, `Trancar Porta` `394 > 390`, `Auto`/`Sempre`/`Oculto` `28px`, 36/36 `.dev-panel` `43px`, dica falsa de 2 dedos).
3. **[CRÍTICO / P0] Câmera 3P atravessa casa (`d10b`) & 1P mobile vira chapa marrom sem mãos (`m05`)** + 3P atrás do teto do carro (`d03`, `d06`, `d08`, `m07`).
4. **[MAJOR / P1] Engavetamentos de tráfego, carros na faixa/calçada, clipping pós-batida & zero dano externo em `35%`/`67% HP`** (`d12`, `d14`–`d16a`, `d18`–`d21`).
5. **[MAJOR / P1] Calibração visual PR #92: glare branco no teto dos carros (`d12`, `d14`), clarão na parede interna às `12:00` (`d11`), poças leitosas (`d15`, `d16a`), lanternas rosa-coral (`d12`, `d14`), poste estourado (`d14`) e cones de farol fracos (`d12`, `d14`)** — *atacados no PR 4A*.
6. **[MAJOR / P1] Queda de FPS do `EffectComposer` + `UnrealBloomPass` (~2× em 3P SwiftShader) sem opção de qualidade/bloom na UI** — *atacado no PR 4A*.
7. **[MINOR / P2] Identidade faltante (*Porto Sol* sem mar!), pontas retas de asfalto, muros soltos, listras na geladeira e ATM preto** (`d02`, `d04b`, `d05`, `d05b`, `d10`, `d11`, `d13`, `d15`, `d16a`, `d21`).
8. **[MINOR / P2] Polimento anatômico, prompts contextuais & menu inicial SaaS** (`d04`/`m04` ombros, `m01` esclera, `d07` vs `d09` punho 1P, `"Fechar Cortina"` ao ar livre, `"Porta-Malas"` padrão, `"Acender Luz (Sala)"` acesa, `"Continuar Vida"` em `d01`/`m01`).

### 6.6 Ressalvas Honestas da Auditoria

- Chromium headless executou com `--mute-audio` (áudio não auditado ao vivo).
- Não existe seletor dev de tier de veículo (capturas do jogador restritas ao `compact_sedan` `AUR-1042` + tráfego/estacionados).
- `suite_a` clicou acidentalmente em `.camera-mode-btn` (refeito limpo em `suite_a2`); `suite_b` atingiu teto de `600s` após `d16a` (concluído em `suite_b2`); `suite_c` deu timeout esperando `Cinto` (concluído em `suite_c2`).
- `e3a_d01_main_menu.png` / `e3a_m01_main_menu.png` exibiram `"Continuar Vida"` mesmo com `localStorage_on_boot: 0` no log inicial — anotado para inspeção futura.

---

## 7. Época 4 — Pós-Correção (`main` @ `539314a`, PR #93 + PR #94)

- **Veredito da Época 4:** **`EPOCH_4_PASS`** *(PR #93 `0c8da39` e PR #94 `539314a` entregaram saltos visuais e técnicos inegáveis nos dois gargalos prioritários da Época 3: **Câmeras + Cockpit 3D saltou `3.5 → 6.1` (`+2.6`)** e **Iluminação/Atmosfera saltou `6.4 → 7.1` (`+0.7`)**, com **`0` erros/warnings/pageerrors/falhas de rede** nas 6 execuções concluídas, pausa congelando **`0.0%`**, bloqueio estrito da isométrica no carro **`PASS`** (Desktop & Mobile), mangas 1P sincronizadas, 3P interno 100% dentro da casa, filetes translúcidos de chuva no para-brisa e save/reload **`PASS`**. A dívida aberta direciona diretamente a **Época 5**: UI/UX (`3.6 / 10` — incluindo o **novo P0 `Multas $30 × 2 ferimentos`** em `d21`, `Iso V × ferimentos`, `Iso V × .orbit-pad`, `Trancar Porta` `394 > 390`, `43px` em `.settings-quality-btn` / `36/36` `.dev-panel`, `28px` em `Auto/Sempre/Oculto`), faixa preta superior de `24%` no cockpit mobile (`m09`), porta marrom em `m05`, engavetamentos/clipping de tráfego e ausência de dano externo visível.)*
- **Veredito Geral Steam-Ready:** **`VETO`** *(Média aritmética: `56.0 / 10 = 5.60` → **`5.6 / 10.0`**, **`+0.38`** vs Época 3 Pós-Correção `5.22` [`5.2`] e **`+1.94`** vs Época 1 Baseline `3.66` [`3.7`] — ainda **3.4 pontos abaixo** do gate `>= 9.0 / 10.0`.)*
- **Data da auditoria:** `2026-12-24`
- **Pasta de evidências:** `teamwork_tmp/precious_qa/epoch4_after/` (**41 PNGs** inspecionados via `view_file`: `33` desktop + `8` mobile; JSONs `metrics_desktop_cam.json`, `metrics_desktop_night_weather.json`, `metrics_cockpit_tail.json`, `metrics_mobile.json`, `metrics_car_night_verify.json`, `metrics_perf_reload.json`).
- **PRs entregues na Época 4:**
  - **PR #93 (`0c8da39`, `chore/epoch4-log-and-bloom-perf`):** fechamento oficial da Época 3, seletor `Qualidade Gráfica` (`Baixa`/`Média`/`Alta`) com bypass direto ACES em `Baixa` e calibração de glare/poças/lanternas/postes/faróis.
  - **PR #94 (`539314a`, `feat(3d): overhaul cockpit rig, DDA/ceiling camera collision, portrait FOV & gear sync`):** reconstrução completa do `cockpitRig3d.ts` (`COCKPIT_METRICS`, cluster `512×208`, infotainment, mãos 10-e-2, filetes de chuva, trincas progressivas), `deriveCarGearLabel` unificado em `packages/core`, colisão Amanatides & Woo DDA de 5 raios + teto interno em `cameraController.ts` e FOV retrato adaptativo.

### 7.1 Resposta Obrigatória — Página da Steam

> *"Se isso estivesse na página da Steam hoje, pareceria um jogo indie comercial ou um projeto amador?"*
>
> **No horizonte noturno tempestuoso (`d14b`, `d14c`), no pôr do sol isométrico (`d22`), no interior 3P sem clipping (`d10b`, `d10c`) e no cockpit em tempestade (`d20`), o jogo já exibe momentos genuínos de indie atmosférico — mas no conjunto das screenshots ainda parece um protótipo pré-alpha e não pronto para preço cheio na Steam hoje.**
>
> O glare branco nos tetos dos carros e o clarão interno ao meio-dia sumiram 100%, as lanternas viraram rubi/carmesim texturizado, as poças leitosas desapareceram, o cockpit ganhou painel `512×208` nítido com marchas sincronizadas (`N`/`P`/`D`/`R`), rádio `Vila Aurora 88.7` e filetes translúcidos de chuva, e a câmera 3P interna permanece 100% dentro do cômodo. Ainda derrubam a apresentação comercial: a **UI em `3.6/10`** (novo P0 `Multas $30 × 2 ferimentos`, `Iso V × ferimentos`, `Iso V × .orbit-pad`, `Trancar Porta` cortado no mobile, `43px` em `.settings-quality-btn`/`.dev-panel` e `28px` em `Auto/Sempre/Oculto`), o **topo preto morto de `24%` no cockpit mobile (`m09`)**, a **porta marrom lisa em `m05`**, os **engavetamentos/clipping em poste/abrigo de ônibus** e a **falta de dano externo visível** em `35%`/`55% HP`.

### 7.2 Tabela Comparativa E1 Base → E1 After → E2 After → E3 After → E4 After (10 Dimensões — 0.0 a 10.0)

| # | Dimensão | E1 Base | E1 After | E2 After | E3 After | E4 After | Delta (E3→E4) | Evidência ao Vivo (`epoch4_after/`) |
| :--- | :--- | ---: | ---: | ---: | ---: | ---: | ---: | :--- |
| 1 | **Personagens 3D e Animação Humana** | 1.8 | 5.6 | 5.9 | 5.9 | **6.1** | **+0.2** | **PR #94:** mangas 1P sincronizadas à jaqueta (`d09`/`d11`, `m05`/`m05b`), ambas mãos visíveis no mobile (`m05`/`m05b`), mãos 10-e-2 no volante. Pendentes: deltoides "ombreira", orelha/haste em close-up (`d03c`/`d08`), esclera larga (`m01`), pulsos cortados no cockpit mobile (`m09`). |
| 2 | **Mundo 3D, Materiais e Escala Urbana** | 2.5 | 2.5 | 5.1 | 6.1 | **6.2** | **+0.1** | Calçada/asfalto/grama orgânicos mantidos (`d02`, `d15`, `d21b`, `d22`, `m02`) e ATM `CAIXA 24H` aceso (`d19c_drive`, `d21b`). Pendentes: pontas retas de asfalto, degraus nas faixas de cruzamento, viga de varanda atravessando parede interna (`d10b`), emendas verticais de reboco e *Porto Sol*/*Serra Verde* (carryover E3). |
| 3 | **Iluminação, Atmosfera, Clima e Pós-Processamento** | 2.8 | 3.1 | 3.5 | 6.4 | **7.1** | **+0.7** | **PR #93:** glare branco no teto dos carros e clarão interno `12:00` **100% eliminados**, lanternas rubi-carmesim, poste âmbar equilibrado (`d14b`/`d14c`), poças orgânicas escuras (`d15`/`d16a`), delta `Alta` vs `Baixa` confirmado e pausa `0.0%` (`d16a` === `d16b`). Pendentes: asfalto noturno `#000` (`d15`), guarda-chuva aberto sob varanda (`d14`). |
| 4 | **Câmeras (Iso / 3ª / 1ª Pessoa) + Cockpit 3D** | 3.0 | 3.1 | 3.4 | 3.5 | **6.1** | **+2.6** | **PR #94:** barra preta flutuante eliminada, cluster `512×208` + rádio, marchas sincronizadas (`N`/`P`/`D`/`R`), filetes de chuva + limpadores (`d20`, `m09b`), 3P interna 100% dentro da casa (`d10b`/`d10c`), bloqueio estrito da Iso no carro **`PASS`** (Desktop & Mobile). Pendentes: topo preto `24%` no mobile (`m09`), porta marrom (`m05`), retrovisor estático, lag de km/h (`33` vs `26`, `9` vs `17`). |
| 5 | **Física, Direção e Colisão de Veículos** | 4.2 | 4.2 | 4.9 | 5.0 | **5.1** | **+0.1** | Dano/multas/ferimentos/faíscas/placa tombada ao vivo (`d19c_*`, `d21`). Pendentes: zero amassado externo (`35%`/`55% HP`), engavetamentos frontais, picape na faixa/cruzamento, poste atravessando capô (`d21b`) e ré dentro do abrigo de ônibus (`d12c`). |
| 6 | **Profundidade de Gameplay e Loop Viciante** | 5.5 | 5.9 | 6.0 | 6.0 | **6.1** | **+0.1** | Multas `$30`, rádio diegético, cinto e save/reload `PASS` (`len=3029`, `d22`). Carryover: cortinas ao ar livre, `"Porta-Malas"` padrão perto do carro, `"Acender Luz (Sala)"` em sala clara e `"Continuar Vida"` com `localStorage=0`. |
| 7 | **UI/UX Editorial e Apresentação Comercial** | 3.8 | 3.9 | 4.0 | 3.8 | **3.6** | **-0.2** | **Novo P0 (`d21`):** `Multas $30` pinta sobre `2 ferimentos`. Persistem: `Iso V × ferimentos` (`d21b`), `Iso V × .orbit-pad` (`d02b`/`m03`), Onboarding overlap (`m02`), `Trancar Porta` cortado (`394 > 390`), `.settings-quality-btn` `43px`, `.dev-panel` `36/36` `43px`, `.settings-mode-btn` `28px`, dica falsa de 2 dedos e menu SaaS escuro (`d01`/`m01`). |
| 8 | **Áudio e Game Feel** | 3.0 | 3.0 | 3.0 | 3.4 | **3.6** | **+0.2** | *(`--mute-audio` headless.)* Game feel visual elevado por RPM/limpadores/chuva/faíscas/multas/rádio. |
| 9 | **Performance e Estabilidade** | 4.5 | 5.0 | 5.6 | 4.7 | **4.5** | **-0.2** | **`0` erros, `0` warnings, `0` pageerrors, `0` falhas de rede nas 6 execuções**, `contextLost: false`, pausa `0.0%`, save/reload `PASS`. **SwiftShader ruidoso (`load avg 2.4–3.9`):** Desktop `Baixa` não superou `Alta` devido à contenção de CPU; **Mobile `Baixa` subiu `+44.7%` na mediana (`1308 → 908 ms`)**. GPU real 60 FPS segue sem comprovação. |
| 10 | **Saúde Arquitetural e Cobertura** | 5.5 | 5.9 | 7.2 | 7.4 | **7.6** | **+0.2** | `cockpitRig3d.ts` (`COCKPIT_METRICS`), `deriveCarGearLabel` em `packages/core`, DDA 5 raios + teto em `cameraController.ts`, bypass ACES em `low` e `INV-ARCH-06` sincronizado. Monolitos seguem como dívida (`ThreeWorldRenderer.ts`, `styles.css`, `App.tsx`, `engine.ts`). |

**Média aritmética:** `56.0 / 10 = 5.60` → **`5.6 / 10.0`** *(E1 Base `3.7` → E1 After `4.2` → E2 After `4.9` → E3 After `5.2` → E4 After `5.6`; **Delta E3→E4: `+0.38`**).*

### 7.3 Checklist PR #93 & PR #94 Verificado ao Vivo

- **PR #94 — Barra preta flutuante eliminada:** **PASS** (`d19`–`d20`, `m09`, `m09b`).
- **PR #94 — Painel contínuo + cluster `512×208` + rádio:** **PASS** *(dívida de acabamento no binnacle quadrado)*.
- **PR #94 — Marchas sincronizadas (`N`/`P`/`D`/`R`):** **PASS** *(lag de km/h `33` vs `26` e `9` vs `17` atacado no PR 5A)*.
- **PR #94 — Filetes direcionais de chuva + limpadores:** **PASS** (`d20`, `m09b`).
- **PR #94 — Cockpit mobile compacto:** **PASS** *(topo preto `24%` atacado no PR 5A)*.
- **PR #94 — Interior 3P dentro da casa + mangas 1P sincronizadas:** **PASS** (`d10b`, `d10c`, `d09`, `d11`, `m05`, `m05b`).
- **PR #94 — Bloqueio estrito da Iso no carro (Desktop & Mobile):** **PASS** (`compass_in_car: 0`, `iso_ever: false`).
- **PR #94 — Retrovisor realista:** **FAIL** (textura estática pintada).
- **PR #94 — Mobile `1ª P.` externo sem porta marrom:** **PARTIAL** (ambas mãos OK, porém porta marrom ocupa `90%` em `m05` — atacado no PR 5A).
- **PR #93 — Glare branco no teto dos carros / clarão interno `12:00` / lanternas carmesim / poste âmbar / poças orgânicas:** **PASS** (`d11`, `d12b`, `d14b`, `d14c`, `d15`, `d16a`, `d19b`, `d21`).
- **PR #93 — Toggle `Qualidade Gráfica` bypass visual em `Baixa`:** **PASS** (`d14` vs `d14_low_quality`, `d14b` vs `d14c`).
- **PR #93 — `.settings-quality-btn` `>= 44×44px`:** **FAIL** (`Baixa 56×43`, `Média 58×43`, `Alta 46×43` — corrigido no PR 5A).
- **Core — `INV-SIM-01` pausa (`0.0%` diff) e Save/Reload (`len=3029`):** **PASS**.
- **Console / Warnings / Rede (`6` execuções):** **PASS** — `0` `pageerrors`, `0` `console.error`, `0` `console.warning`, `0` `failed_requests`.

### 7.4 Medições de Frame Time — `Alta` vs `Média` vs `Baixa` (SwiftShader Vulkan CPU)

> **Ressalva honesta:** rasterização em software **SwiftShader Vulkan CPU** sob alta contenção na VM (**`load avg 2.44–3.95`** em 4 vCPUs, com picos de `33–4133 ms`). No desktop, `Baixa` não superou `Alta` nessa rodada ruidosa; **no mobile, `Baixa` superou `Alta` em `+44.7%` na mediana de FPS**. 60 FPS em GPU real segue não comprovado.

| Cenário | Viewport | E2 Avg | E3 Avg | E4 `Alta` Med / Avg | E4 `Média` Med / Avg | E4 `Baixa` Med / Avg | `Baixa` vs `Alta` (Med FPS) |
| :--- | :--- | ---: | ---: | ---: | ---: | ---: | ---: |
| A pé — Iso (`12:00`) | `1280×720` (`dpr=1`) | `362.5 ms` | `470.0 ms` | `141.7` / `450.0 ms` | `1783.3` / `1683.3 ms` | `2000.0` / `2085.3 ms` | *ruído de VM (`load ~3.8`)* |
| A pé — 3P (`12:00`) | `1280×720` (`dpr=1`) | `566.6 ms` | `1112.5 ms` | `1699.9` / `1666.6 ms` | `925.0` / `1130.5 ms` | `1641.6` / `1277.7 ms` | **`+3.4%`** *(ruidoso)* |
| A pé — Iso (`12:00`) | `390×844` (`dpr=2`) | `233.3 ms` | `381.2 ms` | `1308.3` / `1499.9 ms` | `1308.4` / `1195.8 ms` | **`908.4`** / `943.7 ms` | **`+44.7%` (`-30.6%` ms)** |

### 7.5 Top 8 Defeitos Remanescentes (Direcionando a Época 5)

1. **[CRÍTICO / P0] Overlaps/clipping de UI (incl. novo `Multas $30 × 2 ferimentos` em `d21`) & alvos `< 44px` (`43px` em `.settings-quality-btn`/`.dev-panel`, `28px` em `Auto/Sempre/Oculto`, `26px` em `Multas`)** — *atacado no PR 5A*.
2. **[CRÍTICO / P0] Cockpit mobile com `24%` de teto preto morto, pulsos cortados, toast no volante & `m05` porta marrom** — *atacado no PR 5A*.
3. **[CRÍTICO / P0] Engavetamentos de tráfego, clipping em poste (`d21b`) / abrigo de ônibus (`d12c`) & zero dano externo (`35%`/`55% HP`)**.
4. **[MAJOR / P1] Acabamento de cockpit: retrovisor estático, binnacle quadrado & lag de velocidade (`33` vs `26`, `9` vs `17 km/h`)** — *lag de velocidade atacado no PR 5A*.
5. **[MAJOR / P1] Costuras de mundo 3D: viga de varanda interna (`d10b`), pontas retas de asfalto, degraus em cruzamentos & asfalto noturno `#000` (`d15`)**.
6. **[MAJOR / P1] Performance SwiftShader inconsistente sob carga e 60 FPS em GPU real não comprovado**.
7. **[MINOR / P2] Anatomia close-up (`d03`/`d03c`/`d08`/`m01`), floreiras/tijolos/colinas lisas & carryovers *Porto Sol*/*Serra Verde***.
8. **[MINOR / P2] Menu SaaS escuro, `"Continuar Vida"` com `localStorage=0`, prompts contextuais (`cortinas` ao ar livre, `Porta-Malas` padrão, `"Acender Luz"`) & seletor dev de tier veicular** — *`"Continuar Vida"` e `cortinas`/`car_enter` atacados no PR 5A; menu editorial no PR 5B*.

---

## 8. Época 5 — Pós-Correção (`main` @ `5b89d1b`, PR #95 + PR #96)

- **Veredito da Época 5:** **`EPOCH_5_PASS`** *(PR #95 `84f4216` e PR #96 `5b89d1b` transformaram a identidade visual e zeraram o pior gargalo da Época 4: **UI/UX Editorial saltou `3.6 → 7.4` (`+3.8`)**, com `overlaps: []`, `smallTouchCount: 0`, `3/3` qualidade `44px`, `3/3` modo `44px`, `36/36` `.dev-panel >= 44×44px`, `5/5` pedais `>= 48px`, 3 fontes variáveis `.woff2` offline carregadas HTTP `200`/`304`, menu cinematográfico sem moldura sobre *Vila Aurora* ao entardecer, ícones SVG monocromáticos com `0` emojis na UI ao vivo, `APP_VERSION = '3.6.0'` com backfill `3.6.0 → 3.0.0`, forro preto do cockpit mobile cortado pela metade (`28.3% → 16.7%`, sightline `+71%`), faróis automáticos acesos na tempestade noturna, pausa congelando `0.0%`, bloqueio estrito da isométrica no carro **`PASS`** e **`0` erros/warnings/pageerrors/falhas de rede** nas 6 suítes + `d01_true`.)*
- **Veredito Geral Steam-Ready:** **`VETO`** *(Média aritmética: `61.8 / 10 = 6.18` → **`6.2 / 10.0`**, **`+0.58`** vs Época 4 Pós-Correção `5.60` [`5.6`] e **`+2.52`** vs Época 1 Baseline `3.66` [`3.7`] — ainda **`2.8` pontos abaixo** do gate `>= 9.0 / 10.0`, com Física/Colisão estacionada em `5.1`, Mundo 3D `6.1`, Humanos `6.1`, Cockpit `6.5`, Áudio não auditado ao vivo e 60 FPS em GPU real não comprovado.)*
- **Data da auditoria:** `2026-12-24`
- **Pasta de evidências:** `teamwork_tmp/precious_qa/epoch5_after/` (**27 PNGs** inspecionados via `view_file`: `18` desktop + `9` mobile; JSONs `metrics_menu_fonts.json`, `metrics_d01_true.json`, `metrics_desktop_hud_1.json`, `metrics_desktop_modals.json`, `metrics_cockpit_col.json`, `metrics_night_pause_reload.json`, `metrics_mobile_1.json`, `metrics_mobile_cockpit.json`).
- **PRs entregues na Época 5:**
  - **PR #95 (`84f4216`, `fix/epoch5-ui-zero-overlap-touch-gestures`):** coluna unificada `.hud-left-rail`, `OnboardingCard` `z-index: 42`, `MiniMap ×` externo ao card, wrap mobile na `ContextActionBar`, `>= 44×44px` em 100% dos controles táteis, `gestureMath.ts` (pinch/twist/tilt), cockpit mobile elevado + sync de velocímetro/marcha, recuo 1P externo, guardas contextuais e backfill inicial do `changelogData.ts`.
  - **PR #96 (`5b89d1b`, `feat/epoch5-editorial-ui-menu-changelog`):** tokens editoriais obsidiana-espresso/âmbar, 3 fontes variáveis offline-first (`Fraunces`, `Plus Jakarta Sans`, `JetBrains Mono`), kit SVG `icons.tsx`, menu sem moldura sobre *Vila Aurora* golden-hour (`menuShowcase.ts`) e `APP_VERSION = '3.6.0'`.

### 8.1 Resposta Obrigatória — Página da Steam

> *"Se isso estivesse na página da Steam hoje, pareceria um jogo indie comercial ou um projeto amador?"*
>
> **Pela primeira vez desde a Época 1, as telas de UI/Modais (`e5a_m06_settings_modal.png`, `e5a_m06b_career_hub.png`, `e5a_d08e_inventory_or_shop.png`, `e5a_d08d_world_map_modal.png`, `e5a_d01b_changelog_modal.png`), o menu sem moldura (`e5a_d01_main_menu_empty_TRUE.png`, `e5a_m01_main_menu_empty.png`) e o carro sob tempestade noturna (`e5a_d14_night_storm_car_3p.png`) realmente parecem um jogo indie comercial de bom gosto!**
>
> **Ainda pediria reembolso na Steam hoje por causa do contraste entre essa UI e o mundo/física/cockpit abaixo dela:** `55% HP` continua sem amassado/risco externo (`d21`), picape bordô cruza eternamente a faixa de pedestre (`d14`, `d16a`, `d22`), tráfego bate de frente no para-choque estacionado (`d02b`, `m03`), save fantasma em `persistEngine()` (`d01`), `VirtualJoystick` cobrindo `"Abrir Porta"` no mobile `1ª P.` (`m05`), pulsos marrons desconectados das mangas no cockpit (`d19`, `m09`), vazamento verde no telhado de *Serra Verde* (`d04`) e blur gaussiano sobre todo o HUD durante trauma de batida (`m09b`).

### 8.2 Tabela Comparativa E1 Base → E1 After → E2 After → E3 After → E4 After → E5 After

| # | Dimensão | E1 Base | E1 After | E2 After | E3 After | E4 After | E5 After | Delta (E4→E5) | Evidência ao Vivo (`5b89d1b` / `v3.6.0`) |
| :--- | :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | :--- |
| 1 | **Personagens 3D e Animação Humana** | 1.8 | 5.6 | 5.9 | 5.9 | 6.1 | **6.1** | `0.0` | Mangas 1P azul-marinho e mãos nítidas (`m05`), retrato↔avatar OK. Pendentes: pulsos marrons flutuantes desconectados das mangas no cockpit (`d19`, `m09`), guarda-chuva horizontal (`d14`, `d16a`), olhos boneco (`m02`). |
| 2 | **Mundo 3D, Materiais e Escala Urbana** | 2.5 | 2.5 | 5.1 | 6.1 | 6.2 | **6.1** | `-0.1` | *Vila Aurora* e placas `MERCADO`/`CENTRO CÍVICO`/`Av. Aurora` ótimos (`d01_TRUE`, `d02`, `d21b`, `m09`). **Regressão capturada em `d04` (*Serra Verde*):** listras verdes atravessando telhado de ardósia + abrigo `ÔNIBUS` enterrado no beiral; pontas retas de asfalto, laje branca do posto (`d21b`), árvores facetadas. |
| 3 | **Iluminação, Atmosfera, Clima e Pós-Processamento** | 2.8 | 3.1 | 3.5 | 6.4 | 7.1 | **7.3** | `+0.2` | Faróis automáticos acesos na tempestade noturna, asfalto molhado nítido, lanternas rubi-carmesim, pausa `0.0%` (`d14`, `d16a` === `d16b`). Pendentes: neblina oliva-marrom no pôr do sol do menu (`d01_TRUE`, `m01`), mancha âmbar no para-brisa (`d19`), blur no HUD em batida (`m09b`). |
| 4 | **Câmeras (Iso / 3ª / 1ª Pessoa) + Cockpit 3D** | 3.0 | 3.1 | 3.4 | 3.5 | 6.1 | **6.5** | `+0.4` | **Mobile headliner reduzido pela metade:** `28.3% → 16.7%`, faixas escuras `27.1% → 13.5%`, sightline `19.2% → 32.9%` (`+71%`, `m09`); velocímetro/marcha `D 23` vs `20 km/h` (`d19`); bloqueio estrito da Iso no carro **`PASS`**. Pendentes: pulsos soltos (`d19`, `m09`), `m05` de frente para porta (`0.7m`), retrovisor estático, infotainment cortado (`m09`). |
| 5 | **Física, Direção e Colisão de Veículos** | 4.2 | 4.2 | 4.9 | 5.0 | 5.1 | **5.1** | `0.0` | Colisão contra prédio, `Desgastado (55%)`, `Multas $105`, `1 ferimento`, `Sangramento` (`d19`, `d21`, `m09b`). Pendentes: zero dano externo visível em `55% HP` (`d21`), picape bordô na faixa (`d14`, `d16a`, `d22`), tráfego nose-to-nose no carro estacionado (`d02b`, `m03`), sedã branco parado na faixa (`d14`). |
| 6 | **Profundidade de Gameplay e Loop Viciante** | 5.5 | 5.9 | 6.0 | 6.0 | 6.1 | **6.3** | `+0.2` | `"Entrar no Carro"` supera `"Porta-Malas"` (`d03`), zero cortinas ao ar livre em *Serra Verde* (`d04`), `CareerHubModal` (`m06b`), populações `260`/`420`/`300`, save/reload `3273B` (`d22`). **Novo `P1`:** `persistEngine()` sem guarda grava save fantasma em `beforeunload`/`visibilitychange`/`StrictMode` (`d01`). |
| 7 | **UI/UX Editorial e Apresentação Comercial** | 3.8 | 3.9 | 4.0 | 3.8 | 3.6 | **7.4** | `+3.8` | **Salto transformador:** tokens obsidiana/âmbar, 3 `.woff2` HTTP `200`/`304`, SVGs (`0` emojis ao vivo), menu sem moldura, `v3.6.0`, `overlaps: []`, `smallTouchCount: 0`, `3/3` quality `44px`, `3/3` mode `44px`, `36/36` dev `>= 44px`, `5/5` pedais `>= 48px`. Deduções: **`m05` `VirtualJoystick` sobre `"Abrir Porta"`**, contraste em `d21b`/footer, blur em `m09b`, `"Você"` cortado (`d08d`), `8` emojis históricos no changelog `v3.0.0–v0.7.0`. |
| 8 | **Áudio e Game Feel** | 3.0 | 3.0 | 3.0 | 3.4 | 3.6 | **3.8** | `+0.2` | *(`--mute-audio` — não auditado ao vivo.)* Melhor resposta tátil (`48–52px`, feedback âmbar, cluster/multas/trauma — penalizado pelo blur sobre HUD em `m09b`). |
| 9 | **Performance e Estabilidade** | 4.5 | 5.0 | 5.6 | 4.7 | 4.5 | **5.4** | `+0.9` | **`0` console errors / warnings / pageerrors / failed requests**, `contextLost: false`, `.woff2` `200`/`304`, pausa `0.0%`, save/reload `PASS`. SwiftShader (`load 3.3–4.0`): Desktop Iso **`med 200.05ms` (`5.00 FPS`)**, Mobile Iso **`med 216.65ms` (`4.62 FPS`)**. Contexto duplo travou `task-36`; GPU real 60 FPS não comprovado. |
| 10 | **Saúde Arquitetural e Cobertura** | 5.5 | 5.9 | 7.2 | 7.4 | 7.6 | **7.8** | `+0.2` | PR #95 (`gestureMath.ts`, `cameraController.ts`, guardas contextuais) + PR #96 (`fonts.css`, `menuShowcase.ts`, `icons.tsx`, `changelogData.ts` `v3.6.0`). Dívida: monolitos (`ThreeWorldRenderer.ts`, `styles.css`, `App.tsx`, `engine.ts`) e `persistEngine()` sem guarda. |

**Média aritmética:** `61.8 / 10 = 6.18` → **`6.2 / 10.0`** *(E1 Base `3.7` → E1 After `4.2` → E2 After `4.9` → E3 After `5.2` → E4 After `5.6` → **E5 After `6.2`**; **Delta E4→E5: `+0.58`**).*

### 8.3 Checklist PR #95, PR #96 & `v3.6.0` Verificado ao Vivo

- **PR #96 — Menu sem moldura golden-hour + 3 fontes `.woff2` HTTP `200`/`304` + `0` emojis ao vivo:** **PASS** *(ressalva: neblina oliva-marrom no horizonte e `8` emojis históricos em `v3.0.0–v0.7.0`)*.
- **PR #96 — Selo `v3.6.0` em `MainMenu`/`SettingsModal` e `ChangelogModal` (`51` entradas `3.6.0 → 0.1.0`):** **PASS**.
- **PR #95/#96 — Sem `"Continuar Vida"` fantasma em `localStorage` vazio:** **PARCIAL (`P1`)** — carga única limpa (`d01_TRUE`, `m01`) OK, mas `persistEngine()` sem guarda em `beforeunload`/`visibilitychange`/`StrictMode` grava save fantasma (`d01`).
- **PR #95 — `overlaps: []`, `smallTouchCount: 0`, `Multas $105` `44px`, `MiniMap ×` externo, `Trancar Porta` `229 <= 390`, `quality 3/3 = 44px`, `mode 3/3 = 44px`, `dev 36/36 >= 44px`, `pedals 5/5 >= 48px`:** **PASS**.
- **PR #95 — Cockpit mobile headliner `28.3% → 16.7%`, faixas escuras `27.1% → 13.5%`, sightline `19.2% → 32.9%`:** **PASS** *(dívida: pulsos marrons desconectados em `d19`/`m09`)*.
- **PR #95 — Mobile `1ª P.` externo:** **FAIL (`P1`)** — `VirtualJoystick` cobre `"Abrir Porta"` e mão esquerda; jogador ainda nasce diante da porta (`0.7m`).
- **Core — Bloqueio estrito da isométrica no carro, pausa `INV-SIM-01` (`0.0%` diff, `d16a` === `d16b`), save/reload (`len=3273`):** **PASS**.
- **Console / Warnings / Rede (`27` PNGs):** **PASS** — `0` `pageerrors`, `0` `console.error`, `0` `console.warning`, `0` `failed_requests`, `contextLost: false`.

### 8.4 Top 8 Defeitos Remanescentes (Direcionando a Época 6)

1. **`[P0]` Física, IA de tráfego & zero dano externo (`5.1 / 10`):** `55% HP` sem amassado/risco/queda de para-choque (`d21`), picape bordô na faixa/cruzamento (`d14`, `d16a`, `d22`), tráfego batendo de frente no carro estacionado (`d02b`, `m03`), sedã branco parado na faixa (`d14`).
2. **`[P1]` Mobile `1ª P.` `VirtualJoystick` sobre `"Abrir Porta"` & spawn diante da porta (`m05`).**
3. **`[P1]` Cockpit com pulsos marrons desconectados das mangas, mancha âmbar no para-brisa, trinca branca cartunesca, retrovisor estático & infotainment cortado (`d19`, `m09`).**
4. **`[P1]` `persistEngine()` grava save fantasma em `beforeunload`/`visibilitychange`/`StrictMode` (`App.tsx`).**
5. **`[P1]` *Serra Verde* telhado com listras verdes + abrigo `ÔNIBUS` enterrado no beiral (`d04`), laje branca do posto (`d21b`), neblina oliva-marrom no menu (`d01_TRUE`, `m01`), árvores facetadas & pontas retas de asfalto.**
6. **`[P1]` Contraste de `"Entrar no Carro"` sobre teto branco (`d21b`), blur gaussiano sobre o HUD em trauma (`m09b`) e rodapé do menu com baixo contraste (`d01_TRUE`, `m01`).**
7. **`[P2]` `8` emojis históricos no changelog (`v3.0.0–v0.7.0`), `"Você"` cortado no `WorldMap` (`d08d`), espaçamento `Novidades`/`v3.6.0` (`d01b`), fantasma `Iso V` atrás do onboarding (`d02c`/`m02b`).**
8. **`[P2]` Guarda-chuva horizontal (`d14`, `d16a`), áudio não auditado (`--mute-audio`), 60 FPS em GPU real não comprovado e monolitos remanescentes.**

---

## 9. Época 6 — Pós-Correção (`main` @ `30619b1`, PR #97 + PR #98)

- **Veredito da Época 6:** **`EPOCH_6_PASS`** *(PR #97 `9de02ec` e PR #98 `30619b1` entregaram um salto inegável no pior gargalo técnico/jogável da Época 5: **Física/Veículos saltou `5.1 → 6.6` (`+1.5`)**, **Cockpit/Câmeras subiu `6.5 → 7.1` (`+0.6`)** e **Atmosfera subiu `7.3 → 7.6` (`+0.3`)**. `35% HP` exibe capô entreaberto/amassado, para-choque traseiro caído/torto, placa `AUR-1042` inclinada, riscos/metal exposto, lanternas escuras quebradas e fumaça; `8% HP` arranca o para-choque traseiro; `parked:pickup:40` sumiu da faixa; radar urbano (`$30`) e atropelamento (`+$75 → $105`), trauma sem cinto (`-17`/`-32`, `Sangramento`) e balizador/lixeira derrubáveis funcionam ao vivo; Cockpit Desktop sincroniza `D5` + `74 KM/H` (`0 km/h` de diferença), mangas contínuas sem pinos flutuantes, trincas foscas sem mancha âmbar; blur pós-batida isolado exclusivamente em `.canvas-host` (`blur(1.66px)`/`blur(1.79px)`, `z-index: 5`, `backdropFilter: 'none'`) mantendo HUD/pedais/toasts 100% nítidos; `v3.8.0` visível em `MainMenu`/`SettingsModal`/`ChangelogModal`; `55/55` Settings e `36/36` Dev `>= 44×44px`; bloqueio estrito da isométrica no carro **`PASS`**; `INV-SIM-01` `0.0%` byte-match; **`0` erros/warnings/pageerrors/falhas de rede** nas 5 suítes.)*
- **Veredito Geral Steam-Ready:** **`VETO`** *(Média aritmética: `64.6 / 10 = 6.46` → **`6.5 / 10.0`**, **`+0.28`** vs Época 5 Pós-Correção `6.18` [`6.2`] e **`+2.80`** vs Época 1 Baseline `3.66` [`3.7`] — ainda **`2.5` pontos abaixo** do gate `>= 9.0 / 10.0`, sem nenhuma dimensão `>= 9.0`, trilhas contínuas de pneu invisíveis em `d21b`/`d21c`, engarrafamento de 3 carros à noite em `d15`/`d16a`, defeitos de geometria/estacionamento, `m05` joystick overlap, save fantasma em `persistEngine()`, stutter rítmico `~833ms` em SwiftShader, áudio não auditado e 60 FPS em GPU real não comprovado.)*
- **Data da auditoria:** `2026-12-24`
- **Pasta de evidências:** `teamwork_tmp/precious_qa/epoch6_after/` (**23 PNGs** inspecionados via `view_file`: `18` desktop + `5` mobile; JSONs `metrics_menu_parking.json`, `metrics_crash_skid.json`, `metrics_cockpit_night.json`, `metrics_mobile.json`, `metrics_skid_shatter.json`).
- **PRs entregues na Época 6:**
  - **PR #97 (`9de02ec`, `feat/epoch6-physics-traffic-parking-telemetry`):** física veicular 2-corpos/spin-out/5 tiers, cápsulas ajustadas aos modelos 3D, IA de tráfego com bypass lateral e proibição de vagas em rodovias/cruzamentos/faixas, telemetria opcional RPM/marchas/rodas/molhamento (`SAVE_SCHEMA_VERSION = 1`) e `APP_VERSION = '3.7.0'`.
  - **PR #98 (`30619b1`, `feat(3d): procedural zone-mapped vehicle damage, continuous skid ribbons, glass shards & directional shake`):** dano externo procedural por zona (`vehicleDamage3d.ts`), arranhões/para-choque caído/arrancado `< 12%`, `skidMarks3d.ts`, estilhaços/faíscas em `particles3d.ts`, mangas contínuas + `D1–D5` no cockpit, blur de trauma isolado em `.canvas-host` e `APP_VERSION = '3.8.0'`.

### 9.1 Resposta Obrigatória — Página da Steam

> *"Se isso estivesse na página da Steam hoje, pareceria um jogo indie comercial ou um projeto amador?"*
>
> **A Época 6 finalmente deu alma mecânica e de impacto ao carro (`e6a_d18_damaged_35hp_3p.png`, `e6a_d18b_damaged_35hp_front_iso.png`, `e6a_d18c_wreck_8hp_3p.png`), um cockpit funcional (`e6a_d19b_cockpit_d_gear_clean.png` com `D5` e `74 km/h` sincronizados!), noites chuvosas atmosféricas (`e6a_d15`, `e6a_d20`, `e6a_d22`) e UI editorial nítida durante o blur de trauma (`e6a_d19`, `e6a_m09`). Porém ainda pediria reembolso hoje por 6 motivos visíveis: zero marcas contínuas de pneu visíveis (`d21b`/`d21c`), deadlock noturno de 3 carros (`d15`/`d16a`), defeitos graves de geometria/estacionamento (`PADARIA` com tirantes atravessando toldo, caminhão branco colado na parede do `MERCADO`, sedã bordô no gramado de `player_home`, meios-fios dente-de-serra em curva), `m05` joystick cobrindo `"Abrir Porta"`, save fantasma em `persistEngine()`, motorista invisível pelo vidro traseiro/retrovisor falso/sem limpadores visíveis em tempestade `95%` e stutter `~833ms` sob SwiftShader.**

### 9.2 Tabela Comparativa E1 Base → E1 → E2 → E3 → E4 → E5 → E6 After

| # | Dimensão | E1 Base | E1 | E2 | E3 | E4 | E5 | **E6 After** | Delta (E5→E6) | Evidência ao Vivo (`30619b1` / `v3.8.0`) |
| :--- | :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | :--- |
| 1 | **Personagens 3D e Animação Humana** | 1.8 | 5.6 | 5.9 | 5.9 | 6.1 | 6.1 | **6.4** | **`+0.3`** | Mangas contínuas conectadas aos pulsos/mãos no Desktop (`d19`, `d19b`, `d20`) e Mobile (`m09`, `m09b`); motoristas visíveis em NPCs (`d20`, `d21c`). Pendentes: anéis de pulso articulado (`m09b`), motorista invisível pelo vidro traseiro em 3P (`d18`, `d18c`, `d21`), pose do guarda-chuva (`d14`, `d20`). |
| 2 | **Mundo 3D, Materiais e Escala Urbana** | 2.5 | 2.5 | 5.1 | 6.1 | 6.2 | 6.1 | **5.8** | **`-0.3`** | Placas `MERCADO`/`PADARIA`/`CENTRO CÍVICO` e horizonte montanhoso (`d18`, `d21`). **Defeitos capturados:** tirantes pretos do toldo da `PADARIA` atravessando o tecido (`d21`, `d19b`), caminhão-baú branco espremido no `MERCADO` (`d21b`, `d15`, `d16a`, `d22`), sedã bordô no gramado de `player_home` (`d18b`), meios-fios brancos dente-de-serra em curva (`d21b`, `d21c`, `d20`, `d15`, `d22`), laje branca do posto (`d21c`), pontas retas de asfalto (`d02`, `d03`). |
| 3 | **Iluminação, Atmosfera, Clima e Pós-Processamento** | 2.8 | 3.1 | 3.5 | 6.4 | 7.1 | 7.3 | **7.6** | **`+0.3`** | Blur de trauma isolado exclusivamente em `.canvas-host` (`d19`, `m09`); mancha âmbar vertical no para-brisa **eliminada** (`d19`, `d19b`, `d20`); reflexos úmidos noturnos, ondulações de chuva e lanternas rubi (`d15`, `d20`, `d22`). Pendentes: neblina oliva no menu (`d01`), flare laranja chapado no teto (`d14`, `d20`). |
| 4 | **Câmeras (Iso / 3ª / 1ª Pessoa) + Cockpit 3D** | 3.0 | 3.1 | 3.4 | 3.5 | 6.1 | 6.5 | **7.1** | **`+0.6`** | `D5` + `74 KM/H` exato (`d19b`), RPM, `engineTemp`, arcos `F`/`HP`, mangas contínuas, trincas foscas, forro mobile compacto (`43px / 5.1%`, `m09`), bloqueio estrito da Iso no carro **`PASS`** (Desktop/Mobile). Pendentes: retrovisor preto/falso (`d20`, `d19b`, `m09b`), zero limpadores/gotas visíveis em tempestade `95%` (`d20`), `m05` porta (`0.7m`), clip 3P no abrigo `ÔNIBUS` (`d14`), infotainment cortado no mobile (`m09b`). |
| 5 | **Física, Direção e Colisão de Veículos** | 4.2 | 4.2 | 4.9 | 5.0 | 5.1 | 5.1 | **6.6** | **`+1.5`** | **Salto principal:** dano externo `35% HP` (`d18`, `d18b`) e `8% HP` (`d18c`: para-choque arrancado + escape exposto), `parked:pickup:40` **removida** (`d02`, `d03`, `d18`), radar `$30` + atropelamento `$105`, props derrubáveis (`d21b`, `d21c`). Pendentes: **zero trilhas contínuas de pneu visíveis** (`d21b`, `d21c`), **deadlock noturno de 3 carros** (`d15`, `d16a`), freio de mão zera em 1 frame. |
| 6 | **Profundidade de Gameplay e Loop Viciante** | 5.5 | 5.9 | 6.0 | 6.0 | 6.1 | 6.3 | **6.5** | **`+0.2`** | Radar urbano, multas, `Reparo Emergência ($12)`, posto `$2`/`$37` (`d21c`), trauma sem cinto (`-17`/`-32`, `Sangramento`), save/reload `4426B` (`d22`). Pendente: save fantasma em `persistEngine()` (`d01`). |
| 7 | **UI/UX Editorial e Apresentação Comercial** | 3.8 | 3.9 | 4.0 | 3.8 | 3.6 | 7.4 | **7.5** | **`+0.1`** | `v3.8.0` em `MainMenu`/`SettingsModal`/`ChangelogModal` (`3.8.0`/`3.7.0`/`3.6.0`), `55/55` Settings e `36/36` Dev `>= 44×44px`, `5/5` pedais `>= 48px`, `overlaps: []`, `offscreen: []`, HUD nítido sob trauma blur (`d19`, `m09`). Pendentes: **`m05` joystick cobrindo `"Abrir Porta"`**, toasts encostando na telemetria desktop, `14` emojis históricos no changelog `v3.0.0–v0.7.0`, rodapé com baixo contraste (`d01`). |
| 8 | **Áudio e Game Feel** | 3.0 | 3.0 | 3.0 | 3.4 | 3.6 | 3.8 | **4.0** | **`+0.2`** | *(`--mute-audio` — não auditado ao vivo.)* Game feel visual elevado por blur isolado + HUD nítido, vinheta de trauma, sync `D5` e props destrutíveis. |
| 9 | **Performance e Estabilidade** | 4.5 | 5.0 | 5.6 | 4.7 | 4.5 | 5.4 | **5.1** | **`-0.3`** | **`0` erros / warnings / pageerrors / falhas de rede** nas 5 suítes, `contextLost: false`, `INV-SIM-01` `0.0%`, reload **`PASS`**. **Ressalva:** stutter rítmico no SwiftShader (`med ~833.3ms / 1.20 FPS` Desktop Iso, `866.65ms` 3P, `849.95ms` Mobile Iso sob `load 2.7–4.5`, vs `200ms` na E5); GPU real 60 FPS não comprovado. |
| 10 | **Saúde Arquitetural e Cobertura** | 5.5 | 5.9 | 7.2 | 7.4 | 7.6 | 7.8 | **8.0** | **`+0.2`** | Módulos limpos em PR #97 (`colliders.ts`, `collision.ts`, `vehiclePhysics.ts`, `trafficManager.ts`) e PR #98 (`vehicleDamage3d.ts`, `skidMarks3d.ts`, `particles3d.ts`, `changelogData.ts` `v3.8.0`). Dívida: monolitos (`ThreeWorldRenderer.ts`, `engine.ts`, `App.tsx`, `styles.css`, `soundEngine.ts`) e `persistEngine()`. |

**Média aritmética:** `64.6 / 10 = 6.46` → **`6.5 / 10.0`** *(E1 Base `3.7` → E1 `4.2` → E2 `4.9` → E3 `5.2` → E4 `5.6` → E5 `6.2` → **E6 After `6.5`**; **Delta E5→E6: `+0.28`**).*

### 9.3 Checklist Verificado ao Vivo (PR #97, PR #98 & `v3.8.0`)

- **Selo `v3.8.0` em `MainMenu`/`SettingsModal` e `ChangelogModal` (`3.8.0`/`3.7.0`/`3.6.0`):** **PASS** *(14 emojis legados em entradas históricas `v3.0.0–v0.7.0`)*.
- **PR #97 — `parked:pickup:40` ausente da faixa/cruzamento:** **PASS**.
- **PR #97 — Tráfego desviando suavemente do carro parado:** **PARCIAL / FAIL (noite)** — fluido de dia (`d18`, `d21c`); travado com 3 carros à noite no ponto de ônibus (`d15`, `d16a`).
- **PR #98 — Dano externo `35% HP` & para-choque arrancado `8% HP`:** **PASS** (`d18`, `d18b`, `d18c`).
- **PR #98 — Trilhas contínuas de pneu visíveis:** **FAIL** (`d21b`, `d21c`).
- **PR #98 — Estilhaços / faíscas / sem poste atravessando capô:** **PARCIAL** (sem poste atravessando e props derrubáveis OK; explosão no `t=0ms` não congelada sob `~0.85s` SwiftShader).
- **PR #98 — Cockpit `D5`/`74 KM/H` exato, mangas contínuas, trinca fosca sem mancha âmbar:** **PASS** *(limpadores/gotas não visíveis em tempestade `95%` `d20`)*.
- **PR #98 — Blur de trauma isolado em `.canvas-host` (HUD nítido):** **PASS** (Desktop `d19` & Mobile `m09`).
- **Touch `>= 44×44px` (`55/55` Settings, `36/36` Dev, `5/5` pedais `>= 48px`), `overlaps: []`, `offscreen: []`:** **PASS**.
- **Mobile `m05` `1ª P.` externo:** **FAIL** (`VirtualJoystick` cobre `"Abrir Porta"` + spawn `0.7m` da porta).
- **Bloqueio estrito da isométrica no carro (Desktop/Mobile), `INV-SIM-01` `0.0%` (`d16a` === `d16b`), save/reload `4426B` (`d22`):** **PASS**.
- **Save fantasma em `localStorage` vazio (`persistEngine()`):** **FAIL** (`d01`).
- **Console / Warnings / Rede (`23` PNGs):** **PASS** — `0` `pageerrors`, `0` `console.error`, `0` `console.warning`, `0` `failed_requests`, `contextLost: false`.

### 9.4 Top 8 Defeitos Remanescentes (Direcionando a Época 7)

1. **`[P0]` Trilhas contínuas de pneu invisíveis (`d21b`, `d21c`) & deadlock noturno de 3 carros (`d15`, `d16a`).**
2. **`[P1]` Defeitos de geometria e estacionamento:** tirantes da `PADARIA` furando o toldo (`d21`, `d19b`), caminhão espremido no `MERCADO` (`d21b`, `d15`, `d16a`, `d22`), sedã bordô no gramado de `player_home` (`d18b`), meios-fios dente-de-serra em curva (`d21b`, `d21c`, `d20`, `d15`, `d22`), laje branca do posto (`d21c`), pontas retas de asfalto (`d02`, `d03`).
3. **`[P1]` Mobile `1ª P.` `VirtualJoystick` sobre `"Abrir Porta"` e spawn diante da porta (`e6a_m05_foot_1p.png`).**
4. **`[P1]` `persistEngine()` grava save fantasma após `localStorage.clear()` (`e6a_d01_main_menu.png`).**
5. **`[P1]` Regressão de stutter SwiftShader (`~1.5s` alternado, `med 833–866ms`) e 60 FPS em GPU real não comprovado.**
6. **`[P1]` Cockpit/3P polish:** retrovisor preto/falso (`d20`, `d19b`, `m09b`), limpadores/gotas ausentes em tempestade `95%` (`d20`), apoios de braço tijolo / coluna A oca, infotainment cortado (`m09b`), clip 3P no abrigo `ÔNIBUS` (`d14`), motorista invisível pelo vidro traseiro (`d18`, `d18c`, `d21`).
7. **`[P2]` Toasts de direção encostando na telemetria desktop, `Reparo Emergência ($12)` sobre o volante (`d19`), `14` emojis históricos no changelog, rodapé com baixo contraste (`d01`).**
8. **`[P2]` Neblina oliva no menu (`d01`), pose de guarda-chuva (`d14`, `d20`), áudio não auditado/monolítico (`soundEngine.ts` `855` LOC) e monolitos (`ThreeWorldRenderer.ts`, `engine.ts`, `App.tsx`, `styles.css`).**

---

## 10. Época 7 — Pós-Correção (`main` @ `03bfbb2`, PR #99 + PR #100, `v3.10.0`)

- **Veredito da Época 7:** **`EPOCH_7_PASS`** *(PR #99 `5b00a3f` e PR #100 `03bfbb2` entregaram um salto expressivo no pior gargalo da Época 6: **Áudio e Game Feel saltou `4.0 → 7.2` (`+3.2`, honestamente limitado por `--mute-audio`)**, **Física/Veículos subiu `6.6 → 7.2` (`+0.6`)**, **UI/UX subiu `7.5 → 7.8` (`+0.3`)**, **Gameplay subiu `6.5 → 6.8` (`+0.3`)**, **Cockpit/Câmeras subiu `7.1 → 7.3` (`+0.2`)** e **Arquitetura subiu `8.0 → 8.3` (`+0.3`)**. Verificado ao vivo: marcas contínuas de pneu por superfície (`concreto → lama/grama`, borracha preta no asfalto + hidrante derrubado e estilhaços), **save fantasma 100% corrigido** (`lsLen: 0`, sem `"Continuar Vida"` em Desktop e Mobile após `visibilitychange` + `pagehide` + reload), selo **`v3.10.0`** com **`0` emojis OS** em todo o `ChangelogModal`, limpadores varrendo ao vivo (`wiperSwishes: 0 → 8`), matriz completa **`window.__preciousAudioDebug()`**, bloqueio estrito da isométrica no carro **`PASS`**, pausa pura `speed === 0` **`0.0%` exato** e **`0` erros/warnings/pageerrors/falhas de rede** nas 4 suítes.)*
- **Veredito Geral Steam-Ready:** **`VETO`** *(Média aritmética: `69.6 / 10 = 6.96` → **`7.0 / 10.0`**, **`+0.50`** vs Época 6 Pós-Correção `6.46` [`6.5`] e **`+3.30`** vs Época 1 Baseline `3.66` [`3.7`] — ainda **`2.0` pontos abaixo** do gate `>= 9.0 / 10.0`, `0/10` dimensões `>= 9.0`, novos bugs P1 expostos ao vivo [derrapagem presa em `0 km/h` `P`, vazamento visual de `8.29%` durante `activeEvent` em `ThreeWorldRenderer.ts:947`, hidrante sem jorro visível], olhos-dores de geometria urbana, detalhes de cockpit/3P, deadlock noturno de 3 carros, stutter SwiftShader, ausência de escuta humana e 60 FPS em GPU real não comprovado.)*
- **Data da auditoria:** `2026-12-24`
- **Pasta de evidências:** `teamwork_tmp/precious_qa/epoch7_after/` (**16 PNGs** inspecionados via `view_file`: `12` desktop + `4` mobile; JSONs `metrics_suite1_menu_audio_foot.json`, `metrics_suite2_car_skids_audio.json`, `metrics_suite3_storm_pause_reload.json`, `metrics_suite4_mobile.json`).
- **PRs entregues na Época 7:**
  - **PR #99 (`5b00a3f`, `refactor/epoch7-layered-audio-engine`, `v3.9.0`):** refatoração modular de `apps/web/src/audio/` (3 bandas de ruído, limitador mestre `DynamicsCompressorNode`, `worldPauseGateGain`, oclusão acústica + reverb, sintetizador veicular, 3 loops de derrapagem, trovões sincronizados, Doppler, `window.__preciousAudioDebug()` e testes `FakeAudioContext`).
  - **PR #100 (`03bfbb2`, `feat(audio): wire UI/world foley, fix visible tire skids, guard persistEngine & v3.10.0 changelog`):** foley completo na UI e no mundo (`interactionAudio.ts`), hover discreto apenas em mouse, marcas contínuas de pneu visíveis sob baixas taxas de quadros (`skidMarks3d.ts`), guarda `decidePersistAction` (`saveGuard.ts`) eliminando save fantasma e remoção dos últimos emojis legados do changelog (`v3.10.0`).

### 10.1 Resposta Obrigatória — Página da Steam

> *"Se isso estivesse na página da Steam hoje, pareceria um jogo indie comercial ou um projeto amador?"*
>
> **A Época 7 entregou marcas contínuas de pneu por superfície e um motor Web Audio procedural em camadas que mudam a sensação de jogo real (`e7a_d19_car_3p_drive.png`, `e7a_d21c_skid_close_3p.png`, `e7a_d20_night_storm_cockpit.png`), além do Menu Principal vazio e do `ChangelogModal` limpo (`0` emojis). Ainda assim, eu vetaria o selo Steam-Ready hoje por 6 motivos concretos:** geometria urbana serrilhada na rua diagonal (`d21b`) e fins de rua brancos ofuscantes (`d15`/`d20`), derrapagem presa em `0.02686` a `0 km/h` `P`, vazamento visual de `8.29%` durante `activeEvent` (`ThreeWorldRenderer.ts:947`), hidrante derrubado com `hydrantGain: 0.205` sem spray visível, detalhes inacabados de cockpit/3P (motorista invisível em 3P, retrovisor preto/falso, sem gotas no para-brisa, infotainment cortado no mobile), deadlock noturno de 3 carros (`d15`/`d16a`), stutter rítmico SwiftShader e ausência de escuta humana (`--mute-audio`).

### 10.2 Tabela Comparativa E1 Base → E1 → E2 → E3 → E4 → E5 → E6 → E7 After

| # | Dimensão | E1 Base | E1 | E2 | E3 | E4 | E5 | E6 | **E7 After** | Delta (E6→E7) | Evidência ao Vivo (`03bfbb2` / `v3.10.0`) |
| :--- | :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | :--- |
| 1 | **Personagens 3D e Animação Humana** | 1.8 | 5.6 | 5.9 | 5.9 | 6.1 | 6.1 | 6.4 | **6.4** | `0.0` | Mangas contínuas (`d20`, `m09`), retratos feridos expressivos, motoristas NPC visíveis. Pendentes: motorista invisível em 3P (`d21c`), anéis de pulso (`m09`), guarda-chuva (`d15`, `d16a`). |
| 2 | **Mundo 3D, Materiais e Escala Urbana** | 2.5 | 2.5 | 5.1 | 6.1 | 6.2 | 6.1 | 5.8 | **5.8** | `0.0` | `MERCADO`/interiores/cozinha xadrez nítidos. Persistem dentes-de-serra da calçada na diagonal (`d21b`), fins de rua brancos (`d02`, `d10`, `d15`, `d20`), arbustos bolinha e cano solto (`d21c`), neblina oliva no menu (`d01`, `m01`). |
| 3 | **Iluminação, Atmosfera, Clima e Pós-Processamento** | 2.8 | 3.1 | 3.5 | 6.4 | 7.1 | 7.3 | 7.6 | **7.7** | **`+0.1`** | Chuva/ondulações/janelas quentes/reflexos molhados (`d15`, `d16a`, `d20`, `d22`), blur isolado em `.canvas-host` (`d19`). Deduções: neblina oliva (`d01`, `m01`), meios-fios brancos estourados à noite (`d15`, `d20`). |
| 4 | **Câmeras (Iso / 3ª / 1ª Pessoa) + Cockpit 3D** | 3.0 | 3.1 | 3.4 | 3.5 | 6.1 | 6.5 | 7.1 | **7.3** | **`+0.2`** | Limpadores varrendo ao vivo (`d20`), bloqueio estrito da Iso no carro **`PASS`** (D/M), painel `N 0 KM/H` / `RPM` / `F 99%` / `HP 45%`. Pendentes: retrovisor preto/falso (`d20`, `m09`), sem gotas no vidro, infotainment cortado (`m09`). |
| 5 | **Física, Direção e Colisão de Veículos** | 4.2 | 4.2 | 4.9 | 5.0 | 5.1 | 5.1 | 6.6 | **7.2** | **`+0.6`** | Trilhas contínuas de pneu por superfície (`d19`, `d21c`), hidrante derrubado + estilhaços, capô fumegando (`AUR-1042`), `collisions: 7`, `glassShatters: 3`, `curbBumps: 8`. Pendentes: fade rápido (`28s`), hidrante sem spray visível, deadlock noturno de 3 carros (`d15`, `d16a`). |
| 6 | **Profundidade de Gameplay e Loop Viciante** | 5.5 | 5.9 | 6.0 | 6.0 | 6.1 | 6.3 | 6.5 | **6.8** | **`+0.3`** | Save fantasma **100% corrigido** (`lsLen: 0` D/M), `Carteira Perdida`, multas (`$30`/`$75`), `Condução Nv.2` (`d19`), save/reload `8000B` (`d22`). |
| 7 | **UI/UX Editorial e Apresentação Comercial** | 3.8 | 3.9 | 4.0 | 3.8 | 3.6 | 7.4 | 7.5 | **7.8** | **`+0.3`** | `v3.10.0` em todos os selos, **`0` emojis OS** no `ChangelogModal`, `overlaps: []`, `offscreen: []`, `19/19` Settings e `5/5` pedais `>= 44–48px`. Pequenas deduções: toasts próximos à barra de direção, gap `Novidades/v3.10.0`, contraste do rodapé e `Acender Luz (Sala)`. |
| 8 | **Áudio e Game Feel** | 3.0 | 3.0 | 3.0 | 3.4 | 3.6 | 3.8 | 4.0 | **7.2** | **`+3.2`** | Matriz DSP ao vivo via `window.__preciousAudioDebug()` (seção 10.3) comprovando oclusão, reverb, RPM/marchas, misfire, limpadores, buzina, Doppler, hidrante e pause-gate. **Ressalva honesta:** `--mute-audio` impede escuta humana subjetiva; P1 `dryGainTarget: 0.0269` preso em `0 km/h` `P` e `uiOpen`/`uiClose`/`pageTurn` sem contadores. |
| 9 | **Performance e Estabilidade** | 4.5 | 5.0 | 5.6 | 4.7 | 4.5 | 5.4 | 5.1 | **5.1** | `0.0` | `0` erros/warnings/pageerrors/falhas de rede, `contextLost: false`, `speed === 0` `0.0%` exato. Deduções: vazamento visual `8.29%` durante `activeEvent` (`ThreeWorldRenderer.ts:947`), stutter rítmico SwiftShader (`max 1.93s–2.62s`), 60 FPS em GPU real não comprovado. |
| 10 | **Saúde Arquitetural e Cobertura** | 5.5 | 5.9 | 7.2 | 7.4 | 7.6 | 7.8 | 8.0 | **8.3** | **`+0.3`** | Pilha de áudio modular limpa (`ambienceEngine`, `dspUtils`, `impactAndFoley`, `surfaceResolver`, `vehicleSynth`, `interactionAudio`, `types`, `soundEngine`), `saveGuard.ts` puro, `skidMarks3d.ts`. Dívida: monolitos (`ThreeWorldRenderer.ts`, `App.tsx`, `engine.ts`, `styles.css`). |

**Média aritmética:** `69.6 / 10 = 6.96` → **`7.0 / 10.0`** *(Delta E6→E7: **`+0.50`**; Delta Base→E7: **`+3.30`**).*

### 10.3 Matriz de Telemetria DSP ao Vivo (`window.__preciousAudioDebug()`, `--mute-audio`)

> **Ressalva honesta:** Chromium headless executou com **`--mute-audio`**. Os parâmetros matemáticos do grafo Web Audio abaixo foram auditados ao vivo (`state=running`), mas **a escuta subjetiva humana (mix, timbre, clipping e estéreo Doppler) ainda não foi realizada**.

| Estado | `init` / `state` | `paused` / `gate` | `space` | `occHz` / `vehOccHz` | `reverbWet` | `rpm` / `f0` / `g` | Camadas & Contadores |
| :--- | :--- | :--- | :--- | ---: | ---: | :--- | :--- |
| `menu_open` (D) | `True` / `running` | `True` / **`0`** | `outdoor` | `20000` / `16000` | `0.07` | `820` / `31.4` / `0` | Todos `events = 0`, `breeze=0` |
| `outdoor_iso_idle` (D) | `True` / `running` | `False` / `1` | `outdoor` | `20000` / `16000` | `0.07` | `820` / `31.4` / `0` | `footsteps: 1`, `doorEvents: 1`, `uiClicks: 1` |
| `outdoor_after_walk` (D) | `True` / `running` | `False` / `1` | `outdoor` | `20000` / `16000` | `0.07` | `820` / `31.4` / `0` | **`footsteps: 15`** (`+14`) |
| `indoor_casa` (D) | `True` / `running` | `False` / `1` | **`indoor`** | **`1350`** / `900` | **`0.32`** | `820` / `31.4` / `0` | `breeze: 0.019`, `uiClicks: 2` |
| `car_entered_idle` (D) | `True` / `running` | `False` / `1` | **`cabin_3p`** | **`7500`** / `9500` | `0.11` | `820` / `31.4` / `0` | `doorEvents: 2`, `uiClicks: 2` |
| `after_foley` (D) | `True` / `running` | `False` / `1` | `cabin_3p` | `7500` / `9500` | `0.11` | `820` / `31.4` / `0` | **`horns: 1`**, **`passingTraffic: 2`**, `uiClicks: 6` |
| `DRIVE:0..6` peak (D) | `True` / `running` | `False` / `1` | `cabin_3p` | `7500` / `9500` | `0.11` | **`5413` / `120.9` / `4`** | `gearIdx` `0→4→1→3→4→2→3`, `collisions: 5` |
| `SKID:0..4` (`0 km/h` `P`!) | `True` / `running` | `False` / `1` | `cabin_3p` | `7500` / `9500` | `0.11` | `820` / — / `P` | **BUG:** `maxSkid: 0.245`, **`drySkid: 0.0269`!** |
| `after_skid_stop` (D) | `True` / `running` | `False` / `1` | `cabin_3p` | `7500` / `9500` | `0.11` | `820` / `31.4` / `0` | `misfire: True`, **`hydrantGain: 0.205`**, `collisions: 7`, `glassShatters: 3`, `curbBumps: 8`, `passingTraffic: 4`, `purchases: 1` |
| `cabin_1p_storm` (D) | `True` / `running` | `False` / `1` | **`cabin_1p`** | **`1050`** / `1180` | **`0.20`** | `820` / `31.4` / `0` | **`rainCab: 0.333`, `rainOut: 0`**, **`wiperSwishes: 5`**, `collisions: 2`, `glassShatters: 1` |
| `outdoor_storm_iso` (D) | `True` / `running` | `False` / `1` | `outdoor` | `20000` / `16000` | `0.07` | `820` / `31.4` / `0` | **`rainOut: 0.266`, `rainCab: 0`**, `breeze: 0.141`, **`wiperSwishes: 8`**, `doorEvents: 3` |
| `paused_t0` / `t1` (D) | `True` / `running` | **`True` / `0`** | `outdoor` | `20000` / `16000` | `0.07` | `820` / `31.4` / `0` | `rainOut: 0`, `rainCab: 0`, `breeze: 0`, `uiClicks: 4` |
| `after_reload` (D) | `True` / `running` | **`True` / `0`** | `outdoor` | `20000` / `16000` | `0.07` | `820` / `31.4` / `0` | Contadores zerados, pausa preservada |
| `m_menu_open` (M) | `False` / `uninit` | `True` / **`0`** | `outdoor` | `20000` / `16000` | `0.07` | `800` / `30.0` / `0` | Pré-gesto seguro |
| `m_car_cockpit` (M) | `True` / `running` | `False` / `1` | **`cabin_1p`** | **`1050`** / `1180` | **`0.20`** | `820` / `31.4` / `0` | `passingTraffic: 3`, `doorEvents: 2`, `uiClicks: 7` |

### 10.4 Top 8 Defeitos Remanescentes (Direcionando a Época 8)

1. **`[P1]` Dentes-de-serra da calçada na diagonal, fins de rua brancos e geometria urbana (`d21b`, `d21c`, `d02`, `d10`, `d15`, `d20`).**
2. **`[P1]` Derrapagem presa em `0 km/h` `P` (`dryGainTarget: 0.02686`) e vazamento visual de `8.29%` durante `activeEvent` (`ThreeWorldRenderer.ts:947`).** *(Ambos corrigidos no PR 8A!)*
3. **`[P1]` Realismo do cockpit, retrovisor preto/falso, limpadores/gotas, infotainment cortado no mobile e motorista invisível em 3P (`d20`, `d21c`, `m09`).**
4. **`[P1]` Hidrante quebrado sem spray visível apesar de `hydrantGain: 0.205` e fade rápido das marcas de pneu (`28s`).**
5. **`[P1]` Stutter rítmico no SwiftShader (`max 1.93s–2.62s`) e 60 FPS em GPU real não comprovado.**
6. **`[P1]` Deadlock noturno de 3 carros (`d15`, `d16a`) *(corrigido no PR 8A!)* e reauditoria de `m05` no mobile.**
7. **`[P2]` Contraste menor de UI, folga dos toasts e contadores ausentes de áudio (`uiOpens`/`uiCloses`/`pageTurns` — *adicionados no PR 8A!*).**
8. **`[P2]` Neblina oliva no menu, árvores facetadas, escuta humana pendente e monolitos (`ThreeWorldRenderer.ts`, `App.tsx`).**

---

## 11. Época 8 — Pós-Correção (`main` @ `f5638f1`, PR #101–#106, `v3.11.0–v3.16.0`)

- **Veredito da Época 8:** **`EPOCH_8_PASS`** *(Todos os bloqueadores `[P0]` do `VETO` `bdaba1c` — oceano de Porto Sol enterrado sob grama, rochas com wireframe/z-fighting, pinheiros flutuantes nas colinas, z-fighting e faixa branca noturna na rodovia oeste, haste diagonal sob toldo do `MERCADO`, teto verde-oliva, luz interna fraca ao meio-dia, sobreposição caminhão × sedan estacionado, estouro branco nos polegares, 3 entregas idênticas, card órfão em Carreira e quebra `Offline-first` no mobile — foram **corrigidos e verificados ao vivo** em Chromium `1280×720` + `390×844 @2x`.)*
- **Veredito Geral Steam-Ready:** **`VETO`** *(Média aritmética: `73.6 / 10 = 7.36` → **`7.4 / 10.0`**, **`+0.26`** vs Época 8 `7.1` [`7.10`], **`+0.40`** vs Época 7 `7.0` [`6.96`] e **`+3.70`** vs Época 1 Baseline `3.7` [`3.66`]. Ainda **`1.64` pontos abaixo** de `>= 9.0 / 10.0`, **`0/10`** dimensões `>= 9.0`, **P0 aquecimento mobile aberto para a Época 9**, escuta humana pendente sob `--mute-audio` e `60 FPS` em GPU física não comprovados.)*
- **Data da auditoria:** `2026-12-24`
- **Pasta de evidências:** `teamwork_tmp/precious_qa/epoch8_reverify/` (**31 PNGs** inspecionados via `view_file`: `26` desktop + `5` mobile; `7` JSONs `metrics_s1b_interior.json`, `metrics_s2a_coast.json`, `metrics_s2b_estuary_career.json`, `metrics_s3a_drive_hydrant.json`, `metrics_s3b_storm_cockpit.json`, `metrics_s4a_mobile_menu_foot.json`, `metrics_s4b_mobile_cockpit.json`).
- **PRs entregues na Época 8:**
  - **PR #101 (`v3.11.0`, PR 8A):** profundidade de gameplay, contratos de entrega com coleta/prazo, multas ativas, `MonotonicSaveQueue`, deadlock de tráfego, pausa visual `activeEvent`/`activeDialogue`, silêncio de derrapagem `0 km/h` `P` e contadores `uiOpens`/`uiCloses`/`pageTurns`.
  - **PR #102 (`v3.12.0`, PR 8B):** orla costeira de *Porto Sol* (praia curva, oceano shader, píer, barcos atracados, farol e foz do *Rio da Serra*).
  - **PR #103 (`v3.13.0`, PR 8C):** clearances de veículos/spawn, cul-de-sac, rodovia oeste, calhas/toldos, contraste da luz interna, hidrante animado, asfalto noturno e anatomia.
  - **PR #104 (`v3.14.0`, PR 8D):** cockpit 3D com retrovisor `256×64` ao vivo, limpadores/gotas, motorista visível em 3P, enquadramento mobile e micro-polimento de UI.
  - **PR #105 (`9a4f8d4`, `v3.15.0`, PR 8E):** **correção `[P0]` do oceano enterrado** (chunks fora do mapa deixaram de emitir grama sólida `+0.06m` sobre o mar e a extensão oeste da rodovia), árvores das encostas aterradas por interpolação baricêntrica, fim do z-fighting/borda branca da rodovia oeste e teto drywall branco-quente sem tom oliva.
  - **PR #106 (`f5638f1`, `v3.16.0`, PR 8F):** tráfego respeitando `parkedVehicles`, câmera 3P DDA contra cabines/OBBs, placas Mercosul únicas, gêiser orgânico de hidrante, capuz do cluster esculpido, pele fosca sem estouro nos polegares, grade 3 colunas em `CareerHubModal`, `Offline-first` alinhado no mobile e intervalo do retrovisor `3/5/0`.

### 11.1 Evolução da Rubrica na Época 8 (`v3.14` → `v3.16`)

| # | Dimensão | E1 Base | E7 After | E8 After (`v3.14`) | **E8 Re-Verify (`v3.16`)** | Delta | Evidência ao Vivo (`f5638f1`) |
| :--- | :--- | ---: | ---: | ---: | ---: | ---: | :--- |
| 1 | **Personagens 3D e Animação Humana** | 1.8 | 6.4 | 6.6 | **6.6** | `0.0` | Polegares/mãos foscos (`d20`, `m09`), motorista visível em 3P (`d19`), guarda-chuva recolhido sob varanda (`d15b`). Deduções: nós dos dedos esféricos, manga direita atrás dos pedais (`m09`). |
| 2 | **Mundo 3D, Materiais e Escala Urbana** | 2.5 | 5.8 | 5.5 | **6.6** | **`+1.1`** | **`[P0]` oceano aberto** (`d11`, `d11b`, `d12`, `d13`), barcos na água, píer, rochas fechadas, árvores aterradas, rodovia oeste limpa, toldos limpos, teto neutro (`d10c`), sem clipe caminhão×sedan (`d11b`). |
| 3 | **Iluminação, Atmosfera, Clima e Pós-Processamento** | 2.8 | 7.7 | 7.6 | **7.9** | **`+0.3`** | Delta quente ao meio-dia (`d10a→d10b`, luma `117.3→123.84`, `+5.58%`), poças/faróis noturnos (`d15`, `d20`), píer estrelado (`d12`). |
| 4 | **Câmeras (Iso / 3ª / 1ª Pessoa) + Cockpit 3D** | 3.0 | 7.3 | 8.1 | **8.0** | `-0.1` | Capuz arredondado, retrovisor ao vivo, limpadores/gotas, `08:14` sem corte (`m09`), bloqueio Iso no carro **`PASS`**. Dedução: `d21c` colapsou 3P dentro da cabine em batida fechada. |
| 5 | **Física, Direção e Colisão de Veículos** | 4.2 | 7.2 | 7.5 | **7.7** | **`+0.2`** | Placas únicas (`AUR-1042` vs `5Y94`), zero clipe `d11b`, zonas Pt-BR verificadas no core (`carCondition.ts`), telemetria RPM/marchas/vidro/lesão. |
| 6 | **Profundidade de Gameplay e Loop Viciante** | 5.5 | 6.8 | 7.2 | **7.6** | **`+0.4`** | 3 contratos de entrega distintos com `origem → destino` (`d14d`), 3 trilhas balanceadas (`d14`), multas `$105`, `5/5` tiers no Modo Dev (`m06`). |
| 7 | **UI/UX Editorial e Apresentação Comercial** | 3.8 | 7.8 | 8.1 | **8.3** | **`+0.2`** | `v3.16.0` consistente, **`0` emojis** em `changelogData.ts`, `Offline-first` alinhado (`m01`), `overlaps: []`, `smallTouch: 0`, `60/60` Settings, `5/5` pedais `>= 48px`, fontes `Fraunces`/`Plus Jakarta Sans`/`JetBrains Mono` carregadas. |
| 8 | **Áudio e Game Feel** | 3.0 | 7.2 | 7.7 | **7.7** | `0.0` | `menu_open` `gate=0`, `uiOpens/uiCloses/pageTurns` ativos, `surfGain=0.1353`, `hydrantGain=0.22`, `waterGain=0.12`, derrapagem em `P+Space` `0`, `storm_paused` congelado. Limitado por `--mute-audio` (sem escuta humana). |
| 9 | **Performance e Estabilidade** | 4.5 | 5.1 | 4.3 | **4.8** | **`+0.5`** | **`0` erros/warnings/pageerrors/falhas**, pausa oceano **`0.0%`**, pausa tempestade **`0.0154%`**. Gargalos severos: Cockpit D `2.4s`, M `1.56s`, `MainMenu` sem cap (`20 FPS` SwiftShader) e **P0 aquecimento mobile**. |
| 10 | **Saúde Arquitetural e Cobertura** | 5.5 | 8.3 | 8.4 | **8.4** | `0.0` | Core/web limpos, `INVARIANTS.md` sincronizado; dívida de 5 monolitos (`15,183 LOC`: `engine.ts`, `vehicleAssets3d.ts`, `App.tsx`, `ThreeWorldRenderer.ts`, `coastalOcean3d.ts`). |

**Média aritmética:** `73.6 / 10 = 7.36` → **`7.4 / 10.0`** *(E1 Base `3.7` → E7 `7.0` → E8 `7.1` → **E8 Re-Verify `7.4`**).*

### 11.2 Baseline **Época 9 BEFORE** — SwiftShader `requestAnimationFrame`

| Cenário | Viewport / Backing | `samples` | `min_ms` | `med_ms` | `avg_ms` | `max_ms` | `fps_med` | `fps_avg` |
| :--- | :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **`MainMenu` Desktop** | `1280×720` | 10 | `33.3` | **`50.0`** | **`50.0`** | `66.7` | `20.00` | `20.00` |
| **`MainMenu` Mobile** | `390×844` (`585×1266`) | 10 | `33.2` | **`50.0`** | **`50.0`** | `83.4` | `20.00` | `20.00` |
| **`Desktop Iso` (`12:00` clear)** | `1280×720` | 10 | `66.8` | **`891.6`** | **`1005.0`** | `3116.5` | `1.12` | `1.00` |
| **`Desktop Cockpit` (`23:15` storm + mirror RT)** | `1280×720` | 10 | `516.7` | **`2566.6`** | **`2408.2`** | `4783.1` | `0.39` | `0.42` |
| **`Mobile Iso` (`12:00` clear)** | `390×844` (`585×1266`) | 10 | `33.3` | **`116.7`** | **`440.0`** | `1300.0` | `8.57` | `2.27` |
| **`Mobile Cockpit` (`08:09` clear + mirror RT)** | `390×844` (`585×1266`) | 10 | `116.7` | **`1466.6`** | **`1561.6`** | `3199.8` | `0.68` | `0.64` |

### 11.3 Top 8 Defeitos Remanescentes (Alimentando Épocas 9 e 10)

1. **`[P0 — Diretiva Época 9]` Aquecimento Mobile & Draw Calls/Sombras/Compositor (`App.tsx`, `ThreeWorldRenderer.ts`, `buildingBuilder.ts`, `postProcessing3d.ts`, `styles.css`):** explosão de `12k–20k` draw calls (arrays de 6 materiais por parede + mobília oculta + `PointLight`s), `shadowMap.autoUpdate = true`, `MainMenu` rodando sem cap, `backdrop-filter: blur()` empilhado e 5 monolitos (`15,183 LOC`).
2. **`[P1]` Câmera 3P colapsando dentro da cabine / furgão oco (`e8r_d21c`).**
3. **`[P1]` Dois pinheiros grandes plantados dentro da pista/acostamento da rodovia oeste (`e8r_d02b`).**
4. **`[P1]` Ilha retangular de calçada (`56, 31`), cunha de grama crua, zebra/stop sobrepostas e dentes-de-serra diagonais (`e8r_d05b`).**
5. **`[P1]` Batente marrom de porta sobrepondo janela central em casa vizinha (`e8r_d19`).**
6. **`[P2]` Gêiser do hidrante tímido (névoa cinza) e quina reta `90°` na foz de *Porto Sol* (`e8r_d21d`, `e8r_d13`).**
7. **`[P2]` Telemetria desktop sobre multimídia (`d20`), manga direita atrás dos pedais mobile (`m09`), punhos esféricos e emoji `🏆` cru no toast de `Marco de vida` (`d19`).**
8. **`[P2]` Poste atravessando borda esquerda do `MainMenu` (`d01`), céu hazy, asfalto noturno distante escuro (`d15`), nome `"Posto Sol (Vila Aurora)"` (`d14d`), escuta humana de áudio e `deserialize()` limpando postura `'driving'` quando `inCar === false`.**

---

## 12. Época 9 — Pós-Correção (`main` @ `8221332`, PR #107–#115, `v3.17.0–v3.25.0`)

- **Veredito da Época 9:** **`EPOCH_9_PASS`** *(O PR 9I [`8221332` / `v3.25.0`] resolveu **todas as regressões não-lossless do PR 9H** e atingiu decisivamente a meta de otimização térmica sem perda visual da Época 9: **`Desktop Cockpit` tempestade com retrovisor ao vivo (`mir=64`) caiu `3,545 → 869` chamadas (`-75.5%` vs E9a)** e **`577,038 → 202,081` tris (`-65.0%`, `mirrorTris 35.8K → 24.2K`)**; **`Mobile Cockpit` com retrovisor (`mir=60`) caiu `1,604 → 617` (`-61.5%`, `1,093.29ms` média SwiftShader — mais rápido de toda a série)**; **`Car 3P` caiu `1,435 → 652` (`-54.6%`)**; **`Desktop Iso` caiu `450 → 226` (`-49.8%`)**; **`programCount` caiu `212 → 135/136` (`-76..-77` shaders!)**; `Interior Light ON` atingiu `prog=134` (`Δ=0`); `Stress 2` atingiu `prog 135 → 136` (`Δ=+1`) e `max_calls=658` (`-40.7%` vs E9f); `5/5` capturas pausadas atingiram `tFps=15 / calls=0 / pass=0`; pausa `INV-SIM-01` congelou **`0.0%` byte-exato** (Oceano e Cockpit); **`0` `backdrop-filter`** em todas as 6 superfícies; todos os vidros `LOD1` recuperados, 3 discos brancos de fumaça no para-brisa `d20` eliminados (`px>=230: 0`), manga direita em `m09` livre de `FM 98.7`/trilho/pedais, chanfro de meio-fio em 4 ramos corrigido, **`v3.25.0`** com **`32/32`** acentos Pt-BR e **`0`** emojis brutos, 5 monólitos reduzidos em `-357 LOC` (`16,000 → 15,643`) e `world_other` em `breakdown` reduzido de `443 → 2..13`.)*
- **Veredito Geral Steam-Ready:** **`VETO`** *(Média aritmética: `78.1 / 10 = 7.81` → **`7.81 / 10.0`**, **`+0.45`** vs E8r `7.36`, **`+0.47`** vs E9a `7.34`, **`+0.40`** vs E9r `7.41`, **`+0.36`** vs E9f `7.45`, **`+0.21`** vs E9h `7.60` e **`+4.15`** vs E1 Baseline `3.66`. Ainda **`1.19` ponto abaixo** do gate `>= 9.0 / 10.0`, **`0/10`** dimensões `>= 9.0`, pendências abertas de GPU física / termometria mobile real e `--mute-audio`.)*
- **Data da auditoria:** `2026-12-24`
- **Diretiva P0 Preservada:** ZERO degradação visual no modo `High` (PBR, ACES, bloom seletivo, céu dinâmico, oceano de *Porto Sol*, sombras nítidas, personagens e veículos esculpidos preservados).
- **Pasta de evidências:** `teamwork_tmp/precious_qa/epoch9_pr9i/` (**`32` PNGs**: `20` desktop `1280×720`, `5` mobile `390×844 @2x` e `7` crops com zoom — `28` vistas/crops únicos inspecionados via `view_file` + `5` JSONs).

### 12.1 PRs Entregues na Época 9 (`#107`–`#115`, `v3.17.0`–`v3.25.0`)

| PR | Merge SHA | Versão | Resumo Técnico |
| :--- | :--- | :--- | :--- |
| **PR #107** | `19b7201` | `v3.17.0` | Batching em `buildingBuilder.ts`, culling de mobília fechada, instancing em `streetscapeBuilder3d.ts`, sombras sob demanda, frustum culling do oceano e `window.__preciousPerfDebug()`. |
| **PR #108** | `c485e95` | `v3.18.0` | Agendamento térmico `rAF` (`60`/`45`/`30`/`15`/`0 FPS`), remoção de `backdrop-filter: blur` em camadas móveis/HUD, cache de snapshot e throttle de `AudioParam` (`25 Hz`). |
| **PR #109** | `bbfe7eb` | `v3.19.0` | Streaming incremental LRU (`<= 40` chunks), cache de slots `PMREM` (`18` slots), culling regional `85m`, hash espacial `O(N)` de NPCs, guarda de geração em *Nova Vida* e recuperação WebGL. |
| **PR #110** | `e202705` | `v3.20.0` | Câmera 3P segura em obstáculos, realinhamento global das portas oeste, corredor da rodovia oeste, entroncamento `(56, 31)`, higiene editorial sem emoji bruto e modularização inicial. |
| **PR #111** | `96fd933` | `v3.21.0` | Camada/frustum do retrovisor (`rearMirrorPass3d.ts`, `70m`), proxy `LOD1` de veículos, skip de renderização pausada (`calls=0`), telemetria de stalls reais (`>= 5s`) e fases JS. |
| **PR #112** | `428ee4b` | `v3.22.0` | Arcos quadráticos de Bézier no tráfego, calibração de vidros/bloom (`1.65`), fim do moiré no *Centro Cívico*, letreiro iluminado no *Píer de Porto Sol*, mãos esculpidas no cockpit e chanfros convexos. |
| **PR #113** | `09af341` | `v3.23.0` | Loteamento por chunk de prédios, instancing rígido de mobiliário, pré-aquecimento inicial de shaders, remoção do blur CSS de tela e céu dourado de 3 paradas. |
| **PR #114** | `4254aa0` | `v3.24.0` | Loteamento por cor de vértice, 2 regimes pré-compilados de luz (`0/0` dia e `4+1/2` noite), proxies `LOD1`/`LOD2`, `shadowCalls`/`shadowTris` diretos e `breakdown` semântico inicial. |
| **PR #115** | `8221332` | `v3.25.0` | **PR 9I:** pilha de cabine `LOD1` em 3 fatias com vidro opaco acetinado, pré-aquecimento exato `0/0` e `5/2` (sem `PointLight` no cockpit), correção de 4 ramos de meio-fio chanfrado, `shadowDiag`, fade de fumaça 1P, pool global de vidros e `world_other` `443 → 2..13`. |

### 12.2 Evolução da Rubrica na Época 9 (`E8r → E9a → E9r → E9f → E9h → PR 9I`)

| # | Dimensão | E8r (`v3.16`) | E9a (`v3.20`) | E9r (`v3.22`) | E9f (`v3.23`) | E9h (`v3.24`) | **PR 9I (`v3.25`)** | Δ (`E8r→E9I`) | Evidência Principal (`8221332`) |
| :--- | :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | :--- |
| 1 | **Personagens 3D e Animação Humana** | 6.6 | 6.6 | 6.7 | 6.8 | 6.8 | **6.9** | **`+0.3`** | Manga direita livre de rádio/trilho/pedais (`m09`); idosa com coque/óculos (`d21b`). Pendências: mãos escuras no cockpit noturno (`d20`), polegares `m05`, NPCs no asfalto (`d02`/`d02b`) e recorte leve sob porta/para-choque (`d21c`). |
| 2 | **Mundo 3D, Materiais e Escala Urbana** | 6.6 | 7.1 | 7.3 | 7.3 | 7.0 | **7.4** | **`+0.8`** | Todos os vidros `LOD1` recuperados (`d05`, `s2`, `d21b`, `d19`, `m09`), `delivery_truck` alinhado e chanfro de 4 ramos sem pontas. Pendências: z-fighting mínimo na saia do baú (`crop_e9i_s2_truck.png`), floreiras facetadas (`s5`). |
| 3 | **Iluminação, Atmosfera, Clima e Pós-Processamento** | 7.9 | 7.8 | 7.9 | 8.0 | 8.2 | **8.3** | **`+0.4`** | Discos brancos de fumaça no para-brisa `d20` eliminados (`px>=230: 0`), santantônio da picape (`d21b`) sem estouro (`px>=230: 0`), píer iluminado (`d12`) e tempestade `d15` nítida. Pendência: bounce fill suave nas mãos `d20`. |
| 4 | **Câmeras (Iso / 3ª / 1ª Pessoa) + Cockpit 3D** | 8.0 | 7.8 | 8.1 | 8.1 | 8.1 | **8.3** | **`+0.3`** | `m09` livre de `FM 98.7`/trilho/pedais, `mirrorTris -32.3%` (`24.2K` D / `23.0K` M), bloqueio Iso no carro **`PASS`** (D/M). Pendência: furgão branco fechado `3P` não reproduzido. |
| 5 | **Física, Direção e Colisão de Veículos** | 7.7 | 7.8 | 7.8 | 7.8 | 7.9 | **7.9** | **`+0.2`** | Cruzamento real de chunk (`18,12 → 37.07,12.39`), estilhaços/fumaça/marcas (`s2`, `d19`), placa `AUR-1042` e quina da picape eliminada. Pendências: NPC derrubado clipa levemente em `d21c`, `s2` subiu na calçada. |
| 6 | **Profundidade de Gameplay e Loop Viciante** | 7.6 | 7.6 | 7.6 | 7.6 | 7.6 | **7.6** | `0.0` | Economia, `Multas $75`, `2 ferimentos`, `CAIXA 24H`, combustível/reparo, `Picape Utilitária` e `compact_sedan` validados; foco de profundidade na Época 10+. |
| 7 | **UI/UX Editorial e Apresentação Comercial** | 8.3 | 8.4 | 8.2 | 8.4 | 8.5 | **8.6** | **`+0.3`** | **`v3.25.0`** consistente, **`32/32`** acentos Pt-BR, **`0`** emojis brutos, **`bf=0`** em 6 superfícies, `m01` fenda esquerda `0/600`, `d01` margem roda traseira `53px`, `60/60` Settings `>=44px`, `5/5` pedais `>=48px`. |
| 8 | **Áudio e Game Feel** | 7.7 | 7.7 | 7.7 | 7.7 | 7.7 | **7.7** | `0.0` | Telemetria `window.__preciousAudioDebug()` limpa, `hidden → suspended → running` e pausa `gate=0`. Limitada honestamente em `7.7` (`--mute-audio`). |
| 9 | **Performance e Estabilidade** | 4.8 | 4.2 | 4.5 | 4.4 | 6.0 | **7.0** | **`+2.2`** | **`Desk. Cockpit -75.5%` calls**, **`Mobile Cockpit -61.5%` (`1,093ms`)**, **`Car 3P -54.6%`**, **`prog 212→135/136`**, `Interior Light Δ=0`, `Stress 2 Δ=+1`, `0` erros/warnings/`contextLost`, `5/5` pausa `0` calls / `tFps=15`, `0.0%` pausa exata. Limitada em `7.0` por `Porto Sol Night prog 135→162`, `shadowCalls=0` em `(37..38,12)`, spikes SwiftShader `11.5–27.1s` e GPU física/mobile real não verificados. |
| 10 | **Saúde Arquitetural e Cobertura** | 8.4 | 8.4 | 8.3 | 8.4 | 8.2 | **8.4** | `0.0` | 5 monólitos recuaram `-357 LOC` (`16,000 → 15,643`), `world_other` caiu `443 → 2..13`, `building_static uniqueMats 57 → 22`. Pendências: `wrapShadowMapStats` mascara invocação #1 com #15 (`OutputPass`), `shadowCalls=0` e decomposição dos 5 monólitos na Época 10. |
| — | **Média Aritmética** | **7.36** | **7.34** | **7.41** | **7.45** | **7.60** | **7.81** | **`+0.45`** | *Veredito da Época 9: **`EPOCH_9_PASS`** (`VETO` geral Steam-Ready).* |

### 12.3 Tabela Quantitativa `window.__preciousPerfDebug()` — Otimização Sem Perda Visual

| Cenário | `calls` (E9a → E9r → E9f → E9h → **PR 9I**) | Δ vs E9a | `tris` (**PR 9I**) | `prog` / `tFps` / `bf` | SwiftShader `avg_ms` (E9f → E9h → **PR 9I**) |
| :--- | :--- | ---: | ---: | :--- | :--- |
| **`Desktop Cockpit` Storm (`mir=64`)** | `3,545 → 2,020 → 1,837 → 977 →` **`869`** | **`-75.5%`** | **`202.1K`** *(E9a `577.0K`, **`-65.0%`**; `mirT 24.2K`)* | `135` *(vs `212`)* / `60` / `0` | `2,664.9 → 3,578.2 →` **`2,888.2`** (`med 1,816.6`) |
| **`Mobile Cockpit` Clear (`mir=60`)** | `1,604 → 1,388 → 1,087 → 640 →` **`617`** | **`-61.5%`** | **`143.1K`** *(E9a `269.1K`, **`-46.8%`**; `mirT 23.0K`)* | `135` / `60` / **`0`** | `1,779.9 → 1,206.6 →` **`1,093.3`** *(mais rápido!)* |
| **`Car 3P Drive`** | `1,435 → 1,091 → 793 → 712 →` **`652`** | **`-54.6%`** | **`141.6K`** | `137` / `60` / `0` | — |
| **`Desktop Iso` Ativo** | `450 → — → 446 → 277 →` **`226`** | **`-49.8%`** | **`68.1K`** *(E9a `126.1K`, **`-46.0%`**)* | `134` / `60` / `0` | `timeout → 1,272.9 →` **`927.1`** (`-27.2%`) |
| **`Storm Iso` Ativo** | `436 → 473 → 424 → 263 →` **`256`** | **`-41.3%`** | **`72.4K`** | `136` / `60` / `0` | `— → — → 63.5` |
| **`Interior Light ON`** | `— → 531 → 440 → 438 →` **`410`** | — | **`68.8K`** | **`134` (`Δ=0`!)** / `60` / `0` | — |
| **`Mobile Iso` Ativo** | `200 → — → 255 → 186 →` **`192`** | `-4.0%` | **`62.5K`** | `134` / `60` / **`0`** | `943.3 → 1,018.3 → 1,380.0` |
| **`MainMenu` D / M** | `308/248 → 260/250 → 264/235 → 221/177 →` **`192/179`** | **`-37.7%/-27.8%`** | **`51.4K / 49.8K`** | `136/134` / `45/30` / **`0/0`** | `927.7/1,111.6 → 605.0/490.0 →` **`601.6/645.0`** |
| **Pausa (`5/5` superfícies ociosas)** | `calls=0` (`0/0/0`), `pass=0`, `shdw/s=0` | **`-100%`** | **`0`** *(diff **`0.0%`** byte-exato!)* | **`tFps=15`** / **`bf=0`** | — |

- **`Stress Test 1` (Clique precoce em "Nova Vida"):** **`PASS`** (`menuOpen: false` 4/4, `08:00 → 08:01`, `prog: 134` estável, `calls: 208–234`).
- **`Stress Test 2` (Cruzamento real de chunk dirigindo `x=24`):** **`PASS` (`prog 135 → 136`, `Δ=+1 <= 2`, `max_calls=658` [`-40.7%` vs E9f], `max_cache=31 <= 40`, `pmremBakes=2`)** com ressalvas honestas abaixo (`26.7–27.1s` flush SwiftShader e `shadowCalls=0` em `(37..38, 12)`).
- **`Stress Test 3` (`5×` + `2×` `+1h` cache PMREM):** **`PASS`** (`pmremBakes: 2 → 2 → 3` na virada de fase do meio-dia; `prog=139` estável).
- **`document.visibilityState === 'hidden'`:** **`PASS`** (`audio: suspended → running`, `targetFps: 0`).
- **Categorias semânticas `breakdown` (`Desktop Cockpit`):** `world_other` **`443 → 13`** (`2..13` global) e `building_static uniqueMats` **`57 → 22`**.

### 12.4 Ressalvas Honestas e Itens Carregados para a Época 10+

1. **Flush SwiftShader vs GPU física:** picos isolados de `11.5–27.1s` (`Stress 2 tMax=27,143.6ms` com fases JS `38.0ms`, `texΔ=0 / geomΔ=1`) exigem validação em **hardware GPU e celular real** (FPS 60 + termometria + bateria).
2. **`Porto Sol Night` (`prog 135 → 162`, `+27` shaders / `8.5s` render):** incluir shaders noturnos do oceano costeiro em `prewarmSceneShaders`.
3. **Anomalia de diagnóstico `shadowCalls=0` em `(37..38, 12)` e overwrite em `wrapShadowMapStats`:** `EffectComposer` executa 15 invocações sobrescrevendo `diag.lightsLen` com `OutputPass` (#15).
4. **Áudio `--mute-audio`:** verificado apenas programaticamente via `window.__preciousAudioDebug()` (escuta humana pendente).
5. **Acabamento visual/arquitetural:** mãos escuras no cockpit noturno (`e9i_d20`), z-fighting leve na saia do `delivery_truck` (`crop_e9i_s2_truck.png`), NPC derrubado clipando levemente sob porta do `MERCADO` (`e9i_d21c`), floreiras facetadas (`s5`), furgão branco fechado `3P` / cabelo cacheado em close-up não reproduzidos e **decomposição estrutural dos 5 monólitos (`engine.ts`, `ThreeWorldRenderer.ts`, `vehicleAssets3d.ts`, `App.tsx`, `coastalOcean3d.ts`)**.

### 12.5 Evidências Capturadas (`epoch9_pr9i/`)

- **Desktop (`1280×720`, `20` PNGs):** `e9i_d01_main_menu.png`, `e9i_d01b_changelog_modal.png`, `e9i_d02_spawn_west_highway.png`, `e9i_d02b_west_highway_close.png`, `e9i_d05_y_junction_crosswalks.png`, `e9i_d10a_interior_light_off.png`, `e9i_d10b_interior_light_on.png`, `e9i_d11_porto_sol_ocean_day.png`, `e9i_d12_porto_sol_ocean_night.png`, `e9i_d12_pause_t0.png`, `e9i_d12_pause_t1.png`, `e9i_s2_after_chunk_cross.png`, `e9i_s5_curb_spur_exact.png`, `e9i_d19_car_3p_drive.png`, `e9i_d21c_skid_close_3p.png`, `e9i_d21b_tall_vehicle_3p.png`, `e9i_d20_night_storm_cockpit.png`, `e9i_d20_pause_t0.png`, `e9i_d20_pause_t1.png`, `e9i_d15_night_storm_foot_iso.png`.
- **Mobile (`390×844 @2x`, `5` PNGs):** `e9i_m01_main_menu.png`, `e9i_m02_foot_iso.png`, `e9i_m05_foot_near_door.png`, `e9i_m06_settings_modal.png`, `e9i_m09_car_cockpit.png`.
- **Zoomed Crops (`7` PNGs):** `crop_e9i_d05_car.png`, `crop_e9i_s2_van.png`, `crop_e9i_s2_truck.png`, `crop_e9i_d21b_cars.png`, `crop_e9i_d19_sedan.png`, `crop_e9i_d20_hood_smoke.png`, `crop_e9i_s2_curb_spur.png`.
- **JSONs (`5`):** `metrics_s1_menu_world_stress.json`, `metrics_s2_coast_stress23.json`, `metrics_s3_drive_storm_cockpit.json`, `metrics_s4_mobile_full.json`, `metrics_s5_curb_mirror.json`.

---

## 13. Época 10 — Pós-Correção (`main` @ `e02f48c`, PR #116–#119, `v3.26.0–v3.29.0`)

- **Veredito da Época 10:** **`EPOCH_10_PASS`** *(O PR 10D [`e02f48c` / `v3.29.0`, PR #119] resolveu **todos os 5 bloqueadores do `VETO` `qa_epoch10_after` (`758b88d` / `v3.28.0`: `7.88 / 10.0`)** sem nenhuma regressão P0/P1: **(1) explosão de `programCount` eliminada (`-34..-89` shaders em toda a suíte!)** — `Menu D/M: 133`, `Iso D: 135`, **`Interior Light ON: 133` (`Interior Δ = 0` vs E10 `199`)**, **`Desk Cockpit Storm: 136..137` (vs E10 `211..225`)**, `Mob Cockpit: 135` e **`Stress 2: 136 → 136 (Δ = 0)`**; **(2) `style === 'long'` (dia/noite) e `'bob'` (noite) sem placa traseira cinza ou z-fighting**; **(3) mãos 1P `e10r_m05` esculpidas** (palma metacarpal arredondada, 4 nós dorsais, dedos separados e relógio ajustado); **(4) bug `NaN` em `lastSunKey*` / frustum de sombra corrigido** (`shadowCalls = 98..168`, **`6/6` quadros em `(37.92, 12.46)`**, `4/4` em `pickup_3p`, zero quadros descartados em `Stress 2`); **(5) postura residual `'seated'` fora do carro e toasts `[DEV]` obsoletos eliminados no reload**. Bônus editoriais: `Serra Verde.` livre do abrigo `ÔNIBUS`, `CareerHubModal` (`Entregas`) com `3/3` contratos acima da dobra (`bodyOverflowPx: 0`), `player_car` restaurado no `breakdown`, **primeira dimensão `>= 9.0` (`UI/UX Editorial = 9.0`)**, **primeira quebra da barreira `8.0 / 10.0`** e **menores médias SwiftShader já registradas em `Menu M` (`505ms`), `Mob Iso` (`810ms`) e `Mob Cockpit` (`1,005ms`)** — concluindo a condição **`10 / 10` Épocas completas** do gate!)*
- **Veredito Geral Steam-Ready:** **`VETO`** *(Média aritmética: `82.1 / 10 = 8.21` → **`8.21 / 10.0`**, **`+0.33`** vs E10 `7.88`, **`+0.40`** vs E9i `7.81` e **`+4.55`** vs E1 Baseline `3.66`. Ainda **`0.79` ponto abaixo** de `>= 9.0 / 10.0`, **`1/10`** dimensão `>= 9.0`, GPU física / termometria mobile real não verificadas e escuta humana pendente sob `--mute-audio`.)*
- **Data da auditoria:** `2026-12-24`
- **Cobertura automatizada:** **`496 / 496` testes verdes** em `packages/core` e `apps/web`.
- **Decomposição estrutural concluída:** 6 monólitos decompostos de **`20,235 → 6,317` linhas (`-68.8%`)** sem alterar comportamento ou `SAVE_SCHEMA_VERSION = 1`.
- **Pasta de evidências:** `teamwork_tmp/precious_qa/epoch10_reverify/` (**`46` PNGs** inspecionados via `view_file`: `26` desktop `1280×720`, `5` mobile `390×844 @2x` e `15` crops/comparativos com zoom + `6` JSONs).

### 13.1 PRs Entregues na Época 10 (`#116`–`#119`, `v3.26.0`–`v3.29.0`)

| PR | Merge SHA | Versão | Resumo Técnico |
| :--- | :--- | :--- | :--- |
| **PR #116** | `29c42c3` | `v3.26.0` | **PR 10A:** fechamento da Época 9 no `QUALITY_LOG.md` e decomposição pura de `engine.ts` (`engineState.ts`, `engineDeserializer.ts`, `interactionDispatcher.ts`, `economyAndProgression.ts`, `inventoryAndCombat.ts`, `vehicleSimulation.ts`, `devTools.ts`). |
| **PR #117** | `933ce62` | `v3.27.0` | **PR 10B:** decomposição de `vehicleAssets3d.ts`, `ThreeWorldRenderer.ts`, `coastalOcean3d.ts`, `App.tsx`, divisão exata de `styles.css` em 5 folhas sob `styles/` e consolidação DRY em `engine3d/mathUtils.ts`. |
| **PR #118** | `758b88d` | `v3.28.0` | **PR 10C (`qa_epoch10_after`: `7.88 / 10.0`, `VETO`):** anatomia 3D, oceano orgânico de *Porto Sol*, pré-aquecimento costeiro, mixagem de áudio pré-compressor, rotina matinal `"Bem Preparado"` e sinalizador dourado de entregas. |
| **PR #119** | `e02f48c` | `v3.29.0` | **PR 10D (`qa_epoch10_reverify`: `8.21 / 10.0`, `EPOCH_10_PASS`):** `setNightFill` sem variantes extras de shader, guarda `isLight` em `revealSubtree`, correção `NaN` de `lastSunKey*`, casca única em cabelos `'long'`/`'bob'`, palma 1P metacarpal arredondada, restauração de `'seated'`/`[DEV]` no reload, `player_car` no `breakdown` e polimento editorial. |

### 13.2 Evolução da Rubrica na Época 10 (`E9i → E10 → E10r`)

| # | Dimensão | E9i (`v3.25`) | E10 (`v3.28`) | **E10r (`v3.29`)** | Δ (`E10→E10r`) | Evidência Principal (`e02f48c`) |
| :--- | :--- | ---: | ---: | ---: | ---: | :--- |
| 1 | **Personagens 3D e Animação Humana** | 6.9 | 6.8 | **7.7** | **`+0.9`** | Cabelos `'long'`/`'bob'` sem placa cinza, palma 1P `m05` esculpida com 4 nós dorsais, postura `'seated'` corrigida no reload e leitura noturna `setNightFill`. Deduções: joystick cobre mão esquerda (`m05`), pulseira `m09`, NPCs no asfalto (`d02b`/`d05`). |
| 2 | **Mundo 3D, Materiais e Escala Urbana** | 7.4 | 7.7 | **7.9** | **`+0.2`** | Sombras direcionais reais em todo o mapa, `plant_pot` recuado livre da porta, vidros `LOD1` limpos e cristas distantes. Deduções: UV do teto `LOD1` do caminhão (`vehicleLodProxy3d.ts:352`), folga `(21, 5)`, oceano diurno pastel/encostas lisas e floreiras facetadas. |
| 3 | **Iluminação, Atmosfera, Clima e Pós-Processamento** | 8.3 | 8.4 | **8.7** | **`+0.3`** | Correção `NaN` de `lastSunKey*` liberou `shadowCalls = 75..168`, zero brilho de contorno artificial e píer/asfalto molhado nítidos. Deduções: risco de chuva dentro da cabine (`d20_pause_t0`) e vapor circular fraco (`d20`). |
| 4 | **Câmeras (Iso / 3ª / 1ª Pessoa) + Cockpit 3D** | 8.3 | 8.4 | **8.5** | **`+0.1`** | Retrovisor ao vivo nítido, mãos 1P `m05` e cockpit noturno legível, bloqueio estrito da Iso no carro **`PASS`** (D/M). Deduções: risco de chuva interno (`d20_pause_t0`) e pulseira/antebraço `m09`. |
| 5 | **Física, Direção e Colisão de Veículos** | 7.9 | 7.9 | **8.0** | **`+0.1`** | Sombras de veículos e destroços aterradas, meios-fios chanfrados limpos e multas/ferimentos consistentes. Deduções: folga apertada caminhão/sedã em `(21, 5)` e salto suave de meio-fio (`d19`). |
| 6 | **Profundidade de Gameplay e Loop Viciante** | 7.6 | 7.9 | **8.0** | **`+0.1`** | `3/3` contratos visíveis acima da dobra, rota + pino dourado no `MiniMap`, rotina `"Bem Preparado · 6h"` e zero `[DEV]` residual. Pendente: ciclo completo coleta → entrega e arcos multi-dia. |
| 7 | **UI/UX Editorial e Apresentação Comercial** | 8.6 | 8.7 | **9.0** | **`+0.3`** | **Primeira dimensão `>= 9.0`!** `Serra Verde.` livre do abrigo `ÔNIBUS`, `CareerHubModal` `bodyOverflowPx: 0` (`3/3` cards), **`v3.29.0`**, `0` emojis brutos, **`bf=0` (`6/6`)**, `60/60 >= 44px` e `5/5` pedais `>= 48px`. |
| 8 | **Áudio e Game Feel** | 7.7 | 7.8 | **7.8** | `0.0` | Telemetria impecável (`gate=0` em pausa, `hidden → suspended → running`, `surf 0.1343 → 0`, `wp 4 → 4`, oclusão interna/cabine). Limitada honestamente por `--mute-audio`. |
| 9 | **Performance e Estabilidade** | 7.0 | 6.4 | **7.6** | **`+1.2`** | **`prog` `133..137` (`-34..-89` shaders)**, **`Interior Δ=0`**, **`Stress 2 Δ=0`**, `shadowCalls = 98..168` sem descartes, `0.0%` pausa exata, `5/5` pausas `calls=0 / tFps=15`, `0` erros e melhores médias SwiftShader em `Menu M`, `Mob Iso` e `Mob Cockpit`. |
| 10 | **Saúde Arquitetural e Cobertura** | 8.4 | 8.8 | **8.9** | **`+0.1`** | 6 monólitos decompostos **`20,235 → 6,317L (-68.8%)`**, `496/496` testes, guardas limpas em `prewarmSceneShaders`, `LightingAtmosphere3D` e `engineDeserializer`. `-0.1` pela UV `LOD1` ausente em `vehicleLodProxy3d.ts:352`. |
| — | **Média Aritmética** | **7.81** | **7.88** | **8.21** | **`+0.33`** | *Veredito da Época 10: **`EPOCH_10_PASS`** (`10 / 10` Épocas completas; `VETO` geral Steam-Ready).* |

### 13.3 Tabela Quantitativa `window.__preciousPerfDebug()` (`E10 → E10r`)

| Cenário | `calls` (`m/mir/shdw`) | `tris` (**E10r**) | **`prog` (`E9i → E10 → E10r`)** | `tFps` / `bf` | SwiftShader `avg_ms` (E10 → **E10r**) |
| :--- | :--- | ---: | :--- | :--- | :--- |
| **`MainMenu` D / M** | `192` / `178` (`shdw=0`) | `54.3K` / — | `136/134 → 167/167 →` **`133 / 133`** | `45/30` / **`0/0`** | `590.0 / 670.0 →` **`601.6 / 505.0`** *(`-24.6%` M!)* |
| **`Desktop Iso` Ativo** | `318` (`206/0/112`) | `90.5K` | `134 → 170 →` **`135`** | `60` / `0` | `1,583.3 →` **`1,079.1`** *(`-31.8%`)* |
| **`Interior Light ON`** | `486` (`353/0/133`) | `83.7K` | `134 → 199 →` **`133` (`Δ=0`)** | `60` / `0` | — |
| **`Porto Sol` Dia / Noite** | `342` (`shdw=95`) / `291` (`shdw=75`) | `90.3K` / `76.4K` | `136` / `163` *(reload limpo)* | `60` / `0` | — |
| **`Car 3P` / `Pickup 3P`** | `595` (`shdw=113`) / `733` (`shdw=110`) | `134.6K` / `178.9K` | **`137` / `134`** | `60` / `0` | — |
| **`Desk. Cockpit` (`s3` / `s5 mir=60`)** | `1,111` (`shdw=144`) / `1,010` (`shdw=146`) | `235.7K` / `230.4K` | `136/135 → 225/211 →` **`137 / 136`** | `60` / `0` | `3,229.9 →` **`3,724.9`** (`med 2,424.9`) |
| **`Mobile Iso` Ativo** | `277` (`160/0/117`) | `79.0K` | `134 → 169 →` **`133`** | `60` / **`0`** | `871.6 →` **`810.0`** *(`-7.1%`, recorde!)* |
| **`Mobile Cockpit` (`mir=63`)** | `682` (`525/63/94`) | `158.5K` | `135 → 174 →` **`135`** | `60` / **`0`** | `1,356.6 →` **`1,005.0`** *(`-25.9%`, recorde!)* |
| **`s5_curb_exact` (`37.92, 12.46`)** | `491` (`387/0/104`) | `134.3K` | `170 →` **`136`** (`6/6` `shdw=98..100`) | `60` / `0` | — |
| **Pausa (`5/5` superfícies ociosas)** | **`0`** (`0/0/0`), `pass=0`, `shdw/s=0` | **`0`** *(diff **`0.0%`** exato)* | plano (`Δ=0`) | **`15`** / **`0`** | — |

- **`Stress Test 1` (Clique precoce em "Nova Vida"):** **`PASS`** (`menuOpen: false` 4/4, `08:00 → 08:01`, `prog: 135` estável, `calls: 324`).
- **`Stress Test 2` (Cruzamento real de chunk dirigindo `x=24`):** **`PASS`** (**`prog: 136 → 136, Δ = 0`**, **`ZERO_SHDW_WHEN_UPDATED: []`** com `99..168` em `i=1..12`, `pmrem: 2 → 2`, `max_cache: 30`, `contextLost: false`).
- **`Stress Test 3` (`5×` + `2×` `+1h` cache PMREM):** **`PASS`** (`pmremBakes: 2 → 2 → 3`, `prog: 141` estável, `shdw: 79..127`).
- **`document.visibilityState === 'hidden'`:** **`PASS`** (`audio: suspended → running`, `targetFps: 0`).
- **Bloqueio Estrito da Isométrica no Carro (D & M):** **`PASS`** (`iso_ever: false`, `compass_in_car: 0`).

### 13.4 Ressalvas Honestas e Itens P2 Carregados para a Época 11+

1. **Validação real fora do laboratório:** rasterização SwiftShader CPU (picos de `23.8–30.1s` de flush) e `--mute-audio` impedem certificar GPU física 60 FPS, termometria/bateria mobile real e audição humana sem testes dedicados.
2. **Itens P2 enfileirados para a Época 11:**
   - `delivery_truck` `LOD1` `cargoLow` UV ainda repete a faixa azul/amarela no teto (`vehicleLodProxy3d.ts:352`).
   - Risco de chuva atravessando o interior da cabine 1P (`e10r_d20_pause_t0.png`).
   - Pulseira do relógio no cockpit (`m09`) ainda ligeiramente saliente no pulso esquerdo + antebraço direito cruzando o ícone `^`.
   - Vapor circular do motor e faixa âmbar molhada em `d20` (e luma à esquerda em `d15`).
   - Transição em sessão cidade → `Porto Sol Night` sem reload (`s6_long_hair_night`: `prog = 173`, `mainRenderMs = 10,627.5ms` vs reload limpo `163` / `1.5s`).
   - NPCs parados/atravessando asfalto (`d02b`/`d05`) *(atacado na PR 11A)*.
   - Joystick esquerdo cobrindo mão esquerda/relógio em `m05` *(atacado na PR 11A)*.
   - Floreiras facetadas (`flowerbox` em `s5`/`d19`), oceano diurno pastel/encostas lisas (`d11`/`d12`), folga caminhão/sedã em `(21, 5)` e playthrough completo coleta → entrega.

### 13.5 Evidências Capturadas (`epoch10_reverify/`)

- **Desktop (`1280×720`, `26` PNGs):** `e10r_d01_main_menu.png`, `e10r_d01b_changelog_modal.png`, `e10r_d02_spawn_west_highway.png`, `e10r_d02b_west_highway_close.png`, `e10r_d05_y_junction_crosswalks.png`, `e10r_d10a_interior_light_off.png`, `e10r_d10b_interior_light_on.png`, `e10r_d11_porto_sol_ocean_day.png`, `e10r_d12_porto_sol_ocean_night.png`, `e10r_d12_pause_t0.png`, `e10r_d12_pause_t1.png`, `e10r_s2_after_chunk_cross.png`, `e10r_s5_curb_spur_exact.png`, `e10r_d19_car_3p_drive.png`, `e10r_d21c_skid_close_3p.png`, `e10r_d21b_tall_vehicle_3p.png`, `e10r_d20_night_storm_cockpit.png`, `e10r_d20_pause_t0.png`, `e10r_d20_pause_t1.png`, `e10r_d15_night_storm_foot_iso.png`, `e10r_d22_career_deliveries_modal.png`, `e10r_d23_delivery_beacon_buff_hud.png`, `e10r_s6_long_hair_night.png`, `e10r_s6_long_hair_day.png`, `e10r_s6_bob_hair_night.png`, `e10r_s6_truck_closeup.png`.
- **Mobile (`390×844 @2x`, `5` PNGs):** `e10r_m01_main_menu.png`, `e10r_m02_foot_iso.png`, `e10r_m05_foot_near_door.png`, `e10r_m06_settings_modal.png`, `e10r_m09_car_cockpit.png`.
- **Crops e Comparativos (`15` PNGs):** `crop_e10r_d11_hair.png`, `crop_e10r_s6_long_hair_day.png`, `crop_e10r_s6_long_hair_night.png`, `crop_e10r_s6_bob_hair_night.png`, `crop_e10r_s2_truck.png`, `crop_e10r_m05_hands_compare.png`, `crop_e10r_m09_watch_compare.png`, `crop_e10r_d01_serra_verde_compare.png`, `crop_e10r_d23_player_pose.png`, `crop_e10r_d23_pose_compare.png`, `crop_e10r_d20_hands_compare.png`, `crop_e10r_d10_plant_pot.png`, `crop_e10r_minimap_delivery.png`, `crop_e10r_buff_chip.png`, `crop_e10r_s2_curb_spur.png`.
- **JSONs (`6`):** `metrics_s1_menu_world_stress.json`, `metrics_s2_coast_stress23.json`, `metrics_s3_drive_storm_cockpit.json`, `metrics_s4_mobile_full.json`, `metrics_s5_curb_mirror_gameplay.json`, `metrics_s6_extra.json`.

---

## 14. Época 11 — Pós-Correção (`main` @ `d5e0179`, PR #120–#123, `v3.30.0–v3.33.0`)

- **Veredito da Época 11:** **`EPOCH_11_PASS`** *(Os PRs `#120`–`#123` [`396c231..d5e0179`, `v3.30.0`–`v3.33.0`] entregaram saltos expressivos nas 4 frentes sem nenhuma regressão P0/P1: **(1) pico de shaders e travamento de `Porto Sol Night` eliminados** — recarga limpa `prog: 163 → 138` [`-25` shaders, `calls 291 → 202`] e salto real em sessão Cidade → `23:15` Porto Sol Night **`prog: 173 → 136` [`-37` shaders, `pl=4`, `mainRenderMs 10,627.5ms → 18.7ms` (`-99.8%`!)]**; **(2) loteamento sem perdas em 7 categorias** — `ocean: 173 → 48` [`-72.3%`], `building_interior: 172 → 29..30` [`-82.6%..-83.1%`, alternância de luz `pl 4→5`, `prog 134→134 Δ=0`], `npcs: -25.4%..-94.4%` [Spawn `212→34`, Cockpit `144→8`, Cockpit mir `187→12`, Mob Iso `192→32`, Mob Cockpit `88→12`], `roads: -46%..-56%` dirigindo/cockpit, `Desk Cockpit: 1,111 → 824` e `Pickup 3P: 733 → 569`; **(3) todos os P2 de vitrine da E10r resolvidos** — teto branco corrugado `LOD1`/`LOD0` do `delivery_truck` e vaga limpa `(21, 6)` no Mercado, fim do vazamento de chuva na cabine `d20` e fumaça do capô `96 → 0`, joystick `88×88px` livre em `m05` (`bottom: 278px`), pulseira oval ajustada em `m09`, UVs e soleira metálica no píer, floreiras orgânicas em 3 montes e A\* de NPCs priorizando calçadas em 10/10 cenas; **(4) áudio e gameplay vivos** — rádio `FM 98.7` (`KeyM` D / `48×48px` M, 7 barras EQ congeladas `0.0%` na pausa), **13 marcos** sem emojis brutos, chip `Coletar`/`Entregar` (`100% → 97%`, `curbBumps: 2`, `cargoRattles: 4`), reencontro determinístico `Reencontro da Carteira` e selos `GESTO` em `Relações`!)*
- **Veredito Geral Steam-Ready:** **`VETO`** *(Média aritmética: `85.3 / 10 =` **`8.53 / 10.0`**, **`+0.32`** vs E10r `8.21`, **`+0.65`** vs E10 `7.88` e **`+0.72`** vs E9i `7.81`; **`2/10`** dimensões `>= 9.0` [`UI/UX Editorial = 9.1`, `Arquitetura = 9.0`], ainda **`0.47` abaixo** da barra `>= 9.0 / 10.0`, além dos 9 itens P2 abaixo e validação externa pendente de GPU física/termometria mobile e audição humana sem `--mute-audio`.)*
- **Data da auditoria:** `2026-12-24`
- **Cobertura automatizada:** **`530 / 530` testes verdes** em `packages/core` e `apps/web`.
- **Pasta de evidências:** `teamwork_tmp/precious_qa/epoch11_after/` (`36` PNGs primários/stress/twins + `16` crops com zoom inspecionados via `view_file` + `8` JSONs + `9` scripts `.py`).

### 14.1 PRs Entregues na Época 11 (`#120`–`#123`, `v3.30.0`–`v3.33.0`)

| PR | Merge SHA | Versão | Resumo Técnico |
| :--- | :--- | :--- | :--- |
| **PR #120** | `396c231` | `v3.30.0` | **PR 11A:** registro da Época 10 no `QUALITY_LOG.md`, A\* de NPCs priorizando calçadas/faixas, anatomia/texturas/animação ociosa 3D e `.virtual-joystick` `88×88px` livre em `m05`. |
| **PR #121** | `d83ab7a` | `v3.31.0` | **PR 11B:** `trafficBypassAndClearance.ts` com dimensões reais, vaga única `(21, 6)` do caminhão no Mercado, impulso determinístico de meio-fio, partículas de pneu por superfície e UV de teto `LOD1`. |
| **PR #122** | `6b5db06` | `v3.32.0` | **PR 11C:** `pierLightAnchors` no `streetLightPool` (fim do pico de shaders em *Porto Sol Night*), loteamento em 7 categorias (`ocean`, `interior`, `npcs`, `roads`, `streetscape`, `building_dynamic`, `LOD1`), oceano/falésias e arquitetura regional. |
| **PR #123** | `d5e0179` | `v3.33.0` | **PR 11D:** reencontros comunitários determinísticos (`FOLLOW_UP_EVENT_IDS`, badge `GESTO`), 3 novos marcos (13 totais), rádio procedural `FM 98.7` com 7 barras EQ, chip de entrega com pulso `1.4s`, corte de chuva `uMinCamDist` e polimento do cockpit. |

### 14.2 Evolução da Rubrica na Época 11 (`E10r → E11`)

| # | Dimensão | E10r (`v3.29`) | **E11 (`v3.33`)** | Δ | Evidência Principal (`d5e0179`) |
| :--- | :--- | ---: | ---: | ---: | :--- |
| 1 | **Personagens 3D e Animação Humana** | 7.7 | **8.3** | **`+0.6`** | A\* em calçadas em 10/10 cenas, joystick livre em `m05`, pulseira oval em `m09`, punhos 16-seg em `d20`, motoristas visíveis e sombras firmes (`crop_e11_npc_closeup.png`). |
| 2 | **Mundo 3D, Materiais e Escala Urbana** | 7.9 | **8.4** | **`+0.5`** | Teto `LOD1`/`LOD0` branco no caminhão, vaga `(21, 6)` limpa, tábuas/soleira no píer, oceano mais profundo, floreiras em 3 montes, vitrines/ATM/vending e pinheiros de 3 andares. |
| 3 | **Iluminação, Atmosfera, Clima e Pós-Processamento** | 8.7 | **8.6** | **`-0.1`** | Chuva interna em `d20` eliminada, puffs `96 → 0`, luz interna quente `d10b` e farol limpo. Penalidade: `d15` tempestade noturna clara demais (`asfalto 21.42 → 64.86`, `grama 26.74 → 85.35`). |
| 4 | **Câmeras (Iso / 3ª / 1ª Pessoa) + Cockpit 3D** | 8.5 | **8.9** | **`+0.4`** | Cockpit sem chuva, punhos 16-seg, `m09` oval, EQ 7 barras congelado na pausa, espelho ao vivo e bloqueio estrito da Iso no carro (D/M). |
| 5 | **Física, Direção e Colisão de Veículos** | 8.0 | **8.2** | **`+0.2`** | Tranco de meio-fio e perda frágil (`100 → 97%`, `curbBumps: 2`, `cargoRattles: 4`), espaçamento limpo e radar urbano (`+$30`). |
| 6 | **Profundidade de Gameplay e Loop Viciante** | 8.0 | **8.6** | **`+0.6`** | 13 marcos SVG sem emojis, chip `Coletar`/`Entregar`, modal `Reencontro da Carteira`, selos `GESTO` em `Relações` e rádio `FM 98.7`. |
| 7 | **UI/UX Editorial e Apresentação Comercial** | 9.0 | **9.1** | **`+0.1`** | `v3.33.0`, `0` emojis brutos, `bf=0` (`6/6`), `60/60 >= 44px`, `5/5` pedais `>= 48px`, `4×48px` utilitários e `bodyOverflowPx: 0`. |
| 8 | **Áudio e Game Feel** | 7.8 | **8.1** | **`+0.3`** | `FM 98.7` D/M, mute na pausa (`0.14 → 0`), `curbBumps: 2`, `cargoRattles: 4`, `thunderStrikes: 1`, `surfGain: 0.125 → 0`, `hidden → suspended → running` (`--mute-audio` pendente). |
| 9 | **Performance e Estabilidade** | 7.6 | **8.1** | **`+0.5`** | `Porto Sol Night` `173 → 136` (`10.6s → 18.7ms`), `ocean -72.3%`, `interior -83%`, `npcs -25..-94%`, `roads -46..-56%`, `Desk Cockpit 1,111 → 824`, `Pickup 3P 733 → 569`, `0.0%` pausa exata. |
| 10 | **Saúde Arquitetural e Cobertura** | 8.9 | **9.0** | **`+0.1`** | Loteamento limpo, `pierLightAnchors`, corte `uMinCamDist` sem shader extra, `SAVE_SCHEMA_VERSION = 1` intacto e `0` erros em execuções limpas. |
| — | **Média Aritmética** | **8.21** | **8.53** | **`+0.32`** | *Veredito da Época 11: **`EPOCH_11_PASS`** (`11 / 11` Épocas completas; `VETO` geral Steam-Ready).* |

### 14.3 Tabela Quantitativa `window.__preciousPerfDebug()` (`E10r → E11`)

| Cenário | `calls` (`E10r → E11`) | `prog` (`E10r → E11`) | `tFps` / `bf` | Nota Principal |
| :--- | :--- | :--- | :--- | :--- |
| **`MainMenu` D / M** | `192 → 185` / `178 → 177` | `133 → 134` | `45/30` / **`0/0`** | `59.5K / 57.1K` tris, `0` erros |
| **`Desk. Iso` / `Mob. Iso`** | `318 → 281` / `277 → 256` | `135 → 134` / `133 → 135` | `60` / **`0`** | `Mob Iso` `749.97ms` (recorde `-7.4%`) |
| **`Int. Light OFF / ON`** | `202` / `486 → 203` | **`134 → 134 (Δ=0)`** | `60` / `0` | `building_interior 172 → 29..30 (-83%)` |
| **`Porto Sol` Day / Night** | `342 → 211` / `291 → 202` | `136 → 139` / `163 →` **`138`** | `60` / `0` | `ocean 173 → 48 (-72.3%)` |
| **`In-Sess. Porto 23:15`** | `415` (`307/0/108`) | `173 →` **`136 (-37!)`** | `60` / `0` | `mainRenderMs 10,627.5ms →` **`18.7ms (-99.8%)`** |
| **`Pickup 3P` / `Desk. Cockpit`** | `733 → 569` / `1,111 → 824` | `134 → 137` / `137 → 137` | `60` / `0` | `roads -46..-56%`, `npcs -83..-94%` |
| **`Storm Iso` Ativo** | `356 → 466` *(tráfego 378)* | `137 → 137` | `60` / `0` | Aglomerado em cruzamento *(atacado na Época 12)* |
| **Pausa (`5/5` superfícies)** | **`0`** (`0/0/0`), `pass=0` | plano | **`15`** / **`0`** | `0.0%` byte-exato (`0 / 921,600`) |

### 14.4 Ressalvas Honestas e os 9 Itens P2 Atacados na Época 12

- **Ressalvas honestas:** `--mute-audio` em Chromium headless (audição humana pendente) e rasterização SwiftShader CPU (GPU física 60 FPS e termometria/bateria mobile real pendentes), além de validação manual completa de coleta → entrega.
- **Os 9 itens P2 de `qa_epoch11_after` atacados na Época 12:**
  1. Recalibração noturna de tempestade `d15` (`~42–48` no asfalto sem farol).
  2. Pré-aquecimento de shaders para `Stress 2 prog Δ <= 1` e `porto_sol_pier_iso <= 138` (+ `emissiveMap` preservado em lanterna quebrada).
  3. Redução do cluster de tráfego em `foot_iso_storm` (`378` calls / `122` uniqueMats) via materiais compartilhados e `LOD0/1 = 12/17m`.
  4. Chanfros diagonais grama–calçada sem degraus e remoção do arco cinza atrás do ponto de ônibus de *Porto Sol*.
  5. Suavização da trinca repetida em "8" no asfalto (`worldTextures.ts`).
  6. Espaçamento `m09` entre `>` e `seatbelt` + fim do truncamento `na..` no toast mobile.
  7. Árvore florida menos facetada e paleta quente, arbustos/cercas vivas mais claros e parede da cozinha `d10b` iluminada (`drywall.envMapIntensity`).
  8. Deduplicação do sufixo de cidade no chip de entregas (`Porto Sol · Porto Sol`).
  9. Halo quente nos lampiões do píer, falésias mais escuras com neblina diurna limpa, cordilheiras suavizadas, pólen dourado acima do asfalto e revisão de folga do caminhão no `MERCADO` (`(21, 6)` mantido por estar exatamente dentro de `lot_mercado_esquina` `[4.5, 8.5]`, `3.91m` de `PADARIA` e `1.91m` de `MERCADO`).

### 14.5 Evidências Capturadas (`epoch11_after/`)

- **Desktop / Mobile / Crops (`52` PNGs):** `e11_d01_main_menu.png`, `e11_d05_y_junction_crosswalks.png`, `e11_d10b_interior_light_on.png`, `e11_d11_porto_sol_ocean_day.png`, `e11_d11b_porto_sol_pier_iso.png`, `e11_d12_porto_sol_ocean_night.png`, `e11_d12b_true_porto_night_jump.png`, `e11_s2_truck.png`, `e11_s2_truck_lod1_far.png`, `e11_s5_curb_exact.png`, `e11_d20_night_storm_cockpit.png`, `e11_d20_radio_on.png`, `e11_d15_night_storm_foot_iso.png`, `e11_d22b_milestones_modal.png`, `e11_d23_delivery_active_hud.png`, `e11_d23b_delivery_jolt_pulse.png`, `e11_d24a_followup_modal_clean.png`, `e11_d24_followup_relationships.png`, `e11_m01_main_menu.png`, `e11_m05_foot_near_door.png`, `e11_m09_car_cockpit.png`, `crop_e11_s2_truck.png`, `crop_e11_d20_rain_hands.png`, `crop_e11_d20_radio_eq.png`, `crop_e11_d11_ocean_compare.png`, `crop_e11_d11_pier_ramp.png`, `crop_e11_d15_asphalt_luma.png`, `crop_e11_m05_joystick_hands.png`, `crop_e11_m09_watch_arm.png`, `crop_e11_d23_jolt_chip.png`, `crop_e11_d24_gesto_badge.png`.

---

## 15. Época 12 — Pós-Correção (`main` @ `ce851a5`, PR #124, `v3.34.0`)

- **Veredito da Época 12:** **`EPOCH_12_PASS`** *(O PR `#124` [`ce851a5`, `v3.34.0`] entregou polimento transformador com **zero regressões P0/P1**: **(1) atmosfera de tempestade noturna `d15` acertada** — `far_left_strip` `83.28 → 42.26`, `unlit_top_left_asphalt` `64.50 → 30.00`, `unlit_upper_lawn` `83.20 → 43.65` e `unlit_bottom_road` `80.85 → 49.75` preservando reflexos molhados especulares; **(2) explosão de draw calls de tráfego em `foot_iso_storm` eliminada** — `parked_or_traffic_car: 378 / 122 uniqueMats → 63 / 33 uniqueMats` [`-83.3%` calls, `-73.0%` mats], total `466 → 335` [`-28.1%`]; **(3) `Stress 2` real (`[0,0] → [2,0]`, `x=24`) aprovado** — `prog: 139 → 140` [`Δ = +1` vs E11 `Δ = +3`], `max_calls = 687` [vs `741`], `zero_shdw_when_updated: []`; **(4) `m09` Mobile Cockpit impecável** — vão euclidiano `>` ↔ `seatbelt` `0px → 10.2px` [`dx=2, dy=10, 0 overlap`], toast inteiro `"na avenida!"` e `avg_ms 1,508.28 → 1,058.29ms` [`-29.8%`]; **(5) mundo e higiene de runtime** — halos quentes no píer [`20.87 → 24.46`], arco cinza `d12b` eliminado, ponto branco `d01` eliminado [`max_luma 147 → 53`], trinca em "8" eliminada, pico de *Serra Verde* suavizado, chanfros de 45° em `d11b`/`d23b`/`d12b`, chip `Entregar: Porto Sol` deduplicado, `Menu D 1,605 → 570ms` [`-64.5%`], e **0 erros / 0 warnings / 0 pageerrors / 0 falhas de rede nas 9/9 suítes (`138` `.woff2` OK)**!)*
- **Veredito Geral Steam-Ready:** **`VETO`** *(Média aritmética exata: `87.2 / 10 =` **`8.72 / 10.0`**, **`+0.19`** vs E11 `8.53`, **`+0.51`** vs E10r `8.21`, **`+0.91`** vs E9i `7.81` e **`+5.02`** vs Baseline `3.7`; **`3/10`** dimensões `>= 9.0` [`UI/UX Editorial = 9.2`, `Câmeras/Cockpit = 9.1`, `Arquitetura = 9.1`], ainda **`0.28` abaixo** da barra `>= 9.0 / 10.0`, com itens P2 pontuais endereçados na Época 13 PR 13A além de validação externa pendente de GPU física/termometria mobile e audição humana sem `--mute-audio`.)*
- **Data da auditoria:** `2026-12-24`
- **Cobertura automatizada:** **`537 / 537` testes verdes** em `packages/core` e `apps/web`.
- **Pasta de evidências:** `teamwork_tmp/precious_qa/epoch12_after/` (`41` PNGs primários/stress/twins + `16` crops com zoom inspecionados via `view_file` + `9` JSONs + scripts `.py`).

### 15.1 PR Entregue na Época 12 (`#124`, `v3.34.0`)

| PR | Merge SHA | Versão | Resumo Técnico |
| :--- | :--- | :--- | :--- |
| **PR #124** | `ce851a5` | `v3.34.0` | **PR 12A:** registro oficial da Época 11 no `QUALITY_LOG.md`, recalibração de `d15`, pré-aquecimento extra de shaders, compartilhamento sem mutação de materiais de luzes/riscos/feixes em carros de tráfego intactos (`LOD0/1 = 12/17m`), chanfros diagonais grama–calçada sem meio-fio, trincas suaves, espaçamento `m09` e toast em 3 linhas, árvores floridas `detail=1`, `formatStopLabel`, halo batelado no píer, falésias mais escuras, neblina `0.00115`, cordilheiras suavizadas e pólen discreto. |

### 15.2 Evolução da Rubrica na Época 12 (`E11 → E12`)

| # | Dimensão | E11 (`v3.33`) | **E12 (`v3.34`)** | Δ | Evidência Principal (`ce851a5`) |
| :--- | :--- | ---: | ---: | ---: | :--- |
| 1 | **Personagens 3D e Animação Humana** | 8.3 | **8.5** | **`+0.2`** | NPCs em calçadas em 10/10 cenas, sombras aterradas, `m09` pulseira oval justa, punhos 16-seg em `d20` e motoristas visíveis. Teto: rostos estilizados e rigidez sutil em repouso. |
| 2 | **Mundo 3D, Materiais e Escala Urbana** | 8.4 | **8.8** | **`+0.4`** | Trinca em "8" eliminada, ponto `d01` eliminado, arco `d12b` eliminado, chanfros 45° (`d11b`/`d23b`/`d12b`), *Serra Verde* suavizada, falésias escuras, arbustos claros e teto `LOD0`/`LOD1` impecável. Tetos: degraus externos residuais (`d21c`/`d19`), árvore rosa cinza-malva, praia esparsa e porta 1P simples. |
| 3 | **Iluminação, Atmosfera, Clima e Pós-Processamento** | 8.6 | **8.8** | **`+0.2`** | **`d15` acertado (`far_left 83.28 → 42.26`, `asph 64.50 → 30.00`, `lawn 83.20 → 43.65`)**, halos quentes no píer (`20.87 → 24.46`), `POSTO SOL` noturno e zero vazamento interno. Tetos: parede da cozinha `d10b` (`49.28 → 49.39`) e risco laranja de faísca em `d20`. |
| 4 | **Câmeras (Iso / 3ª / 1ª Pessoa) + Cockpit 3D** | 8.9 | **9.1** | **`+0.2`** | **`m09` `10.2px` entre `>` e `seatbelt` + toast `"na avenida!"`**, espelho ao vivo (`mir=58`), EQ 7 barras congelado na pausa e bloqueio estrito da Iso no carro (D/M). *(Meta `>= 9.0` atingida!)* |
| 5 | **Física, Direção e Colisão de Veículos** | 8.2 | **8.3** | **`+0.1`** | Cruzamento real `[0,0] → [2,0]`, `curbBumps: 3`, `cargoRattles: 4`, perda frágil `100 → 97 → 0%` e radar urbano. Tetos: para-lama na floreira (`s2_after_chunk_cross`) e lanterna quebrada visualmente pendente. |
| 6 | **Profundidade de Gameplay e Loop Viciante** | 8.6 | **8.7** | **`+0.1`** | Chip deduplicado (`Coletar: Centro Comercial Porto Sol` / `Entregar: Porto Sol`), 13 marcos SVG (`0` emojis), `wallet_thanks` pago (`+$18, +8 energia`) e `FM 98.7` D/M. Teto: duplicação `(Porto Sol)` no modal/toast. |
| 7 | **UI/UX Editorial e Apresentação Comercial** | 9.1 | **9.2** | **`+0.1`** | `v3.34.0` em todas as telas, `0` emojis, `bf=0` (`6/6`), `60/60 >= 44px`, `m09` `10.2px`, `bodyOverflowPx: 0` e acentuação Pt-BR. Teto: contraste/sobreposição da pílula `Consertar Carro ($62)`. *(Meta `>= 9.0` atingida!)* |
| 8 | **Áudio e Game Feel** | 8.1 | **8.2** | **`+0.1`** | `FM 98.7` D/M com mute na pausa (`0.14 → 0`), `curbBumps: 3`, `cargoRattles: 4`, `thunderStrikes: 1`, `surfGain: 0.136 → 0`, `hyd: 0.205`, oclusão acústica e `hidden → suspended → running` (`--mute-audio` pendente). |
| 9 | **Performance e Estabilidade** | 8.1 | **8.5** | **`+0.4`** | **`Stress 2 prog Δ = +1`**, **`foot_iso_storm` tráfego `378 → 63 (-83.3%)`**, `Mob Cockpit -29.8%`, `Menu D -64.5%`, `0.0%` pausa exata, `5/5` pausas `calls=0/tFps=15`, `0` erros/warnings/falhas (`9/9` suítes). Teto: `porto_sol_pier_iso prog = 143`. |
| 10 | **Saúde Arquitetural e Cobertura** | 9.0 | **9.1** | **`+0.1`** | Materiais compartilhados imutáveis no tráfego com clone sob dano, `emissiveMap` preservado, guarda `culDeSacCurbGeo`, spills batelados no píer, `formatStopLabel` e `0` requisições falhas (`138` `.woff2`). *(Meta `>= 9.0` atingida!)* |
| — | **Média Aritmética** | **8.53** | **8.72** | **`+0.19`** | *Veredito da Época 12: **`EPOCH_12_PASS`** (`12 / 12` Épocas completas; `VETO` geral Steam-Ready).* |

### 15.3 Tabela Quantitativa `window.__preciousPerfDebug()` (`E11 → E12`)

| Cenário | `calls` (`E11 → E12`) | `prog` (`E11 → E12`) | `tFps` / `bf` | Nota Principal |
| :--- | :--- | :--- | :--- | :--- |
| **`MainMenu` D / M** | `185 → 185` / `177 → 176` | `134 → 134` | `45/30` / **`0/0`** | **`Menu D 1,605 → 570ms (-64.5%!)`** |
| **`Desk. Iso` / `Mob. Iso`** | `281 → 279` / `256 → 253` | `134 → 136` / `135 → 135` | `60` / **`0`** | `Desk Iso 1,473 → 1,415ms` |
| **`Int. Night OFF / ON`** | `320` / `324` | **`136 → 136 (Δ=0)`** | `60` / `0` | `pl: 4 → 5`, `building_interior: 29..30` |
| **`Porto Sol` Day / Pier Iso** | `211 → 210` / `330 → 335` | `139 → 139` / **`143 → 143`** | `60` / `0` | `ocean: 48`, `pier_iso` atacado na Época 13 |
| **`Porto Sol` N. / In-Sess.** | `202 → 203` / `415 → 419` | `138 → 138` / `136 → 138` | `60` / `0` | `mainRenderMs = 22.5ms`, `pl = 4` |
| **`Car 3P` / `Pickup 3P`** | `596 → 615` / `569 → 578` | `140 →` **`137`** / `137 → 137` | `60` / `0` | `roads: 50 → 46` dirigindo |
| **`Desk. Cockpit` (mir=58)** | `870 → 876` | `137 → 137` | `60` / `0` | `3,806 → 3,652ms (-4.1%)` |
| **`Mob. Cockpit` (mir=58)** | `594 →` **`576`** | `138 → 138` | `60` / **`0`** | **`1,508 → 1,058ms (-29.8%!)`** |
| **`Storm Iso` Ativo** | **`466 → 335 (-28.1%!)`** | `137 → 137` | `60` / `0` | **Tráfego `378/122 → 63/33 (-83.3%!)`** |
| **`Stress 2` (`[0,0]→[2,0]`)** | `max = 687` (vs `741`) | **`139 → 140 (Δ=+1!)`** | `60` / `0` | `zero_shdw_when_updated: []` |
| **Pausa (`5/5` superfícies)** | **`0`** (`0/0/0`), `pass=0` | plano | **`15`** / **`0`** | `0.0%` byte-exato (`0 / 921,600`) |

### 15.4 Ressalvas Honestas e Itens P2 Endereçados na Época 13

- **Ressalvas honestas:** `--mute-audio` em Chromium headless (audição humana pendente), rasterização SwiftShader CPU (GPU física 60 FPS e termometria/bateria mobile real pendentes), validação manual completa coleta → entrega, captura ao vivo do badge de pulso `1.4s` em 60 FPS real e reprodução visual da lanterna traseira quebrada (`[true, true]`, coberta por teste unitário). `s5b` validou ao vivo o pagamento de `wallet_thanks` (`+$18, +8 energia`).
- **Itens P2 atacados na Época 13 PR 13A (`v3.35.0`):**
  1. Parede divisória escura da cozinha em `d10b` (`player_home` `interiorLightAnchor` deslocado a leste de `x = 13.0m` + clone de `drywall` com preenchimento emissivo quente).
  2. `porto_sol_pier_iso` `prog = 143 → <= 138` (`sharedFountainJetMat` e pré-aquecimento ampliado de `coastal_slate`, `alpine_stone` e `ledMat`).
  3. Degraus residuais nas calçadas diagonais externas (`grassChamferCorner`/`chamferCorner` + `grassCornerLeg = 1.7m`).
  4. Árvore rosa do parque em `d23b` (`blossomMap` claro `228..255` + `aoBottom` alto + paleta cerejeira quente, zero novos shaders).
  5. Clip do para-lama na floreira (floreira mais esbelta + buffer veicular `0.09` tile em paredes externas).
  6. Contraste e posicionamento da pílula desabilitada `Consertar Carro ($62)` fora do para-choque/placa no desktop.
  7. Deduplicação unificada `formatContractStop` em logs, `CareerHubModal` e `Hud`.
  8. Faísca laranja grossa em `d20` (`EMBER_VERT` `1.8..3.4`, tamanho `0.014..0.026`, comprimento `0.10`, avanço `isFpCar`).
  9. Detalhe da porta de madeira `m05` via `doorBatcher` (0 draw calls/shaders extras), vida na praia esquerda `d11` (`boulderInst`, troncos e tufos), costura UV `0.2` em `roadRibbonBuilder3d.ts`, `NPC LOD1/2 = 6.5/9.0m`, piscada/olhar sutil de NPC e resposta amortecida de chassi em frenagem/meio-fio.

### 15.5 Evidências Capturadas (`epoch12_after/`)

- **Crops e Comparativos (`16` PNGs):** `crop_e12_d15_asphalt_compare.png`, `crop_e12_d12_pier_spill.png`, `crop_e12_d12b_curb_arc_compare.png`, `crop_e12_d10b_kitchen_compare.png`, `crop_e12_d11b_pier_iso.png`, `crop_e12_d11_ocean_cliffs_compare.png`, `crop_e12_d01_serra_peak.png`, `crop_e12_d01_pinhole.png`, `crop_e12_asphalt_compare.png`, `crop_e12_chamfer_compare.png`, `crop_e12_d23_pink_tree.png`, `crop_e12_delivery_chip.png`, `crop_e12_s2_chunk_shrubs.png`, `crop_e12_m09_steer_gap.png`, `crop_e12_m09_toast.png`, `crop_e12_d20_radio_eq.png`.
- **Capturas Principais (`41` PNGs):** `e12_d01_main_menu.png`, `e12_d01b_changelog_modal.png`, `e12_d02_spawn_west_highway.png`, `e12_d02b_west_highway_close.png`, `e12_d02c_npc_sidewalk_zoom.png`, `e12_d05_y_junction_crosswalks.png`, `e12_d10a_interior_light_off.png`, `e12_d10b_interior_light_on.png`, `e12_d11_porto_sol_ocean_day.png`, `e12_d11b_porto_sol_pier_iso.png`, `e12_d12_porto_sol_ocean_night.png`, `e12_d12b_true_porto_night_jump.png`, `e12_d12b_in_session_porto_night.png`, `e12_s2_after_chunk_cross.png`, `e12_s2_crash_lights.png`, `e12_s2_truck.png`, `e12_s2_truck_lod1_far.png`, `e12_s5_curb_exact.png`, `e12_d15_night_storm_foot_iso.png`, `e12_d19_car_3p_drive.png`, `e12_d20_night_storm_cockpit.png`, `e12_d20_radio_on.png`, `e12_d21b_tall_vehicle_3p.png`, `e12_d21c_skid_close_3p.png`, `e12_d22_career_deliveries_modal.png`, `e12_d22b_milestones_modal.png`, `e12_d23_delivery_active_hud.png`, `e12_d23b_delivery_jolt_pulse.png`, `e12_d24a_followup_modal.png`, `e12_m01_main_menu.png`, `e12_m02_foot_iso.png`, `e12_m05_foot_near_door.png`, `e12_m06_settings_modal.png`, `e12_m09_car_cockpit.png`.

---

## 16. Época 13 — Pós-Correção (`main` @ `070df75`, PR #125, `v3.35.0`)

- **Veredito da Época 13:** **`EPOCH_13_PASS`** *(O PR `#125` [`070df75`, `v3.35.0`] entregou saltos visuais e técnicos marcantes com **zero regressões P0/P1**: **(1) parede divisória da cozinha `d10b` transformada** — `luma 49.39 → 143.5` [`+94.11`, `+190.5%`!], de vazio escuro para rebote creme quente; **(2) cerejeira rosa vibrante em `d23b`** via `blossomMap` sem novos shaders; **(3) porta de madeira artesanal em `m05`** via `doorBatcher` [`0` draw calls extras] com molduras, olho mágico, fechadura, maçaneta cilíndrica, dobradiças e chapa de latão; **(4) risco laranja de faísca em `d20` 100% eliminado**; **(5) pílula desabilitada `Consertar Carro ($46)` opaca no canto inferior esquerdo**, `42px` acima do `MiniMap` e livre do para-choque/placa; **(6) asfalto contínuo sem emenda em `d05`**; **(7) praia esquerda de *Porto Sol* composta** com troncos à deriva, seixos e tufos; **(8) zero duplicação `Porto Sol`** entre modal `Entregas`, toast e chip do HUD; **(9) queda de `programCount` em 11/14 cenas** [`Menu 134→133`, `Desk/Mob Iso 136/135→133`, `Mob Cockpit 138→135`, `Porto Day 139→137`, `pier_iso 143→141`, `True Porto 23:15 138→137`]; e **(10) `10/10` suítes JSON impecáveis** — `0` erros, `0` warnings, `0` pageerrors, `0` falhas de rede, `147` `.woff2` OK, `contextLost: false`, `0.0%` pausa byte-exata em Ocean Night e Storm Cockpit com Rádio ON!)*
- **Veredito Geral Steam-Ready:** **`VETO`** *(Média aritmética exata: `88.9 / 10 =` **`8.89 / 10.0`**, **`+0.17`** vs E12 `8.72`, **`+0.36`** vs E11 `8.53`, **`+0.68`** vs E10r `8.21`, **`+1.08`** vs E9i `7.81` e **`+5.19`** vs Baseline `3.7`; **`5/10`** dimensões `>= 9.0` [`UI/UX = 9.3`, `Câmeras/Cockpit = 9.2`, `Arquitetura = 9.2`, `Mundo 3D = 9.1`, `Iluminação = 9.1`]. Apenas `0.11` abaixo da média `9.0`, retido pelos itens P2 atacados na Época 14 PR 14A — sobretudo `engineDeserializer.ts:558` sem `computeLightDamageFromZones`, ícone de sol à noite em tempo limpo, `porto_sol_pier_iso prog = 141` e recorte de casas L/U/T — além da validação externa pendente de GPU real, termometria mobile, audição humana sem `--mute-audio` e playthrough manual completo de entrega.)*
- **Data da auditoria:** `2026-12-24`
- **Cobertura automatizada:** **`543 / 543` testes verdes** em `packages/core` e `apps/web`.
- **Pasta de evidências:** `teamwork_tmp/precious_qa/epoch13_after/` (**`60` PNGs** = `45` capturas primárias/stress/twins + `15` crops com zoom inspecionados via `view_file` + `10` JSONs).

### 16.1 PR Entregue na Época 13 (`#125`, `v3.35.0`)

| PR | Merge SHA | Versão | Resumo Técnico |
| :--- | :--- | :--- | :--- |
| **PR #125** | `070df75` | `v3.35.0` | **PR 13A:** registro da Época 12 no `QUALITY_LOG.md`, luz de `player_home` deslocada a leste de `x = 13.0m` + rebote emissivo quente no drywall, `blossomMap` cerejeira vibrante, `sharedFountainJetMat` + pré-aquecimento ampliado, porta artesanal `m05` via `doorBatcher`, faíscas `EMBER_VERT` `1.8..3.4`, pílula desabilitada opaca fora do para-choque, UVs de mundo (`0.2`) nas vias urbanas, praia esquerda enriquecida, buffer veicular `0.09` tile, chanfros `grassCornerLeg = 1.7m`, deduplicação `formatContractStop`, `NPC LOD1/2 = 6.5/9.0m`, piscada dupla/olhar suave e chassi amortecido. |

### 16.2 Evolução da Rubrica na Época 13 (`E12 → E13`)

| # | Dimensão | E12 (`v3.34`) | **E13 (`v3.35`)** | Δ | Evidência Principal (`070df75`) |
| :--- | :--- | ---: | ---: | ---: | :--- |
| 1 | **Personagens 3D e Animação Humana** | 8.5 | **8.7** | **`+0.2`** | NPCs em calçadas, motorista de camisa vermelha visível no caminhão (`d20_radio_on`), mãos/relógio nítidos em `m05`, pulseira justa em `m09`, punhos 16-seg em `d20`, `LOD1/2 = 6.5/9.0m` e piscada/olhar. Teto: rostos estilizados e manga retrato atrás dos botões. |
| 2 | **Mundo 3D, Materiais e Escala Urbana** | 8.8 | **9.1** | **`+0.3`** | Cerejeira rosa vibrante, porta artesanal `m05`, asfalto `d05` sem emenda, praia simétrica `d11`/`d12`, chanfros `1.7m`, tetos `LOD0`/`LOD1` limpos e vitrines/ATM/vending. *(Meta `>= 9.0` atingida!)* |
| 3 | **Iluminação, Atmosfera, Clima e Pós-Processamento** | 8.8 | **9.1** | **`+0.3`** | Parede da cozinha `d10b` **`49.39 → 143.5 (+94.11!)`**, risco laranja de faísca em `d20` eliminado, tempestade `d15` fiel, halos do píer (`24.11`), brilho LED `POSTO SOL` e zero vazamento na cabine. *(Meta `>= 9.0` atingida!)* |
| 4 | **Câmeras (Iso / 3ª / 1ª Pessoa) + Cockpit 3D** | 9.1 | **9.2** | **`+0.1`** | `d20` sem faísca, retrovisor ao vivo (`mir=61`), EQ 7 barras congelado na pausa, porta `m05` + joystick `bottom:278px`, `m09` `10.2px` + toast completo e bloqueio estrito da Iso no carro (D/M). *(Meta `>= 9.0` atingida!)* |
| 5 | **Física, Direção e Colisão de Veículos** | 8.3 | **8.5** | **`+0.2`** | Cruzamento `[0,0]→[1,1]`, zero clip na floreira (`0.09` buffer), placas quebráveis (`d19`), marcas (`d21c`), `curbBumps: 2`, `cargoRattles: 3` e arfagem/rolagem amortecidas. Teto: bug `engineDeserializer.ts:558` na hidratação de lanternas. |
| 6 | **Profundidade de Gameplay e Loop Viciante** | 8.7 | **8.9** | **`+0.2`** | Zero duplicação `Porto Sol` (modal + toast + chip), `Reencontro da Carteira` + selos `GESTO` em `Relações`, 13 marcos SVG, barra carmesim `26%` e `FM 98.7` D/M. Teto: entrega manual completa pendente. |
| 7 | **UI/UX Editorial e Apresentação Comercial** | 9.2 | **9.3** | **`+0.1`** | Pílula opaca `Consertar Carro ($46)` livre de para-choque/placa/`MiniMap`/telemetria, `v3.35.0` em todas as telas, `0` emojis, `bf=0` (`6/6`), `60/60 >= 44px`, fontes editoriais e acentuação Pt-BR. *(Meta `>= 9.0` atingida!)* |
| 8 | **Áudio e Game Feel** | 8.2 | **8.2\*** | `0.0` | `FM 98.7` D/M + mute na pausa, `curbBumps: 2`, `cargoRattles: 3`, `glassShatters: 1`, `thunderStrikes: 1`, `surfGain: 0.1346→0`, oclusão acústica e `hidden→suspended→running`. *(\*Ressalva honesta: `--mute-audio` em headless.)* |
| 9 | **Performance e Estabilidade** | 8.5 | **8.7** | **`+0.2`** | Queda de `prog` em 11/14 cenas (`Menu 133`, `Iso 133`, `Mob Cockpit 135`, `Porto Day 137`, `pier_iso 141`), `Stress 2 Δ=+1 / max=668`, `Mob Iso -27% avg`, `0.0%` pausa exata e `10/10` suítes limpas (`147` `.woff2`). Teto: `pier_iso=141` e GPU real pendente. |
| 10 | **Saúde Arquitetural e Cobertura** | 9.1 | **9.2** | **`+0.1`** | `sharedFountainJetMat`, `blossomMap` (`0` shaders), `doorBatcher` (`0` calls), UVs de mundo nas vias, `formatContractStop` e lanternas fumê `emissiveMap` confirmadas pós-`W`. *(Meta `>= 9.0` atingida!)* |
| — | **Média Aritmética** | **8.72** | **8.89** | **`+0.17`** | *Veredito da Época 13: **`EPOCH_13_PASS`** (`13 / 13` Épocas completas; `VETO` geral Steam-Ready).* |

### 16.3 Tabela Quantitativa `window.__preciousPerfDebug()` (`E12 → E13`)

| Cenário | `calls` (`E12 → E13`) | `prog` (`E12 → E13`) | `tFps` / `bf` | Nota Principal |
| :--- | :--- | :--- | :--- | :--- |
| **`MainMenu` D / M** | `185 → 188` / `176 → 180` | `134 →` **`133`** | `45/30` / **`0/0`** | `Menu M 715 → 578ms (-19.1%!)` |
| **`Desk. Iso` / `Mob. Iso`** | `279 → 281` / `253 → 254` | `136 →` **`133`** / `135 →` **`133`** | `60` / **`0`** | `Mob Iso -27.0% avg`, `Desk Iso -11.9% avg` |
| **`Int. Night OFF / ON`** | `320 → 204` / `324 → 339` | `136 →` **`135` (`Δ=0`)** | `60` / `0` | `pl: 4 → 5`, cozinha `49.39 → 143.5` |
| **`Porto Sol` Day / Pier Iso** | `210 → 196` / `335 → 326` | `139 →` **`137`** / `143 →` **`141`** | `60` / `0` | `pier_iso` atacado na Época 14 (`<= 138`) |
| **`Porto Sol` N. / True 23:15** | `203 → 198` / `419 → 211` | `138 →` **`137`** / `138 →` **`137`** | `60` / `0` | `mainRenderMs = 14.3ms`, `pl = 4` |
| **`Car 3P` / `Pickup 3P`** | `615 → 265` / `578 → 533` | `137 → 138` / `137 → 139` | `60` / `0` | `shadowCalls` estável |
| **`Desk. Cockpit` (mir=61)** | `876 → 873` | `137 →` **`136`** | `60` / `0` | Zero faísca laranja, EQ 7 barras |
| **`Mob. Cockpit`** | `576 → 433` | `138 →` **`135`** | `60` / **`0`** | `med 1,067 → 1,025ms (-3.9%)` |
| **`Storm Iso` Ativo** | `335 → 227` | `137 → 139` | `60` / `0` | `sUp=F`, `pl=4` |
| **`Stress 2` (`[0,0]→[1,1]`)** | `max = 668` (vs `687`) | `138 → 139` **`(Δ=+1!)`** | `60` / `0` | `zero_shdw: []`, `pmrem: 2→2` |
| **Pausa (`5/5` superfícies)** | **`0`** (`0/0/0`), `pass=0` | plano | **`15`** / **`0`** | `0.0%` byte-exato (`0 / 921,600`) |

### 16.4 Ressalvas Honestas e Itens P2 Endereçados na Época 14 (`PR 14A`)

- **Ressalvas honestas:** `--mute-audio` em Chromium headless (`*`audição humana pendente), rasterização SwiftShader CPU (GPU física 60 FPS e termometria/bateria mobile real pendentes), entrega manual completa coleta → destino e captura ao vivo do pulso `1.4s` `.delivery-jolt-badge` em 60 FPS real.
- **Itens P2 atacados na Época 14 PR 14A (`v3.36.0`):**
  1. Helper puro `syncCarLightDamageFlags(car)` chamado nos 4 pontos estacionados (`engineDeserializer`, `car_repair`, `car_emergency_repair`, `devSetCarHealth`).
  2. Ícone `IconMoon` (`Noite limpa`, `.weather-clear-night`) no relógio em noites limpas (`18:00–05:59`).
  3. Pré-aquecimento de shaders para os 4 arquétipos restantes (`awningMat`, `signFaceMat`, `ceilMat`, `getSharedFountainJetMaterial()`) e permutações `shadowMap` (`uv`, `instancing`, `instancing_color`).
  4. Suavização dos cones de farol (`32` segs + Fresnel `smoothstep`) e farol costeiro (`32` segs).
  5. Manga direita retrato no cockpit (`_portraitRightShoulder`) + fundo escuro opaco em `.driving-lights-btn`/`.driving-horn-btn`/`.driving-radio-btn`.
  6. Alinhamento à esquerda em `Relações` (mantendo estados vazios centralizados) e máscara de gradiente inferior no `ChangelogModal`.
  7. Alinhamento `grassCornerLeg = cornerLeg` (`1.0m`) eliminando recortes serrilhados nas calçadas diagonais.
  8. Arbustos orgânicos jittered e botões florais menores/achatados em tons botânicos suaves nas floreiras.
  9. Correção de `isInBuilding` em `buildingBuilder.ts` e `buildingExteriorExtras.ts` usando `fixed.interiorGrid` (eliminando canto liso de drywall em casas L/U/T).
  10. Silhuetas orgânicas dos promontórios da baía de *Porto Sol* (`cliffMask ^ 0.82`, strata modulation e rocha mais escura).

### 16.5 Evidências Capturadas (`epoch13_after/`)

- **Crops e Comparativos (`15` PNGs):** `crop_e13_d10b_kitchen_compare.png`, `crop_e13_pink_tree_compare.png`, `crop_e13_m05_door_compare.png`, `crop_e13_d05_seam_compare.png`, `crop_e13_d11_beach_compare.png`, `crop_e13_d20_sparks_compare.png`, `crop_e13_repair_pill_compare.png`, `crop_e13_dedup_delivery.png`, `crop_e13_curb_notches_compare.png`, `crop_e13_s5_curb_compare.png`, `crop_e13_s2_chunk_compare.png`, `crop_e13_d01_serra_peak.png`, `crop_e13_d20_radio_eq.png`, `crop_e13_m09_steer_gap.png`, `crop_e13_m09_toast.png`.
- **Capturas Principais (`45` PNGs):** `e13_d01_main_menu.png`, `e13_d01b_changelog_modal.png`, `e13_d01c_settings_desktop.png`, `e13_d01c_settings_version.png`, `e13_d02_spawn_west_highway.png`, `e13_d02b_west_highway_close.png`, `e13_d02c_npc_sidewalk_zoom.png`, `e13_d05_y_junction_crosswalks.png`, `e13_d10a_interior_light_off.png`, `e13_d10b_interior_light_on.png`, `e13_d11_porto_sol_ocean_day.png`, `e13_d11b_porto_sol_pier_iso.png`, `e13_d12_porto_sol_ocean_night.png`, `e13_d12_pause_t0.png`, `e13_d12b_in_session_porto_night.png`, `e13_d12b_true_porto_night_jump.png`, `e13_s2_after_chunk_cross.png`, `e13_s2_crash_lights.png`, `e13_s2_crash_lights_after_w.png`, `e13_s2_truck.png`, `e13_s2_truck_lod1_far.png`, `e13_s5_curb_exact.png`, `e13_d15_night_storm_foot_iso.png`, `e13_d19_car_3p_drive.png`, `e13_d20_night_storm_cockpit.png`, `e13_d20_radio_on.png`, `e13_d20_radio_on_f2.png`, `e13_d20_pause_t0.png`, `e13_d21b_tall_vehicle_3p.png`, `e13_d21c_skid_close_3p.png`, `e13_d21d_repair_pill_verify.png`, `e13_d22_career_deliveries_modal.png`, `e13_d22b_milestones_modal.png`, `e13_d23_delivery_active_hud.png`, `e13_d23b_delivery_jolt_pulse.png`, `e13_d24a_followup_modal.png`, `e13_d24a_followup_modal_clean.png`, `e13_d24_followup_relationships.png`, `e13_m01_main_menu.png`, `e13_m02_foot_iso.png`, `e13_m05_foot_near_door.png`, `e13_m06_settings_modal.png`, `e13_m09_car_cockpit.png`.

---

## 17. Época 14 — Auditoria Final & Entrega Manual (`main` @ `6cb6a76`, PR #126, `v3.36.0`)

- **Veredito da Época 14:** **`EPOCH_14_PASS_WITH_P2_REGRESSION`** *(O PR `#126` [`6cb6a76`, `v3.36.0`] confirmou **10/12 correções visuais e funcionais** — sincronização de faróis/lanternas fumê no carregamento estacionado e reparo imediato, paredes externas recuadas em casas L/U/T, floreiras orgânicas foscas, cones de farol e farol costeiro suavizados em `32` segmentos, ícone lunar azulado `Noite limpa`, botões opacos `0.92` no cockpit retrato `m09`, `Relações` alinhado à esquerda com estados vazios centralizados, máscara de rolagem inferior de `28px` no `ChangelogModal` — além da **primeira entrega manual completa ponta a ponta** [`Porto Sol → Serra Verde`, `+$70`, `Três Horizontes`], com **`0` erros, `0` warnings, `0` pageerrors e `0` falhas de rede** em `9/9` suítes! **Contudo**, a telemetria ao vivo capturou **1 regressão P2 real**: o pré-aquecimento expandido de `sceneBreakdown3d.ts` elevou `programCount` em **`+3..+8` em todas as cenas**, levando `porto_sol_pier_iso` de `141` para **`149`**, além do desvio residual de `formatContractStop` em `packages/core/src/simulation/economyAndProgression.ts:177`.)*
- **Veredito Geral Steam-Ready:** **`VETO`** *(A média aritmética exata cruzou `9.0` pela primeira vez: `90.2 / 10 =` **`9.02 / 10.0`**, **`+0.13`** vs E13 `8.89`, **`+0.30`** vs E12 `8.72`, **`+0.49`** vs E11 `8.53`, **`+0.81`** vs E10r `8.21`, **`+1.21`** vs E9i `7.81` e **`+5.32`** vs Baseline `3.7`; **`6/10`** dimensões `>= 9.0` [`UI/UX = 9.5`, `Mundo 3D = 9.3`, `Iluminação = 9.3`, `Câmeras/Cockpit = 9.3`, `Gameplay = 9.2`, `Arquitetura = 9.2`]. Permanece `VETO` estrito porque `4/10` dimensões seguem `< 9.0`: `Física (8.9)`, `Personagens (8.8)`, `Perf (8.5)` [penalizada `-0.2` pela regressão `programCount` `139..149`] e `Áudio (8.2*)` [teto honesto `--mute-audio`], além da validação externa pendente em GPU dedicada, termometria mobile e audição humana.)*
- **Data da auditoria:** `2026-12-24`
- **Cobertura automatizada:** **`550 / 550` testes verdes** em `packages/core` e `apps/web`.
- **Pasta de evidências:** `teamwork_tmp/precious_qa/epoch14_after/` (**`63` PNGs** = `52` capturas primárias/entrega/spot/pausa + `11` crops comparativos inspecionados via `view_file` + `9` JSONs, `144` `.woff2` OK).

### 17.1 PR Entregue na Época 14 (`#126`, `v3.36.0`)

| PR | Merge SHA | Versão | Resumo Técnico |
| :--- | :--- | :--- | :--- |
| **PR #126** | `6cb6a76` | `v3.36.0` | **PR 14A:** registro da Época 13 no `QUALITY_LOG.md`, helper puro `syncCarLightDamageFlags(car)` em carregamento/reparo/Modo Dev, ícone lunar `IconMoon` (`Noite limpa`), pré-aquecimento ampliado (que gerou regressão P2 de `programCount`), cones de farol e farol costeiro `32` segs, manga direita retrato e botões `0.92` em `m09`, `Relações` à esquerda + fade `28px` no `ChangelogModal`, chanfros `grassCornerLeg = 1.0m`, floreiras orgânicas, paredes recuadas L/U/T via `interiorGrid` e promontórios estratificados em *Porto Sol*. |

### 17.2 Evolução da Rubrica na Época 14 (`E13 → E14`)

| # | Dimensão | E13 (`v3.35`) | **E14 (`v3.36`)** | Δ | Evidência Principal (`6cb6a76`) |
| :--- | :--- | ---: | ---: | ---: | :--- |
| 1 | **Personagens 3D e Animação Humana** | 8.7 | **8.8** | **`+0.1`** | Manga direita recuada em `m09`, mãos/relógio nítidos em `m05`, NPCs em calçadas, guarda-chuva, piscada/olhar. Teto: rostos estilizados e ponta inferior da manga entre `P`/`v`. |
| 2 | **Mundo 3D, Materiais e Escala Urbana** | 9.1 | **9.3** | **`+0.2`** | **Canto recuado L/U/T 100% corrigido**, floreiras botânicas foscas, chanfros contínuos `1.0m`, refinamento sutil nos promontórios, praça musgosa em *Serra Verde*, `PORTO PLAZA`, cerejeiras e `d05` sem emendas. *(Meta `>= 9.0`!)* |
| 3 | **Iluminação, Atmosfera, Clima e Pós-Processamento** | 9.1 | **9.3** | **`+0.2`** | **Cones suaves `32` segs em carros (`d15`) e farol costeiro (`d12b_in`)**, lua `Noite limpa`, rebote da cozinha `143.54`, `d20` sem faísca laranja e halos do píer `24.53`. *(Meta `>= 9.0`!)* |
| 4 | **Câmeras (Iso / 3ª / 1ª Pessoa) + Cockpit 3D** | 9.2 | **9.3** | **`+0.1`** | Botões opacos `0.92` em `m09`, `d20` limpo com retrovisor (`mir=65/59`) e EQ 7 barras congelado, `m05` com porta artesanal e bloqueio estrito da Iso no carro (D/M). *(Meta `>= 9.0`!)* |
| 5 | **Física, Direção e Colisão de Veículos** | 8.5 | **8.9** | **`+0.4`** | **Lanternas fumê em `24% HP` já no carregamento a `0 km/h` e restauração imediata ao reparar estacionado**, `Stress 2` limpo (`max=641`), balizador quebrável, `curbBumps:2`, `cargoRattles:5`. Teto: leve inclinação em `d19` e fumaça residual pós-reparo. |
| 6 | **Profundidade de Gameplay e Loop Viciante** | 8.9 | **9.2** | **`+0.3`** | **Entrega manual completa ao vivo** (`$40 → $110`, `+$70`, `Três Horizontes` desbloqueado, `3 → 2` contratos, `4/13` marcos), `Reencontro da Carteira` e `FM 98.7` D/M. *(Meta `>= 9.0`!)* |
| 7 | **UI/UX Editorial e Apresentação Comercial** | 9.3 | **9.5** | **`+0.2`** | Lua `Noite limpa`, `Relações` à esquerda + vazio centralizado, fade `28px` + rodapé livre no `ChangelogModal`, botões `0.92` em `m09`, `v3.36.0` consistente, `0` emojis, `bf=0` (`6/6`), `60/60 >= 44px`, `144` `.woff2`. *(Meta `>= 9.0`!)* |
| 8 | **Áudio e Game Feel** | 8.2* | **8.2\*** | `0.0` | `FM 98.7` D/M + mute na pausa, `curbBumps: 2`, `cargoRattles: 5`, `glassShatters: 2`, `thunderStrikes: 1`, `surfGain: 0.1373→0`, oclusão acústica e `hidden→suspended→running`. *(\*Ressalva honesta: `--mute-audio` em headless.)* |
| 9 | **Performance e Estabilidade** | 8.7 | **8.5** | **`-0.2`** | **`0` erros/warnings em `9/9` suítes**, `0.0%` pausa byte-exata, `Stress 2 Δ=+1 / max=641`, medianas SwiftShader mais rápidas (`Menu M -31%`, `Mob Iso -16%`, `Cockpit D -15%`). **Penalizada `-0.2` pela regressão `programCount` (`+3..+8`; `pier_iso=149`).** |
| 10 | **Saúde Arquitetural e Cobertura** | 9.2 | **9.2** | `0.0` | `syncCarLightDamageFlags`, `isNightHour`/`getWeatherBadgeMeta`, `interiorGrid` e `SAVE_SCHEMA_VERSION = 1`. Retida em `9.2` por `economyAndProgression.ts:177` e bloat do pré-aquecimento. *(Meta `>= 9.0`!)* |
| — | **Média Aritmética** | **8.89** | **9.02** | **`+0.13`** | *Veredito da Época 14: **`EPOCH_14_PASS_WITH_P2_REGRESSION`** (`14 / 14` Épocas completas; `VETO` geral Steam-Ready).* |

### 17.3 Entrega Manual Completa Verificada (`s8_manual_delivery.py`)

| Etapa | Evidência e Estado |
| :--- | :--- |
| **1. Aceitar Contrato (`e14_deliv_01 → 02`)** | Aceito `Porto Sol → Serra Verde` (`Caixa de suprimentos médicos`, `Centro Comercial Porto Sol` → `Centro Comunitário da Serra`, base `$59`, `216 tiles`, `deadlineMinute: 783`). Chip: `Coletar: Centro Comercial Porto Sol · 100%`. |
| **2. Coleta (`e14_deliv_03`)** | Chegada a `(261, 28)` (`PORTO PLAZA`): `pickedUp: true`, toast sem duplicação, chip alterado para `Entregar: Centro Comunitário da Serra · Serra Verde (100%)`. *(Nota residual em código: `economyAndProgression.ts:177` não usava `formatContractStop`.)* |
| **3. Tranco no Meio-Fio (`e14_deliv_04`)** | Passagem a `58 km/h` (`Radar urbano +$30`): `curbBumps: 2`, `collisions: 3`, `glassShatters: 2`, `cargoRattles: 5`, integridade `100% → 99% → 45.9%`. |
| **4. Entrega e Pagamento (`e14_deliv_05 → 07`)** | Chegada a `(166, 222)` (`CENTRO CÍVICO` em *Serra Verde*): `deliveriesCompleted: 1`, `money: $40 → $110 (+$70)`, marco **`Três Horizontes`** desbloqueado (`4/13`), contratos `3 → 2`. |

### 17.4 Tabela Quantitativa `window.__preciousPerfDebug()` (`E13 → E14`)

| Cenário | `calls` (`E13 → E14`) | **`prog` (`E13 → E14`)** | `tFps` / `bf` | Nota Principal |
| :--- | :--- | :--- | :--- | :--- |
| **`MainMenu` D / M** | `188 → 189` / `180 → 253` | `133 →` **`139` *(+6)*** | `45/30` / **`0/0`** | `Menu M 578 → 397ms (-31.4% avg)` |
| **`Desk. Iso` / `Mob. Iso`** | `281 → 279` / `254 → 258` | `133 →` **`141` *(+8)*** / `133 →` **`139` *(+6)*** | `60` / **`0`** | `Mob Iso -15.6% avg` |
| **`Int. Night OFF / ON`** | `204 → 202` / `339 → 330` | `135 →` **`141` *(+6, Δ=0)*** | `60` / `0` | `pl: 4 → 5`, `traf: 162→55` |
| **`Porto Sol` Day / Pier Iso** | `196 → 199` / `326 → 315` | `137 →` **`145` *(+8)*** / **`141 → 149` *(P2! +8)*** | `60` / `0` | Regressão atacada na Época 15 (`<= 137`) |
| **`Porto Sol` N. / True 23:15** | `198 → 199` / `211 → 208` | `137 →` **`144` *(+7)*** / `137 →` **`143` *(+6)*** | `60` / `0` | `pl = 4`, `0` erros |
| **`Car 3P` / `Pickup 3P`** | `265 → 602` / `533 → 425` | `138 →` **`141` *(+3)*** / `139 →` **`142` *(+3)*** | `60` / `0` | `sUp` / `bollard` em `d19` |
| **`Desk. Cockpit` (mir=65)** | `873 → 865` | `136 →` **`141` *(+5)*** | `60` / `0` | `3,944 → 3,360ms (-14.8% avg)` |
| **`Mob. Cockpit` (mir=59)** | `433 → 570` | `135 →` **`141` *(+6)*** | `60` / **`0`** | `1,212 → 1,103ms (-8.9% avg)` |
| **`Storm Iso` Ativo** | `227 → 226` | `139 →` **`142` *(+3)*** | `60` / `0` | `sUp=F`, `pl=4` |
| **`Stress 2` (`[0,0]→[1,0]`)** | `max = 641` (vs `668`) | `141 → 142` *(Δ=+1)* | `60` / `0` | `zero_shdw: []`, `pmrem: 2→2` |
| **Pausa (`5/5` superfícies)** | **`0`** (`0/0/0`), `pass=0` | plano | **`15`** / **`0`** | `0.0%` byte-exato (`0 / 921,600`) |

*(Nota: `shdwDiag` registrou `invocations: 15, lightsLen: 1, scopeAutoUpdate: False`, `callsDelta: 59..156`. `Stress 1`, `Stress 3`, `hidden→suspended→running` e bloqueio estrito da Iso no carro D/M passaram 100%.)*

### 17.5 Ressalvas Honestas e Itens P2 Endereçados na Época 15 PR 15A (`v3.37.0`)

- **Ressalvas honestas:** `--mute-audio` em Chromium headless (`*`audição humana pendente), rasterização SwiftShader CPU (GPU dedicada 60 FPS e termometria/bateria mobile real pendentes), e captura visual do pulso `1.4s` `.delivery-jolt-badge` em `60 FPS` real.
- **Itens P2 atacados na Época 15 PR 15A (`v3.37.0`):**
  1. Eliminação da regressão de `programCount` em `sceneBreakdown3d.ts` (remoção do bloco dummy de `shadowMap.render` e temp mats redundantes, flags exatas `{ instanced, receiveShadow, instanceColor }` em `addPrewarmMat`, e unificação `receiveShadow: true` em `awningMat`/`welcome_sign`/`notice_board`, meta `<= 137` sem perda visual).
  2. Uso de `formatContractStop(d.toName, d.toCityName)` em `packages/core/src/simulation/economyAndProgression.ts:177`.
  3. Limpeza localizada imediata de fumaça/vapor (`clearSmokeNear`) ao reparar o motor (`< 58 → >= 95`).
  4. Atenuação de brilho especular diurno em pinturas claras (`luminance >= 0.55`) via helper compartilhado `resolveExteriorPaintFinish` (0 variantes de shader).
  5. Ajuste fino do ombro/cotovelo direito retrato no cockpit `m09` (`_portraitRightShoulder = (-0.42, 0.42, -0.26)`, `_armElbowPos.y -= 0.075`, `_armElbowPos.z -= 0.012`).

### 17.6 Evidências Capturadas (`epoch14_after/`)

- **Crops e Comparativos (`11` PNGs):** `crop_e14_lights_hydration_compare.png`, `crop_e14_night_moon_compare.png`, `crop_e14_beams_compare.png`, `crop_e14_m09_cockpit_compare.png`, `crop_e14_relationships_compare.png`, `crop_e14_changelog_fade_compare.png`, `crop_e14_sidewalk_contours_compare.png`, `crop_e14_planter_shrubs_compare.png`, `crop_e14_lut_wall_compare.png`, `crop_e14_headlands_compare.png`, `crop_e14_d20_radio_eq.png`.
- **Capturas Principais (`52` PNGs):** `e14_d01_main_menu.png`, `e14_d01b_changelog_{modal,mid,bottom}.png`, `e14_d01c_settings_{desktop,version}.png`, `e14_d02{,b,c}_*.png`, `e14_d05_y_junction_crosswalks.png`, `e14_d10{a,b}_interior_light_{off,on}.png`, `e14_d11_porto_sol_ocean_day.png`, `e14_d11b_porto_sol_pier_iso.png`, `e14_d12_porto_sol_ocean_night.png`, `e14_d12_pause_{t0,t1}.png`, `e14_d12b_{in_session_porto_night,true_porto_night_jump}.png`, `e14_d15_night_storm_foot_iso.png`, `e14_d19_car_3p_drive.png`, `e14_d20_{night_storm_cockpit,radio_on,radio_on_f2,pause_t0,pause_t1}.png`, `e14_d21{b_tall_vehicle_3p,c_skid_close_3p,d_repair_pill_verify}.png`, `e14_d24{a_followup_modal_clean,_followup_relationships,_relationships_empty}.png`, `e14_deliv_01`..`07_*.png`, `e14_m01_main_menu.png`, `e14_m02_foot_iso.png`, `e14_m05_foot_near_door.png`, `e14_m06_settings_modal.png`, `e14_m09_car_cockpit.png`, `e14_s2_{after_chunk_cross,crash_lights,crash_lights_parked_t0,crash_lights_repaired_parked,lhouse_exact,truck,truck_lod1_far}.png`, `e14_s5_curb_exact.png`.

---

## 18. Época 15 — Remoção da Regressão de Shaders & Polimento Final (`main` @ `43b3fa6`, PR #127, `v3.37.0`)

- **Veredito da Época 15:** **`EPOCH_15_PASS`** *(O PR `#127` [`43b3fa6`, `v3.37.0`] **eliminou 100%** a regressão de `+3..+8` em `programCount` da PR `#126` — igualando ou **superando a Época 13 em `-2..-5` programas** em **todas as 27/27 cenas medidas**! Confirmou também limpeza instantânea de fumaça residual **`+2 rAF`** após reparo (`prog Δ = 0`), suavização do brilho especular diurno no capô de carros brancos (`max 255 → 226`, `mean 145.57 → 125.27`) preservando os halos noturnos do píer (`23.70`) e faróis em `d20`, deduplicação ao vivo no log de coleta (`Porto Sol` sem duplicar, `Serra Verde` preservado) e vão `P`/`v` livre em `m09`, com **`0` erros, `0` warnings, `0` pageerrors, `0` falhas de rede e `177` `.woff2` OK** em `11/11` suítes JSON! **Achados P2 honestos:** `Stress 2` subiu `134 → 137` (`Δ = +3 > 1`), `porto_sol_pier_iso` permaneceu em `141` (`+3 > 138`), o antebraço direito de `m09` ainda angulava levemente atrás dos botões opacos `lights`/`P`, as calhas residenciais ficavam embutidas na cantoneira `±0.12m` (`d21b`), e havia emojis brutos em chamadas `pushLog(...)` do core.)*
- **Veredito Geral Steam-Ready:** **`VETO`** *(Média aritmética exata: `90.9 / 10 =` **`9.09 / 10.0`**, **`+0.07`** vs E14 `9.02`, **`+0.20`** vs E13 `8.89`, **`+0.37`** vs E12 `8.72`, **`+0.56`** vs E11 `8.53`, **`+0.88`** vs E10r `8.21`, **`+1.28`** vs E9i `7.81` e **`+5.39`** vs Baseline `3.7`; **`7/10`** dimensões `>= 9.0` [`UI/UX = 9.5`, `Iluminação = 9.4`, `Mundo 3D = 9.3`, `Câmeras/Cockpit = 9.3`, `Gameplay = 9.3`, `Arquitetura = 9.3`, `Física = 9.0`]. Permanece `VETO` estrito porque `3/10` dimensões seguem `< 9.0`: `Personagens (8.8)`, `Perf (8.8)` e `Áudio (8.2*)` [teto honesto `--mute-audio`], além de validação pendente em GPU física 60 FPS, termometria/bateria mobile real e audição humana.)*
- **Data da auditoria:** `2026-12-24`
- **Cobertura automatizada:** **`556 / 556` testes verdes** em `packages/core` e `apps/web`.
- **Pasta de evidências:** `teamwork_tmp/precious_qa/epoch15_after/` (**`61` PNGs** = `55` capturas primárias/spot/pausa + `6` crops comparativos inspecionados via `view_file` + `11` JSONs, `177` `.woff2` OK).

### 18.1 PR Entregue na Época 15 (`#127`, `v3.37.0`)

| PR | Merge SHA | Versão | Resumo Técnico |
| :--- | :--- | :--- | :--- |
| **PR #127** | `43b3fa6` | `v3.37.0` | **PR 15A:** registro da Época 14 no `QUALITY_LOG.md`, remoção do bloco dummy `shadowMap.render` e materiais redundantes em `sceneBreakdown3d.ts`, flags exatas `{ instanced, receiveShadow, instanceColor }` + unificação `receiveShadow: true` em toldos/placas, `formatContractStop` no log de coleta (`economyAndProgression.ts`), limpeza localizada `clearSmokeNear` (`3.0m`) pós-reparo, `resolveExteriorPaintFinish` suavizando carros claros diurnos e recuo do antebraço direito em retrato (`m09`). |

### 18.2 Evolução da Rubrica na Época 15 (`E14 → E15`)

| # | Dimensão | E14 (`v3.36`) | **E15 (`v3.37`)** | Δ | Evidência Principal (`43b3fa6`) |
| :--- | :--- | ---: | ---: | ---: | :--- |
| 1 | **Personagens 3D e Animação Humana** | 8.8 | **8.8** | `0.0` | Vão `P`/`v` livre em `m09`, mãos/relógio nítidos em `m05`, NPCs em calçadas, guarda-chuva, piscada/olhar. Teto: antebraço direito ainda inclinado atrás de `lights`/`P` e rostos estilizados. |
| 2 | **Mundo 3D, Materiais e Escala Urbana** | 9.3 | **9.3** | `0.0` | Ganhos da E14 preservados (`s2_lhouse_exact`, floreiras foscas, chanfros `1.0m`, cerejeiras, `d05` sem emendas, `d11`/`d12`). Resíduo P2: pontinha de calha sob beiral em `d21b`. *(Meta `>= 9.0`!)* |
| 3 | **Iluminação, Atmosfera, Clima e Pós-Processamento** | 9.3 | **9.4** | **`+0.1`** | **Reflexo diurno no capô branco suavizado (`max 255 → 226`, `mean 145.57 → 125.27`) mantendo vivos os lampiões do píer (`23.70`) e faróis em `d20`!** Rebote `d10b = 143.55`, cones `32` segs e lua `Noite limpa`. *(Meta `>= 9.0`!)* |
| 4 | **Câmeras (Iso / 3ª / 1ª Pessoa) + Cockpit 3D** | 9.3 | **9.3** | `0.0` | Vão `P`/`v` livre + botões `0.92` em `m09`, `d20` sem faísca laranja, retrovisor (`mir=61/63`), EQ 7 barras (`0.0%` congelado), `m05` porta de madeira e bloqueio estrito da Iso no carro (D/M). *(Meta `>= 9.0`!)* |
| 5 | **Física, Direção e Colisão de Veículos** | 8.9 | **9.0** | **`+0.1`** | **Fumaça do capô limpa em `+2 rAF` pós-reparo (`clearSmokeNear`, `prog Δ=0`), lanternas fumê imediatas em `24% HP`, gêiser de hidrante, poste quebrável (`d19`), `curbBumps:4`, `cargoRattles:5`.** *(Meta `>= 9.0`!)* |
| 6 | **Profundidade de Gameplay e Loop Viciante** | 9.2 | **9.3** | **`+0.1`** | **Deduplicação ao vivo no log de coleta** (`Porto Sol` sem dup; `Serra Verde` preservado), loop de entrega completo, `Reencontro da Carteira`, `Relações` à esquerda, 13 marcos SVG e `FM 98.7` D/M. *(Meta `>= 9.0`!)* |
| 7 | **UI/UX Editorial e Apresentação Comercial** | 9.5 | **9.5** | `0.0` | `v3.37.0` consistente, `0` emojis nos modais/HUD estático, `bf=0` (`6/6`), `60/60 >= 44px`, `177` `.woff2` OK, fade `28px` + `v0.1.0` nítido. *(Nota mínima de texto `"pedais P e v"`.)* *(Meta `>= 9.0`!)* |
| 8 | **Áudio e Game Feel** | 8.2* | **8.2\*** | `0.0` | `FM 98.7` D/M + mute na pausa, `curbBumps: 4`, `cargoRattles: 5`, `glassShatters: 1`, `thunderStrikes: 1`, `wiperSwishes: 8`, `surfGain: 0.1370→0`, oclusão e `hidden→suspended→running`. *(\*Ressalva: `--mute-audio`.)* |
| 9 | **Performance e Estabilidade** | 8.5 | **8.8** | **`+0.3`** | **Regressão `+3..+8` da PR `#126` 100% eliminada** — igualou/superou E13 em 27/27 cenas (`Menu M 131`, `Int. Night 131`, `Cockpit 134`, `In-Sess Porto 133`, `pier_iso 141`), `11/11` suítes limpas, `0.0%` pausa byte-exata e `Menu D med=41.7ms`. Teto: `Stress 2 Δ=+3` e `pier_iso=141`. |
| 10 | **Saúde Arquitetural e Cobertura** | 9.2 | **9.3** | **`+0.1`** | `resolveExteriorPaintFinish`, `clearSmokeNear`, `prewarmSceneShaders` enxuto, `formatContractStop` e `SAVE_SCHEMA_VERSION = 1`. *(Caminho morto residual `worldFeedbackEvents` anotado.)* *(Meta `>= 9.0`!)* |
| — | **Média Aritmética** | **9.02** | **9.09** | **`+0.07`** | *Veredito da Época 15: **`EPOCH_15_PASS`** (`15 / 15` Épocas completas; `7/10 >= 9.0`; `VETO` geral Steam-Ready).* |

### 18.3 Tabela Quantitativa `window.__preciousPerfDebug()` (`E13 → E14 → E15`)

| Cenário | `calls` (E15) | **`prog` (`E13 → E14 → E15`)** | `tFps` / `bf` | Nota Principal |
| :--- | :--- | :--- | :--- | :--- |
| **`MainMenu` D / M** | `188` / `183` | `133 → 139 →` **`133`** / `133 → 139 →` **`131`** | `45/30` / **`0/0`** | `Menu D med=41.7ms (-96.6%)`, `Menu M med=91.7ms` |
| **`Desk. Iso` / `Mob. Iso`** | `275` / `253` | `133 → 141 →` **`133`** / `133 → 139 →` **`131`** | `60` / **`0`** | `Desk Iso -7.7% avg` |
| **`Int. Night OFF / ON`** | `206` / `334` | `135 → 141 →` **`131` (`Δ=0`)** | `60` / `0` | `pl: 4 → 5`, `traf: 55c/9,164t` |
| **`Porto Sol` Day / Pier Iso** | `196` / `317` | `137 → 145 →` **`137`** / `141 → 149 →` **`141`** | `60` / `0` | `-8` vs E14 (`+3` acima da meta `<= 138`) |
| **`In-Sess. Porto` / `True 23:15`** | `452` / `214` | `138 → 141 →` **`133`** / `137 → 143 →` **`135`** | `60` / `0` | `pl = 4`, lua `Noite limpa` |
| **`Car 3P` / `Pickup 3P`** | `569` / `503` | `138 → 141 →` **`135`** / `139 → 142 →` **`135`** | `60` / `0` | `d19` poste quebrável, `s2_truck` limpo |
| **`Desk. Cockpit` (mir=61)** | `851` | `136 → 141 →` **`134`** | `60` / `0` | Zero faísca laranja, EQ 7 barras |
| **`Mob. Cockpit` (mir=63)** | `564` | `135 → 141 →` **`133`** | `60` / **`0`** | `med 1,025.05ms (-18.0%)` |
| **`Storm Iso` Ativo** | `222` | `139 → 142 →` **`134`** | `60` / `0` | `pl = 4`, cones `32` segs |
| **`Stress 2` (`[0,0]→[1,0]`)** | `max = 687` | `134 → 137` **`(Δ=+3!)`** | `60` / `0` | `zero_shdw: []`, `pmrem: 2→2` (atacado na PR 16A) |
| **Pausa (`2` cenas-gêmeas)** | **`0`** (`0/0/0`) | plano | **`15`** / **`0`** | **`0.0%` byte-exato (`0 / 921,600`)** |

### 18.4 Ressalvas Honestas e Itens P2 Endereçados na Época 16 PR 16A (`v3.38.0`)

- **Ressalvas honestas:** `--mute-audio` em Chromium headless (`*`audição humana pendente), rasterização SwiftShader CPU (GPU dedicada 60 FPS e termometria/bateria mobile real pendentes), e captura visual do pulso `1.4s` `.delivery-jolt-badge` em `60 FPS` real.
- **Itens P2 atacados na Época 16 PR 16A (`v3.38.0`):**
  1. Pré-aquecimento cirúrgico sem pass dummy de `shadowMap.render` (`getSharedFountainJetMaterial()`, `getHairMat(..., true)`, `pastryGlass`, `posScreen`, e `deliveryBeaconMat` alinhado em `FrontSide` para compartilhar o mesmo shader de fonte) visando zerar `Stress 2 Δ=+3 → 0..1`.
  2. Reposicionamento das calhas residenciais para a face externa norte fora da cantoneira `±0.12m` com guarda `isInBuilding` contra cantos vazios em casas L/U/T (`0` draw calls extras).
  3. Remoção de emojis brutos `${item.icon}` / `${up.icon}` / `${giftDef.icon}` de todas as chamadas `pushLog(...)` em `packages/core/src/simulation/`.
  4. Polimento de close-up zero-fork em `Personagens 3D` (`faceColorMul` dedicada com calor nas maçãs do rosto, destaque nasal/frontal e sombra sob o queixo; `eyeTex` com reflexo especular suave e íris âmbar; sobrancelhas afiladas, pescoço/gola `LOD1` mais suaves e ajuste fino do antebraço direito em retrato no cockpit `m09`).
  5. Correção do texto de changelog `v3.37.0` (`"entre os pedais P e v"` → `"entre os comandos P e v"`).

### 18.5 Evidências Capturadas (`epoch15_after/`)

- **Crops e Comparativos (`6` PNGs):** `crop_e15_smoke_clear_compare.png`, `crop_e15_white_hood_bloom_compare.png`, `crop_e15_m09_sleeve_compare.png`, `crop_e15_night_bloom_preserved.png`, `crop_e15_d20_radio_eq.png`, `crop_e15_pickup_log_dedup.png`.
- **Capturas Principais (`55` PNGs):** `e15_d01_main_menu.png`, `e15_d01b_changelog_{modal,mid,bottom}.png`, `e15_d01c_settings_{desktop,version}.png`, `e15_d02{,b,c}_*.png`, `e15_d05_y_junction_crosswalks.png`, `e15_d10{a,b}_interior_light_{off,on}.png`, `e15_d11_porto_sol_ocean_day.png`, `e15_d11b_porto_sol_pier_iso.png`, `e15_d12_porto_sol_ocean_night.png`, `e15_d12_pause_{t0,t1}.png`, `e15_d12b_{in_session_porto_night,true_porto_night_jump}.png`, `e15_d15_night_storm_foot_iso.png`, `e15_d19_car_3p_drive.png`, `e15_d20_{night_storm_cockpit,radio_on,radio_on_f2,pause_t0,pause_t1}.png`, `e15_d21{b_tall_vehicle_3p,c_skid_close_3p,d_repair_pill_verify}.png`, `e15_d22{,b}_*.png`, `e15_d23{,b}_*.png`, `e15_d24{a_followup_modal,a_followup_modal_clean,_followup_relationships,_relationships_empty}.png`, `e15_m01_main_menu.png`, `e15_m02_foot_iso.png`, `e15_m05_foot_near_door.png`, `e15_m06_settings_modal.png`, `e15_m09_car_cockpit.png`, `e15_s2_{after_chunk_cross,crash_lights,crash_lights_parked_t0,crash_lights_repaired_parked,lhouse_exact,truck,truck_lod1_far}.png`, `e15_s5_curb_exact.png`, `e15_s10_{smoke_before_repair,smoke_after_repair_immediate,dedup_embedded_hud,dedup_embedded_modal,dedup_distinct_hud}.png`.

---

## 19. Época 16 — Pré-Aquecimento Cirúrgico, Calhas Externas, Logs Limpos & Close-Ups (`main` @ `81211de`, PR #128, `v3.38.0`)

- **Veredito da Época 16:** **`EPOCH_16_PASS_WITH_NEW_P1_FINDS`** *(O PR `#128` [`81211de`, `v3.38.0`] reduziu **`Stress 2` de `Δ = +3` (`134→137`) para `Δ = +1` (`137→138`)** [com custo honesto de `+2..+4` no baseline de boot, levando `porto_sol_pier_iso` a `143`], **alinhou as calhas residenciais à face externa norte** [`player_home`, `layout_08`, `layout_09` — zero specks sob o beiral e zero joelhos flutuantes em recortes L/U/T], **eliminou emojis brutos nos `.log-whisper` ao vivo** [`buyShopItem`, `vending_buy`, `takeFromFridge` + `consumeInventoryItem` via core], **adicionou `faceColorMul` direito + catchlight em `eyeTex` + UV pinning + sobrancelha 8-seg / pescoço 10-seg / gola 20-seg** [rosto do motorista em `d20` claramente mais quente e expressivo!], corrigiu o texto `"entre os comandos P e v"` na `v3.37.0` e manteve **`0` erros, `0` warnings, `0` pageerrors, `0` falhas de rede e `219` `.woff2` OK** em **`14/14` suítes JSON**! **Contudo**, a exploração adversarial atrás de `player_home` e `neighbor_house:3,21` (`layout_08`) descobriu **2 defeitos P1 pré-existentes de Mundo 3D** não vistos na E15: cercas/muros/cercas vivas rotacionados em `90°` nas 3 cidades e beiral retangular flutuante sobre recortes vazios de casas L/U/T.)*
- **Veredito Geral Steam-Ready:** **`VETO`** *(Média aritmética exata: `90.7 / 10 =` **`9.07 / 10.0`**, **`-0.02`** vs E15 `9.09`, **`+0.05`** vs E14 `9.02`, **`+0.18`** vs E13 `8.89`, **`+0.35`** vs E12 `8.72`, **`+0.54`** vs E11 `8.53`, **`+0.86`** vs E10r `8.21`, **`+1.26`** vs E9i `7.81` e **`+5.37`** vs Baseline `3.7`; **`6/10`** dimensões `>= 9.0` [`UI/UX = 9.5`, `Iluminação = 9.4`, `Câmeras/Cockpit = 9.3`, `Gameplay = 9.3`, `Arquitetura = 9.3`, `Física = 9.0`]. Permanece `VETO` estrito porque `2` P1s foram descobertos ao vivo, `4/10` dimensões seguem `< 9.0` [`Personagens = 8.9`, `Mundo 3D = 8.9`, `Perf = 8.9`, `Áudio = 8.2*`] e validação externa em GPU física, termometria mobile e audição humana seguem pendentes.)*
- **Data da auditoria:** `2026-12-24`
- **Cobertura automatizada:** **`561 / 561` testes verdes** em `packages/core` e `apps/web`.
- **Pasta de evidências:** `teamwork_tmp/precious_qa/epoch16_after/` (**`74` PNGs** = `68` capturas completas + `6` crops comparativos inspecionados via `view_file` + `14` JSONs, `219` `.woff2` OK).

### 19.1 PR Entregue na Época 16 (`#128`, `v3.38.0`)

| PR | Merge SHA | Versão | Resumo Técnico |
| :--- | :--- | :--- | :--- |
| **PR #128** | `81211de` | `v3.38.0` | **PR 16A:** registro da Época 15 no `QUALITY_LOG.md`, pré-aquecimento cirúrgico (`getSharedFountainJetMaterial`, cabelo buzz, `pastryGlass`, `posScreen` sem passe dummy de `shadowMap.render` e `deliveryBeaconMat` em `FrontSide`), helper puro `resolveResidentialDownspouts`, limpeza de emojis brutos em chamadas `pushLog(...)` do core, `faceColorMul` + `eyeTex` catchlight + UV pinning + refinamento de sobrancelha/pescoço/gola, recuo adicional do antebraço direito em `m09` e ajuste de texto na `v3.37.0`. |

### 19.2 Evolução da Rubrica na Época 16 (`E15 → E16`)

| # | Dimensão | E15 (`v3.37`) | **E16 (`v3.38`)** | Δ | Evidência Principal (`81211de`) |
| :--- | :--- | ---: | ---: | ---: | :--- |
| 1 | **Personagens 3D e Animação Humana** | 8.8 | **8.9** | **`+0.1`** | `faceColorMul` direito + `eyeTex` catchlight + UV pinning + sobrancelha 8-seg / pescoço 10-seg / gola 20-seg; rosto quente do motorista em `d20` e `m09` `P`/`v` livre. Teto: close-up `3.6x` com olhos/sobrancelhas estilizados, ombro do NPC e inclinação residual da manga em `m09`. |
| 2 | **Mundo 3D, Materiais e Escala Urbana** | 9.3 | **8.9** | **`-0.4`** | Calhas residenciais alinhadas (`player_home`, `layout_08`, `layout_09`). **Queda honesta:** novos achados **P1** (`90°` em cercas/muros/cercas vivas nas 3 cidades e beiral retangular flutuante sobre recortes de casas L/U/T) + **P2** máquina de vendas bloqueada ao sul `(15,7)→(15,8)`. |
| 3 | **Iluminação, Atmosfera, Clima e Pós-Processamento** | 9.4 | **9.4** | `0.0` | Rebote `d10b = 159.14 / 125.00`, sedã branco suave (`max 221/227`), brilho noturno do píer (`25.41`), cones `32` segs e lua `Noite limpa`. *(Meta `>= 9.0`!)* |
| 4 | **Câmeras (Iso / 3ª / 1ª Pessoa) + Cockpit 3D** | 9.3 | **9.3** | `0.0` | `d20` sem faíscas + retrovisor (`mir=63/65/67`) + EQ 7 barras (`0.0%` congelado), `m05` porta artesanal + `278px`, `m09` opaco `0.92` (`P`/`v` livre), bloqueio estrito da Iso no carro (D/M). *(Meta `>= 9.0`!)* |
| 5 | **Física, Direção e Colisão de Veículos** | 9.0 | **9.0** | `0.0` | Limpeza de fumaça `+2 rAF` + lanternas vermelhas (`prog Δ=0`), `24% HP` lanternas fumê, balizador `d19`, `curbBumps: 3`, `cargoRattles: 5`, `glassShatters: 1`, pílula `d21d` opaca. *(Meta `>= 9.0`!)* |
| 6 | **Profundidade de Gameplay e Loop Viciante** | 9.3 | **9.3** | `0.0` | `.log-whisper` sem emojis ao vivo (`buy`/`vending`/`fridge` + core `consume`), dedup de coleta impecável, `Relações (1)` `GESTO`, 13 marcos SVG, 3 contratos e `FM 98.7` D/M. *(Meta `>= 9.0`!)* |
| 7 | **UI/UX Editorial e Apresentação Comercial** | 9.5 | **9.5** | `0.0` | `v3.38.0` em todas as telas, `"entre os comandos P e v"`, nota na `v3.36.0`, `0` emojis nos modais e `.log-whisper`s, `bf=0` (`6/6`), `60/60 >= 44px`, `219` `.woff2` OK. *(Resíduos `engine.ts` presentes e quebra em `m06` `"Estados do Personagem"`.)* *(Meta `>= 9.0`!)* |
| 8 | **Áudio e Game Feel** | 8.2* | **8.2\*** | `0.0` | `FM 98.7` D/M + mute na pausa, `curbBumps: 3`, `cargoRattles: 5`, `glassShatters: 1`, `thunderStrikes: 1`, `wiperSwishes: 8`, `surfGain: 0.1356→0`, oclusão e `hidden→suspended→running`. *(\*Ressalva honesta: `--mute-audio`.)* |
| 9 | **Performance e Estabilidade** | 8.8 | **8.9** | **`+0.1`** | **`Stress 2 Δ: +3 → +1` (`137→138`)**, `s3` `137` plano, `14/14` suítes limpas (`0` err/warn), `0.0%` pausa byte-exata, `Desk Cockpit -15.5%/-21.2%`, `Mob Cockpit -9.1%/-6.5%`. Teto: baseline `prog +2..+4` (`pier_iso=143`) e GPU real pendente. |
| 10 | **Saúde Arquitetural e Cobertura** | 9.3 | **9.3** | `0.0` | `resolveResidentialDownspouts`, `faceColorMul` zero-fork, pré-aquecimento seletivo sem passe dummy, `pushLog` limpo e `SAVE_SCHEMA_VERSION = 1`. *(Resíduos: `engine.ts:1236/1318-1321/1344-1346` `${giftDef.icon}` e `worldFeedbackEvents` não conectado.)* *(Meta `>= 9.0`!)* |
| — | **Média Aritmética** | **9.09** | **9.07** | **`-0.02`** | *Veredito da Época 16: **`EPOCH_16_PASS_WITH_NEW_P1_FINDS`** (`16 / 16` Épocas completas; `6/10 >= 9.0`; `VETO` geral Steam-Ready).* |

### 19.3 Achados P1/P2 Atacados na Época 17 PR 17A (`v3.39.0`)

- **P1 — Cercas, Muros e Cercas Vivas Rotacionados em `90°` (3 Cidades):** em `streetscapeBuilder3d.ts`, `facingToYaw(prop.facing)` girava malhas alinhadas ao eixo X (`wood_fence`, `iron_fence`, `brick_wall`, `hedge`) perpendicularmente à divisa do lote. **Correção:** `perimeterFacingToYaw(facing)` (`N→π`, `S→0`, `E→π/2`, `W→-π/2`) e `isPerimeterPropKind` aplicados nos 5 pontos de perímetro (preservando `facingToYaw` nos 16 demais tipos).
- **P1 — Beiral Retangular Flutuante em Casas Não Retangulares (20 Layouts L/U/T):** `makeOpenHipRoofGeometry` e a platibanda/beiral usavam o bounding box inteiro mesmo sobre recortes vazios (`layout_08`, `layout_09`, pátios `layout_12`/`13`). **Correção:** `decomposeOccupiedRects`, `buildEaveRects` e `makeMaskHipRoofGeometry` (zero novos shaders, normais CCW voltadas para cima, `uv1` para AO), forro/beiral/testeira recortados, chaminé ancorada no maior retângulo ocupado, sapatas de *Serra Verde* com guarda `isInBuilding` e teto interno/luminária ajustados por retângulo em `buildingBuilder.ts`.
- **P2 — Desobstrução Frontal de Props Interativos (`streetscape.ts`):** `interactiveFrontTiles` e `FRONT_CLEARANCE_PROP_KINDS` (`vending_machine`, `atm`, `notice_board`, `fuel_pump`, `bench`), movendo `PASS 3h` antes de `PASS 3g` e bloqueando props sólidos/veículos nos tiles frontais (`(15,7)→(15,8)`, `(231,29)→(231,30)`, `(157,243)→(157,244)`).
- **P2 — Emojis em Presentes (`engine.ts`):** remoção de `${giftDef.icon}` / `${nextGiftDef.icon}` em `giftItemLabel` (inicial e pós-presente) e no resumo de memória `gift` exibido em `RelationshipsModal`.
- **P2 — Folga Calha × Veneziana e `m06`:** calha externa reposicionada na face norte da cantoneira (`pipeOffsetFromCornerX = 0.045`, `strapW = 0.08`, livre da veneziana em `0.09m`) e `"Estados do Personagem"` → `"Estados Vitais"` com `white-space: nowrap` em `.dev-restore-btn`.
- **Ressalvas externas pendentes:** GPU dedicada 60 FPS / termometria mobile real, audição humana sem `--mute-audio` e captura ao vivo do pulso `1.4s` `.delivery-jolt-badge` em `60 FPS`.

### 19.4 Evidências Capturadas (`epoch16_after/`)

- **Crops e Comparativos (`6` PNGs):** `crop_e16_face_closeup_compare.png`, `crop_e16_downspouts_compare.png`, `crop_e16_fence_yaw_bug.png`, `crop_e16_m09_sleeve_compare.png`, `crop_e16_smoke_and_eq.png`, `crop_e16_whispers_emoji_free.png`.
- **Capturas Principais (`68` PNGs):** `e16_ds_{home_nw_3p,home_north_iso,layout08_north_iso,layout08_nw_3p,layout09_ne_3p}.png`, `e16_face_closeup_player_{front,low}.png`, `e16_log_{buy_ok,consume_ok,vending_ok,buy_whisper,consume_whisper,vending_whisper}.png` e suíte completa de regressão `e16_{d01..d24,m01..m09,s2,s5,s10}_*.png`.

---

## 20. Época 17 — Cercas/Muros `90°`, Telhados L/U/T, Desobstrução Frontal & Polimento (`main` @ `f9fc2c6`, PR #129, `v3.39.0`)

- **Veredito da Época 17:** **`EPOCH_17_PASS_WITH_NEW_P1_FINDS`** *(O PR `#129` [`f9fc2c6`, `v3.39.0`] **resolveu integralmente os 6 alvos da PR 17A**: cercas/muros/cercas vivas paralelos às divisas nas **3 cidades**, telhados/forros/testeiras/chaminés/sapatas perfeitos nas plantas em L/T [`layout_08`, `layout_09`, `layout_14` e *Serra Verde* `layout_08`], **`27/27`** props interativos desobstruídos [`vending_machine` ao sul: compra ao vivo em `(15,8)` `$50→$46`, `(231,30)` e `(157,244)` livres], diálogos e memórias de presente com **`0` emojis**, calhas residenciais livres das venezianas, e `m06` `"Estados Vitais"` em **1 única linha** [`16px`, `63px` gap, `111×44px nowrap`]. Manteve **`27/27` cenas `prog Δ = 0`**, **`Stress 2 Δ = +1` (`137→138`, `max_calls=642`)**, **`2/2` congelamentos de pausa `0.0%`**, e **`0` erros, `0` warnings, `0` pageerrors, `0` falhas de rede e `258` `.woff2` OK** em **`17/17` suítes JSON**! **Contudo**, a exploração adversarial em *Serra Verde* e nos pátios internos (`layout_12`/`layout_13`) revelou **3 bugs P1 pré-existentes de Mundo 3D afetando `46` edificações**.)*
- **Veredito Geral Steam-Ready:** **`VETO`** *(Média aritmética exata: `90.4 / 10 =` **`9.04 / 10.0`**, **`-0.03`** vs E16 `9.07`, **`-0.05`** vs E15 `9.09`, **`+0.02`** vs E14 `9.02`, **`+0.15`** vs E13 `8.89`, **`+0.32`** vs E12 `8.72`, **`+0.51`** vs E11 `8.53`, **`+0.83`** vs E10r `8.21`, **`+1.23`** vs E9i `7.81` e **`+5.34`** vs Baseline `3.7`; **`6/10`** dimensões `>= 9.0` [`UI/UX = 9.5`, `Iluminação = 9.4`, `Câmeras/Cockpit = 9.3`, `Gameplay = 9.3`, `Arquitetura = 9.3`, `Física = 9.0`]. Permanece `VETO` estrito devido aos 3 P1s encontrados ao vivo, `4/10` dimensões `< 9.0` [`Personagens = 8.9`, `Perf = 8.9`, `Mundo 3D = 8.6`, `Áudio = 8.2*`] e pendências externas de GPU física, termometria mobile e audição humana.)*
- **Data da auditoria:** `2026-12-24`
- **Cobertura automatizada:** **`567 / 567` testes verdes** em `packages/core` e `apps/web`.
- **Pasta de evidências:** `teamwork_tmp/precious_qa/epoch17_after/` (**`86` PNGs** = `78` capturas completas + `8` crops comparativos + `17` JSONs, `258` `.woff2` OK).

### 20.1 PR Entregue na Época 17 (`#129`, `v3.39.0`)

| PR | Merge SHA | Versão | Resumo Técnico |
| :--- | :--- | :--- | :--- |
| **PR #129** | `f9fc2c6` | `v3.39.0` | **PR 17A:** `perimeterFacingToYaw`/`isPerimeterPropKind`, `decomposeOccupiedRects`/`buildEaveRects`/`makeMaskHipRoofGeometry`, `interactiveFrontTiles`/`FRONT_CLEARANCE_PROP_KINDS`, limpeza de emojis em presentes (`engine.ts`), calhas residenciais livres das venezianas, `"Estados Vitais"` `nowrap` e registro da Época 16 no `QUALITY_LOG.md`. |

### 20.2 Evolução da Rubrica na Época 17 (`E16 → E17`)

| # | Dimensão | E16 (`v3.38`) | **E17 (`v3.39`)** | Δ | Evidência Principal (`f9fc2c6`) |
| :--- | :--- | ---: | ---: | ---: | :--- |
| 1 | **Personagens 3D e Animação Humana** | 8.9 | **8.9** | `0.0` | Rosto quente em `d20` intacto. Teto: close-up `3.6x`, ângulo de manga `m09` e **novo P2**: cabeças sobrepostas de 2 NPCs junto a `layout_09`. |
| 2 | **Mundo 3D, Materiais e Escala Urbana** | 8.9 | **8.6** | **`-0.3`** | Todos os 6 itens PR 17A verificados (cercas/muros alinhados nas 3 cidades, L/T sem beiral flutuante, calhas livres, `27/27` frentes livres). **Queda honesta:** **3 P1s pré-existentes (`46` prédios)**: `14` empenas/águas de *Serra Verde*, `24` janelas em arco em `90°`, `8` crateras de pátio `L12`/`L13`. |
| 3 | **Iluminação, Atmosfera, Clima e Pós-Processamento** | 9.4 | **9.4** | `0.0` | `d10b` bounce `148.73 / 125.04`, sedã branco suave (`104.45 / max 221`), píer noturno (`27.81`), cones `32` segs e lua `Noite limpa`. *(Meta `>= 9.0`!)* |
| 4 | **Câmeras (Iso / 3ª / 1ª Pessoa) + Cockpit 3D** | 9.3 | **9.3** | `0.0` | `d20` sem faísca + retrovisor (`mir=61/63/65`) + EQ 7 barras (`0.0%` congelado), `m05` porta madeira + `278px`, `m09` `0.92`, bloqueio estrito da Iso no carro (D/M). *(Meta `>= 9.0`!)* |
| 5 | **Física, Direção e Colisão de Veículos** | 9.0 | **9.0** | `0.0` | Fumaça limpa em `+2 rAF` + lanternas vermelhas (`prog Δ=0`), `24% HP` lanternas fumê, `glassShatters: 1`, `curbBumps: 1`, pílula `d21d` opaca. *(Meta `>= 9.0`!)* |
| 6 | **Profundidade de Gameplay e Loop Viciante** | 9.3 | **9.3** | `0.0` | `27/27` frentes livres + compra ao vivo `(15,8)` (`50→46`, `0` emojis), presentes/memórias limpos, `Relações (1)` `GESTO`, dedup de coleta e `FM 98.7` D/M. *(Meta `>= 9.0`!)* |
| 7 | **UI/UX Editorial e Apresentação Comercial** | 9.5 | **9.5** | `0.0` | `v3.39.0` consistente, `m06` `"Estados Vitais"` 1 linha (`16px`, `63px` gap, `nowrap`), `0` emojis nos modais/logs/presentes, `bf=0` (`6/6`), `60/60 >= 44px`, `258` `.woff2` OK. *(Meta `>= 9.0`!)* |
| 8 | **Áudio e Game Feel** | 8.2* | **8.2\*** | `0.0` | `FM 98.7` D/M + mute na pausa, `wiperSwishes: 6→6`, `thunderStrikes: 1`, `glassShatters: 1`, `curbBumps: 1`, `surfGain: 0.1400→0`, oclusão e `hidden→suspended→running`. *(\*Ressalva honesta: `--mute-audio`.)* |
| 9 | **Performance e Estabilidade** | 8.9 | **8.9** | `0.0` | **`27/27` cenas `prog Δ = 0`**, **`Stress 2 Δ = +1` (`137→138`, `max_calls=642`)**, `17/17` suítes limpas, `2/2` `0.0%` pausa byte-exata, `Menu D -47.2%/-97.3%`. Teto: `ps_iron/sv_l12=142`, `pier_iso=143` e GPU real pendente. |
| 10 | **Saúde Arquitetural e Cobertura** | 9.3 | **9.3** | `0.0` | `perimeterFacingToYaw`, `makeMaskHipRoofGeometry`, `FRONT_CLEARANCE_PROP_KINDS`, `SAVE_SCHEMA_VERSION = 1`. *(Pendências atacadas na PR 18A: `makeOpenGableRoofGeometries`, arco em `90°`, `L12`/`L13`.)* *(Meta `>= 9.0`!)* |
| — | **Média Aritmética** | **9.07** | **9.04** | **`-0.03`** | *Veredito da Época 17: **`EPOCH_17_PASS_WITH_NEW_P1_FINDS`** (`17 / 17` Épocas completas; `6/10 >= 9.0`; `VETO` geral Steam-Ready).* |

### 20.3 Achados P1/P2 Atacados na Época 18 PR 18A (`v3.40.0`)

- **P1 — Empenas/Águas Flutuantes nas `14` Casas Retangulares de *Serra Verde* (`buildingExteriorExtras.ts`):** `makeOpenGableRoofGeometries` exportado com `rakeSoffitAndFascia` (`lib.cedarTimber`, `t = 0.12`, 4 triângulos inferiores `ny < 0` + 4 testeiras inclinadas `|nx| > 0.99`) e empenas pentagonais rentes à parede externa (`gw`/`gd` com `WALL_THICK * 0.5 - 0.01`, zero shaders/calls extras).
- **P1 — Janelas em Arco Rotacionadas em `90°` (`24` Prédios: `22` SV + `2` VA):** `computeArchedWindowLocalTransform` com `Euler(π/2, π/2, 0, 'XYZ')`, `scale(0.55, 1, 1)`, `archDepth = WALL_THICK + 0.04` e guarda `!isInterior`.
- **P1 — Telhados de Pátio em Cratera (`8` Casas `layout_12`/`layout_13` nas 3 Cidades):** `fillEnclosedFootprintHoles` (BFS 4-conectado a partir da borda) preenche átrios fechados **somente para geração de telhado**, usando `makeOpenHipRoofGeometry`, `soffitAndFasciaMat` e altura de chaminé via `computeRectangularHipRoofHeightAt` (mantendo `isInBuilding` intacto para paredes, tetos, calhas e sapatas).
- **P2 — Sobreposição de NPCs (`npcManager.ts`):** `resolveNpcOverlaps(world, 0.56)` determinístico (`O(N)` spatial hash, índices ordenados por `id`, ancoragem em `'talking'`/`'sitting'`, guarda `effectiveDt > 0`, clamp contra colisão) + fallback de vizinhos caminháveis externos (`raio 1..2`) em `pickWakeTile`.
- **P2 — Balizadores Comerciais em Grama (`streetscape.ts`):** restrição de balizadores comerciais a tiles `'sidewalk'` (removendo os `18` em grama, mantendo os `6` em calçada). *(Nota: sondagem em `PASS 5b` confirmou que os `8` carros de entrada estão em `'sidewalk'` e `parked:sedan:11` em `(8,22)` tem `adjRoad=false`, `nsSW=true`, portanto não foi alterada especulativamente.)*
- **Ressalvas externas pendentes:** GPU dedicada 60 FPS / termometria mobile real, audição humana sem `--mute-audio` e captura ao vivo do pulso `1.4s` `.delivery-jolt-badge` em `60 FPS`.

### 20.4 Evidências Capturadas (`epoch17_after/`)

- **Crops e Comparativos (`8` PNGs):** `crop_e17_fences_compare.png`, `crop_e17_roofs_l_u_t_compare.png`, `crop_e17_downspouts_compare.png`, `crop_e17_m06_estados_compare.png`, `crop_e17_vending_clear_compare.png`, `crop_e17_new_p1_finds.png`, `crop_e17_sv_gable_bug.png`, `crop_e17_sv_arch_funnel.png`.
- **Capturas Principais (`78` PNGs):** `e17_va_*`, `e17_ps_*`, `e17_sv_*`, `e17_gift_*` e suíte completa de regressão `e17_{d01..d24,m01..m09,s2,s5,s10}_*.png`.

---

## 21. Época 18 — Empenas SV, Arcos de Janela, Telhados de Pátio, NPCs & Balizadores (`main` @ `49ed14e`, PR #130, `v3.40.0`)

- **Veredito da Época 18:** **`EPOCH_18_PR18A_PASS_WITH_NEW_POLISH_FINDS`** *(O PR `#130` [`49ed14e`, `v3.40.0`] **resolveu integralmente todos os 5 alvos da PR 18A**: **`46` edificações fixas verificadas** [`14` empenas/águas de *Serra Verde* sólidas com chaminés assentadas, `24` prédios `windowStyle === 'arched'` em todas as `4` direções `N/S/E/W` sem discos girados e `8/8` telhados de pátio `layout_12`/`layout_13` em *Vila Aurora*, *Porto Sol* junto ao píer e *Serra Verde* sem crateras!], separação determinística de NPCs (`resolveNpcOverlaps`, `0` cabeças sobrepostas), **`6/6` balizadores comerciais estritamente em `'sidewalk'`** (`18` em grama removidos, `vending_machine` livre e `+Z`), **`33/33` cenas casadas com `prog Δ = 0`**, **`2/2` congelamentos de pausa `0.0%`**, e **`17/17` suítes JSON limpas** [`0` erros, `0` warnings, `0` pageerrors, `0` falhas de rede, `273` `.woff2` OK, `v3.40.0` em `MainMenu`/`SettingsModal`/`ChangelogModal` sem emojis]. **Contudo**, a exploração adversarial no pátio leste do `MERCADO` de *Serra Verde* encontrou **3 itens concretos de polimento** atacados na PR 19A.)*
- **Veredito Geral Steam-Ready:** **`VETO`** *(Média aritmética exata: `90.7 / 10 =` **`9.07 / 10.0`**, **`+0.03`** vs E17 `9.04`, **`0.00`** vs E16 `9.07`, **`-0.02`** vs E15 `9.09`, **`+0.05`** vs E14 `9.02`, **`+0.18`** vs E13 `8.89`, **`+0.35`** vs E12 `8.72`, **`+0.54`** vs E11 `8.53`, **`+0.86`** vs E10r `8.21`, **`+1.26`** vs E9i `7.81` e **`+5.37`** vs Baseline `3.7`; **`6/10`** dimensões `>= 9.0` [`UI/UX = 9.5`, `Iluminação = 9.4`, `Câmeras/Cockpit = 9.3`, `Gameplay = 9.3`, `Arquitetura = 9.3`, `Física = 9.0`]. Permanece `VETO` estrito devido às `4/10` dimensões `< 9.0` [`Personagens = 8.9`, `Mundo 3D = 8.9`, `Perf = 8.9`, `Áudio = 8.2*`], aos 3 achados de SV `MERCADO`/overlap/fresta atacados na PR 19A e às validações externas de GPU real, termometria mobile e audição humana.)*
- **Data da auditoria:** `2026-12-24`
- **Cobertura automatizada:** **`577 / 577` testes verdes** em `packages/core` e `apps/web`.
- **Pasta de evidências:** `teamwork_tmp/precious_qa/epoch18_after/` (**`85` PNGs** = `79` capturas completas + `6` crops comparativos + `17` JSONs, `273` `.woff2` OK).

### 21.1 PR Entregue na Época 18 (`#130`, `v3.40.0`)

| PR | Merge SHA | Versão | Resumo Técnico |
| :--- | :--- | :--- | :--- |
| **PR #130** | `49ed14e` | `v3.40.0` | **PR 18A:** `makeOpenGableRoofGeometries` (`rakeSoffitAndFascia` + empenas pentagonais), `computeArchedWindowLocalTransform` (`N/S/E/W`), `fillEnclosedFootprintHoles` + `computeRectangularHipRoofHeightAt`, `resolveNpcOverlaps(world, 0.56)` + `pickWakeTile` raio `1..2`, balizadores apenas em `'sidewalk'` e registro da Época 17 no `QUALITY_LOG.md`. |

### 21.2 Evolução da Rubrica na Época 18 (`E17 → E18`)

| # | Dimensão | E17 (`v3.39`) | **E18 (`v3.40`)** | Δ | Evidência Principal (`49ed14e`) |
| :--- | :--- | ---: | ---: | ---: | :--- |
| 1 | **Personagens 3D e Animação Humana** | 8.9 | **8.9** | `0.0` | `resolveNpcOverlaps` eliminou cabeças sobrepostas em `L09`, `PS 212,10`, `PS L13` e `SV L12`. Teto mantido: close-up `3.6x` e ângulo do antebraço `m09`. |
| 2 | **Mundo 3D, Materiais e Escala Urbana** | 8.6 | **8.9** | **`+0.3`** | **`46` prédios corrigidos** (`14` empenas SV, `24` arcos `N/S/E/W`, `8/8` pátios `L12`/`L13`) + `18` balizadores em grama removidos. Teto honesto em `8.9`: `SV MERCADO` `pickup` × `bike_rack`, rodapé alpino sobre vitrine, `5` veh×prop / `3` veh×veh `d=1.0` e fresta de beiral SV. |
| 3 | **Iluminação, Atmosfera, Clima e Pós-Processamento** | 9.4 | **9.4** | `0.0` | `d10b` bounce (`pl 4→5`), sedã branco suave (`max_luma 220.8`, `>=230: 0`), píer noturno (`25.46`), cones `32` segs, lua `Noite limpa`. *(Meta `>= 9.0`!)* |
| 4 | **Câmeras (Iso / 3ª / 1ª Pessoa) + Cockpit 3D** | 9.3 | **9.3** | `0.0` | `d20` sem faísca + retrovisor (`mir=59/65`) + EQ 7 barras (`0.0%` congelado), `m05` porta madeira + `278px`, `m09` `0.92`, bloqueio estrito da Iso no carro (D/M). *(Meta `>= 9.0`!)* |
| 5 | **Física, Direção e Colisão de Veículos** | 9.0 | **9.0** | `0.0` | `+2 rAF` fumaça limpa + lanternas vermelhas (`prog Δ=0`), `24% HP` lanternas fumê, gêiser de hidrante e pílula `d21d` opaca. *(Meta `>= 9.0`!)* |
| 6 | **Profundidade de Gameplay e Loop Viciante** | 9.3 | **9.3** | `0.0` | `27/27` frentes livres + compra ao vivo `(15,8)` (`50→46`, `0` emojis), dedup de coleta limpo, `Relações (1)` `GESTO`, `FM 98.7` D/M. *(Meta `>= 9.0`!)* |
| 7 | **UI/UX Editorial e Apresentação Comercial** | 9.5 | **9.5** | `0.0` | `v3.40.0` consistente, `m06` `"Estados Vitais"` 1 linha (`16px`, `63px` gap, `nowrap`), `0` emojis, `bf=0` (`6/6`), `60/60 >= 44px`, `273` `.woff2` OK. *(Meta `>= 9.0`!)* |
| 8 | **Áudio e Game Feel** | 8.2* | **8.2\*** | `0.0` | `FM 98.7` D/M + mute na pausa (`0.14→0`), `wiperSwishes:8→8`, `thunderStrikes:1`, `passingTraffic:2`, `doorEvents:1`, `surfGain:0.1378→0`, oclusão e `hidden→suspended→running`. *(\*Ressalva honesta: `--mute-audio`.)* |
| 9 | **Performance e Estabilidade** | 8.9 | **8.9** | `0.0` | **`33/33` cenas `prog Δ = 0`**, **`17/17` suítes limpas**, `2/2` `0.0%` pausa byte-exata, `Menu M -50.5% med`, `Mob Cockpit -28.5% avg`. Teto: `Stress 2` rota colidiu poste (`137→139`), `ps_iron/sv_l12=142`, `pier_iso=143` e GPU real pendente. |
| 10 | **Saúde Arquitetural e Cobertura** | 9.3 | **9.3** | `0.0` | `fillEnclosedFootprintHoles`, `computeRectangularHipRoofHeightAt`, `computeArchedWindowLocalTransform`, `resolveNpcOverlaps`, balizadores em calçada (`6/6`), `SAVE_SCHEMA_VERSION = 1`. *(Meta `>= 9.0`!)* |
| — | **Média Aritmética** | **9.04** | **9.07** | **`+0.03`** | *Veredito da Época 18: **`EPOCH_18_PR18A_PASS_WITH_NEW_POLISH_FINDS`** (`18 / 18` Épocas completas; `6/10 >= 9.0`; `VETO` geral Steam-Ready).* |

### 21.3 Achados P1/P2 Atacados na Época 19 PR 19A (`v3.41.0`)

- **P1/Alto-P2 — Sobreposições `ParkedVehicle×Prop` e `ParkedVehicle×ParkedVehicle` (`streetscape.ts`):** `tryAddVehicle` passa a usar `getVehicleDimensions` para validar centro, balanço longitudinal (`±1`), vizinhos laterais contra `occupiedPropTiles` (impedindo `pickup×bike_rack` e postes/luminárias mesmo com `blocksMovement: false`) e AABB entre veículos com folga `+0.25`, além de reespaçar `commercialLotVehicles` (`lot_work`, `lot_mercado_porto`, `lot_emporio_serra`).
- **P1/Alto-P2 — Rodapé Alpino de *Serra Verde* Invadindo Vitrines Comerciais (`buildingExteriorExtras.ts` + `buildingBuilder.ts`):** `resolveCityMaterials` reduz `wainscotH` comercial em *Serra Verde* para `0.44` (mantendo `0.94` residencial) e `addWainscotExterior` ganha teto opcional `maxH` clamped em `winBot - 0.065` (corrigindo vitrines comerciais e o clipe residencial `0.875 < 0.94`).
- **P2 — Fresta Triangular de Céu no Canto do Beiral/Empena em *Serra Verde* (`buildingExteriorExtras.ts`):** `makeOpenGableRoofGeometries` emite `4` triângulos de fechamento nos cantos externos `±hw` (estritamente abaixo da testeira inclinada) e `2` frisos laterais `±gd` (`+8` tris/casa, zero shaders/calls extras).
- **Ressalvas externas pendentes:** GPU dedicada 60 FPS / termometria mobile real, audição humana sem `--mute-audio` e captura ao vivo do pulso `1.4s` `.delivery-jolt-badge` em `60 FPS`.

### 21.4 Evidências Capturadas (`epoch18_after/`)

- **Crops e Comparativos (`6` PNGs):** `crop_e18_sv_gables_compare.png`, `crop_e18_arched_compare.png`, `crop_e18_courtyards_compare.png`, `crop_e18_npc_bollards_compare.png`, `crop_e18_extra_roofs.png`, `crop_e18_sv_mercado_pickup_bikerack.png`.
- **Capturas Principais (`79` PNGs):** `e18_sv_*`, `e18_va_*`, `e18_ps_*`, `e18_explore_*` e suíte completa de regressão `e18_{d01..d24,m01..m09,s2,s5,s10}_*.png`.

---

## 22. Época 19 — Limpeza Final de Colisões, Rodapés & Cantos SV (`main` @ `9edb3bd`, PR #131, `v3.41.0`)

- **Veredito da Época 19:** **`EPOCH_19_PR19A_PASS`** *(O PR `#131` [`9edb3bd`, `v3.41.0`] **resolveu integralmente os 3 alvos da PR 19A**, zerando **todos** os defeitos críticos e maiores ao vivo: **`0` defeitos P0 e `0` defeitos P1** remanescentes! Todos os `20` veículos estacionados nas 3 cidades estão livres de sobreposições `V×V`, `V×Prop` e `V×Building` [`bike_rack@(162,244)` livre, `4/4` lotes comerciais bem espaçados], o rodapé alpino comercial de *Serra Verde* [`0.44m`] repousa limpo abaixo dos peitoris/vitrines [com clamp residencial em `0.875m`], e a fresta triangular de céu no canto leste [`+X`] das empenas de *Serra Verde* foi **100% fechada**. **`33/33` cenas casadas mantiveram `programCount Δ = 0` vs E18**, **`14/14` suítes JSON spotless** [`0` erros, `0` warnings, `0` pageerrors, `0` falhas de rede, **`237` `.woff2` OK**], **`2/2` congelamentos de pausa `0.0%`**, e **`v3.41.0`** ativo em todas as telas com **zero emojis**!)*
- **Veredito Geral Steam-Ready:** **`VETO`** *(Média aritmética exata: `90.9 / 10 =` **`9.09 / 10.0`**, **`+0.02`** vs E18 `9.07`, **`+0.05`** vs E17 `9.04`, **`+0.02`** vs E16 `9.07`, **`0.00`** vs E15 `9.09`, **`+0.07`** vs E14 `9.02`, **`+0.20`** vs E13 `8.89`, **`+0.37`** vs E12 `8.72`, **`+0.56`** vs E11 `8.53`, **`+0.88`** vs E10r `8.21`, **`+1.28`** vs E9i `7.81` e **`+5.39`** vs Baseline E1 `3.70`; **`7/10`** dimensões `>= 9.0` [`UI/UX = 9.5`, `Luz/Clima = 9.4`, `Câmeras/Cockpit = 9.3`, `Gameplay = 9.3`, `Arq. = 9.3`, `Mundo = 9.1`, `Física = 9.0`]. Permanece `VETO` estrito porque **`3/10`** dimensões seguem `< 9.0` [`Pers. = 8.9`, `Perf. = 8.9`, `Áudio = 8.2*`] — com `Perf.` e `Áudio` honestamente limitados pela ausência de GPU física/termometria mobile e audição humana sem `--mute-audio` — além de itens menores de polimento P2.)*
- **Data da auditoria:** `2026-12-25`
- **Cobertura automatizada:** **`581 / 581` testes verdes** em `packages/core` e `apps/web`.
- **Pasta de evidências:** `teamwork_tmp/precious_qa/epoch19_after/` (**`81` PNGs** = `78` capturas completas + `3` crops comparativos + **`14` JSONs**, `237` `.woff2` OK).

### 22.1 PR Entregue na Época 19 (`#131`, `v3.41.0`)

| PR | Merge SHA | Versão | Resumo Técnico |
| :--- | :--- | :--- | :--- |
| **PR #131** | `9edb3bd` | `v3.41.0` | **PR 19A:** validação geométrica `getVehicleDimensions`/`getStreetPropCollider` em `streetscape.ts` + reespaçamento de `commercialLotVehicles`, rodapé alpino comercial `wainscotH = 0.44m` em *Serra Verde* + clamp `maxH = winBot - 0.065` (`0.875m` residencial) em `buildingExteriorExtras.ts`/`buildingBuilder.ts`, fechamento de cantos de empena/beiral SV (`+8` tris/casa, friso sólido de cedro escuro, zero shaders/draw calls extras) e registro da Época 18 no `QUALITY_LOG.md`. |

### 22.2 Verificação dos 3 Alvos da PR 19A (`v3.41.0`)

1. **Zero Sobreposições `ParkedVehicle×Prop`, `V×V` e `V×Building` nas 3 Cidades (`crop_e19_sv_mercado_compare.png`):** varredura completa (`probe_e19.mjs`) em todos os **`20` veículos estacionados**: **`VEH×VEH overlaps=0, close(<0.25)=0`** (`delivery_truck:3@(228,45)` × `taxi:4@(230,45)` `gapX=0.990`; `pickup:5@(163,242)` × `van:6@(165,242)` `gapX=0.990`), **`VEH×PROP sameTile=0, long±1=0, lat±1=0, rawColliderOverlap=0, pad005Hit=0`** (folgas diagonais mais justas: `taxi:13@(214,22,W)` × `fire_hydrant@(213,23)` `0.065` tiles / `13cm`, visualmente limpo em `e19_taxi13_hydrant_3p.png`, e `taxi:19@(139,260,E)` × `streetlamp@(140,259)` `0.065` tiles), e **`VEH×BUILDING overlaps=0`**. Todos os `4` lotes comerciais inspecionados (`lot_mercado_esquina`, `lot_work`, `lot_mercado_porto`, `lot_emporio_serra`), **`bike_rack@(162,244)` 100% livre** e `van:6@(165,242,N)` rente ao concreto (`2cm` da borda de grama em `e19_sv_mercado_van_edge_3p.png`). Regressões intactas: **`6/6` balizadores** em `'sidewalk'` (`0` em grama) e **`27/27` props de folga frontal** livres (`0` bloqueados, incl. bancos e compra ao vivo em máquina de vendas VA `$50→$46`).
2. **Rodapé Alpino Comercial de *Serra Verde* (`0.44m`) & Clamp Residencial (`0.875m`) (`crop_e19_sv_mercado_compare.png`, `crop_e19_sv_res_plinth_step.png`):** em `MERCADO`, `CAFÉ`, `CENTRO CÍVICO` e `LIVRARIA`, o rodapé de pedra (`wainscotH = 0.44m`) assenta limpo abaixo dos peitoris de madeira e vitrines (zero vidro ocluído, zero costura). No residencial (`0.875m`), peitoris e vidros ficam 100% desenterrados (`e19_sv_res_window_closeup_1p.png`, `e19_sv_gable_east_end_3p.png`, `e19_sv_gable_west_end_3p.png`, `e19_sv_layout08_cutout_3p.png`), expondo apenas um degrau P2 menor de `6.5cm` entre vãos com janela (`0.875m`) e vãos sólidos (`0.94m`).
3. **Fresta de Céu no Canto Leste (`+X`) das Empenas de *Serra Verde* 100% Fechada (`crop_e19_sv_gable_corners_compare.png`):** zoom `3x` lado a lado vs E18 confirma que a fresta triangular azul-claro no encontro beiral/testeira leste (`+X`) está **100% vedada** com friso sólido de cedro escuro (`+8` tris/casa, zero z-fighting, zero shaders/draw calls extras; `sv_gable_east=138` e `sv_gable_west=138`, `Δ=0` vs E18).

### 22.3 Evolução da Rubrica na Época 19 (`E18 → E19`)

| # | Dimensão | E18 (`v3.40`) | **E19 (`v3.41`)** | Δ | Evidência Principal (`9edb3bd`) |
| :--- | :--- | ---: | ---: | ---: | :--- |
| 1 | **Personagens 3D e Animação Humana** | 8.9 | **8.9** | `0.0` | Separação de NPCs limpa, guarda-chuva vertical, mãos em 1P com relógio, silhueta do motorista visível. Teto mantido: close-up estilizado `3.6x` e ângulo do antebraço `m09`. |
| 2 | **Mundo 3D, Materiais e Escala Urbana** | 8.9 | **9.1** | **`+0.2`** | **Os 3 itens da PR 19A zerados:** `0` sobreposições `V×V`/`V×Prop`/`V×B` nos `20` carros (`bike_rack@(162,244)` livre, `4/4` lotes limpos), rodapé comercial SV `0.44m` limpo e fresta leste SV 100% fechada! Retida em `9.1` por P2s menores (degrau `6.5cm` residencial SV, 3 bordas de grama, pátios comerciais/toldos, cantos diagonais de cerca e `LOD1` em caixa). *(Meta `>= 9.0`!)* |
| 3 | **Iluminação, Atmosfera, Clima e Pós-Processamento** | 9.4 | **9.4** | `0.0` | `d10b` bounce aconchegante (`pl 4→5`), píer noturno + farol giratório, lua `Noite limpa`, poças/ondulações na tempestade e brilho noturno `POSTO SOL`. *(Meta `>= 9.0`!)* |
| 4 | **Câmeras (Iso / 3ª / 1ª Pessoa) + Cockpit 3D** | 9.3 | **9.3** | `0.0` | `d20` sem faísca + retrovisor ao vivo (`mir=63`, `pass=4`) + EQ 7 barras (`0.0%` congelado), `m05` porta madeira + `278px`, `m09` opaco `0.92`, bloqueio estrito da Iso no carro (D/M). *(Meta `>= 9.0`!)* |
| 5 | **Física, Direção e Colisão de Veículos** | 9.0 | **9.0** | `0.0` | `+2 rAF` fumaça limpa + lanternas vermelhas (`prog 139→139`), `24% HP` lanternas fumê + placa torta, estilhaços/fumaça `d21b`/`d21c` e pílula `d21d` opaca (`opacity: 1`). *(Meta `>= 9.0`!)* |
| 6 | **Profundidade de Gameplay e Loop Viciante** | 9.3 | **9.3** | `0.0` | `27/27` frentes livres + compra ao vivo VA (`$50→$46`, `0` emojis), dedup de coleta limpo, `Relações (1)` `GESTO`, `FM 98.7` D/M. *(Meta `>= 9.0`!)* |
| 7 | **UI/UX Editorial e Apresentação Comercial** | 9.5 | **9.5** | `0.0` | `v3.41.0` ao vivo em `MainMenu`/`Settings`/`Changelog`, `m06` `"Estados Vitais"` 1 linha (`16px`, `63px`, `nowrap`), `0` emojis, `bf=0` (`6/6`), `60/60 >= 44px`, `237` `.woff2` OK, fade `28px` + `v0.1.0` nítido. *(Meta `>= 9.0`!)* |
| 8 | **Áudio e Game Feel** | 8.2* | **8.2\*** | `0.0` | `FM 98.7` D/M + mute na pausa (`0.14→0`), `wiperSwishes:7→7`, `thunderStrikes:1`, `passingTraffic:2`, `doorEvents:1`, `surfGain:0.1396→0`, oclusão (`20000/1350/1050`), `hidden→suspended→running`. *(\*Ressalva honesta: `--mute-audio`.)* |
| 9 | **Performance e Estabilidade** | 8.9 | **8.9** | `0.0` | **`33/33` cenas casadas `prog Δ = 0` vs E18**, **`14/14` suítes spotless (`0/0/0/0`)**, `2/2` `0.0%` pausa byte-exata, `Stress 2` `137→138 (Δ=+1)` (`zero_shdw=[]`, `max_calls=657`), `Menu D -15.8%`, `Desk Cockpit -25.0%`, `Menu M -30.6%`. *(\*Teto honesto: SwiftShader CPU ≠ GPU física / termometria mobile.)* |
| 10 | **Saúde Arquitetural e Cobertura** | 9.3 | **9.3** | `0.0` | `getVehicleDimensions`/`getStreetPropCollider` puros em `streetscape.ts`, `wainscotH` + clamp `maxH`, fechamento de canto empena `+8` tris/casa e `SAVE_SCHEMA_VERSION = 1`. *(Meta `>= 9.0`!)* |
| — | **Média Aritmética** | **9.07** | **9.09** | **`+0.02`** | *Veredito da Época 19: **`EPOCH_19_PR19A_PASS`** (`19 / 19` Épocas completas; `7/10 >= 9.0`; **`+5.39`** vs E1 Base `3.70`; `0` P0 / `0` P1; `VETO` geral Steam-Ready).* |

### 22.4 Performance, Estresse, Higiene de Runtime e Invariantes

- **Estabilidade de shaders (`programCount`):** **`33/33` cenas casadas com `prog Δ = 0`** vs E18 (`49ed14e`). Cenas novas/extras E19: `pd_sv_mercado_3p=135`, `pd_sv_gable_east=138`, `pd_sv_gable_west=138`, `pd_pickup8=138`, `lot_mercado_esquina=137`, `lot_work=138`, `lot_mercado_porto=136`, `lot_emporio_serra=135`, `in_session_town_to_porto_night=137`, `smoke_before/after=139→139`. `shadowCalls > 0` confirmado em todo quadro com `scopeNeedsUpdate: True` (`invocations: 15`, `lightsLen: 1`, `scopeAutoUpdate: False`).
- **SwiftShader `measure_fps` (`E18 → E19`):** `Menu D` `619.98ms` avg / `16.75ms` med (**`-15.8% / -98.5%`**), `Desk. Iso` `1,452.02 / 1,483.30ms` (`-4.3% / -3.8%`), `Desk. Cockpit` `3,083.21 / 2,891.50ms` (**`-25.0% / -33.7%`**), `Menu M` `351.65 / 25.00ms` (**`-30.6% / -93.8%`**), `Mob. Iso` `1,089.95 / 1,016.70ms` (`+0.3% / +0.8%`), `Mob. Cockpit` `1,081.62 / 1,008.30ms` (`-7.2% / -11.7%`).
- **Testes de estresse:**
  - **Stress 1 — Clique precoce `"Nova Vida"`:** **PASS** (`novaAtMs=7,750`, `startAtMs=10,735`, `menuOpen: false`, `08:00 → 08:01`, `cachedChunks: 9`, `prog=135` plano).
  - **Stress 2 — Travessia real de chunk em `x=24`:** **PASS (`Δ=+1`)** — `(18,12) [0,0] → (44.58, 14.11) [1,0]`, **`prog: 137 → 138`**, `zero_shdw_when_updated: []`, `pmrem: 2→2`, `contextLost: false`, **`max_calls=657`**, `maxFrameMs=31,048.9ms` (pico de chunk+impacto em SwiftShader); poste livre, terminando contra a parede frontal da casa em `(45, 14)` (`58% HP`, `1 ferimento`).
  - **Stress 3 — `5×` + `2×` `+1h` PMREM:** **PASS** (`09:00 → 09:06` `pmrem=2`, `+1h #1` `pmrem=2`, `+1h #2` `pmrem=3`, `prog=135` plano).
  - **Lanternas quebradas + reparo estacionado:** **PASS** (`24% HP` lanternas fumê imediatas; reparo `+2 rAF` zera fumaça e restaura lanternas vermelhas, `prog 139→139 Δ=0`).
- **Higiene de runtime, UI e invariantes:**
  - **`14/14` suítes JSON limpas:** `0` `console.error`, `0` `console.warn`, `0` `pageerror`, `0` requisições falhas, **`237` `.woff2` OK** (`57` HTTP `200`, `180` HTTP `304`, `0` falhas `>= 400`). *(Nota de harness: `s19b_lots_and_edges.py` atingiu o teto de 600s no shot 7 com `6/7` salvos; o shot 7 + `sedan:9` + `LIVRARIA` rodaram limpos em `s19c_edges_bookstore.py`, `exit 0`, `0/0/0/0`.)*
  - **`bf=0` (`backdrop-filter: none`) em `6/6` superfícies** (`MainMenu D`, `m_main_menu`, `m_foot_iso`, `m_foot_near_door`, `m_settings_modal`, `m_cockpit`).
  - **`60/60 >= 44px`** alvos de toque em `m06` (`smallCount: 0`, `"Estados Vitais"` em 1 linha, `16px`, `63px`, `nowrap`).
  - **Congelamento de pausa `INV-SIM-01` byte-exato (`2/2`):** Ocean Night e Storm Cockpit com rádio ligado — **`0.0%` (`0 / 921,600` pixels, `exact_file_match: true`, `calls=0`, `tFps=15`)**, `surfGain: 0.1396 → 0`, rádio `gainTarget: 0.14 → 0`, `wiperSwishes: 7 → 7`.
  - **`visibilityState === 'hidden'`:** `suspended`, `targetFps=0`, `restoredAudioState: 'running'`.
  - **Bloqueio estrito da Isométrica no carro (D/M):** `iso_ever: false`, `compass: 0` (apenas `3ª P.` ↔ `Cockpit`).
  - **Versionamento & copy:** `v3.41.0` ao vivo em `MainMenu` D/M, `SettingsModal` D/M e `ChangelogModal` (`86` entradas `3.41.0 → 0.1.0`, `date: '24/12/2026'`, `missingVersions: []`, `0` emojis).

### 22.5 Defeitos Remanescentes (`0` P0 / `0` P1), Itens P2 de Polimento e Validações Externas Pendentes

- **P0 (Críticos):** **NENHUM.**
- **P1 (Maiores / Aspecto Amador):** **NENHUM.** *(Todos os 3 itens da PR 19A foram verificados corrigidos ao vivo.)*
- **P2 (Polimento Menor — claramente separados de P0/P1):**
  1. **Degrau de `6.5cm` no rodapé de pedra residencial em *Serra Verde*** (`crop_e19_sv_res_plinth_step.png`, `e19_sv_res_window_closeup_1p.png`, `e19_sv_layout08_cutout_3p.png`): vãos com janela em `0.875m` vs vãos sólidos em `0.94m`; uniformizar `wainscotH` residencial SV em `0.875m`.
  2. **3 veículos estacionados tocando levemente a grama** (`probe_e19.mjs`): `pickup:8@(212,53,S)` (`41cm` sobre `212,54:grass`), `sedan:9@(233,71,S)` (`17cm` sobre `233,72:grass`) e `van:6@(165,242,N)` (`2cm` rente à borda — limpo em `e19_sv_mercado_van_edge_3p.png`).
  3. **Pátios comerciais sobre grama e toldos compartilhados:** `CAFÉ`, `CENTRO CÍVICO`, `LIVRARIA` e pequenos trechos `1×1` fora de `MERCADO`/`PADARIA`; `ESCRITÓRIO` e `CENTRO CÍVICO` reutilizam o toldo listrado verde/branco de `MERCADO`.
  4. **Sedãs de garagem sobre rampas de calçada** (`e19_sv_gable_east_end_3p.png`), **folgas diagonais de ~1m** nos cantos perpendiculares de cercas (`e19_ps_brick_wall_iso.png`, `e19_ps_iron_fence_iso.png`), **pequena cunha cinza-azulada pré-existente sob o beiral oeste (`-X`) SV** (`crop_e19_sv_gable_corners_compare.png`, idêntica em E18 e E19) e **carros estacionados `LOD1` mais quadrados** (`van:6`, `pickup:5`).
  5. **Sobras menores inalteradas:** close-up estilizado `3.6x` de olhos/ombros e ângulo do antebraço `m09`; `ps_iron/sv_l12=142`, `pier_iso=143` (`+4..+5` acima do teto brando `138`); strings legadas com emoji em `emitWorldFeedback` (`packages/core/src/simulation/*.ts`, enquanto `pushLog()` ao vivo é 100% livre de emojis); rota do `Stress 2` terminando contra a parede frontal em `(44.58, 14.11)`.
- **Validações Externas Pendentes (Fora Desta VM Linux Headless / SwiftShader):**
  1. **GPU física desktop & termometria/bateria mobile real** a `60 FPS` (rasterização em software SwiftShader CPU não certifica FPS real nem drenagem térmica).
  2. **Audição humana sem `--mute-audio`** (`FM 98.7`, curva de RPM, meio-fio, carga, ondas, tempestade/trovões e gate de pausa `<= 60ms`).
  3. **Captura visual ao vivo do pulso `1.4s` de `.delivery-jolt-badge` em `60 FPS` reais.**

### 22.6 Status do Gate Estrito de Conclusão

| Critério | Status | Evidência |
| :--- | :--- | :--- |
| **1. `>= 10` Épocas completas em `docs/QUALITY_LOG.md`** | **PASS** | **`19` Épocas** registradas (`v3.0.0` → `v3.41.0`). |
| **2. Todas as 10 dimensões `>= 9.0 / 10.0` ao vivo** | **FAIL (`7/10`)** | Média **`9.09 / 10.0`**. `>= 9.0`: **UI/UX (`9.5`), Luz/Clima (`9.4`), Câmeras (`9.3`), Gameplay (`9.3`), Arq. (`9.3`), Mundo (`9.1`), Física (`9.0`)**. `< 9.0`: **Pers. (`8.9`), Perf. (`8.9`), Áudio (`8.2*`)**. |
| **3. Auditoria final + polimento com `0` P0/P1** | **PASS (`0` P0 / `0` P1!)** | Todos os 3 itens da PR 19A verificados; restam apenas polimentos menores P2 (seção 22.5). |
| **4. Validação externa de hardware & áudio humano** | **PENDENTE** | GPU desktop / termometria mobile, audição sem `--mute-audio` e captura `60 FPS` de `.delivery-jolt-badge`. |

### 22.7 Evidências Capturadas (`epoch19_after/`)

- **Crops e Comparativos (`3` PNGs):** `crop_e19_sv_mercado_compare.png`, `crop_e19_sv_gable_corners_compare.png`, `crop_e19_sv_res_plinth_step.png`.
- **Capturas Principais (`78` PNGs):** `e19_sv_{mercado_yard_3p,mercado_front_vehicles_3p,mercado_van_edge_3p,cafe_front_3p,civic_front_3p,bookstore_front_3p,res_window_closeup_1p,gable_east_end_3p,gable_west_end_3p,wood_fence_iso,layout08_iso,layout08_cutout_3p,layout12_courtyard_iso,vending_south_tile}.png`, `e19_lot_{mercado_esquina,work,mercado_porto,emporio_serra}_iso.png`, `e19_taxi13_hydrant_3p.png`, `e19_ps_{pickup8,sedan9}_grass_3p.png`, `e19_ps_{brick_wall_iso,brick_wall_3p,iron_fence_iso,iron_fence_3p,vending_south_tile}.png`, `e19_va_{vending_south_tile,vending_bought}.png` e suíte completa de regressão `e19_{d01..d24,m01..m09,s2,s5,s10}_*.png`.
