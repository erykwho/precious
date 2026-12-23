# PRO_OVERHAUL_PLAN.md — Plano Mestre de Evolução Comercial (Precious)

Este documento é o checklist vivo da reestruturação arquitetural profunda e evolução visual, física, sonora e de gameplay de **Precious** até atingir padrão indie comercial pronto para Steam.

> **Regras Inegociáveis:** `AGENTS.md`, `INV-ARCH-01` (core puro), `INV-ARCH-02` (determinismo), `INV-ARCH-03` (`StorageAdapter` + `SAVE_SCHEMA_VERSION = 1`), `INV-ARCH-04` (mobile-first `>= 44px` + `safe-area-inset-*`).

---

## 1. Diagnóstico Brutalmente Honesto (Fase 0 — Desktop 1280×720 & Mobile 390×844)

Auditoria realizada sobre o build `v2.7.0` (`a9cc35d`) no navegador real em **1280×720** e **390×844**, somada à inspeção estática dos módulos centrais (`packages/core/src/` e `apps/web/src/`).

### 1.1 Dívida Técnica e Monolitos
| Arquivo | Linhas | Problema |
| :--- | ---: | :--- |
| `apps/web/src/engine/IsometricRenderer.ts` | 5.495 | Monolito PixiJS 2D ortográfico concentrando cena, culling, iluminação, efeitos e input. |
| `packages/core/src/simulation/engine.ts` | 5.387 | Monolito de simulação misturando tick, interações, combate, economia, carro e serialização. |
| `apps/web/src/assets/proceduralMaterials.ts` | 2.993 | Geração monolítica de texturas 2D assadas para projeção isométrica fixa. |
| `apps/web/src/engine/buildingExteriorRenderer.ts` | 2.369 | Acoplado a projeção ortográfica 2D sem perspectiva real. |
| `packages/core/src/npcs/npcManager.ts` | 1.897 | Lógica densa de rotina, evasão e combate no mesmo arquivo. |
| `apps/web/src/App.tsx` | 1.606 | Estado de jogo, modais, atalhos, áudio e loop de animação acoplados. |

### 1.2 Gargalo Estrutural do Renderizador 2D
- A camada PixiJS 2D ortográfica **não consegue entregar qualidade profissional em 1ª Pessoa (altura dos olhos + cockpit real com volante/painel/para-brisa) nem em 3ª Pessoa (sobre o ombro com colisão de câmera contra paredes + Chase Cam dinâmica)**.
- **Decisão Arquitetural:** construir uma camada de renderização **3D real em WebGL (`Three.js`)** sob `apps/web/src/engine3d/`, mantendo `packages/core` 100% puro, determinístico e agnóstico à renderização (`INV-ARCH-01` / `INV-ARCH-02`).

### 1.3 Defeitos Visuais e de Mundo Observados
1. **Personagens "pirulito":** silhuetas excessivamente altas e finas (proporção chapada colada em 2:1), quase da altura do batente da porta/beiral fora da casa e mais altas que portas internas e estantes.
2. **Veículos com aparência de brinquedo:** blocos vetoriais sem sombreamento físico convincente, luzes de freio rosa-magenta exageradas.
3. **Vazio verde plano:** além dos lotes urbanos há grande extensão de ruído verde uniforme sem horizonte, relevo ou profundidade atmosférica.
4. **Arquitetura repetida:** casa vizinha visualmente quase idêntica à `SUA CASA` (mesmo tijolo, telhado, janela e caixa de correio).
5. **Placas clipadas:** letreiros `MERCADO` e `PADARIA` parcialmente escondidos atrás dos toldos listrados.
6. **Posicionamento ruim de props e carros:** postes de luz invadindo faixas de asfalto em curvas; carro estacionado atravessando a parede da `PADARIA`; carro do jogador nascendo no meio da faixa ativa causando engarrafamento imediato de 5–6 carros de tráfego.
7. **NPCs na pista e nomes duplicados:** pedestres parados/andando no meio de faixas de trânsito, aglomerados sobre o ponto de ônibus, `Denise` aparecendo duplicada e rótulos flutuantes (`Denise` / `Maurício` / `Matheus`) se sobrepondo ou cortando sob a barra inferior.
8. **Interior plano e escuro:** cutaway binário (paredes viram linhas finas de ~5px), iluminação interna acinzentada mesmo após acender a luz da sala (apenas leve tom amarelado no canto).
9. **Curva do cul-de-sac facetada:** borda de meio-fio poligonal de baixa resolução.

### 1.4 Defeitos de Física, Direção e Colisão
1. **Dano desproporcional em baixa velocidade:** rodar ~2,7s a `~8 km/h` e raspar em carro vizinho + meio-fio/orelha drenou a saúde do carro de **100% → 69% → 43% (`-57%`)**.
2. **Zero feedback visual de dano:** mesmo em `43% (Desgastado)`, o carro permanece visualmente intacto (sem amassados, fumaça densa, faíscas, farol quebrado ou marcas de pneu), apenas atravessando/clipando a calçada e a cabine azul.
3. **Física sem corpo rígido completo:** falta transferência real de momento/giro para carros atingidos, spin-out/PIT em batidas descentralizadas, dano direcional por zona (`front`, `rear`, `left`, `right`, `engine`, `windshield`), puxada de alinhamento, props urbanos destrutíveis (hidrante/placa/caixa de correio), cinto de segurança e trauma físico de ocupantes.
4. **Orientação `WASD` pouco intuitiva:** pressionar `W` de frente para a porta moveu o personagem na diagonal para trás da caixa de correio devido ao mapeamento ortográfico fixo.

### 1.5 Defeitos de UI/UX e Responsividade
1. **Desktop `1280×720`:** controles táteis mobile de direção (`◀ ▶`, `P`, `▼`, `▲`, `💡`, `📣`) aparecem forçados em tela grande e se apertam a `~10px` dos botões laterais (`🚗`, `🎒`).
2. **Mobile `390×844`:** mais de 25% da altura inferior tomada por 14+ elementos simultâneos no modo direção (`P` quase tocando o badge de combustível/saúde); no modo a pé, `Porta-Malas` sobrepõe o minimapa e o toast quase encosta na borda.
3. **Toasts truncados:** mensagens importantes cortadas com reticências tanto no desktop (`"Uma nova vida começou em Vila Aurora. Seu carro está estacionado na ave..."`) quanto no mobile (`"Qualidade do carro caiu para Des..."`).
4. **Falta de leitura rápida de sinais vitais:** não há barras sutis de saúde/energia/fome sempre legíveis no HUD (apenas quando já em alerta `<= 50%`).
5. **Telemetria persistente fora do carro:** `⛽ 98% · 🔧 43% (Desgastado)` continua visível mesmo a pé longe do carro.
6. **Menu Principal:** versão `v2.7.0` aparece duplicada no botão e no rodapé logo abaixo; retrato procedural inicial ainda plano/rígido.
7. **Nota sobre `apple-touch-icon.png`:** o arquivo existe em `apps/web/public/apple-touch-icon.png` (835 bytes) e retorna `200 OK` via `curl`; o `403` observado foi apenas restrição do ambiente headless no carregamento do favicon/touch-icon.

---

## 2. Roadmap Mestre em 6 PRs

- [x] **PR 1 (`chore/audit-overhaul-plan`)** — Auditoria brutalmente honesta (Fase 0) e documento vivo `docs/PRO_OVERHAUL_PLAN.md`.
- [x] **PR 2 (`feat/3d-renderer-cameras`)** — Fundação 3D real em `Three.js` (`apps/web/src/engine3d/`):
  - Sistema de coordenadas 3D (`1 tile = 2.0m`) e texturas procedurais determinísticas.
  - 3 câmeras a pé (`isometric`, `third_person` com colisão contra paredes, `first_person` com braços/viewmodel).
  - **Regra estrita no carro (`inCar === true`):** visão isométrica **bloqueada**; apenas `third_person` (Chase Cam dinâmica) e `first_person` (Cockpit 3D real com volante giratório, painel de instrumentos em canvas ao vivo, colunas A/B, capô e para-brisa com gotas/trincas).
  - Terreno elevado, estradas curvas contínuas, horizonte com colinas suaves (zero vazio preto), edificações 3D com interiores completos (25 móveis, cutaway só na isométrica, teto/paredes reais em 1P/3P), placas acima dos toldos, personagens 3D proporcionais e veículos 3D detalhados.
  - Iluminação dinâmica dia/noite/golden hour com sombras suaves, faróis `SpotLight`, chuva 3D e relâmpago.
  - Virtual Joystick mobile + controles coerentes relativos à câmera + `INV-ARCH-06` + testes unitários + validação visual desktop `1280×720` e mobile `390×844`.
- [x] **PR 3 (`feat/realistic-vehicle-collisions`)** — Física veicular e colisões realistas (Pilar 2):
  - Impulso rígido real (normal vs tangencial, massa, restituição controlada, torque/spin-out).
  - Transferência de momento e dano para carros de tráfego/estacionados.
  - Dano direcional por zona (`front`, `rear`, `left`, `right`, `engine`, `windshield`) compatível com `carHealth` e `SAVE_SCHEMA_VERSION = 1`, desalinhamento de roda e falhas de motor.
  - Props urbanos deformáveis/destrutíveis (placas, caixas de correio, lixeiras, hidrante jorrando água).
  - Cinto de segurança, trauma físico real de ocupantes (`injuries.ts`), impacto em NPCs/testemunhas.
  - Correção de spawn/estacionamento do carro do jogador, postes na pista, carro na parede da padaria e NPCs em faixas de trânsito.
  - Camera shake, micro hit-stop, faíscas/estilhaços/fumaça/marcas de frenagem e modularização de `engine.ts`.
- [x] **PR 4 (`feat/gameplay-depth-careers`)** — Profundidade de vida real e progressão (Pilar 4):
  - Habilidades orgânicas (Condução, Ofício, Comunicação, Físico, Culinária/Sobrevivência).
  - Carreira/promoções, objetivos diários/semanais e bicos/entregas de carro entre cidades.
  - Alimentação nutritiva vs fast-food, upgrades de carro/casa e seguro.
  - Eventos emergentes variados e consequências de trânsito/lei (multas/abordagem).
- [x] **PR 5 (`feat/commercial-ui-audio`)** — UI/UX nível Steam e Áudio em camadas (Pilar 5):
  - Controles adaptativos (ocultar touch controls no desktop salvo modo toque), bottom HUD mobile limpo sem overlaps, toasts legíveis sem truncamento, sinais vitais discretos sempre visíveis, menu principal sem duplicações.
  - Modal unificado de Carreira / Habilidades / Entregas / Upgrades.
  - Decomposição de `App.tsx` em hooks dedicados.
  - Áudio procedural avançado (`soundEngine.ts`): motor RPM/saúde, derrapagem, impactos em camadas, passos por piso + poça, ambiência por cidade/hora/clima e mixer separado.
- [x] **PR 6 (`fix/polish-pass-1`)** — Passe final de crítica visual, equilíbrio e polimento real em desktop `1280×720` e mobile `390×844` (todas as câmeras, interior, direção, colisão, noite/chuva, diálogo e menu).

---

## 3. Registro de Entregas e Evidências
| PR | Branch | Resumo | Verificações |
| :--- | :--- | :--- | :--- |
| PR 1 (`#79`) | `chore/audit-overhaul-plan` | Diagnóstico completo da Fase 0 (desktop `1280×720` e mobile `390×844`) e plano mestre em 6 PRs. | Mergeado (`de5758c`) |
| PR 2 (`#80`) | `feat/3d-renderer-cameras` | Motor 3D Three.js (`apps/web/src/engine3d/`), 3 câmeras a pé (`isometric`, `third_person`, `first_person`), bloqueio estrito da isométrica no carro (`Chase Cam` + `Cockpit 3D`), `VirtualJoystick`, `INV-ARCH-06`. | `typecheck`, `lint`, 212 core + 115 web tests, `build` + auditoria visual (`1280×720` & `390×844`) — Mergeado (`0ec7e9e`) |
| PR 3 (`#81`) | `feat/realistic-vehicle-collisions` | Colisões rígidas com impulso/torque e transferência para tráfego, 6 zonas de dano, props destrutíveis (hidrante com jorro 3D), cinto de segurança (`48×48px`, ~70% redução de trauma), atropelamentos/multas (`INV-BIZ-19`). | `typecheck`, `lint`, 218 core + 115 web tests, `build` + auditoria de colisão/cinto (`1280×720` & `390×844`) — Mergeado (`406b5c3`) |
| PR 4 (`#82`) | `feat/gameplay-depth-careers` | Habilidades orgânicas (5), cargos/salários (`$35..$98`), metas diárias, entregas intermunicipais, 5 níveis de veículo (3D), 3 melhorias da casa, seguro, nutrição, radar urbano e 4 novos eventos (`INV-BIZ-20`). | `typecheck`, `lint`, 224 core + 115 web tests, `build` — Mergeado (`0b30b7d`) |
| PR 5 (`#83`) | `feat/commercial-ui-audio` | Controles adaptativos (`Auto`/`Sempre`/`Oculto`, barra desktop compacta vs toque `48×48px`), micro-barras vitais, toasts multi-linha sem corte, `CareerHubModal`, `useKeyboardControls`, `MainMenu` sem duplicação, ajuste fino do Cockpit, farol piscando e falha de motor no áudio. | `typecheck`, `lint`, 224 core + 115 web tests, `build` + auditoria `1280×720` & `390×844` — Mergeado (`5300901`) |
| PR 6 | `fix/polish-pass-1` | Varredura final `1280×720` & `390×844` + elevação de `.hud-bottom-center.mobile-driving` acima dos pedais móveis (zero overlaps, Cockpit limpo, zero erros JS/WebGL). | `typecheck`, `lint`, 224 core + 115 web tests, `build` + re-checagem mobile |
