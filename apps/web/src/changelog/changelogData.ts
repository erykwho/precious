export interface ChangelogEntry {
  version: string;
  date: string;
  title: string;
  highlights: ReadonlyArray<string>;
}

export const APP_VERSION = '3.26.0';

export const CHANGELOG_ENTRIES: ReadonlyArray<ChangelogEntry> = [
  {
    version: '3.26.0',
    date: '24/12/2026',
    title: 'Fechamento da Época 9 e Modularização Estrutural do Motor de Simulação',
    highlights: [
      'Registro oficial da Época 9 no QUALITY_LOG.md: evolução consolidada das dimensões com aprovação EPOCH_9_PASS (média 7,81/10,0), detalhamento dos PRs #107 a #115, ganhos sem perda visual em draw calls e shaders, e ressalvas honestas para a Época 10.',
      'Decomposição pura do motor engine.ts (7.009 para 2.684 linhas, redução de 61,7%): estado compartilhado e helpers extraídos para engineState.ts, inicialização e persistência em engineDeserializer.ts e despacho de interações em interactionDispatcher.ts.',
      'Separação de domínios sem alteração de comportamento: economia, contratos e marcos movidos para economyAndProgression.ts; inventário, lojas e combate para inventoryAndCombat.ts; física e ciclo veicular expandidos em vehicleSimulation.ts; e comandos de QA em devTools.ts.',
      'Compatibilidade total preservada: zero dependências de navegador no núcleo, determinismo mantido, SAVE_SCHEMA_VERSION = 1 inalterado, grafo de módulos sem ciclos e API pública de @precious/core intacta.',
    ],
  },
  {
    version: '3.25.0',
    date: '24/12/2026',
    title: 'Vidros LOD1 Nítidos, Pré-Aquecimento Exato, Meios-Fios Limpos e Redução de Chamadas',
    highlights: [
      'Veículos LOD1 com cabine e vidros nítidos: a pilha de cabine em 3 fatias expõe para-brisa, vigia traseiro e janelas laterais com material opaco acetinado nos 10 modelos (sem blocos fechados em sedãs escuros ou vans); o caminhão de entrega teve a cabine encerrada em x = 1,12 m, chassi escuro e baú branco alinhados ao LOD0.',
      'Pré-aquecimento exato sem saltos de shader: a luz pontual interna do cockpit foi substituída por preenchimento emissivo suave no painel, garantindo compilação real nos regimes 0/0 (dia) e 5/2 (noite e tempestade; 3/2 no mobile) tanto no EffectComposer quanto no retrovisor, com cobertura completa de materiais de veículos, personagens, prédios e sobreposições de chuva e trinca.',
      'Meios-fios chanfrados sem pontas e fumaça do capô calibrada: os 4 ramos de esquina chanfrada agora respeitam meios-fios côncavos adjacentes (eliminando as 183 sobreposições pelo mapa); a fumaça do motor ganhou desvanecimento próximo à câmera e atenuação em 1ª pessoa no cockpit; e o braço direito no modo retrato foi recolhido abaixo do aro do volante, livre do rádio, dos ícones laterais e dos pedais.',
      'Menos draw calls, retrovisor leve e telemetria clara: pool global de vidros de janela entre chunks, faixas brancas unificadas por setor viário, par de olhos mesclado no LOD1, transição NPC LOD1/LOD2 em 10 m / 14 m, árvores distantes do horizonte ocultadas apenas no retrovisor, categorias semânticas em breakdown (fim do balde opaco world_other) e diagnóstico shadowDiag em window.__preciousPerfDebug().',
    ],
  },
  {
    version: '3.24.0',
    date: '24/12/2026',
    title: 'Loteamento por Cor de Vértice, Dois Regimes de Luz, Proxies LOD Leves e Acabamento de Cenas',
    highlights: [
      'Menos draw calls e triângulos sem perda visual: mobiliário urbano rígido e portas trancadas de vizinhos foram agrupados por chunk, acabamentos foscos usam cor de vértice compartilhada, tetos internos ficam ocultos fora da visão interna em 1ª/3ª pessoa, flores de janela, sebes e copas receberam geometria enxuta, NPCs distantes e do retrovisor usam proxy LOD2 leve (3 chamadas) e veículos estacionados/distantes usam proxy LOD1 esculpido de baixo polígono.',
      'Fim da lentidão diurna e dos travamentos de shader: dois regimes pré-compilados desligam completamente luzes dinâmicas durante o dia limpo (0/0) e limitam o conjunto noturno/chuva a 4+1 (2+1 no mobile) com 2 faróis; shaders de terreno e vento usam uniforms unificados e o pré-aquecimento agora compila nos alvos reais do EffectComposer (dia e noite) e do retrovisor.',
      'Telemetria exata por passe: shadowMap.render mede shadowCalls e shadowTris diretamente sem mascaramento, e window.__preciousPerfDebug({ breakdown: true }) detalha as 15 maiores categorias de draw calls e programCount sob demanda.',
      'Acabamento visual final: o santantônio da Picape Utilitária e os vidros foram suavizados para metal acetinado (sem estouro de bloom ao sol), a manga direita do cockpit retrato contorna para longe dos pedais mobile, veículos estacionados exigem meio-fio reto contínuo (sem encostar em esquinas chanfradas), meios-fios côncavos/convexos formam encaixes chanfrados limpos de 1,0 m sem bolsões triangulares, e o Menu Principal ajusta o enquadramento mobile e a margem inferior desktop.',
    ],
  },
  {
    version: '3.23.0',
    date: '24/12/2026',
    title: 'Loteamento por Chunk, Sombras Calibradas, Zero Travamentos de Shader e Acabamento Visual',
    highlights: [
      'Menos draw calls e sombras muito mais leves sem perda visual: paredes, rodapés, molduras e janelas não-cutaway de prédios entráveis agora são mesclados em lote único por chunk (portas internas ficam ocultas em casas fechadas), postes/hidrantes/lixeiras/caixas de correio/placas/pontos de ônibus/caixas eletrônicos/máquinas/bombas e estrutura de semáforos usam instancing na GPU (preservando quebra e gêiser de hidrantes), coretos/fontes/lagos são mesclados por material e sombras de NPCs/veículos passam a focar apenas na silhueta principal (alcance 32 m).',
      'Fim dos travamentos de shader e da tela borrada pós-colisão: luzes de rua, interiores e faróis mantêm contagem constante com intensidade zero quando desligadas (sem recompilação de shader ao anoitecer ou chover), efeitos ocultos são pré-compilados na abertura, o filtro blur CSS foi removido do canvas (preservando a vinheta de impacto nítida) e a telemetria separa chamadas e triângulos por passe (main/shadow/mirror) além de registrar maxFrameInfo do pior quadro.',
      'Menu Principal, céu e cromo calibrados: enquadramento desktop e mobile mantém postes e telhados vizinhos fora da frente da câmera; o céu do pôr do sol ganhou banda Rayleigh de 3 paradas (azul vivo para dourado quente sem faixa acinzentada); e o cromado dos veículos foi ajustado para metálico acetinado abaixo do limiar de bloom.',
      'Trânsito, meios-fios côncavos, cockpit mobile, cabelo e NPCs: curvas e spawn de tráfego validam os 4 cantos OBB do veículo; esquinas côncavas entre duas calçadas receberam chanfro de granito; o braço direito do cockpit retraiu atrás da coluna longe dos pedais mobile com leve otimização dos chanfros das mãos; o cabelo cacheado ganhou volume escultural contínuo; e NPCs passam a contornar portas de carros estacionados.',
    ],
  },
  {
    version: '3.22.0',
    date: '24/12/2026',
    title: 'Arcos de Curva no Tráfego, Acabamento Visual, Cockpit Esculpido, Meio-Fio Chanfrado e Menu Principal',
    highlights: [
      'Vidros automotivos e bloom calibrados: o material dos vidros de veículos foi suavizado (menos reflexo especular diurno) e o limiar seletivo de bloom subiu para 1,65, eliminando estouros brancos ao sol enquanto faróis, lanternas de freio e setas continuam brilhando com nitidez.',
      'Fachadas, calçadas diagonais e píer noturno: o revestimento de tábuas ganhou chanfro suave de 6 px com menor força normal e filtragem anisotrópica/mipmaps reforçados (fim do moiré no Centro Cívico); cantos convexos de calçada adjacentes a duas ruas ortogonais receberam chanfro de 45 graus com meio-fio de granito; e o letreiro do Píer de Porto Sol ganhou iluminação emissiva quente controlada com refletores sob a viga.',
      'Tráfego sem corte de esquina: transições em cruzamentos deixaram de encurtar caminho em linha reta e agora seguem arcos quadráticos de Bézier validados sobre o asfalto com recuo lateral suave (±0,72 tile) em curvas urbanas acentuadas.',
      'Cockpit e Menu Principal polidos: a tela de multimídia subiu acima da barra compacta de telemetria no desktop, as mãos no volante foram esculpidas em palma chanfrada com quatro dedos articulados e polegar contínuo (sem juntas esféricas), os braços ganharam dobra anatômica em dois segmentos fora dos pedais mobile com câmera retrato recuada mantendo a mão esquerda visível, e o Menu Principal recebeu enquadramento livre de postes, céu dourado mais limpo, gradiente reduzido e NPCs ocultos na faixa do título.',
    ],
  },
  {
    version: '3.21.0',
    date: '24/12/2026',
    title: 'Otimização do Cockpit, Retrovisor, Proxy LOD1 de Veículos e Fim dos Travamentos de Streaming',
    highlights: [
      'Cockpit e retrovisor muito mais leves sem perda visual: o acabamento interno estático da cabine foi mesclado por material (maçanetas passam a usar alumínio escovado acetinado) e o retrovisor ao vivo ganhou alcance calibrado (70 m), frustum traseiro próprio, camada 0 exclusiva (sem re-renderizar chuva, partículas, poças ou mobília interna), troca temporária para veículos LOD1 e cadência de 4 quadros (Alta) / 6 quadros (Média).',
      'Proxy LOD1 compartilhado e streaming suave: todos os modelos de veículos passam a contar com versão mesclada LOD1 (5 a 6 chamadas de desenho com silhueta, cores, rodas e faróis preservados), carros estacionados intactos usam LOD1 com culling por distância (85 m) e frustum, placas dinâmicas ficam limitadas a 24 e a criação de carros estacionados fora do bloco imediato é distribuída em até 2 por quadro.',
      'Menos geometria duplicada em prédios e ruas: janelas, cortinas, arandelas, travas, tetos, luminárias e letreiros compartilham geometrias unitárias, edificações trancadas são agrupadas em lote único por chunk, cercas de madeira usam instancing (mantendo intacta a quebra em colisões) e poças só são sincronizadas quando um chunk é realmente criado ou removido.',
      'Agendamento térmico, pausa limpa e telemetria honesta: quadros pausados sem alterações pulam o pós-processamento (0 draw calls), apenas gestos reais acordam o modo 15 FPS (camera change exige variação acima do limiar), sombras do Menu Principal respeitam intervalo mínimo de 1 s e 8 quadros, o cache de chunks visíveis usa coordenadas de bloco, o autosave periódico aguarda o carro desacelerar e window.__preciousPerfDebug() passa a detalhar chamadas, travamentos reais (> 5 s incluídos) e tempo por fase.',
    ],
  },
  {
    version: '3.20.0',
    date: '24/12/2026',
    title: 'Câmera 3P Segura, Portas Internas Alinhadas, Rodovia Oeste Livre, Junção Limpa e Modularização',
    highlights: [
      'Câmera de perseguição em 3ª pessoa e vans corrigidas: em colisões próximas a paredes ou veículos altos, a câmera agora mantém folga mínima fora da cabine do jogador e se eleva suavemente sobre o teto em vez de atravessar o motorista; furgões receberam divisória interna opaca atrás dos bancos dianteiros e material DoubleSide interno.',
      'Correção global das portas internas em todas as 124 edificações: o pivô das portas orientadas a oeste foi realinhado ao batente correto, eliminando folhas e maçanetas atravessando paredes externas e janelas adjacentes (como nas casas vizinhas de Vila Aurora).',
      'Cenário urbano e rodoviário limpo: filtro de corredor da rodovia oeste remove pinheiros da pista e do acostamento; a ilha estreita de calçada presa no entroncamento de Vila Aurora (47..54, 28..29) virou asfalto contínuo, junções cercadas de asfalto não exibem mais cunha verde, faixas de pedestres sobrepostas em cruzamentos agudos foram deduplicadas e linhas de parada ficam recuadas atrás das zebras.',
      'Higiene editorial, persistência e arquitetura modular: removido o emoji bruto dos registros de Marco de vida, desserialização agora redefine postura driving residual para standing fora do carro, e grandes módulos (ThreeWorldRenderer, buildingBuilder e App) foram divididos em arquivos coesos com nova suíte de testes unitários de utilitários do núcleo.',
    ],
  },
  {
    version: '3.19.0',
    date: '24/12/2026',
    title: 'Fim dos Travamentos em Nova Vida e Troca de Quarteirão, Streaming LRU, Cache PMREM e Culling Regional',
    highlights: [
      'Inicialização e Nova Vida sem congelamento: guarda de geração impede que a hidratação assíncrona de saves antigos sobrescreva uma Nova Vida recém-criada; Nova Vida aguarda o término da montagem do renderizador antes de fechar o menu, força velocidade inicial >= 1 e acorda o loop imediatamente.',
      'Streaming incremental de chunks com cache LRU: ao cruzar fronteiras de quarteirão o motor constrói no máximo 1 chunk novo por quadro (priorizando o chunk imediato do jogador) e mantém até 40 chunks em cache LRU ocultando os distantes sem destruir e recriar malhas ao ir e voltar.',
      'Culling regional e eliminação de travadas por LOD/PMREM: NPCs e carros de tráfego além de 85 m ou fora da câmera deixam de atualizar rig/CPU, o LOD dos personagens alterna sub-malhas in-place com histerese ampla (18/28 m), as estradas foram divididas em 4x4 setores com frustum culling, sombras de carros estacionados acima de 48 m são desativadas e o ambiente PMREM reutiliza até 18 slots (fase do céu x clima) sem rebakes a cada 20 minutos.',
      'Menos CPU no núcleo, autosave fora do frame crítico e recuperação WebGL: relações, marcos e interações próximas usam cache imutável com revisão/chave no snapshot, a separação entre NPCs usa hash espacial determinístico O(N), o autosave periódico passou para 10 s via requestIdleCallback (mantendo save imediato em pause/hide/beforeunload/pagehide) e eventos webglcontextlost/webglcontextrestored recuperam o GPU automaticamente; window.__preciousPerfDebug() agora também expõe pmremBakes, cachedChunks e culledRigs.',
    ],
  },
  {
    version: '3.18.0',
    date: '24/12/2026',
    title: 'Controle Térmico de Quadros, Fim dos Desfoques Empilhados no Mobile, Cache de Snapshot e Áudio Eficiente',
    highlights: [
      'Agendamento térmico de quadros sem perda visual: em telas de 90/120 Hz no celular ou 144/240 Hz no desktop o jogo é limitado suavemente a 60 FPS durante a partida, o Menu Principal gira em 30 FPS no mobile (45 FPS no desktop), pausa ou modais ociosos (> 250 ms sem toque/tecla) caem para 15 FPS com despertar instantâneo ao interagir, e abas em segundo plano param completamente o loop (0 FPS) e suspendem o áudio.',
      'Fim do peso de backdrop-filter no compositor: 31 desfoques em tempo real sobre o canvas WebGL2 foram substituídos por gradientes escuros editoriais com friso sutil em chips, bússola, minimapa, controles, toasts e botões do menu; no mobile/toque (max-width: 768px ou pointer: coarse) todos os desfoques restantes em modais e folhas também são desativados preservando a identidade visual.',
      'Menos trabalho de CPU e coleta de lixo por quadro: snapshot da simulação e lista de chunks visíveis agora são reaproveitados quando o jogo está pausado ou no menu sem mudanças, MiniMap usa React.memo com comparação quantizada, a aparência derivada dos NPCs e motoristas fica em cache limitado por persona e vetores/conjuntos temporários do renderizador 3D e do cockpit foram reutilizados.',
      'Otimização térmica do áudio Web Audio: AudioContext é suspenso automaticamente no Menu Principal e em segundo plano (retomando ao iniciar/continuar), o cálculo de superfície acústica é pulado durante pausas e atualizações contínuas de ambiente/motor passam para 25 Hz sem atrasar transições de pausa nem efeitos pontuais; window.__preciousPerfDebug() agora também expõe targetFps.',
    ],
  },
  {
    version: '3.17.0',
    date: '24/12/2026',
    title: 'Otimização Térmica e de GPU sem Perda Visual: Draw Calls, Sombras Sob Demanda, Instancing e Telemetria',
    highlights: [
      'Redução drástica de draw calls nas edificações e ruas: paredes, rodapés, molduras, beirais, telhados, toldos e portas deixam de usar múltiplos sub-grupos por parede e passam a ser agrupados por material preservando exatamente UVs, normais e cutaway isométrico; postes, lanternas, bancos, postes de energia, bicicletários, lixeiras fixas, floreiras e bebedouros agora usam instancing na GPU (mantendo intacta a quebra de hidrantes, cercas e placas).',
      'Interiores e iluminação mais leves sem mudar o visual: mobília dentro de casas fechadas só é renderizada quando o jogador entra ou ativa o cutaway, luzes internas usam um pool fixo de 3 PointLights (sem recompilações de shader ao trocar de quarteirão), vidros de janela e materiais de móveis são compartilhados e sombras desnecessárias em detalhes sub-pixel foram desligadas.',
      'Sombras sob demanda e culling inteligente: o shadow map deixa de redesenhar em todo quadro e atualiza apenas sob movimento (30 Hz desktop / 20 Hz mobile), a 5 Hz na câmera lenta do Menu Principal e 0 Hz na pausa ou parado; chunks fora da câmera, o oceano de Porto Sol quando visto do interior, a atualização do cockpit fora de 1ª pessoa e o retrovisor com o carro parado são ignorados com segurança.',
      'Menor largura de banda e telemetria ao vivo: backbuffer sem MSAA redundante quando o EffectComposer está ativo, bypass direto do FBO HalfFloat quando o bloom está desativado, deduplicação de textura PBR na inicialização, correção de double-dispose em carros estacionados e novo diagnóstico de leitura window.__preciousPerfDebug().',
    ],
  },
  {
    version: '3.16.0',
    date: '24/12/2026',
    title: 'Trânsito sem Sobreposição, Câmera 3P Segura, Placas Únicas, Hidrante Orgânico e Polimento de Cockpit e UI',
    highlights: [
      'Tráfego e câmera 3ª pessoa: caminhões e carros NPC agora respeitam veículos estacionados com folga real por largura/comprimento (desviando ou freando sem atravessar para-choques), e a câmera de perseguição em 3ª pessoa utiliza sondagem ampliada de paredes e veículos para nunca cortar fachadas nem furgões.',
      'Placas Mercosul únicas e cenário costeiro: cada veículo estacionado ou em movimento recebe placa determinística própria (AUR/PSL/SVR), preservando a placa icônica AUR-1042 exclusivamente no carro do jogador; o hidrante quebrado ganhou jatos arqueados de espuma, gotículas parabólicas e ondas concêntricas (congelados na pausa), e os tufos de duna da praia viraram moitas orgânicas de folhas.',
      'Cockpit 3D e desempenho: capuz do painel esculpido com bordas arredondadas e friso grafite, fim do estouro branco nas mãos/polegares (luz de teto suave e pele fosca), mangas reposicionadas fora da área dos pedais no mobile, notificações sem cortes no celular nem encostando no volante no desktop e retrovisor ao vivo ajustado para atualizar a cada 3 quadros (Alta) ou 5 (Média).',
      'Textos, Carreira e Menu Principal: zonas de colisão traduzidas para português (frente, traseira, lateral esquerda/direita, motor e para-brisa), contratos de entrega com cargas, destinos e valores distintos exibindo origem e cidade de destino, grade equilibrada de 3 colunas nas trilhas de carreira no desktop e rodapé do Menu Principal alinhado sem quebras estranhas no mobile.',
    ],
  },
  {
    version: '3.15.0',
    date: '24/12/2026',
    title: 'Oceano de Porto Sol Aberto, Foz Suave, Árvores Aterradas, Golden Hour Limpo e Correções de Costura Urbana',
    highlights: [
      'Correção crítica da orla de Porto Sol: chunks fora do mapa não geram mais grama sólida sobre o mar nem sobre a extensão oeste da rodovia, revelando completamente a praia de areia seca e molhada, o oceano turquesa-safira animado, os barcos atracados, os pilares do píer e a foz ampliada do Rio da Serra fluindo direto para a baía (além de pedras costeiras e costão do farol 100% fechados sem rachaduras e shader oceânico mais leve).',
      'Árvores das encostas agora calculam a altura exata por interpolação baricêntrica no triângulo final da colina (zero pinheiros ou copas flutuando no ar), e a câmera e atmosfera do Menu Principal enquadram o céu de golden hour quente e azulado sem neblina oliva.',
      'Acabamento urbano e viário: rodovia oeste elevada sobre acostamento e gramado com fim do z-fighting e das linhas brancas ofuscantes à noite, limpeza de ilhas isoladas de calçada em cruzamentos e dentes-de-serra diagonais, faixas amarelas interrompidas sobre zebras e marcações viárias iluminadas naturalmente.',
      'Edificações e atmosfera: fim das hastes diagonais pretas sob toldos comerciais (substituídas por abas triangulares sólidas e suportes rentes à fachada), teto interno branco-quente sem tom verde-oliva, luz da sala bem mais visível mesmo ao meio-dia com rebote quente no piso e asfalto molhado noturno com relevo ardósia legível no lado sombreado.',
    ],
  },
  {
    version: '3.14.0',
    date: '24/12/2026',
    title: 'Retrovisor ao Vivo, Limpadores com Gotas de Chuva, Cockpit Iluminado, Motorista Visível em 3P e Micro-Polimento de UI',
    highlights: [
      'Retrovisor interno híbrido ao vivo: em qualidade Média e Alta usa câmera traseira real em baixa resolução (256x64) espelhada e limitada a cada poucos quadros sem passes extras de sombra (congelada na pausa); em qualidade Baixa usa reflexo dinâmico de céu, horizonte, postes e chuva sem nunca ficar preto.',
      'Limpadores de para-brisa ancorados no painel externo com base de pivô, braços articulados e palheta de borracha, acompanhados de shader de gotas e filetes de chuva que limpam o arco varrido e voltam a crescer conforme a intensidade (congelado na pausa).',
      'Acabamento interno e enquadramento mobile: plásticos grafite elevados com costura no painel, anéis cromados nas saídas de ar, aro acetinado no volante, frisos internos nas colunas A, luz de rebote interna suave sincronizada ao clima/noite, punhos orgânicos com punho de manga e relógio no pulso esquerdo, além do enquadramento de retrato no mobile exibindo relógio do multimídia, painel, retrovisor e mãos sem cortes.',
      'Motorista visível na câmera de perseguição em 3ª pessoa (encostos de cabeça ajustados e vidros levemente mais translúcidos) e ajustes de interface: joystick mobile acima da barra contextual, espaçamento limpo entre notificações e telemetria ao dirigir, cabeçalho organizado em Novidades, destaque escuro de alto contraste nos botões contextuais principais e rodapé v3.14.0 mais legível no Menu Principal.',
    ],
  },
  {
    version: '3.13.0',
    date: '24/12/2026',
    title: 'Acabamento Urbano, Gêiser de Hidrante, Asfalto Noturno, Golden Hour e Anatomia Humana',
    highlights: [
      'Malha viária e calçadas refinadas: fim das faixas brancas em zigue-zague junto aos meios-fios urbanos, mitragem simétrica nos cantos, retorno arredondado (cul-de-sac) no lugar das barras brancas retas e extensão visual oeste da rodovia norte até o horizonte.',
      'Correções de posicionamento e spawn: caminhões de entrega afastados das paredes dos mercados, zero veículos estacionados sobre gramados residenciais, abrigo de ônibus recuado da guia e jogador iniciando na porta de casa virado para o sul (rua e jardim).',
      'Edificações, iluminação e efeitos: calhas presas à fachada com abraçadeiras e joelhos, toldos comerciais sem hastes atravessando a lona, porta principal da casa abrindo para o lado oposto à estante, fim da penetração da varanda e frestas brancas nas portas, UVs contínuos sem emendas, floreiras naturais, contraste real ao acender a luz da sala, guarda-chuva recolhido sob coberturas, muros de tijolo com pilares finais, jorro de água animado em hidrantes quebrados (congelado na pausa) e marcas de pneu durando 90 segundos.',
      'Atmosfera, relevo e personagens: asfalto molhado noturno com relevo azul-ardósia visível (sem manchas pretas), iluminação de postes suavizada, câmera do menu principal enquadrando o céu de golden hour sem neblina oliva, colinas estratificadas com rochas e árvores nas encostas, ombros mais naturais, íris e sombra de pálpebra refinadas, orelhas e óculos ajustados e pose natural ao segurar o guarda-chuva.',
    ],
  },
  {
    version: '3.12.0',
    date: '24/12/2026',
    title: 'Orla Costeira de Porto Sol, Oceano Animado, Píer de Madeira, Barcos e Farol',
    highlights: [
      'Identidade costeira completa a leste de Porto Sol: praia curva de areia seca e molhada, pedras nos costões norte e sul, troncos de madeira, capim de dunas, quatro guarda-sóis listrados com espreguiçadeiras e abertura natural da foz do Rio da Serra diretamente para o mar.',
      'Oceano animado em shader customizado com ondas multi-oitava, gradiente Beer-Lambert (turquesa raso até azul-safira), brilho solar e lunar sincronizado ao céu, espuma branca quebrando na areia, neblina integrada ao horizonte e agitação maior em chuva e tempestade (congelado corretamente na pausa).',
      'Píer de Porto Sol conectado à extremidade leste da rodovia norte, com rampa de madeira, estacas e vigas, cordas náuticas, placa de entrada, lanternas âmbar noturnas, bancos, boias salva-vidas, caixotes e dois barcos atracados (pesqueiro e veleiro) balançando nas ondas.',
      'Farol vermelho e branco no costão norte com feixe âmbar giratório sutil ao anoitecer e em tempestades, além de recorte da planície e abertura dos três anéis de montanhas e árvores distantes sobre a baía leste.',
    ],
  },
  {
    version: '3.11.0',
    date: '24/12/2026',
    title: 'Entregas com Coleta e Prazo, Trilhas de Carreira, Multas Ativas, Livros Reutilizáveis e Correções de Tráfego/Áudio',
    highlights: [
      'Contratos de entrega reformulados: agora é obrigatório retirar a carga na origem antes da entrega no destino, contratos concluídos não reaparecem nem mesmo ao recarregar, a integridade da carga reage às colisões com bônus progressivo e há penalidade de atraso (70%) e bônus de chuva/tempestade (+$12).',
      'Economia e carreira aprofundadas: 3 trilhas selecionáveis (Escritório, Logística e Hospitalidade), livros reutilizáveis com leitura diária (Guia da Cidade revela marcos no mapa e Romance de Bolso reduz o estresse de resfriado) e consequências reais para multas em atraso (juros semanais, blitz na estrada, bloqueio de crédito e retenção de 20% do turno).',
      'Mundo e rotina mais vivos: NPCs com locais de trabalho determinísticos, eventos aleatórios específicos ao dirigir, cura completa de resfriado no resgate hospitalar, abrigo contra chuva sob varandas/toldos, remoção de muros soltos de 1 tile e desvio inteligente de tráfego contra veículos parados ou acidentados.',
      'Persistência e sincronização aprimoradas: fila serializada de salvamento evitando sobrescritas antigas, limpeza correta de modais e estado hospitalar no save/permadeath, pausa visual completa durante eventos e diálogos, fim do chiado de pneu parado em P, contadores de áudio de interface e seletor de veículos no Modo Dev.',
    ],
  },
  {
    version: '3.10.0',
    date: '24/12/2026',
    title: 'Foley Completo na Interface e no Mundo, Virar de Páginas, Marcas de Pneu Visíveis e Correção de Save Fantasma',
    highlights: [
      'Sons táteis em todas as ações antes silenciosas: entrar/sair do carro, cinto de segurança, faróis, trancas/batidas em portas, interruptores, reabastecer/consertar, porta-malas, geladeira, bebedouro, qualidade gráfica, câmera, cancelamento de entregas e fechamento de modais (inclusive via tecla Esc).',
      'Foley editorial e financeiro refinado: som suave de virar páginas em livros, mapa completo, relações, marcos, memorial, murais e changelog, hover discreto apenas no mouse (-30 dB) e caixa registradora disparada apenas em gastos reais (lojas, veículos, casa, multas, ônibus e posto).',
      'Marcas contínuas de pneu corrigidas e bem visíveis no asfalto seco/molhado, pontes, calçadas e grama — inclusive em frenagens bruscas com freio de mão e sob baixas taxas de quadros.',
      'Correção do save fantasma no Menu Principal: nenhum save é gravado antes de iniciar "Nova Vida" (incluindo recargas de ciclo/desmontagem), vidas encerradas limpam corretamente o save atual e os últimos emojis legados do histórico foram removidos.',
    ],
  },
  {
    version: '3.9.0',
    date: '24/12/2026',
    title: 'Motor de Áudio Procedural em Camadas, Oclusão Acústica, Doppler e Trovões Sincronizados',
    highlights: [
      'Motores e veículos realistas: sintetizador multi-harmônico (4 osciladores com saturação suave) calibrado por classe de veículo, troca de marchas com corte de aceleração, partida/engasgo/batida de pino abaixo de 40% de saúde, 3 loops contínuos de derrapagem (asfalto seco, molhado e cascalho), buzina dupla e relé de seta/pisca-alerta.',
      'Três bandas de ruído procedural (branco, rosa e marrom) restaurando agudos nítidos em estilhaços de vidro, derrapagem, respingos de chuva, passos em piso cerâmico e acostamentos de cascalho.',
      'Oclusão acústica suave e reverb procedural entre ar livre, câmera em 3ª pessoa, interiores (reagindo a janelas abertas e cortinas) e cabine 1ª pessoa, com limpadores sincronizados ao para-brisa e trovões em 3 estágios sincronizados aos relâmpagos reais.',
      'Ambiência espacial por bioma e horário (Vila Aurora, Porto Sol com ondas/gaivotas, Serra Verde com vento de pinheiros/coruja e rodovias), rios/fontes, hidrantes rompidos, tráfego passando com efeito Doppler estéreo, colisões em 7 camadas, batimento cardíaco dinâmico, limitador mestre contra distorção e silenciamento imediato na pausa, menu principal, diálogos e eventos.',
    ],
  },
  {
    version: '3.8.0',
    date: '24/12/2026',
    title: 'Dano Visual 3D, Marcas Contínuas de Pneu, Estilhaços, Câmera de Impacto e Cockpit Vivo',
    highlights: [
      'Dano externo real em 3D: amassados procedurais por zona (dianteira, traseira, laterais, capô e porta-malas/caçamba), riscos com metal exposto, porta-malas e capô entreabertos, para-choques caídos ou arrancados abaixo de 12%, placas tortas, faróis/lanternas estilhaçados visíveis de dia e inclinação correta da carroceria/pneus furados.',
      'Tráfego reativo e marcas contínuas no asfalto: carros NPC exibem danos, pisca-alerta, setas e fumaça de motor, enquanto pneus derrapando desenham trilhas contínuas diferenciadas por superfície (asfalto seco, molhado ou grama/terra) acompanhadas de fumaça ou spray.',
      'Impactos mais viscerais: novo pool 3D de estilhaços de vidro e fragmentos de pintura/metal/madeira com quique no chão, faíscas refletidas pela normal sem borrar o para-brisa, sacudida direcional de câmera com roll lateral, tranco amortecido pelo cinto e fim do disparo duplo de colisão.',
      'Cockpit 3D atualizado com telemetria real (RPM, marchas D1–D5/R/N/P, temperatura do motor e alerta de pneu), braços/mangas contínuos conectados ao volante sem pulsos soltos, trincas foscas mais realistas e efeito de tontura após batida restrito ao cenário 3D (HUD, pedais e avisos sempre nítidos).',
    ],
  },
  {
    version: '3.7.0',
    date: '24/12/2026',
    title: 'Física Veicular Realista, Colisões 2-Corpos, Tráfego Inteligente e Vagas Seguras',
    highlights: [
      'Física de direção corrigida: deriva centrífuga realista para fora da curva, spin-out persistente após impactos laterais, cápsulas de colisão ajustadas às dimensões reais de cada veículo e fim da travessia de postes/props pelo piloto automático.',
      'Colisões realistas de 2 corpos entre veículos: empurrão físico e inércia rotacional completos em ambos os carros, propagação real de dano ao tráfego (pisca-alerta, veículos avariados e recuperação suave sem teleporte) e registro correto de batidas em marcha ré e acidentes fatais.',
      'Tráfego mais fluido e estacionamento seguro: fim do bloqueio em frente à garagem inicial com desvio lateral de carros parados, checagem de faixa livre antes de conversões, fim do atravessamento frontal, proibição de vagas em rodovias e distância ampliada de cruzamentos, faixas de pedestres e portas.',
      'Todos os 5 níveis de veículo agora têm física distinta (massa, aceleração, frenagem, aderência e resposta de direção), desgaste contínuo sincronizado às zonas de dano, progresso de quilometragem para marcos de viagem e nova telemetria de RPM, marchas (1ª–5ª/R), carga do motor, temperatura e derrapagem por roda.',
    ],
  },
  {
    version: '3.6.0',
    date: '24/12/2026',
    title: 'Identidade Visual Editorial, Ícones SVG Exclusivos e Menu Cinematográfico Golden-Hour',
    highlights: [
      'Nova paleta editorial quente (vidro obsidiana-espresso, bordas creme e âmbar fosco) unificando HUD, barras de direção, modais, cartões de diálogo, mapa completo, carreira, inventário e memorial.',
      'Tipografia editorial offline-first (Fraunces em títulos, Plus Jakarta Sans na interface e JetBrains Mono tabular para relógio, dinheiro, velocidades e versões), empacotada no cache PWA sem depender de CDNs externos.',
      'Kit exclusivo de ícones vetoriais SVG monocromáticos (1.75px) substituindo emojis do sistema em todo o HUD, menu principal, controles de direção, ações contextuais e modais.',
      'Menu Principal sem moldura sobre Vila Aurora ao vivo no entardecer dourado (17:15, céu limpo e órbita suave), preservando o estado real da partida e com selo clicável de versão v3.6.0.',
      'Ajuste de altura máxima nos toasts durante direção mobile (390×844) para evitar qualquer contato com os chips de multas ou ferimentos.',
    ],
  },
  {
    version: '3.5.0',
    date: '24/12/2026',
    title: 'HUD Zero-Overlap, Alvos Táteis 44px, Gestos 2 Dedos e Cockpit Mobile Refinado',
    highlights: [
      'Coluna unificada do HUD superior esquerdo: botão de câmera, bússola/pad de órbita, multas/entregas e chips de ferimentos/clima agora fluem sem nenhuma sobreposição no desktop e no mobile.',
      'Todos os controles táteis elevados para >= 44×44px (incluindo Auto/Sempre/Oculto, Qualidade Gráfica, Painel Dev, chips de alerta e barra de direção desktop), botão × do Mini Mapa deslocado para fora do card e ContextActionBar sem corte no mobile.',
      'Gestos reais de 2 dedos na câmera (pinch zoom, giro twist e inclinação vertical com deadzones) e correção do botão "Continuar Vida" fantasma quando não há save gravado.',
      'Cockpit 3D mobile com teto elevado e forro iluminado (eliminando a faixa preta), antebraços/mangas alinhados sem cortes nos pulsos, velocímetro instantâneo sincronizado ao HUD e recuo de segurança em 1ª pessoa fora de casa.',
      'Prompts contextuais mais coerentes: cortinas/janelas disponíveis apenas dentro de imóveis e opção "Entrar no Carro" priorizada sobre "Porta-Malas" ao lado do veículo.',
    ],
  },
  {
    version: '3.4.0',
    date: '24/12/2026',
    title: 'Reconstrução do Cockpit 3D, Qualidade Gráfica e Colisão DDA de Câmera',
    highlights: [
      'Novo seletor de Qualidade Gráfica (Baixa / Média / Alta) com bypass direto ACES sem bloom em Baixa e calibração de brilho para eliminar glare branco em tetos de carro, paredes internas e postes.',
      'Cockpit 3D reconstruído: painel esculpido, saídas de ar, infotainment ao vivo (hora, cidade, clima e rádio), câmbio/freio de mão animados, mostradores 512×208, filetes de chuva e trincas progressivas no para-brisa.',
      'Sincronização unificada de marchas (P / R / N / D) entre Cockpit e HUD, colisão 3D Amanatides & Woo DDA de 5 raios com limite de teto interno em 3ª pessoa e FOV adaptativo em telas mobile retrato.',
      'Poças escuras com bordas orgânicas suaves, lanternas traseiras carmesim texturizadas e mangas em 1ª pessoa sincronizadas à cor da jaqueta/camisa.',
    ],
  },
  {
    version: '3.3.0',
    date: '24/12/2026',
    title: 'Céu Dinâmico, IBL, Bloom Seletivo, Clima Úmido e Costura Urbana',
    highlights: [
      'Correção completa de meios-fios/calçadas, acostamentos suaves em Serra Verde, acabamento de pontas viárias, asfalto sem efeito "lava" e grama mais natural.',
      'Sky dome dinâmico Rayleigh/Mie com nuvens, sol, lua, estrelas pontuais e relâmpagos, além de iluminação indireta (PMREM IBL) em buckets de 20 minutos.',
      'Pós-processamento ACES com bloom seletivo, passagem dedicada para mãos em 1ª pessoa, cones volumétricos de farol e luzes noturnas emissivas.',
      'Chuva GPU em 2 camadas com poças refletivas/ondulações e partículas suaves de fumaça, faíscas, exaustão e pólen (congeladas na pausa).',
    ],
  },
  {
    version: '3.2.0',
    date: '24/12/2026',
    title: 'Mundo PBR, 3 Cidades Distintas, Frota Esculpida e Remoção do Legado 2D',
    highlights: [
      'Biblioteca PBR procedural do mundo e identidade arquitetônica distinta entre Vila Aurora, Porto Sol e Serra Verde, com correção de paredes entre chunks e rodovias suaves em Serra Verde.',
      'Tetos drywall internos, vegetação orgânica com vento, 25 tipos de móveis esculpidos (incluindo cozinha completa) e sinalização urbana legível.',
      'Frota 3D esculpida (8 estilos, placas Mercosul, rodas de liga, 6 zonas visuais de dano e braços do motorista corrigidos segurando o volante) com pool GPU compartilhado.',
      'Remoção do renderizador legado PixiJS (-27.1k linhas), unificação das constantes de câmera (35°/80°) e menor peso no cache offline PWA.',
    ],
  },
  {
    version: '3.1.0',
    date: '24/12/2026',
    title: 'Personagens 3D Esculturais, Guarda-Chuva Vertical e Ferramentas Dev QA',
    highlights: [
      'Overhaul anatômico 3D (proporção 1:7.25) com rostos, cabelos, roupas, óculos/barba e texturas PBR de pele e tecido, 100% sincronizados ao retrato do HUD.',
      'Guarda-chuva vertical com cabo em J na chuva/tempestade, mãos esculpidas em 1ª pessoa com relógio e busto do motorista visível na cabine.',
      'Migração de sombras para PCFShadowMap (eliminando warnings no console) e novos controles Dev QA determinísticos de horário, clima e teleporte seguro (>= 44px).',
    ],
  },
  {
    version: '3.0.0',
    date: '23/12/2026',
    title: 'Era 3D, Colisões Realistas, Carreira, Entregas e UI Comercial',
    highlights: [
      'Novo motor 3D real em Three.js (INV-ARCH-06) com 3 câmeras a pé (Isométrica, 3ª Pessoa e 1ª Pessoa), horizonte contínuo, iluminação dia/noite/clima e VirtualJoystick mobile.',
      'Regra estrita de câmera no carro: a visão isométrica fica bloqueada ao dirigir, alternando entre Chase Cam (3ª Pessoa) e Cockpit 3D real com volante giratório, painel digital ao vivo, capô, trincas de para-brisa e visor realinhado.',
      'Física veicular de corpo rígido (INV-BIZ-19): impulso/torque com spin-out, transferência de momento para carros de tráfego, 6 zonas de dano (dianteira, traseira, laterais, motor e para-brisa), desalinhamento, falha intermitente de motor e farol piscando com dano frontal.',
      'Props urbanos destrutíveis (incluindo hidrante com jorro de água animado em 3D), cinto de segurança (tecla B e botão 48×48px, reduzindo trauma em ~70%), trauma apenas em impactos rígidos/veiculares >= 5.0 tiles/s, reação de testemunhas e multas.',
      'Progressão e vida real (INV-BIZ-20): 5 habilidades orgânicas (níveis 1–10), carreira de Estagiário ($35) a Diretor ($98), 3 metas diárias, 3 contratos de entrega intermunicipal, 5 níveis de veículo refletidos em 3D, 3 melhorias da casa, seguro semanal (-50% em reparos), nutrição vs junk food, radar urbano, quitação de multas no ATM e 4 novos eventos cotidianos.',
      'UI/UX comercial e áudio refinado: controles adaptativos (Auto/Sempre/Oculto com barra compacta no desktop vs toque 48×48px no mobile), micro-barras vitais sempre visíveis, toasts multi-linha sem corte, nova Central CareerHubModal (tecla J), Menu Principal sem versão duplicada, falha de motor e derrapagem sensível à chuva, além do polimento de espaçamento do HUD móvel ao dirigir.',
    ],
  },
  {
    version: '2.7.0',
    date: '23/12/2026',
    title: 'Evolução Edição Indie: Humanos Realistas, Atmosfera, Menu Comercial, Mixer de Áudio e Marcos de Vida',
    highlights: [
      'Personagens humanos realistas (1:7.25) com sombreamento volumétrico direcional, dobras de roupas, mancada por ferimentos, motorista visível na cabine e retratos pictóricos em HUD, diálogos, morte e memorial.',
      'Mundo e atmosfera elevados: materiais procedurais refinados, identidade arquitetônica das 3 cidades (Vila Aurora, Porto Sol e Serra Verde), brilho dourado no entardecer, relâmpago duplo em tempestades e partículas ambientais.',
      'Menu Principal cinematográfico sobre o mundo vivo com prévia interativa de Nova Vida (seed, traços e retrato), guia rápido do Dia 1 e polimento editorial em todos os modais e controles mobile.',
      'Paisagem sonora imersiva com mixer de 4 canais independentes (Geral, Ambiente, Efeitos e UI), passos por superfície, chuva abafada em interiores, áudio contínuo de veículo e feedbacks sutis.',
      'Profundidade de gameplay: 10 Marcos de Vida determinísticos com painel de progresso, notificações com áudio e 3 novos encontros cotidianos (Carteira Perdida, Músico de Rua e Favor de Vizinho).',
    ],
  },
  {
    version: '2.6.0',
    date: '12/12/2026',
    title: 'Grande Atualização de Imersão: Relações Sutis, Hospital, Armas Brancas, Colisão Real e Áudio',
    highlights: [
      'Relacionamentos menos óbvios: números de afinidade, barras de progresso, perfil psicológico e cores de tom foram removidos dos diálogos e do diário. Cada morador possui gostos/desgostos ocultos, humor diário influenciado pelo clima, decaimento natural por ausência e impressões subjetivas qualitativas.',
      'Linguagem corporal viva no mapa: amigos acenam ao avistar você na rua, conhecidos cumprimentam e moradores reagem com tensão ou recuo ao ver você armado ou após agressões.',
      'Colisão sub-tile por formato real: postes, hidrantes, lixeiras, caixas de correio, semáforos, placas, troncos de árvores, móveis e carros estacionados agora têm colisores físicos ajustados, e o personagem a pé colide fisicamente com seu carro, carros de tráfego e corpos de NPCs.',
      'Armas brancas e sistema de ferimentos: 4 armas equipáveis (Canivete, Faca de Cozinha, Barra de Ferro e Taco de Beisebol) com controles mobile-first, lesões corporais (contusão, corte, sangramento e trauma) que causam mancada e exigem curativos, além de reação por perfil dos NPCs (fuga, revide ou desacordo) e testemunhas.',
      'Desmaio em saúde crítica e Hospital Saúde Vital: chegar à saúde crítica (<= 5%) não mata mais instantaneamente se houver moradores por perto — você desmaia e acorda deitado na maca do Hospital (ampliado para 7×5 com 2 leitos) com o Médico Plantonista explicando seu diagnóstico. Colapsar completamente sozinho ou trancado em casa mantém a morte permanente.',
      'Aparência física única por Nova Vida e envelhecimento progressivo: cada nova vida nasce deterministicamente com pele, 8 estilos de cabelo, porte físico, altura, barba/bigode, óculos e vestuário próprios, com cabelos grisalhos progressivos na maturidade e mini-retrato no Memorial.',
      'Soundscape e áudio procedural offline-first (Web Audio API): passos sincronizados à passada, chuva abafada em interiores, portas, buzina, golpes e batimento cardíaco em saúde crítica, com opção de ativar/silenciar nas Configurações.',
      'Exposição climática e custos semanais: ficar na chuva/tempestade encharca o personagem e pode causar resfriado (curável com descanso ou vitaminas), e contas semanais da casa ($45 a cada 7 dias) trazem peso econômico realista sem soft-lock.',
    ],
  },
  {
    version: '2.5.0',
    date: '11/12/2026',
    title: 'Saúde, Qualidade, Desgaste e Reparo do Carro',
    highlights: [
      'Nova dinâmica de saúde e qualidade do carro (0–100%): Excelente, Bom, Desgastado, Crítico e Quebrado.',
      'Batidas contra obstáculos ou carros de tráfego causam dano proporcional à velocidade do impacto; uso contínuo, dirigir fora da estrada (grama/calçada), tempestades e drift com freio de mão aceleram o desgaste mecânico.',
      'Carros desgastados ou críticos perdem velocidade, aceleração e resposta de direção, consomem mais combustível e soltam fumaça pelo capô; em 0% (Quebrado) o motor desliga até ser reparado.',
      'Conserto completo nos postos (Posto Sol e Posto da Serra) e Reparo de Emergência disponível em qualquer lugar quando <= 20% (gratuito se sem saldo, garantindo zero soft-lock), além de controle no Modo Dev.',
    ],
  },
  {
    version: '2.4.6',
    date: '11/12/2026',
    title: 'Horizonte Contínuo e Carregamento Dinâmico de Chunks no Zoom Out / Ângulo Raso',
    highlights: [
      'Adicionado terreno base contínuo de horizonte sob todo o mapa (288×288 e entorno), eliminando o vazio preto que aparecia ao longe quando se dava zoom out ou inclinava a câmera em ângulos baixos.',
      'Carregamento de chunks agora acompanha dinamicamente o zoom, a inclinação vertical (pitch) e o centro da câmera (até 3 anéis de chunks ao redor da visão), preenchendo construções e terreno distantes sem sobrecarregar o mobile.',
    ],
  },
  {
    version: '2.4.5',
    date: '11/12/2026',
    title: 'Correção do Chão Preto ao Dirigir e Rotacionar a Câmera',
    highlights: [
      'Removido o `cacheAsTexture({ resolution: 2 })` dos chunks externos de solo (`outdoorGroundContainer`): em chunks `24×24` com escala vertical e rotação/zoom da câmera, o cache alocava RenderTargets gigantes (até ~3072×3072 / 18–36 MB por chunk), estourando o limite de textura/VRAM da GPU ao dirigir pela cidade e deixando toda a grama preta.',
      'O solo externo agora renderiza diretamente via batching nativo da GPU (zero RenderTargets gigantes e sem travamentos ao cruzar chunks).',
    ],
  },
  {
    version: '2.4.4',
    date: '11/12/2026',
    title: 'Caminhos e Calçadas Orgânicos e Eliminação de Sobreposições com Estradas',
    highlights: [
      'Eliminadas as calçadas em escada quadrada que vazavam ao lado das rodovias dentro das cidades: trechos urbanos das rodovias agora usam calçadas contínuas integradas e todas as calçadas e acostamentos ganharam variação orgânica natural nas bordas (sem curvas rígidas artificiais nem blocos quadrados).',
      'Pátios e caminhos de entrada fora das ruas (como postos e entradas de casas) agora são renderizados com formas arredondadas e leves distorções orgânicas sobre a grama, eliminando cantos rigidamente quadrados.',
      'Recorte automático de cunhas pontudas em cruzamentos agudos em Y.',
      'Posto Sol reposicionado com folga limpa da rodovia e adicionada verificação de folga mínima das splines para todas as casas vizinhas, impedindo qualquer estrada de atravessar edificações ou coberturas.',
    ],
  },
  {
    version: '2.4.3',
    date: '11/12/2026',
    title: 'Faixas de Pedestres Alinhadas à Rua e Semáforos nos Cruzamentos Principais',
    highlights: [
      'Faixas de pedestres e linhas de retenção agora são desenhadas diretamente sobre o asfalto curvo acompanhando o ângulo exato da rua, sem nunca invadir o meio-fio ou a calçada.',
      'Semáforos reduzidos para apenas os 9 cruzamentos principais das 3 cidades (3 em Vila Aurora, 3 em Porto Sol e 3 em Serra Verde), eliminando sinais excessivos em curvas de ruas secundárias.',
    ],
  },
  {
    version: '2.4.2',
    date: '11/12/2026',
    title: 'Combustível Infinito no Modo Dev',
    highlights: [
      'Adicionada opção Combustível Infinito dentro de Configurações → Modo Dev: ao ativar, o tanque é abastecido imediatamente para 100%, não consome combustível ao dirigir, persiste no save e exibe Combustível: ∞ no HUD.',
    ],
  },
  {
    version: '2.4.1',
    date: '11/12/2026',
    title: 'Estabilidade Estrutural das Casas ao Rotacionar a Câmera',
    highlights: [
      'Telhados 3D, janelas, portas, toldos, placas, degraus, jardins e móveis internos da casa ativa agora acompanham o ângulo exato da câmera a cada frame (em vez de atualizar em passos de 5°), eliminando o desalinhamento e os saltos estruturais ao rotacionar ou inclinar a tela.',
      'Frustum culling por edificação mantém 60fps no mobile: prédios fora do campo de visão diferem a re-projeção até entrarem em tela.',
    ],
  },
  {
    version: '2.4.0',
    date: '11/12/2026',
    title: 'Mundo Expandido (288×288), Florestas, Rios, Pontes, Cidades Populosas e Tráfego de NPCs',
    highlights: [
      'Mapa expandido 9× (288×288 tiles, 12×12 chunks): Vila Aurora, Porto Sol e Serra Verde agora ficam separadas por 110–170 tiles de estradas rodoviárias sinuosas, florestas densas, rios com correnteza animada e pontes 3D com parapeitos.',
      'Natureza viva a 60fps: novas espécies de árvores 2× HiDPI (carvalho, bétula e arbustos) com variação orgânica, solo de floresta sombreado, margens de rio arenosas com espuma e balanço pelo vento congelado na pausa.',
      'Cidades com 200 a 500 habitantes cada (Vila Aurora 260, Porto Sol 420, Serra Verde 300 — 980 moradores no total) com ativação inteligente por proximidade (LOD), pooling de visuais e exibição da população no Mapa Completo e no banner de entrada da cidade.',
      'Tráfego de carros dirigidos por NPCs com motoristas visíveis dentro da cabine através de vidros translúcidos (inclusive o jogador ao dirigir), faróis/lanternas dinâmicos, respeito a semáforos, cedência a pedestres e colisão realista entre veículos.',
      'Mapa Completo redesenhado com renderização instantânea via ImageData (<2ms no mobile), visualização de rios, pontes, florestas e indicação de "Estrada / Área Rural", além de Mini Mapa com alcance ampliado ao dirigir.',
    ],
  },
  {
    version: '2.3.0',
    date: '11/12/2026',
    title: 'Caminhada Humana Realista e Biomecânica Articulada',
    highlights: [
      'Passada sincronizada com o deslocamento real no solo (lei de Alexander/Grieve): eliminou o efeito de "patinação no gelo" ao andar, trotar e correr, além de impedir que as pernas continuem ciclando ao encostar em paredes.',
      'Arranque, frenagem e curvas naturais: início e parada contínuos sem trancos ou chicote para trás na chegada, apoio natural do pé no ponto neutro mais próximo, giro acoplado à direção (sem andar de ré/caranguejo), inclinação lateral em curvas e passos de pivô ao girar parado.',
      'Caminhada realista restaurada para o jogador dentro de edificações, toques curtos e analógico parcial, além de sub-passos mais suaves (30 Hz) e chegada natural para todos os NPCs residentes.',
      'Cinemática articulada 360° refeita: ciclo assimétrico 60/40 (apoio linear + duplo apoio + balanço), pernas rígidas com cinemática inversa de 2 ossos (sem esticar nem dobrar o joelho para trás), balanço vertical de pêndulo invertido, deslocamento lateral de peso, contra-rotação de quadril e ombros, braços dobrados no trote/corrida, sapatos 3D inclinados por fase do passo, sombras de contato individuais por pé e respiração sutil em repouso.',
    ],
  },
  {
    version: '2.2.2',
    date: '11/12/2026',
    title: 'Varredura Geral: Estabilidade 20x, Desempenho 60fps Mobile e Polimento de UI',
    highlights: [
      'Simulação e física blindadas em 20x: fatiamento determinístico de sub-passos no carro sem atravessar paredes, conclusão exata de dormir/trabalhar sem overshoot, pathfinding A* com min-heap binário e consultas O(1) no mapa.',
      'Memória de NPCs e saves fortalecidos: proteção contra spam de buzina, sanitização completa de memórias/inventário/carro fora da estrada, validação de memorial e aviso de cota de armazenamento cheia.',
      'Renderização 360° e performance mobile a 60fps: correção de sombras externas ao entrar em prédios, corte de cobertura/beirais, reflexos em asfalto molhado alinhados à câmera, frustum culling completo de objetos e rotação suave sem engasgos.',
      'UX mobile-first e carregamento mais rápido: alvos táteis >= 44px em todo o HUD/Modo Dev, dinheiro compacto ($150k/$1.2M) sem estouro em telas 360px, proteção da bússola em paisagem, filtros/busca e expansão de todas as 8 memórias em Relações, fechamento por Esc/backdrop, proteção do HUD em eventos letais e divisão inteligente do bundle JS.',
    ],
  },
  {
    version: '2.2.1',
    date: '11/12/2026',
    title: 'Ruas e Calçadas com Curvas Naturais Suaves',
    highlights: [
      'Eliminados os degraus quadrados ("dentes de serra") nas curvas das ruas e calçadas das 3 cidades.',
      'Nova renderização vetorial contínua baseada nos splines Catmull-Rom reais das avenidas: asfalto curvo, meios-fios contínuos, juntas de dilatação na calçada e faixas amarelas centrais seguindo a curvatura natural em todos os ângulos de câmera.',
    ],
  },
  {
    version: '2.2.0',
    date: '11/12/2026',
    title: 'Memória de NPCs e Sistema de Relações',
    highlights: [
      'Cada morador agora possui memória persistente: lembra quando e onde vocês se conheceram, quantas vezes conversaram, assuntos trocados, presentes recebidos, grosserias e até se você buzinou perto dele.',
      'Sistema de afinidade (-100 a +100) com 6 níveis de relação (Hostil, Desconfiado, Desconhecido, Conhecido, Amigo e Melhor Amigo) que mudam as saudações e reações de cada NPC.',
      'Novas ações nos diálogos: presentear itens da mochila (+15 afinidade) ou responder de forma impaciente/ríspida, além da nova tela Relações dentro de Configurações para consultar suas amizades e memórias.',
    ],
  },
  {
    version: '2.1.1',
    date: '11/12/2026',
    title: 'Interações Discretas com Mapa e Personagem Visíveis',
    highlights: [
      'Diálogos com NPCs, eventos aleatórios, murais de avisos e menus de lojas/geladeira/porta-malas agora abrem como cartões compactos e translúcidos na parte inferior da tela.',
      'Removido o fundo escuro/desfoque em tela cheia durante essas interações para manter o personagem e o mapa sempre visíveis.',
    ],
  },
  {
    version: '2.1.0',
    date: '11/12/2026',
    title: 'Rotação Livre do Mapa em 360° e Inclinação Vertical da Câmera',
    highlights: [
      'Visão isométrica 2:1 mantida como padrão (45° / 30°), agora com liberdade total para girar o mapa em 360° (esquerda/direita) e inclinar verticalmente de 18° (perspectiva baixa de rua) até 90° (visão aérea de topo), mantendo prédios, telhados, interiores com cutaway, móveis, iluminação, personagens e carros alinhados em qualquer ângulo.',
      'Controles 100% mobile-first: gestos com 2 dedos direto no mapa (girar com torção e inclinar arrastando na vertical junto ao zoom) e nova Bússola com Orbit Pad expansível no canto superior esquerdo (toque curto em passos, segurar para giro contínuo, atalhos Iso/Topo e botão ↺ de retorno imediato à visão isométrica).',
      'Mini Mapa sincronizado à orientação da câmera com indicador giratório de Norte (N) e movimento a pé (WASD/Setas) sempre relativo à tela.',
      'Controles de câmera no desktop: arrastar com botão direito, botão do meio ou Alt + botão esquerdo para orbitar, Z/X (ou ,/.) para girar, R/F (ou PageUp/PageDown) para inclinar e Home ou 0 para voltar à visão isométrica.',
    ],
  },
  {
    version: '2.0.3',
    date: '10/12/2026',
    title: 'Transição Automática ao Dormir ou Trabalhar',
    highlights: [
      'Ao dormir (cama/casa) ou trabalhar, o jogo agora transiciona suavemente direto para o fim da atividade ou para o instante em que ela for interrompida (estado crítico, evento ou morte).',
      'Exibe um resumo rápido com horário inicial/final e mudanças de dinheiro/estados (toque na tela para continuar imediatamente).',
    ],
  },
  {
    version: '2.0.2',
    date: '10/12/2026',
    title: 'Novas Velocidades de Tempo (5x e 20x)',
    highlights: [
      'Adicionadas opções de velocidade 5x e 20x diretamente no controle de tempo do HUD (Pausa, 1x, 2x, 5x, 20x).',
      'Totalmente persistidas no save e adaptadas para telas mobile sem sobreposição.',
    ],
  },
  {
    version: '2.0.1',
    date: '10/12/2026',
    title: 'Modo Dev no Menu de Configurações',
    highlights: [
      'Adicionada seção Modo Dev dentro de Configurações (persistida localmente).',
      'Permite adicionar grandes quantias de dinheiro (+$10k, +$100k, +$1M) e ajustar livremente os níveis de Saúde, Energia e Fome (sliders e atalhos de 0%, 25%, 50%, 100% ou Restaurar Tudo).',
    ],
  },
  {
    version: '2.0.0',
    date: '10/12/2026',
    title: 'Realismo Visual 2.0, Polimento Arquitetônico/Atmosférico e Blindagem de Simulação',
    highlights: [
      'Gramados e asfaltos contínuos sem marcas de grade isométrica (sobreposição suave de tiles externos e manchas orgânicas determinísticas de vegetação por chunk), telhados de 4 águas arquitetônicos com telhas contínuas e cumeeiras/calhas reais, e sombras de beiral + telhas escalonadas em telhados de duas águas.',
      'Interiores mais legíveis e refinados: Fog-of-War em 3 estados com ardósia arquitetônica suave (sem paredes pretas no cutaway), corte transversal limpo nas paredes frontais e sombras de contato sob toda a mobília interna (incluindo cama, geladeira, sofá e mesa).',
      'Atmosfera cinematográfica reforçada: Golden Hour dourado-âmbar com sombras longas e bruma quente, chuva em duas camadas de profundidade com brilho especular diurno no asfalto molhado, postes noturnos com poças de luz mais amplas, janelas em âmbar tungstênio e correção do traço de arco em cadeados de portas trancadas.',
      'HUD mobile refinado (sem botões duplicados de faróis/buzina ao dirigir e maior folga lateral para evitar sobreposição em telas 390×844), veículos com sombra de contato dupla + reflexo metálico longitudinal e blindagem completa da simulação contra entradas não-finitas, saves corrompidos, eventos em movimento e liberação segura de pedais táteis.',
    ],
  },
  {
    version: '1.10.0',
    date: '10/12/2026',
    title: 'Objetos Dinâmicos, Faróis/Buzina, Semáforos e Rotinas Contextuais',
    highlights: [
      'Estados persistentes de eletrodomésticos e objetos internos (TV, rádio, fogão, cafeteira, abajures individuais, pia e chuveiro) com efeitos vivos determinísticos (cintilação azulada e iluminação da TV, brilho alaranjado e vapor no fogão/cafeteira, ondas sonoras no rádio, água/névoa na pia e chuveiro) e brisa suave nas cortinas de janelas abertas — tudo sincronizado com a pausa.',
      'Faróis automáticos/manuais do carro (acendem automaticamente ao entardecer enquanto dirige, apagam ao estacionar e podem ser alternados manualmente por toque no HUD ou tecla L) e buzina interativa (botão no HUD ou tecla H) com onda sonora isométrica e reação de alerta/desvio nos pedestres próximos.',
      'Cenário urbano ainda mais vivo: semáforos determinísticos nos cruzamentos principais com fases verde/amarelo/vermelho sincronizadas e brilho emissivo dia e noite, telas iluminadas à noite em máquinas de venda e caixas eletrônicos, balanço suave de árvores, cercas vivas e bandeiras conforme o vento/clima, além de vaga-lumes e mariposas sutis ao redor dos postes noturnos.',
      'Rotinas de NPCs ponderadas por horário do dia (corrida aos cafés e padarias pela manhã, almoço/praças ao meio-dia e retorno calmo à noite), diálogos contextuais cientes do clima, da cidade e da atividade atual do morador, acenos sutis de proximidade, postura deitada/sentada do jogador e micro-feedback flutuante no mundo (+energia, +$, luz, som).',
    ],
  },
  {
    version: '1.9.0',
    date: '10/12/2026',
    title: 'Personagens Articulados em 360° e Veículos 3D Realistas',
    highlights: [
      'Personagens articulados em 360° para o jogador, NPCs residentes e encontros na rua: pernas e braços em 2 segmentos com elevação de pé na passada, torso volumétrico sombreado com inclinação de corrida/curva (bodyLean), cabeça e olhar independentes (±65°), cabelos variados por persona, postura sentada em bancos/descanso, sacolas de compras e guarda-chuvas detalhados na chuva e tempestade.',
      'Cache dirty-flag por pose quantizada (bins de 5° em rotação/olhar e 16 passos de marcha) eliminando redesenhos redundantes em personagens parados e oclusão suave sob os pés integrada às sombras direcionais sem sombra dupla.',
      'Veículos 3D projetados em 360° (carro do jogador e todos os 5 arquétipos estacionados: sedã, táxi, picape, van e caminhão de entregas) com sombreamento metálico direcional contínuo, para-choques, grade dianteira, retrovisores, vidros escurecidos com reflexo diagonal de céu e 4 rodas visíveis com esterçamento frontal e raios giratórios.',
      'Inclinação realista de suspensão (pitch/roll), faróis, luzes de freio (incluindo brake-light central) e ré alinhadas em 360° com os fachos volumétricos e reflexos no asfalto molhado, vibração sutil de motor em marcha lenta e partículas determinísticas de escapamento, poeira fora de estrada, spray na chuva e fumaça de drift sincronizadas com a pausa.',
    ],
  },
  {
    version: '1.8.0',
    date: '10/12/2026',
    title: 'Iluminação Realista, Sombras Dinâmicas Sol/Lua, Reflexos em Asfalto Molhado e Atmosfera',
    highlights: [
      'Nova gradação de cor cinematográfica em modo multiply contínua ao longo das 24 horas (amanhecer âmbar-rosado, meio-dia nítido, golden hour dourado/alaranjado e noite azul-índigo com alto contraste e piso de legibilidade em tempestades) acompanhada de vinheta radial sutil.',
      'Texturas de luz suave e volumétrica pré-assadas na inicialização com pool zero-alocação de sprites aditivos para postes de rua, lanternas, janelas acesas, letreiros comerciais, luminárias internas e fachos volumétricos de faróis/freio/ré do carro.',
      'Sombras direcionais dinâmicas de sol e lua (longas ao amanhecer/golden hour, curtas ao meio-dia e suaves sob luar à noite, atenuadas em nublado/chuva) para edificações, árvores, postes, veículos e personagens ao ar livre, além de oclusão de contato 4-lados nas bases e junções parede-piso em interiores respeitando o Fog-of-War.',
      'Atmosfera viva em chuva e amanhecer: reflexos especulares em asfalto/calçadas molhadas, respingos de chuva ancorados estritamente em tiles externos a céu aberto (nunca sobre telhados ou interiores), poças reflexivas dinâmicas, sombras de nuvens à deriva durante o dia e névoa suave ao amanhecer e em temporais.',
    ],
  },
  {
    version: '1.7.0',
    date: '10/12/2026',
    title: 'Materiais Procedurais, Realismo Arquitetônico, Mobília Sombreada e Água Animada',
    highlights: [
      'Atlas procedural determinístico 2× HiDPI com 4 variações por piso (asfalto com agregado e marcas de pneu, calçadas com juntas chanfradas, grama/parque com transição suave de meio-fio e 6 pisos internos com veio de madeira e rejunte).',
      'Assamento do chão externo por chunk em textura dedicada (<= 9 draw calls), viewport frustum culling, eliminação de alocações por frame e câmera suavizada independente de FPS mantendo 60fps no mobile.',
      'Fachadas arquitetônicas assadas em 4 materiais (reboco, tijolo, madeira e pedra) com oclusão de base e beiral, telhados residenciais 3D (duas águas e quatro águas) com beirais/calhas e coberturas comerciais com manta asfáltica, platibandas 3D e equipamentos sombreados.',
      'Árvores e mobiliário urbano em sprites 2× HiDPI texturizados (árvores de parque, pinheiros, árvores floridas, postes, bancos, pontos de ônibus, caçambas e hidrantes) e 20 móveis internos procedurais com chanfros, sombreamento direcional e sombras de contato suaves.',
      'Superfícies de água animadas em lagos, fontes e poças com bordas de seixos/espuma, reflexo do céu sensível ao horário e clima e ondulações suaves que pausam corretamente junto com o jogo.',
    ],
  },
  {
    version: '1.6.0',
    date: '10/12/2026',
    title: 'Física Multi-DOF de Direção, Locomoção Fluida e Controles Táteis/Teclado',
    highlights: [
      'Direção realista em 360° (modelo Ackermann com sub-passos fixos): aceleração, freio, marcha ré, freio de mão/drift, matriz determinística de tração por superfície (asfalto/calçada/grama/parque) e clima, inclinação de suspensão (pitch/roll), luzes de freio/ré e piloto automático suave por toque.',
      'Locomoção contínua de pessoas com inércia de velocidade, rotação suave em 360° (corpo e olhar independente limitado a ±65°), marchas (caminhar, trotar e correr com escalonamento de energia) e colisão circular com deslizamento suave em paredes e abertura proativa de portas.',
      'NPCs com rotas suavizadas (caminhada diagonal natural), separação entre pedestres, cedência ao jogador e evasão lateral automática diante de carros em movimento.',
      'Novos controles táteis de direção mobile-first (botões multi-toque >= 48px de direção, acelerador, freio/ré e freio de mão) mantendo o toque-para-dirigir no mapa, além de suporte opcional a teclado no desktop (WASD/Setas, Shift, Espaço e E).',
    ],
  },
  {
    version: '1.5.0',
    date: '10/12/2026',
    title: 'Iluminação Noturna Dinâmica, Clima Determinístico e Vida Urbana Viva',
    highlights: [
      'Ciclo atmosférico completo com amanhecer e entardecer dourado (golden hour) e noite mais profunda combinada a uma nova camada de iluminação em espaço de mundo.',
      'Fontes emissivas reais à noite: postes de rua, lanternas de parque, janelas acesas (escurecidas quando as cortinas estão fechadas), luminárias internas controláveis por cômodo, letreiros comerciais e faróis de carro.',
      'Sombras direcionais e de contato estáticas sob todas as edificações, assadas por chunk sem alocação por frame.',
      'Sistema climático determinístico (ensolarado, nublado, chuva e tempestade) persistido no save com gotas de chuva isométricas, respingos, relâmpagos sutis e indicador compacto de clima no HUD.',
      'Vida urbana viva: NPCs residentes visitam lojas com sacolas, socializam em praças, sentam em bancos de parque com postura dedicada e reagem à chuva com guarda-chuvas e busca de abrigo.',
    ],
  },
  {
    version: '1.4.0',
    date: '10/12/2026',
    title: 'Interações Profundas no Mundo, Lojas Especializadas e Barra de Ação Mobile',
    highlights: [
      'Nova Barra de Ação Contextual mobile-first com botões de 1 toque (>= 44px) e anel pulsante de destaque no objeto interativo mais próximo.',
      'Mecânicas completas de portas, janelas e cortinas: abrir/fechar e trancar/destrancar portas de casa, bater na porta de vizinhos, abrir/fechar janelas e fechar cortinas que bloqueiam linha de visão.',
      'Equipamentos internos e utilidades: interruptores de luz por cômodo com feedback visual, fogão para cozinhar, pia/chuveiro/vaso sanitário, TV/rádio com transmissões locais e descanso em sofás, cadeiras e bancos de praça.',
      'Contêineres vasculháveis (armários, estantes, caixas de correio, lixeiras e porta-malas do carro), 5 lojas especializadas (Mercado, Café, Padaria, Clínica e Livraria) e catálogo expandido com 18 itens.',
      'Serviços urbanos interativos: murais comunitários legíveis em cada cidade, máquinas de venda, caixas eletrônicos, bebedouros, bomba de combustível no Posto Sol com medidor no HUD, pontos de ônibus para viagem rápida ($4) e banner suave ao entrar em outra cidade.',
      'Ergonomia mobile aprimorada com todos os controles interativos do HUD ajustados para alvos de toque confortáveis (>= 44px).',
    ],
  },
  {
    version: '1.3.1',
    date: '10/12/2026',
    title: 'Correção de Navegação e Resgate Automático de Posição',
    highlights: [
      'Corrigido o bug que impedia o personagem de se mover quando um save antigo carregava fora dos limites do mapa ou sobre novos prédios, móveis sólidos, mobiliário urbano ou veículos estacionados.',
      'Validação determinística no carregamento de saves e no spawn inicial: posições inválidas ou presas (inclusive em casas vizinhas trancadas) são automaticamente ajustadas para o ponto externo caminhável mais próximo, mantendo intactos saves válidos dentro de casa ou de estabelecimentos entráveis.',
      'Validação e resgate automático da posição do carro para a rua livre mais próxima em saves com coordenadas inválidas.',
      'Proteção de auto-resgate em tempo de execução ao tocar ou arrastar para andar/dirigir, garantindo que o personagem nunca fique travado silenciosamente.',
    ],
  },
  {
    version: '1.3.0',
    date: '10/12/2026',
    title: 'Interiores Comerciais e Cívicos Entráveis e Mobília Densa',
    highlights: [
      'Todos os 14 prédios comerciais e cívicos das 3 cidades agora são 100% entráveis com interiores caminháveis, divisórias internas, portas, cutaway suave de telhado/paredes e Fog-of-War em 3 estados (Mercados, Seu Trabalho, Cafés, Padaria, Clínica, Livraria, Centros Cívicos, Posto Sol e Centro Comercial).',
      '14 casas vizinhas distribuídas entre Vila Aurora, Porto Sol e Serra Verde agora podem ser visitadas livremente, enquanto todas as 53 casas vizinhas ganharam divisões reais de cômodos e mobília completa.',
      '6 tipos de pisos internos por cômodo (madeira, cerâmica, carpete, concreto, xadrez e parquet) e 12 arquétipos de cômodos especializados (quarto, banheiro, cozinha, sala, loja, café, consultório, escritório, biblioteca, saguão, corredor e depósito).',
      '25 tipos de móveis e equipamentos isométricos (fogão, pia, vaso sanitário, balcão, armário, estante, TV, rádio, escrivaninha, caixa registradora, prateleiras, cadeira, abajur, tapete caminhável, guarda-roupa, maca, cafeteira, vitrine de padaria, mesa de refeição e vasos de plantas).',
      'Interação dupla preservada: mercados e trabalho continuam funcionando pelo toque no prédio ou entrando e tocando diretamente no caixa registradora ou na escrivaninha.',
    ],
  },
  {
    version: '1.2.0',
    date: '10/12/2026',
    title: 'Identidade das 3 Cidades, Novos Prédios, Fachadas Ricas e Sinalização',
    highlights: [
      '7 novos arquétipos de prédios comerciais e cívicos nas 3 cidades: Café, Padaria, Clínica, Livraria, Centro Cívico, Posto de Combustível e Prédio Comercial (11 arquétipos no total).',
      'Identidade arquitetônica distinta para Vila Aurora (jardim residencial), Porto Sol (centro comercial/costeiro) e Serra Verde (chalés serranos e pinheiros).',
      'Fachadas e exteriores ricos: 4 estilos de janelas (clássica, arco, panorâmica, com venezianas), 4 estilos de portas (madeira, pintada, vidro, dupla), toldos listrados, letreiros de fachada, detalhes de telhado (ar-condicionado, claraboias, chaminés, painéis solares, cúpula e cobertura de posto), degraus de entrada e calhas.',
      'Sinalização urbana e marcos: placas de boas-vindas nas entradas das 3 cidades, placas de rua nomeadas, murais comunitários e bombas de combustível no Posto Sol.',
      'Mapa Completo das 3 Cidades e Mini Mapa atualizados com cores e legenda para todos os novos estabelecimentos.',
    ],
  },
  {
    version: '1.1.0',
    date: '10/12/2026',
    title: 'Cidades Detalhadas: Ruas, Parques, Mobiliário Urbano e Carros Estacionados',
    highlights: [
      'Marcações viárias nas 3 cidades: faixas tracejadas, faixas de pedestres (zebra), linhas de parada, meios-fios e vagas de estacionamento.',
      'Mobiliário urbano completo nas calçadas: postes de luz, hidrantes, caixas de correio, lixeiras, caçambas, bancos, pontos de ônibus, placas de trânsito, postes de energia, floreiras, bicicletários e balizadores.',
      'Parques e praças com identidade própria e sem sobreposição de casas: Praça Aurora (fonte e coreto), Mirante do Porto (calçadão, fonte e lanternas) e Parque da Serra (lago, pavilhão, pinheiros e trilhas).',
      'Cercas, muros, sebes, entradas de garagem e estacionamentos comerciais com veículos estacionados variados (sedans, vans, picapes, táxis e caminhões de entrega).',
      'Microdetalhes urbanos determinísticos no chão: bueiros, grelhas de drenagem, rachaduras no asfalto, poças, folhas caídas, tufos de grama, caixas de utilidade e detritos.',
    ],
  },
  {
    version: '1.0.3',
    date: '10/12/2026',
    title: 'HUD Discreto, Menu de Configurações e Mini Mapa Compacto',
    highlights: [
      'HUD reformulado com visual translúcido e minimalista exibindo apenas o essencial na tela (hora, dia, idade, dinheiro, velocidade e ações rápidas).',
      'Novo menu Configurações reunindo Memorial, Nova Vida, Mapa das 3 Cidades, Histórico/Versão, Atualização, Instalação PWA e preferências visuais.',
      'Mini Mapa menor e discreto no canto inferior esquerdo com botão para esconder/mostrar quando quiser.',
    ],
  },
  {
    version: '1.0.2',
    date: '10/12/2026',
    title: 'Navegação Livre Sub-Tile e Sinais Sutis',
    highlights: [
      'Movimentação livre e contínua em 360°: o personagem vai exatamente para o ponto onde você clicou ou arrastou, sem ficar preso ao centro de cada quadrado.',
      'Desvio suave de paredes e obstáculos com suavização de rota (string-pulling) até o ponto exato do toque.',
      'Indicadores de navegação mais sutis e discretos no chão, desaparecendo suavemente ao chegar no destino.',
    ],
  },
  {
    version: '1.0.1',
    date: '10/12/2026',
    title: 'Aceleração 20x no Trabalho',
    highlights: [
      'Enquanto o personagem está trabalhando, o tempo passa automaticamente 20x mais rápido.',
      'Se qualquer estado (saúde, energia ou fome) entrar em nível crítico (≤ 25%), a velocidade volta ao normal para você reagir.',
    ],
  },
  {
    version: '1.0.0',
    date: '10/12/2026',
    title: 'Mundo Fixo com 3 Cidades, Carro Dirigível e 30 Casas',
    highlights: [
      'Mapa fixo com 3 cidades distintas: Vila Aurora, Porto Sol e Serra Verde.',
      'Estradas largas (4 tiles, cabendo 2 carros com folga) com curvas sinuosas e quarteirões irregulares.',
      '30 layouts arquitetônicos de casas com 10 cores de fachada, 6 telhados, janelas, portas e jardins variados.',
      'Carro próprio dirigível com navegação rápida e evasão de colisão nas ruas.',
      'Mapa completo das 3 cidades (toque no Mini Mapa para abrir) mostrando jogador, carro, casa e trabalho.',
    ],
  },
  {
    version: '0.9.0',
    date: '10/12/2026',
    title: 'Histórico de Versões & Changelog',
    highlights: [
      'Botão de versão/changelog no HUD para saber exatamente qual versão está rodando.',
      'Histórico completo de atualizações acessível dentro do jogo.',
    ],
  },
  {
    version: '0.8.0',
    date: '10/12/2026',
    title: '100 Personas de NPC, Conversas e Quarteirões Maiores',
    highlights: [
      'Quarteirões maiores (24×24) com múltiplas casas, ruas de 2 faixas e calçadas largas.',
      'Trabalho e Mercado como pequenos prédios comerciais sem interior (o personagem entra lá dentro).',
      '100 personas únicas de NPC com casas próprias, caminhada lenta realista e visuais diversos.',
      'Dicionário extenso de conversas por perfil com opções de resposta selecionáveis.',
    ],
  },
  {
    version: '0.7.0',
    date: '10/12/2026',
    title: 'Mini Mapa e Controle Arrastar para Mover',
    highlights: [
      'Mini Mapa no HUD mostrando o jogador, sua Casa e seu Trabalho alinhados à visão isométrica.',
      'Segurar e arrastar agora movimenta o personagem por padrão.',
      'Botão dedicado para alternar para o Modo Navegação de Mapa.',
    ],
  },
  {
    version: '0.6.0',
    date: '10/12/2026',
    title: 'Inventário Portátil e Animação de Caminhada',
    highlights: [
      'Inventário portátil com dinheiro e comidas realistas (banana, maçã, barra de cereal, salgadinho, sanduíche).',
      'Menus interativos para comprar comida no Mercado e retirar gratuitamente da Geladeira de casa.',
      'Animação articulada de caminhada em 8 quadros nas 4 direções.',
    ],
  },
  {
    version: '0.5.0',
    date: '10/12/2026',
    title: 'Ritmo Realista, Moodles Circulares e Utilidades',
    highlights: [
      'Velocidade do tempo ajustada para 1 dia no jogo = 1 hora real.',
      'Estados do personagem movidos para a lateral em formato circular, exibidos apenas em atenção ou crítico.',
      'Botões Nova Vida e Forçar Atualização (limpeza de cache do PWA).',
    ],
  },
  {
    version: '0.4.0',
    date: '10/12/2026',
    title: 'Gráficos 2× Semi-Realistas e Casas Vizinhas',
    highlights: [
      'Sprites 2× HiDPI com texturas procedurais de reboco, madeira, telhas e asfalto.',
      'Casas vizinhas procedurais com plantas, telhados variados e portas trancadas.',
    ],
  },
  {
    version: '0.3.0',
    date: '10/12/2026',
    title: 'Casa em Tamanho Real e Visão Estilo Project Zomboid',
    highlights: [
      'Casa do jogador com 4 cômodos (Quarto, Banheiro, Cozinha e Sala), portas, janelas e móveis.',
      'Cone de visão direcional, fog-of-war em 3 estados, fade de telhado e cutaway de paredes.',
    ],
  },
  {
    version: '0.2.0',
    date: '09/12/2026',
    title: 'PWA Offline e Eventos Aleatórios',
    highlights: [
      'Aplicativo instalável no celular (PWA) com suporte offline.',
      'Eventos aleatórios determinísticos com encontro de NPC hostil e 100% de sobrevivência ao entregar dinheiro.',
    ],
  },
  {
    version: '0.1.0',
    date: '09/12/2026',
    title: 'MVP Inicial — Precious',
    highlights: [
      'Mundo isométrico aberto com simulação determinística, necessidades, trabalho, permadeath e Memorial.',
    ],
  },
];
