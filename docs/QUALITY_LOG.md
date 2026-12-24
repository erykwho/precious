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
| **Época 2 — Em andamento** | PR 2A+ (`main` pós-`31470f0`) | — | — | — | — | — | — | — | — | — | — | — | *Em andamento* |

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

## 5. Época 2 — Em andamento (Mundo 3D, Materiais PBR, Arquitetura, Veículos & Remoção PixiJS legado)

- **Foco principal da Época 2:** atacar os menores scores restantes (**Mundo 3D `2.5`**, **Iluminação/Atmosfera `3.1`**, **Câmeras/Cockpit `3.1`**, **UI/UX `3.9`**, **Física/Veículos `4.2`**) e eliminar a dívida técnica legada do renderizador 2D PixiJS.
- **PR 2A (`chore/epoch2-log-and-remove-legacy-pixi`):** registro deste fechamento da Época 1, unificação das constantes de câmera (`ISO_DEFAULT_YAW = 45°`, `ISO_DEFAULT_PITCH = 35°`, `ISO_MAX_PITCH = 80°`) em `apps/web/src/engine3d/worldCoords.ts`, extração de `BUILDING_MAP_COLORS` e remoção completa da camada legada 2D PixiJS (`apps/web/src/engine/`, `apps/web/src/assets/`, 6 testes legados, 30 PNGs `sprites-v2/`, dependência `pixi.js` e chunk `vendor-pixi`).
