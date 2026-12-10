# INVARIANTS.md — Invariantes Técnicas e Regras de Negócio

Este documento é a **fonte única de verdade** para todas as invariantes arquiteturais e regras de negócio de **Precious**. Qualquer alteração nas regras abaixo deve ser refletida aqui no mesmo PR em que o código for alterado.

---

## 1. Invariantes Arquiteturais (Técnicas)

### INV-ARCH-01: Pureza do Núcleo de Simulação (`packages/core`)
- `packages/core` não pode importar bibliotecas de UI, renderização ou browser (`pixi.js`, `react`, `window`, `document`, `localStorage`).
- Toda execução de simulação depende apenas de estado explícito, `seed` e deltas de tempo (`dt`).

### INV-ARCH-02: Determinismo do Mundo Procedural
- Dado a mesma `seed` (string ou inteiro) e coordenadas de chunk `(cx, cy)`, o gerador procedural **sempre** produz exatamente os mesmos tiles e Pontos de Interesse (POIs).
- Nenhum código de geração de mundo pode usar `Math.random()`. Deve-se usar exclusivamente o PRNG determinístico do core.

### INV-ARCH-03: Persistência Desacoplada
- O jogo não acessa `localStorage`, `IndexedDB` ou endpoints HTTP diretamente dentro da simulação ou dos componentes de HUD.
- Toda persistência (save da vida atual e histórico/memorial de vidas encerradas) ocorre exclusivamente através da interface `StorageAdapter`.

### INV-ARCH-04: Compatibilidade Mobile-First, PWA e Portabilidade PC/Steam
- Todo fluxo jogável (mover, interagir, controlar câmera, pausar/acelerar tempo, iniciar nova vida) deve ser operável 100% por toque em telas mobile.
- Por padrão, tocar ou **segurar e arrastar** na tela movimenta o personagem livremente em **coordenadas contínuas sub-tile (360°)** até o ponto exato tocado (com suavização de rota ao redor de obstáculos e sinais visuais sutis); existe um botão dedicado para alternar para o **Modo Navegação de Mapa** (arrastar move a câmera livremente sem mover o personagem). Pinch-to-zoom funciona em ambos os modos.
- Nenhuma mecânica central pode depender de `hover` de mouse ou atalhos de teclado obrigatórios. Quando dentro do carro (`inCar === true`), controles táteis dedicados de direção multi-toque (`>= 48px`, `env(safe-area-inset-*)`: esquerda/direita, acelerador, freio/ré e freio de mão) convivem com o toque-para-dirigir automático no mapa; no desktop, atalhos opcionais de teclado (`WASD`/Setas, `Shift`, `Espaço`, `E`) são suportados sem serem obrigatórios no mobile.
- O cliente web (`apps/web`) é distribuído como **PWA instalável** (`manifest.webmanifest` + Service Worker com cache offline dos assets estáticos), mantendo a jogabilidade offline no celular.

---

## 2. Invariantes de Tempo e Simulação

### INV-SIM-01: Avanço Exclusivo via `step(dt)`
- O tempo de jogo só avança através de chamadas explícitas a `step(dt)` com `dt >= 0` (em segundos reais, limitado internamente contra saltos grandes de frame, ex: `dt` clamped).
- Velocidades suportadas: `0` (Pausado), `1` (Normal), `2` (Rápido), `5` (Muito Rápido) e `20` (Ultra Rápido).
- Quando velocidade = `0`, o relógio do jogo, o movimento do personagem, o decaimento de necessidades e ações contínuas permanecem congelados.

### INV-SIM-02: Calendário e Envelhecimento
- 1 dia de jogo (`1440` minutos de jogo) corresponde exatamente a **1 hora real (`3600` segundos)** na velocidade normal `1x` (`0.4` minutos de jogo por segundo real).
- **Aceleração no Trabalho:** enquanto o personagem está trabalhando (`activeAction.kind === 'work'`) e `speed > 0`, o tempo passa **`20x` mais rápido** (`WORK_TIME_MULTIPLIER = 20`). Se qualquer atributo (`health`, `energy` ou `hunger`) entrar em **estado crítico (`<= 25`)**, a aceleração é desativada automaticamente, retornando à velocidade normal (`1x * speed`).
- O jogador inicia cada vida como jovem adulto (18 anos, Dia 1, 08:00) e envelhece progressivamente conforme os dias passam.

---

## 3. Regras de Negócio — Personagem, Necessidades e Mundo

### INV-BIZ-01: Limites de Atributos (Clamping)
- `health` (Saúde): sempre no intervalo `[0, 100]`.
- `energy` (Energia): sempre no intervalo `[0, 100]`.
- `hunger` (Saciedade / Alimentação — 100 = satisfeito, 0 = faminto): sempre no intervalo `[0, 100]`.
- `money` (Dinheiro): número finito; não pode ficar abaixo de `0` ao realizar compras (ações pagas são bloqueadas se não houver saldo suficiente).

### INV-BIZ-02: Decaimento e Consequências das Necessidades
- Com o tempo correndo (`speed > 0`), `hunger` e `energy` decaem continuamente (e mais rápido quando o personagem está se movendo ou trabalhando).
- Se `hunger === 0` ou `energy === 0`, a `health` começa a cair continuamente até que a necessidade seja atendida.
- Se `hunger > 50` e `energy > 50` e o personagem estiver descansando, a `health` recupera lentamente.

### INV-BIZ-03: Interação com Pontos de Interesse (POIs)
- O mundo procedural gera quarteirões amplos (`24×24` tiles por chunk) com **ruas largas de 2 faixas**, **calçadas largas de 2 tiles** e **6 lotes por quarteirão** comportando múltiplas casas e estabelecimentos:
  - **Casa (`home` / `player_home`)**: **única no mundo inteiro** por vida (no chunk inicial `(0, 0)`, tiles `4..8, 4..8`). Permite descansar na cama e pegar comida na geladeira.
  - **Trabalho (`work` / `work_building`)**: **único no mundo inteiro** por vida (em **Porto Sol**, chunk `(2, 0)`, tiles `62..66, 12..15`). É um prédio comercial multi-cômodo **entrável** (`5×4`) com visualização interna, divisórias, móveis e cutaway; o jogador pode iniciar o turno tanto tocando no POI/entrada quanto entrando no escritório e tocando na escrivaninha (`desk`), ganhando `money` e consumindo `energy`/`hunger`.
  - **Mercado (`market` / `market_building`)**: prédio comercial multi-cômodo **entrável** (`4×4`) presente nas 3 cidades (*Mercado da Esquina*, *Mercado do Porto* e *Empório da Serra*) com área de loja, depósito, prateleiras e caixa registradora. O jogador pode abrir o menu de compras tanto tocando no POI/entrada quanto entrando na loja e tocando no caixa registradora (`cash_register`).
- O jogador precisa estar na porta do prédio, dentro do estabelecimento ou adjacente ao móvel para executar sua ação (ao tocar em um destino distante, o personagem caminha até lá automaticamente e interage ao chegar).

### INV-BIZ-04: Permadeath (Roguelike de Vida Real)
- Quando `health <= 0` (ou ao atingir a expectativa máxima de vida configurada para a run), o status da vida transita **irreversivelmente** para `'dead'`.
- Ao morrer:
  - A causa da morte é registrada (`'starvation'`, `'exhaustion'`, `'old_age'`, `'health_failure'`, `'npc_attack'`).
  - Um resumo imutável (`LifeSummary`) é gerado com seed, dias vividos, idade final, dinheiro acumulado, passos dados e causa da morte.
  - Nenhuma ação de movimento, trabalho ou cura altera o estado de uma vida com status `'dead'`.
  - O jogador só pode prosseguir iniciando uma **Nova Vida** (nova run com nova seed).

### INV-BIZ-05: Eventos Aleatórios Determinísticos
- Eventos aleatórios são sorteados periodicamente durante `step(dt)` quando `status === 'alive'` e `speed > 0`, usando exclusivamente o PRNG determinístico (`seed` + contador persistido `eventRollCounter`), respeitando `INV-ARCH-02`.
- Enquanto um evento aleatório estiver ativo (`activeEvent !== null`), o relógio, movimento, ações de POI e decaimento de necessidades permanecem congelados até o jogador escolher uma opção via `resolveEventChoice(choiceId)`.
- Primeiro evento implementado: **`hostile_stranger`** (Encontro Perigoso) — um NPC hostil surge adjacente ao jogador com probabilidade quase nula (`0.2%` por hora de jogo, cooldown de 12 horas) e apresenta escolhas:
  - `bribe` (Entregar dinheiro): **100% de sobrevivência garantida** (entrega até `$15`, ou todo o saldo se menor).
  - `flee` (Fugir) e `fight` (Enfrentar): podem resultar em morte imediata (`causeOfDeath: 'npc_attack'`).

### INV-BIZ-06: Edificações em Tamanho Real, Interiores Entráveis e Visibilidade (Estilo Project Zomboid)
- A **Casa do Jogador (`player_home`)** é uma edificação multi-tile caminhável (`5×5` tiles em `(4..8, 4..8)` no chunk `(0, 0)`) dividida em 4 cômodos (Quarto, Banheiro, Cozinha, Sala) com pisos específicos por cômodo (`floor_wood`, `floor_tile`, `floor_checkered`, `floor_parquet`), paredes baseadas em **arestas** (`north` / `west`), portas, janelas e 13 móveis/objetos (incluindo `bed` e `fridge` interativos e `rug` caminhável).
- **Casas Vizinhas (`neighbor_house`):** todas as 53 casas vizinhas do mundo fixo possuem interiores particionados em cômodos com portas internas alcançáveis por BFS, pisos variados e mobília completa. Uma seleção determinística de **14 casas vizinhas** distribuídas entre *Vila Aurora*, *Porto Sol* e *Serra Verde* nasce com porta externa visitável (`'door_closed'`), enquanto as demais (incluindo a casa ao lado em `10,4`) nascem com `'door_locked'` (bloqueando movimento e visão; tocar nelas leva até a porta e registra aviso de porta trancada).
- **Prédios Comerciais e Cívicos (14 edificações entráveis):** todos os 14 prédios comerciais e cívicos (`market_building` ×3, `work_building` ×1, `cafe` ×3, `clinic` ×1, `bookstore` ×1, `bakery` ×1, `civic_hall` ×2, `office_plaza` ×1, `gas_station` ×1) são 100% **entráveis** (`door_closed`) com interiores caminháveis, divisórias internas, portas internas, cutaway suave de telhado/paredes e Fog-of-War em 3 estados.
- **Pisos Internos, Cômodos e Mobília (`M3`):** o núcleo suporta **6 tipos de piso interno** (`floor_wood`, `floor_tile`, `floor_carpet`, `floor_concrete`, `floor_checkered`, `floor_parquet` — verificados por `isInteriorFloorTile`), **12 arquétipos de cômodo** (`RoomKind`: `bedroom`, `bathroom`, `kitchen`, `living_room`, `retail`, `cafe_floor`, `clinic_room`, `office`, `library`, `civic_lobby`, `hallway`, `storage`) e **25 tipos de mobília** (`FurnitureKind`), onde apenas `rug` é caminhável (`isFurnitureBlockingMovement('rug') === false`) e os outros 24 tipos bloqueiam movimentação sem obstruir portas ou rotas internas.
- Paredes (`wall`), janelas (`window`) e portas trancadas (`door_locked`) bloqueiam movimentação; portas fechadas (`door_closed`) abrem automaticamente ao serem atravessadas pelo jogador e persistem no save (`openDoors`).
- **Mecânicas de Portas, Janelas, Cortinas e Luzes (`M4`):**
  - Portas adjacentes podem ser abertas ou fechadas manualmente (`door_toggle`, `door_open` ↔ `door_closed`).
  - Portas da casa do jogador (`player_home`) podem ser trancadas e destrancadas pelo jogador (`door_lock`, persistidas em `lockedDoors`), enquanto portas trancadas de vizinhos (`neighbor_house`) permitem bater na porta (`door_knock`) com resposta determinística do residente.
  - Janelas podem ser abertas/fechadas (`openWindows`) e ter cortinas fechadas/abertas (`closedCurtains`). **Cortinas fechadas bloqueiam dinamicamente a linha de visão** em `visibility.ts` (tanto em passos ortogonais quanto diagonais).
  - Cada cômodo interno possui interruptor de luz (`litRooms`, chave `${buildingId}:${roomKind}`) persistido no save.
- O campo de visão é calculado de forma pura e determinística em `packages/core/src/vision/`:
  - **Cone direcional** (`~120°` na direção `facing` do personagem) + **aura de percepção próxima** (`1.65` tiles em 360°).
  - Paredes, portas fechadas, portas trancadas e janelas com cortinas fechadas bloqueiam linha de visão; portas abertas e janelas próximas sem cortina fechada permitem visão.
  - Tiles internos possuem 3 estados de visibilidade: `visible` (visível agora), `explored` (memória escurecida persistida no save) e `unseen` (oculto).
- Eventos aleatórios hostis de rua (`hostile_stranger`) nunca emboscam o jogador enquanto ele estiver dentro de qualquer edificação (`currentBuildingId !== null`) ou de uma ação comercial (`insidePoiId !== null`).

### INV-BIZ-07: Inventário Portátil, Catálogo Expandido, Lojas Especializadas e Contêineres
- O personagem carrega um **inventário portátil** com **dinheiro** e um catálogo de **18 itens** em 5 categorias (`food`, `drink`, `bakery`, `medical`, `book`), preservando os 5 alimentos originais (`banana`, `apple`, `cereal_bar`, `chips`, `sandwich`), limitado a `INVENTORY_MAX_ITEMS = 12` itens.
- Existem **5 lojas especializadas** (`SHOP_CATALOGS`: `market`, `cafe`, `bakery`, `clinic`, `bookstore`) acessíveis via balcão/caixa ou `buyShopItem(shopKind, itemId)` (com `buyFoodItem` mantido compatível), bloqueando compra se saldo insuficiente ou inventário cheio.
- **Contêineres vasculháveis e Porta-Malas (`M4`):** o jogador pode vasculhar deterministicamente 6+ tipos de contêineres (`fridge`, `cabinet`, `bookshelf`, `mailbox`, `trash_bin`/`dumpster`, além do `car_trunk`), com estado `searchedContainers` persistido, e guardar/retirar itens no **porta-malas do carro** (`carTrunkStock`, limite `CAR_TRUNK_MAX_ITEMS = 8`).
- O jogador pode consumir/usar/ler qualquer item do inventário a qualquer momento (exceto morto ou durante evento aleatório ativo), restaurando `hunger`, `energy` e/ou `health` conforme o item, sempre clamped em `[0, 100]`.
- `inventoryItems`, `fridgeStock`, `carTrunkStock` e `searchedContainers` são persistidos em `SavedLifeState`.

### INV-BIZ-08: NPCs Residentes, 100 Personas, Rotinas, Vida Urbana Viva e Diálogo Interativo
- O núcleo define exatamente **100 personas únicas** (`NPC_PERSONAS` em `packages/core/src/npcs/personas.ts`) distribuídas em 10 perfis de personalidade (`extrovertido`, `reservado`, `filosofo`, `estressado`, `bem_humorado`, `desconfiado`, `sonhador`, `pragmatico`, `nostalgico`, `curioso`), cada uma com nome, idade, profissão, hobby e paleta visual própria.
- Cada casa vizinha (`neighbor_house`) nos chunks próximos recebe deterministicamente um residente próprio (`homeBuildingId`, `homeDoorTile`).
- Os NPCs caminham **devagar** pela cidade (`1.05` tiles/s em 1x), executam atividades urbanas determinísticas durante o dia (`06:30`–`22:00`) — passear (`walking`/`idle`), **sentar em bancos de praça** (`sitting` com `seatFacing` no tile frontal caminhável, evitando assentos ocupados), **visitar estabelecimentos comerciais/cívicos** (`visiting_shop` no `doorTile` de lojas da cidade) e **socializar em praças/parques** (`plaza_social` em tiles `'park'` próximos a marcos como `fountain`, `gazebo`, `pond`) — e retornam para casa à noite (`at_home`).
- **Reação climática (`M5`):** durante `'rain'` (`1.25x`) ou `'storm'` (`1.45x`), NPCs ao ar livre aceleram o passo de volta para casa até `'at_home'` e voltam a sair quando o tempo seca durante o dia; NPCs em conversa (`'talking'`) nunca são interrompidos pelo clima ou pela noite.
- O jogador pode tocar em qualquer NPC visível para caminhar até ele e iniciar uma conversa (`activeDialogue`), escolhendo entre diferentes opções de resposta (`selectDialogueOption`) alimentadas por um dicionário extenso (`DIALOGUE_DICTIONARY`) personalizado pelo perfil, horário do dia e dados da persona. Enquanto conversa, o relógio e decaimento ficam pausados e o NPC permanece parado olhando para o jogador.

### INV-BIZ-09: Mapa Fixo com 3 Cidades, Ruas Sinuosas Largas e 30 Layouts de Casas
- O mundo é um **mapa fixo de `96×96` tiles** (`4×4` chunks de `24×24`) contendo **3 cidades distintas** (`FIXED_CITIES`):
  - **Vila Aurora** (Noroeste): bairro residencial arborizado com a **Casa do Jogador** e o **Mercado da Esquina**.
  - **Porto Sol** (Nordeste): centro comercial com o **Trabalho do Jogador** (`work_building`) e o **Mercado do Porto**.
  - **Serra Verde** (Sul): cidade serrana com estradas sinuosas, parque central e o **Empório da Serra**.
- As ruas possuem **4+ tiles de largura** (cabendo dois carros com folga) com **curvas sinuosas** (splines) e calçadas de 2 tiles, formando quarteirões de formatos irregulares e variados.
- O catálogo arquitetônico possui **30 layouts distintos de casa** (`HOUSE_LAYOUTS`, incluindo plantas retangulares, em L, U, T, varandas e recuos), combinados com 10 cores de fachada, 6 cores de telhado, 4 estilos de janela, 4 estilos de porta e 5 estilos de jardim (`HouseVisualStyle`).
- **Camada Determinística de Streetscape (`streetscape.ts`)**: cada chunk expõe `streetProps` (`StreetProp`), `decals` (`GroundDecal`) e `parkedVehicles` (`ParkedVehicle`) gerados deterministicamente sem `Math.random()`:
  - **Infraestrutura viária e microdetalhes**: faixas tracejadas (`dashed_centerline`), faixas de pedestres (`zebra_crosswalk`), linhas de parada (`stop_line`), meios-fios (`curb_lip`), vagas (`parking_stall`), entradas de garagem (`driveway`), caminhos de pedra/parque (`stone_path`, `park_path`, `plaza_paving`), bueiros, grelhas, rachaduras, poças, folhas caídas, tufos de grama, caixas de utilidade e detritos.
  - **Mobiliário urbano e cercas**: 12+ tipos de mobiliário urbano (incluindo pelo menos 1 `bus_stop` em cada cidade) e perímetros de lote (`wood_fence`, `iron_fence`, `brick_wall`, `hedge`) mantendo sempre a frente do lote aberta (portão caminhável).
  - **Proteção e identidade dos parques**: nenhuma edificação pode sobrepor tiles `'park'`. Os 3 parques possuem marcos próprios: *Praça Aurora* (fonte + coreto + árvores floridas), *Mirante do Porto* (fonte + calçadão + lanternas + floreiras) e *Parque da Serra* (lago + pavilhão + pinheiros + trilha).
  - **Estacionamentos, veículos estacionados e garantias de passagem**: 4 estacionamentos comerciais pavimentados e 5 tipos de `ParkedVehicle` (`sedan`, `van`, `pickup`, `taxi`, `delivery_truck`). Props sólidos (`blocksMovement: true`) e veículos estacionados bloqueiam caminhada (`WorldMap.isWalkable`), e veículos estacionados são evitados pelo `findCarPath`. Nenhum prop ou veículo bloqueia o spawn do jogador `(6, 9)`, o carro do jogador `(6, 12)`, portas de edificações (`doorTile`), POIs ou a conectividade viária entre as 3 cidades.
- **11 Arquétipos de Edificações, Identidade Arquitetônica das 3 Cidades e Sinalização (`M2`)**:
  - O mapa fixo contém todos os **11 arquétipos funcionais** (`BuildingKind`): `player_home`, `neighbor_house`, `work_building`, `market_building`, `cafe`, `clinic`, `civic_hall`, `gas_station`, `bookstore`, `bakery` e `office_plaza`, distribuídos pelas 3 cidades e pela saída rodoviária (*Posto Sol*), cada um com `cityId` e metadados de fachada/telhado (`BuildingExteriorMeta`).
  - **Zoneamento arquitetônico distinto por cidade (`CITY_ARCHITECTURAL_PALETTES`)**: casas residenciais de *Vila Aurora* (tons creme/areia/terracota), *Porto Sol* (tons costeiros/urbanos azul-cinza, ardósia e portas de vidro/duplas) e *Serra Verde* (tons sálvia/pedra/cedro, telhados musgo/cedro e chaminés) utilizam paletas próprias e distintas, preservando todos os 30 `HOUSE_LAYOUTS`.
  - **Sinalização urbana, serviços e mobilidade (`M2`/`M4`)**: placas de boas-vindas (`welcome_sign`, não bloqueantes) nas entradas das 3 cidades, placas de rua nomeadas (`street_sign`, não bloqueantes) em cruzamentos, murais comunitários interativos legíveis (`notice_board`), bancos (`bench`), máquinas de venda (`vending_machine`), caixas eletrônicos (`atm`), bebedouros (`water_fountain`, 1 por parque), bombas de combustível (`fuel_pump`) no *Posto Sol* (mantendo `(44, 17..19)` livre) e pontos de ônibus (`bus_stop`) com viagem rápida entre cidades por `$4`.
  - **Combustível do Carro (`carFuel`)**: varia em `[0, 100]` (padrão `100`), consome `0.35%` por tile dirigido, pode ser reabastecido no *Posto Sol* (`fuel_pump`) e possui galão de emergência (`car_emergency_fuel`, `$6` ou gratuito se saldo insuficiente) quando `<= 10%`, garantindo ausência de soft-lock.

### INV-BIZ-10: Spawn Seguro, Desserialização Segura e Resgate de Navegação em Tempo de Execução
- O `WorldMap` expõe verificadores e resgatadores puramente determinísticos (`isTileEscapable`, `findNearestSafeOutdoorTile`, `isSafeRoadTile` e `findNearestSafeRoadTile`):
  - **`isTileEscapable(tx, ty, unlockableDoorKeys?)`**: exige coordenadas inteiras dentro do mundo fixo (`isInsideFixedWorld`), caminháveis (`isWalkable`), com pelo menos 1 vizinho cardeal acessível via `canStepBetween` (ou aresta presente em `unlockableDoorKeys`), e alcançabilidade por BFS limitada (tiles internos devem alcançar ao menos 1 tile externo caminhável dentro de 256 nós, detectando casas trancadas/salas seladas; tiles externos devem alcançar ao menos 4 tiles caminháveis distintos dentro de 16 nós, detectando bolsões presos).
  - **Proteção para portas trancadas de casa (`M4`):** `GameEngine` passa `this.lockedDoors` (estritamente arestas de `player_home`) como `unlockableDoorKeys` em `deserialize()` e `ensureSafePlayerPosition()`. Assim, trancar a própria porta de casa nunca dispara teleporte de resgate, enquanto portas trancadas de `neighbor_house` continuam detectadas como presas/resgatáveis.
  - **`findNearestSafeOutdoorTile(tx, ty, fallback = { tx: 6, ty: 9 })`**: trata `NaN`/`Infinity`, faz clamp para `[0, WORLD_SIZE_TILES - 1]` e expande deterministicamente em anéis até raio 48 pelo primeiro tile externo escapável, com fallback para `(6, 9)`.
  - **`isSafeRoadTile(tx, ty)` / `findNearestSafeRoadTile(tx, ty, fallback = { tx: 6, ty: 12 })`**: garante que o carro sempre ocupe um tile `'road'` dentro do mundo fixo e caminhável (sem veículos estacionados nem props bloqueantes), com fallback determinístico para `(6, 12)`.
- **Garantias em `GameEngine`**:
  - O construtor valida o spawn inicial do jogador e do carro.
  - `GameEngine.deserialize()` valida sempre o carro (`isSafeRoadTile`) e o jogador (`isTileEscapable(..., lockedDoors)` a pé, ou sincronizado ao carro validado quando `inCar === true`). Saves válidos (incluindo interiores entráveis como `player_home` mesmo com porta trancada pelo jogador e prédios comerciais/cívicos ou calçadas/ruas/grama normais) nunca são movidos; saves inválidos, fora do mapa (`ty < 0` etc.) ou presos em edificações trancadas/props/móveis/carros estacionados são resgatados imediatamente com o registro `"Posição ajustada para um ponto seguro."`.
  - `setTargetTile()` e `steerTowardTile()` aplicam uma guarda de auto-resgate em tempo de execução antes do pathfinding, impedindo qualquer paralisia silenciosa de navegação.

### INV-BIZ-11: Clima Determinístico e Persistência
- O núcleo gerencia o clima de forma 100% pura e determinística em `packages/core/src/weather/weatherSystem.ts` (zero `Math.random()`/`Date.now()`), com quatro estados (`WeatherKind = 'clear' | 'overcast' | 'rain' | 'storm'`) e `WeatherState { kind, intensity, nextChangeMinute }` dirigido por `clock.elapsedMinutes` via PRNG seeded.
- Toda nova vida inicia o Dia 1 às 08:00 com tempo seco (`'clear'` ou `'overcast'`); transições climáticas ocorrem deterministicamente a cada `120–360` minutos de jogo com `intensity` sempre clamped em `[0, 1]`, e permanecem congeladas quando `speed === 0` (`INV-SIM-01`).
- O estado atual é exposto em `GameSnapshot.weather` e persistido de forma opcional em `SavedLifeState.weather` (100% retrocompatível com saves v1/v1.4 e com sanitização determinística via `sanitizeWeatherState` para entradas ausentes ou malformadas).

### INV-BIZ-12: Física Multi-DOF de Veículo, Locomoção Contínua e Desvio Local de NPCs (`M1` / `v1.6.0`)
- **Veículo Multi-DOF (`packages/core/src/physics/vehiclePhysics.ts` + `collision.ts`)**:
  - Simulação 100% pura e determinística (`INV-ARCH-01`) com integrador de sub-passos fixos (`<= 1/60s`, máximo 16 sub-passos), modelo cinemático Ackermann contínuo em 360° (`heading`, `steeringAngle`, `speed`, `lateralVelocity`, `angularVelocity`, `vx`, `vy`, `pitch`, `roll`, `brakeLightsOn`, `reverseLightsOn`, `wheelSpinPhase`, `surface`, `controlMode`).
  - Suporta aceleração, frenagem, marcha ré (`speed <= 0.15`), freio de mão com escorregamento controlado, matriz determinística de aderência 4×4 superfície (`road`/`sidewalk`/`grass`/`park`) × clima (`clear`/`overcast`/`rain`/`storm`), colisão contínua por cápsula de duplo círculo com deslizamento suave e proteção anti-travamento, além de piloto automático *pure-pursuit* sobre rotas de estrada (`findCarPath`).
  - Sem combustível (`carFuel <= 0`), o acelerador é ignorado e o carro desacelera suavemente até parar; entradas `NaN`/`Infinity` são sanitizadas.
- **Locomoção Humana Contínua (`packages/core/src/physics/locomotion.ts` + `collision.ts`)**:
  - Velocidade contínua `(vx, vy)` com inércia de aceleração/desaceleração, rotação suave em 360° com taxa limitada (`facingAngle`) e olhar independente limitado a `±65°` (`lookAngle`), estados de marcha (`idle`/`walk`/`jog`/`sprint`/`turn`/`seated`, com `sprint` bloqueado quando `energy <= 15` e multiplicador proporcional de gasto de energia), `stridePhase` contínuo e `bodyLean`.
  - Colisão circular (`R = 0.28` tiles) com deslizamento suave em cantos/paredes/props e abertura proativa de portas fechadas (`door_closed`, raio `0.45` tiles) para o jogador a pé, preservando `INV-BIZ-10`.
- **NPCs com Rotas Suavizadas e Desvio Local (`npcManager.ts`)**:
  - Todos os NPCs aplicam `smoothPath` nas rotas, possuem `LocomotionState` completo e executam desvio local determinístico (separação NPC-NPC, cedência ao jogador e evasão lateral diante da trajetória projetada de carros em movimento) resolvido via colisão circular.
- **Congelamento e Persistência**:
  - `speed === 0`, `status === 'dead'`, `activeEvent !== null` e `activeDialogue !== null` congelam toda física/velocidade (`INV-SIM-01`).
  - Campos novos de posição/orientação contínua em `SavedLifeState` (`playerX?`, `playerY?`, `playerFacingAngle?`, `carX?`, `carY?`, `carHeading?`) são opcionais com defaults determinísticos (`INV-ARCH-03`).

---

## 4. Histórico de Alterações de Invariantes

| Data | PR | Resumo |
| :--- | :--- | :--- |
| 2026-12-09 | PR 1 | Definição inicial das invariantes arquiteturais, de simulação e regras de negócio do MVP 0.1. |
| 2026-12-09 | PR 2 | Implementação do `@precious/core`: PRNG determinístico, chunks 16x16, A*, relógio (15 min/s, 12 dias/ano, idade 18-80), POIs (Casa/Trabalho/Mercado) e permadeath com testes de invariantes. |
| 2026-12-09 | PR 3 | Canvas isométrico PixiJS v8 com streaming de chunks, controles touch-first (tap, drag, pinch-zoom) e ciclo visual dia/noite. |
| 2026-12-09 | PR 4 | HUD mobile-first, autosave via `LocalStorageAdapter`, memorial de vidas encerradas e modal de permadeath (MVP 0.1 jogável). |
| 2026-12-09 | PR 6 | Transformação de `apps/web` em PWA instalável offline (`vite-plugin-pwa`, ícones, service worker, botão Instalar no HUD) e correção do output directory no `vercel.json`. |
| 2026-12-09 | PR 7 | Sistema de eventos aleatórios determinísticos (`INV-BIZ-05`) e primeiro evento letal `hostile_stranger` com NPC visível no mapa e `DeathCause: 'npc_attack'`. |
| 2026-12-10 | PR 8 | Garantia de apenas 1 Casa e 1 Trabalho em todo o mundo (`INV-BIZ-03`), redução da probabilidade do evento perigoso para `0.2%/hora` e `100%` de sobrevivência ao entregar dinheiro (`INV-BIZ-05`). |
| 2026-12-10 | PR 9 | Casa em tamanho real (`5×5`, 4 cômodos, paredes em arestas, portas, janelas, Cama e Geladeira) e motor de visibilidade estilo Project Zomboid (`INV-BIZ-06`). |
| 2026-12-10 | PR 10 | Pipeline de sprites pixel art isométrico (`spriteRegistry.ts`, 27 PNGs modulares, `docs/SPRITES.md`) com filtro `nearest-neighbor`. |
| 2026-12-10 | PR 11 | Renderização com sprites pixel art, Y-sort real, fade de telhado, cutaway de paredes frontais e fog-of-war em 3 estados dentro da casa. |
| 2026-12-10 | PR 12 | Catálogo de 3 plantas de casas vizinhas (`compact_4x4`, `rect_5x4`, `standard_5x5`), 3 paletas e portas externas trancadas (`door_locked`) no `@precious/core`. |
| 2026-12-10 | PR 13 | Renderização multi-edificação com telhados/fachadas variados (`roof_slate`, `roof_brick`), fade independente por prédio e ocultação mobile de interiores fechados. |
| 2026-12-10 | PR 14 | Upgrade visual para sprites 2× HiDPI semi-realistas (`linear`, texturas procedurais de reboco/madeira/telhas/asfalto, sombras suaves e figura humana completa em 4 direções). |
| 2026-12-10 | PR 16 | Redução da velocidade do tempo para `1 dia = 1 hora real` (`0.4 min/s`, `INV-SIM-02`) e HUD com indicadores circulares laterais exibidos apenas em atenção (`<=50%`) ou crítico (`<=25%`). |
| 2026-12-10 | PR 19 | Inventário portátil (`INV-BIZ-07`) com dinheiro e alimentos realistas (banana, maçã, barra de cereal, salgadinho, sanduíche) adquiríveis no Mercado e na Geladeira. |
| 2026-12-10 | PR 20 | Controle touch-first atualizado (`INV-ARCH-04`): segurar e arrastar movimenta o personagem por padrão (`steerTowardTile`), com botão dedicado para alternar para o Modo Navegação de Mapa. |
| 2026-12-10 | PR 21 | Adicionado Mini Mapa no HUD (`minimap` no `GameSnapshot`) exibindo o jogador, sua Casa e seu Trabalho alinhados à orientação isométrica. |
| 2026-12-10 | PR 22 | Reformulação do mapa para quarteirões maiores (`24×24`, 6 lotes por quarteirão, ruas/calçadas largas de 2 tiles) e prédios comerciais multi-tile para Trabalho e Mercado sem visualização interna (`insidePoiId`). |
| 2026-12-10 | PR 23 | 100 personas de NPC (`INV-BIZ-08`), casas próprias, rotina realista andando devagar pela cidade e dicionário extenso de conversas com múltiplas opções de resposta no `@precious/core`. |
| 2026-12-10 | PR 24 | Renderização de NPCs residentes com visuais diversos e animação de caminhada no `IsometricRenderer`, toque para conversar e modal interativo `DialogueModal` no `apps/web`. |
| 2026-12-10 | PR 26 | Mapa fixo de `96×96` com 3 cidades (Vila Aurora, Porto Sol, Serra Verde), ruas sinuosas de 4 tiles de largura, quarteirões irregulares e 30 layouts distintos de casas (`INV-BIZ-09`). |
| 2026-12-10 | PR 27 | Carro do personagem (`car` em `GameSnapshot`), direção rápida (`9.5` tiles/s), pathfinding de estrada com evasão de colisão (`findCarPath`), renderização isométrica e botão 🚗 no HUD. |
| 2026-12-10 | PR 28 | Renderização rica das 30 casas (cores de fachada/telhado, silhuetas L/U/T e 5 estilos de jardim), Mapa Completo das 3 Cidades (`WorldMapModal`) e Changelog `v1.0.0`. |
| 2026-12-10 | PR 29 | Aceleração automática de `20x` no tempo durante o trabalho (`INV-SIM-02`), retornando a `1x` quando qualquer necessidade entra em estado crítico (`<= 25%`). |
| 2026-12-10 | PR 30 | Navegação livre contínua sub-tile em 360° (`hasClearWalkableLine` + `smoothPath` no core, `worldToTileFloat` no renderer) e sinais visuais de navegação sutis (`INV-ARCH-04`). |
| 2026-12-10 | PR 31 | Reformulação do HUD para visual discreto e minimalista com menu `⚙ Configurações`, dock inferior direito enxuto e Mini Mapa compacto no canto inferior esquerdo com opção de esconder/mostrar. |
| 2026-12-10 | M1 (`v1.1.0`) | Camada determinística de streetscape (`StreetProp`, `GroundDecal`, `ParkedVehicle`), marcações viárias, mobiliário urbano, proteção e marcos dos 3 parques, estacionamentos comerciais, veículos estacionados e microdetalhes (`INV-BIZ-09`), além de correção da localização do `work_building` em `INV-BIZ-03`. |
| 2026-12-10 | M2 (`v1.2.0`) | Expansão para 11 arquétipos funcionais de edificações (`cafe`, `clinic`, `civic_hall`, `gas_station`, `bookstore`, `bakery`, `office_plaza`), identidade arquitetônica distinta por cidade (`CITY_ARCHITECTURAL_PALETTES`), metadados de exterior (`BuildingExteriorMeta`) e sinalização urbana (`welcome_sign`, `street_sign`, `notice_board`, `fuel_pump`) em `INV-BIZ-09`. |
| 2026-12-10 | M3 (`v1.3.0`) | Conversão de todos os 14 prédios comerciais/cívicos em interiores multi-cômodo entráveis, 14 casas vizinhas visitáveis distribuídas nas 3 cidades, 6 tipos de piso interno (`isInteriorFloorTile`), 12 `RoomKind`s, 25 `FurnitureKind`s (com `rug` caminhável), `furnitureRenderer.ts`, `rugLayer`, e interação dupla em Mercados e Trabalho (`INV-BIZ-03` e `INV-BIZ-06`). |
| 2026-12-10 | H1 (`v1.3.1`) | Adicionada `INV-BIZ-10` com `isTileEscapable`, `findNearestSafeOutdoorTile`, `isSafeRoadTile` e `findNearestSafeRoadTile` no `WorldMap`, validação no construtor e `GameEngine.deserialize()` e guarda de auto-resgate em `setTargetTile()`/`steerTowardTile()`. |
| 2026-12-10 | M4 (`v1.4.0`) | Interações profundas no mundo (`nearbyInteractions`, `executeWorldInteraction`): portas manuais/trancáveis em `player_home` (com salvaguarda `unlockableDoorKeys` em `INV-BIZ-10`), bater em portas vizinhas, janelas e cortinas bloqueando visão (`visibility.ts`), interruptores de luz (`litRooms`), equipamentos internos, 18 itens, 5 lojas especializadas, 6+ contêineres vasculháveis + porta-malas, serviços urbanos (`vending_machine`, `atm`, `water_fountain`, `notice_board`, `bus_stop`, `fuel_pump` + `carFuel` anti-soft-lock), `ContextActionBar` mobile-first (`>= 44px`), anel de destaque e banner de entrada de cidade. |
| 2026-12-10 | M5 (`v1.5.0`) | Iluminação dinâmica de amanhecer/entardecer/noite (`lightingLayer` aditivo com postes, janelas, luminárias internas, letreiros, faróis e sombras estáticas de edificações), clima determinístico persistido (`INV-BIZ-11`: `clear`/`overcast`/`rain`/`storm` com partículas e badge no HUD) e vida urbana viva em `INV-BIZ-08` (NPCs sentando em bancos, visitando lojas, socializando em praças e buscando abrigo na chuva/tempestade). |
| 2026-12-10 | M1 (`v1.6.0`) | Adicionada `INV-BIZ-12` com física Multi-DOF de veículo (modelo Ackermann 360°, sub-passos fixos, matriz superfície × clima, marcha ré, freio de mão/drift, colisão de duplo círculo com deslizamento e piloto automático pure-pursuit), locomoção humana contínua (`vx/vy`, `facingAngle`, `lookAngle` ±65°, marchas, `stridePhase`, `bodyLean`, colisão circular com abertura proativa de portas), `smoothPath` + desvio local determinístico para NPCs (separação, cedência e evasão de carros), APIs `setVehicleControls`/`setPlayerMoveVector`, controles táteis de direção (`DrivingControls.tsx`, `>= 48px`) e suporte opcional a teclado (`INV-ARCH-04`). |
| 2026-12-10 | M2 (`v1.7.0`) | Atlas procedural determinístico de materiais (`proceduralMaterials.ts`, zero `Math.random()`), texturas de solo em 4 variações com assamento de chão externo por chunk (`cacheAsTexture`) e descarte seguro de GPU no unload, preservação de FoW dinâmico em interiores (`INV-BIZ-06`), viewport frustum culling, zero alocações de `Set` por frame, câmera independente de FPS, fachadas arquitetônicas assadas (`stucco`/`brick`/`clapboard`/`stone`) + telhados residenciais 3D (duas águas e quatro águas por campo de distância) + coberturas comerciais com platibanda 3D, folhagem e props urbanos 2× HiDPI, sombreamento/chanfros em 20 móveis procedurais e superfícies de água animadas (`pond`, `fountain`, `puddle`) sincronizadas com pausa (`INV-SIM-01`). |
| 2026-12-10 | M3 (`v1.8.0`) | Sistema realista e determinístico de iluminação, sombras dinâmicas e atmosfera em `apps/web` (`lightingMath.ts` + `lightingSystem.ts`, zero alterações em `packages/core`, preservando `INV-ARCH-01` e `INV-ARCH-02`): gradação de cor `multiply` contínua por horário e clima com piso de legibilidade noturna/tempestade + vinheta radial sutil, 8 texturas de luz/atmosfera pré-assadas no `ProceduralMaterialAtlas` (`light_radial_soft`, `light_cone_down`, `light_headlight_beam`, `light_window_spill`, `light_wet_reflection`, `vignette_radial`, `cloud_shadow_soft`, `mist_band_soft`), pool zero-alocação de sprites aditivos (`LightSpritePool`), sombras direcionais dinâmicas de sol/lua com transição suave sem saltos (`shadowLayer`) + oclusão de contato 4-lados em edificações e oclusão parede-piso interna respeitando FoW 3-estados (`interiorAoLayer`), reflexos especulares em asfalto molhado, respingos de chuva ancorados estritamente em tiles externos a céu aberto (`outdoorTileMask`) + poças dinâmicas, sombras de nuvens e névoa de amanhecer/chuva pausadas em `speed === 0` (`INV-SIM-01`). |
| 2026-12-10 | M4 (`v1.9.0`) | Renderização articulada contínua em 360° para jogador, NPC hostil e NPCs residentes (`characterMath.ts` + `characterRenderer.ts`: membros articulados em 2 segmentos, torso sombreado com inclinação `bodyLean`, cabeça independente orientada por `lookAngle` ±65°, ordenação contínua de profundidade em 360°, postura sentada, sacolas de loja, guarda-chuvas detalhados na chuva/tempestade para jogador e NPCs externos, oclusão de contato sob os pés sem sombra dupla e cache dirty-flag por pose) e veículos 3D projetados em 360° (`vehicleMath.ts` + `vehicleRenderer.ts`: carro do jogador e 5 arquétipos estacionados com projeção isométrica isotrópica, sombreamento metálico direcional contínuo, 4 rodas visíveis com esterçamento frontal e raios giratórios, suspensão `pitch`/`roll`, vidros com reflexo de céu, faróis/freio/ré alinhados em `lightingSystem.ts`/`IsometricRenderer.ts`, vibração em marcha lenta e partículas determinísticas em pool fixo de 64 slots para escapamento/poeira/spray/drift estritamente pausadas em `speed === 0`, com zero alterações em `packages/core`, preservando `INV-ARCH-01`, `INV-ARCH-02` e `INV-SIM-01`). |
| 2026-12-10 | M5 (`v1.10.0`) | Estados persistentes de eletrodomésticos (`activeAppliances` em `GameSnapshot` e `SavedLifeState` para `tv`, `radio`, `stove`, `coffee_machine`, `lamp`, `sink`, `shower` com efeitos vivos determinísticos e brisa em cortinas de janelas abertas), faróis automáticos/manuais (`CarState.headlightsOn` + `toggleCarHeadlights()`, sempre apagados quando estacionado) e buzina (`CarState.hornTimer` + `honkCarHorn()`, onda sonora isométrica e alerta/desvio de NPCs próximos via `NpcSnapshot.alertTimer`, sem interromper diálogos), controles táteis `>= 48px` em `DrivingControls.tsx` + atalhos `L`/`H` + opções `car_headlights`/`car_horn`, semáforos determinísticos em cruzamentos (`traffic_light` não bloqueante em calçadas + `getTrafficLightPhase` com folga todo-vermelho), brilho noturno em `vending_machine`/`atm`, balanço pelo vento em árvores/cercas vivas/bandeiras, vaga-lumes/mariposas noturnos, rotinas de NPCs ponderadas por horário (`getRoutineWeights`), diálogos contextuais por clima/cidade/atividade (`DialogueContext`), postura do jogador (`PlayerState.posture`: `standing`/`seated`/`lying`) e micro-feedback diegético flutuante (`worldFeedbackEvents`, pool zero-alocação), tudo 100% determinístico, retrocompatível (`INV-ARCH-03`) e congelado em `speed === 0` (`INV-SIM-01`). |
| 2026-12-10 | M6 (`v2.0.0`) | Blindagem adversarial Tier 5 em `@precious/core` (`setTargetTile`/`steerTowardTile` com guarda `Number.isFinite` e limite de 256 passos no ray-march; sanitização de `NaN`/`Infinity` em `createClock`, `advanceClock`, `GameEngine.deserialize()` e `setSpeed()`; zeragem de velocidades do carro em `checkRandomEvents()` e do jogador em `startNpcDialogue()`; `maxSubstep: isEvadingCar ? 0.05 : 0.125` em `stepStationaryNpc()`; `exitCar()` com guarda de `activeDialogue`, 8 offsets e verificação `isTileEscapable`; liberação segura de ponteiros táteis em `DrivingControls.tsx` em `outOfFuel`/`blur`) + polimento visual de realismo 2.0 (eliminação de juntas de grade em grama/asfalto com manchas orgânicas por chunk, FoW interno legível sem paredes pretas + cutaway limpo, correção de `moveTo()` antes de `arc()` em PixiJS v8, telhados de 4 águas verdadeiros + telhas/sombras em duas águas, Golden Hour cinematográfico + chuva 2 camadas + brilho molhado diurno, iluminação noturna mais quente, sombras de contato em veículos/mobília e limpeza do HUD mobile sem duplicação/clipping), preservando `INV-ARCH-01`..`INV-BIZ-12`. |
| 2026-12-10 | PR 44 (`v2.0.1`) | Modo Dev no menu `⚙ Configurações` (`devAddMoney` e `devSetNeed` em `GameEngine` com validação finita, clamping `[0, 100]` em `INV-BIZ-01` e respeito a permadeath `INV-BIZ-04`). |
| 2026-12-10 | PR 45 (`v2.0.2`) | Expansão das velocidades de tempo suportadas em `INV-SIM-01` (`GAME_SPEEDS`: `0`, `1`, `2`, `5`, `20`) com controle responsivo no HUD mobile e desktop. |
| 2026-12-10 | PR 46 (`v2.0.3`) | Transição determinística de tempo ao dormir (`bed`/`home`) ou trabalhar (`work`) via `GameEngine.fastForwardActiveAction()` e `ActivityTransitionOverlay`, avançando até a conclusão ou interrupção (estado crítico `<= 25%`, evento ou morte). |
