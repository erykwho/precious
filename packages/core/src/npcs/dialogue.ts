import type { WeatherKind } from '../weather/weatherSystem.js';
import type { CityId } from '../world/types.js';
import type { NpcActivity, NpcBuildingRole } from './npcManager.js';
import { NpcAppearance, NpcPersona, NpcProfile } from './personas.js';
import {
  DialogueRelationshipSummary,
  NpcRelationshipMemory,
  toDialogueRelationshipSummary,
} from './relationships.js';

export type DialogueTone = 'friendly' | 'curious' | 'direct' | 'rude' | 'gift' | 'farewell';

export type DialogueTopic =
  | 'routine'
  | 'work'
  | 'hobby'
  | 'neighborhood'
  | 'advice'
  | 'gift'
  | 'rude'
  | 'farewell';

export interface DialogueContext {
  weatherKind?: WeatherKind;
  cityId?: CityId;
  npcActivity?: NpcActivity;
  activityTarget?: string;
  roleInBuilding?: NpcBuildingRole | null;
  buildingName?: string;
  relationship?: NpcRelationshipMemory;
  currentDay?: number;
  giftItemLabel?: string;
}

export interface DialogueOption {
  id: string;
  label: string;
  tone: DialogueTone;
  topic: DialogueTopic;
}

export interface ActiveDialogue {
  npcId: string;
  personaId: string;
  npcName: string;
  npcAge: number;
  npcOccupation: string;
  npcProfile: NpcProfile;
  npcProfileLabel: string;
  npcAppearance?: NpcAppearance;
  npcText: string;
  turn: number;
  options: DialogueOption[];
  relationship?: DialogueRelationshipSummary;
}

type DayPeriod = 'morning' | 'afternoon' | 'night';

interface ProfileDialoguePack {
  greetings: Record<DayPeriod, ReadonlyArray<string>>;
  topics: Record<Exclude<DialogueTopic, 'farewell' | 'gift' | 'rude'>, ReadonlyArray<string>>;
  farewells: ReadonlyArray<string>;
}

/**
 * Extensive conversation dictionary keyed by NPC personality profile.
 * Supports dynamic persona placeholders: {name}, {occupation}, {hobby}, {age}.
 */
export const DIALOGUE_DICTIONARY: Record<NpcProfile, ProfileDialoguePack> = {
  extrovertido: {
    greetings: {
      morning: [
        'Bom dia, vizinho! Que manhã linda pra colocar o papo em dia!',
        'Oi, oi! Acordei cheio de energia hoje, como você está?',
        'Bom dia! Sempre bom encontrar gente animada logo cedo na calçada!',
      ],
      afternoon: [
        'E aí, tudo ótimo? A rua está movimentada hoje, adorei!',
        'Oi! Estava mesmo pensando em conversar com alguém, que coincidência boa!',
        'Boa tarde! Como está sendo o seu dia por aqui?',
      ],
      night: [
        'Boa noite! Mesmo cansado, ainda tenho assunto pra mais duas horas!',
        'Oi, vizinho! Voltando pra casa? Que dia agitado, né?',
        'Boa noite! Nada melhor do que uma conversa leve antes de encerrar o dia.',
      ],
    },
    topics: {
      routine: [
        'Minha rotina é uma correria gostosa! Cumprimento metade do quarteirão antes mesmo do café.',
        'Gosto de caminhar devagar pela rua e ver quem está passando. Sempre rende uma boa história!',
        'Todo dia eu tento conhecer alguém novo ou rever um amigo antigo aqui pela vizinhança.',
      ],
      work: [
        'Como {occupation}, o que eu mais amo é o contato com as pessoas! Cada cliente traz um assunto diferente.',
        'Trabalhar como {occupation} dá trabalho, claro, mas quando a equipe é unida o tempo voa.',
        'Se precisar de qualquer dica sobre a área de {occupation}, pode contar comigo, viu?',
      ],
      hobby: [
        'Nas horas vagas eu vivo falando de {hobby}! Se deixar, fico a tarde inteira nisso.',
        'Você já tentou {hobby}? É a melhor terapia que existe, recomendo demais!',
        'Sempre chamo os vizinhos pra participar quando vou {hobby}. Quanto mais gente, melhor!',
      ],
      neighborhood: [
        'Esse bairro tem um astral maravilhoso! As calçadas largas deixaram tudo mais gostoso pra passear.',
        'Conheço quase todo mundo das casas daqui. Qualquer novidade corre rapidinho!',
        'Adoro passar no mercado da esquina só pra jogar conversa fora no caixa.',
      ],
      advice: [
        'Meu conselho? Nunca subestime um bom "bom dia" — abre portas que a gente nem imagina!',
        'A vida fica muito mais leve quando a gente divide as alegrias e os perrengues com quem está por perto.',
        'Cuide bem da sua saúde e nunca deixe de fazer amigos no caminho!',
      ],
    },
    farewells: [
      'Foi ótimo falar com você! A gente se vê de novo pela rua!',
      'Tchau, vizinho! Qualquer coisa, grita lá no portão!',
      'Até logo! Tenha um resto de dia incrível!',
    ],
  },

  reservado: {
    greetings: {
      morning: [
        'Bom dia. Tudo tranquilo por aí?',
        'Oi... manhã silenciosa hoje. Gosto assim.',
        'Bom dia. Só dando uma volta rápida antes de começar o dia.',
      ],
      afternoon: [
        'Boa tarde. Precisava de alguma coisa?',
        'Oi. Só caminhando um pouco pra espairecer.',
        'Boa tarde. O bairro está calmo hoje, felizmente.',
      ],
      night: [
        'Boa noite. Já estou voltando pra casa.',
        'Oi. Fim de dia tranquilo, né?',
        'Boa noite. A rua à noite é bem mais silenciosa.',
      ],
    },
    topics: {
      routine: [
        'Prefiro uma rotina previsível e sem muito barulho. Acordo cedo, faço minhas coisas e volto pra casa.',
        'Não sou muito de agitação. Uma caminhada curta pela calçada já me basta.',
        'Gosto de ter meu próprio ritmo, sem pressa e sem confusão.',
      ],
      work: [
        'Atuo como {occupation}. É um trabalho que exige concentração, o que combina comigo.',
        'Ser {occupation} tem dias puxados, mas prefiro focar na tarefa e entregar bem feito.',
        'No meu trabalho de {occupation}, menos conversa fiada e mais foco funcionam melhor.',
      ],
      hobby: [
        'Quando quero relaxar de verdade, eu prefiro {hobby} no meu canto.',
        'Meu passatempo favorito é {hobby}. Ajuda a desligar a mente do barulho lá fora.',
        'Não falo muito disso, mas {hobby} é algo que me dá bastante paz.',
      ],
      neighborhood: [
        'Escolhi morar neste quarteirão justamente porque parece ser um lugar sossegado.',
        'Os vizinhos daqui são educados e respeitam o espaço de cada um.',
        'As ruas mais largas deram uma sensação boa de respiro pro bairro.',
      ],
      advice: [
        'Aprender a ficar bem na própria companhia economiza muita dor de cabeça.',
        'Observe mais e fale só o necessário. Geralmente funciona.',
        'Guarde energia para o que realmente importa na sua vida.',
      ],
    },
    farewells: [
      'Certo, vou seguindo meu caminho. Até mais.',
      'Foi bom conversar. Cuide-se.',
      'Até uma próxima. Boa sorte por aí.',
    ],
  },

  filosofo: {
    greetings: {
      morning: [
        'Bom dia. Já reparou como cada manhã parece um recomeço silencioso?',
        'Olá, viajante do cotidiano. O que o dia de hoje reserva para nós?',
        'Bom dia. A luz da manhã neste quarteirão convida à reflexão.',
      ],
      afternoon: [
        'Boa tarde. Parou um instante para observar o ritmo das pessoas passando?',
        'Olá. Às vezes a pressa nos impede de notar a beleza simples da rua.',
        'Boa tarde. Como anda a sua jornada hoje?',
      ],
      night: [
        'Boa noite. O cair da noite sempre traz perguntas interessantes, não acha?',
        'Olá. Mais um dia que se transforma em memória.',
        'Boa noite. A cidade respira diferente quando o sol se esconde.',
      ],
    },
    topics: {
      routine: [
        'A rotina parece repetitiva, mas nunca somos exatamente a mesma pessoa de ontem.',
        'Caminho devagar porque tenho a impressão de que correr demais nos faz perder o presente.',
        'Entre acordar, trabalhar e descansar, o segredo está nos pequenos intervalos.',
      ],
      work: [
        'Trabalho como {occupation}, mas sempre me pergunto o quanto do nosso ofício molda quem somos.',
        'Ser {occupation} me ensinou que todo trabalho digno carrega uma pequena arte escondida.',
        'Mesmo nas tarefas comuns de {occupation}, há lições sobre paciência e propósito.',
      ],
      hobby: [
        'Quando me dedico a {hobby}, sinto que o tempo desacelera de um jeito quase mágico.',
        'Para mim, {hobby} não é só distração — é uma forma de dialogar comigo mesmo.',
        'Acho essencial ter algo como {hobby} para lembrar que não somos apenas máquinas de produzir.',
      ],
      neighborhood: [
        'Cada casa fechada neste quarteirão guarda um universo inteiro de histórias.',
        'Uma cidade é feita de ruas e tijolos, mas ganha alma nos encontros inesperados.',
        'Gosto de imaginar quantas gerações ainda vão caminhar por estas mesmas calçadas.',
      ],
      advice: [
        'Cuide do seu tempo como seu bem mais precioso — dinheiro volta, mas as horas não.',
        'Não viva apenas esperando o próximo marco; a vida acontece no trajeto.',
        'Ouça com atenção as pessoas diferentes de você. Sempre há algo novo a aprender.',
      ],
    },
    farewells: [
      'Que o seu caminho seja leve e consciente. Até breve.',
      'Obrigado pela boa reflexão. Nos vemos por aí.',
      'Siga em paz, vizinho. O tempo nos reúne novamente.',
    ],
  },

  estressado: {
    greetings: {
      morning: [
        'Bom dia... ou pelo menos espero que seja. Já estou atrasado!',
        'Oi! Desculpa a pressa, hoje o dia mal começou e já tem mil coisas pra resolver.',
        'Bom dia. Tomara que o café faça efeito logo.',
      ],
      afternoon: [
        'Ufa, boa tarde! Que correria sem fim hoje...',
        'Oi, tudo bem? Nem vi a manhã passar, estou exausto.',
        'Boa tarde. Se o dia tivesse 30 horas ainda ia faltar tempo.',
      ],
      night: [
        'Boa noite... só penso em chegar em casa e desabar na cama.',
        'Oi. Finalmente o dia está acabando, não aguentava mais.',
        'Boa noite. Que semana longa, e olha que ainda nem terminou.',
      ],
    },
    topics: {
      routine: [
        'É conta pra pagar, compromisso, trabalho... parece que nunca dá pra respirar direito.',
        'Tô tentando caminhar um pouco mais devagar porque o médico mandou reduzir o ritmo.',
        'Se eu não anotar tudo, esqueço metade das obrigações do dia.',
      ],
      work: [
        'Ser {occupation} está puxado demais ultimamente! A cobrança não dá trégua.',
        'No meu serviço de {occupation}, todo mundo quer tudo pra ontem.',
        'Eu até gosto de ser {occupation}, mas precisava de umas férias urgentemente.',
      ],
      hobby: [
        'Mal tenho sobrado tempo pra {hobby}, acredita? E olha que é o que me mantém são.',
        'Prometi a mim mesmo que essa semana eu vou tirar uma hora só pra {hobby}.',
        'Quando consigo {hobby}, o peso nos ombros diminui na hora.',
      ],
      neighborhood: [
        'Pelo menos aqui no bairro o trânsito não é tão infernal quanto no centro.',
        'As filas no mercado às vezes me tiram do sério, mas o pessoal é gente boa.',
        'Ainda bem que moro perto, senão ia perder horas só no deslocamento.',
      ],
      advice: [
        'Não deixe sua energia zerar! Já aprendi da pior forma que o corpo cobra a conta.',
        'Se puder descansar antes de ficar exausto, faça isso. Eu preciso seguir meu próprio conselho.',
        'Organize seu dinheiro com folga, imprevisto sempre aparece na pior hora.',
      ],
    },
    farewells: [
      'Preciso correr! A gente se fala depois, valeu!',
      'Vou indo antes que eu me atrase mais. Tchau!',
      'Até mais! Tenta descansar um pouco também, viu?',
    ],
  },

  bem_humorado: {
    greetings: {
      morning: [
        'Bom dia, campeão! Acordou com o pé direito hoje?',
        'Fala, vizinho! Sol brilhando, boleto esperando, mas o sorriso tá em dia!',
        'Bom dia! Só não te pago um café porque ainda não recebi o salário!',
      ],
      afternoon: [
        'E aí, beleza? Sobrevivendo firme e forte ao expediente?',
        'Boa tarde! Olha só quem apareceu na área!',
        'Fala, meu consagrado! Como tá o movimento por aqui?',
      ],
      night: [
        'Boa noite! Missão cumprida hoje ou ainda tá devendo horas pro travesseiro?',
        'E aí! Chegou a hora sagrada de descansar e esquecer os boletos!',
        'Boa noite, vizinho! Cuidado pra não tropeçar no cansaço!',
      ],
    },
    topics: {
      routine: [
        'Minha rotina é simples: comer bem, rir bastante e fingir que entendo a vida adulta!',
        'Ando devagar assim não é preguiça não, é economia de bateria!',
        'Se a gente não levar o dia a dia no bom humor, quem aguenta, né?',
      ],
      work: [
        'Como {occupation}, já vi cada cena que daria um livro de comédia!',
        'Trabalhar como {occupation} paga as contas e ainda rende boas piadas no fim de semana.',
        'Meu segredo como {occupation} é nunca perder a calma — e sempre ter um lanche na mochila!',
      ],
      hobby: [
        'Cara, nada me deixa mais feliz do que {hobby}! É diversão garantida.',
        'Qualquer dia desses a gente combina de {hobby}, aposto que você vai curtir!',
        'Se {hobby} desse dinheiro, eu já estava aposentado numa ilha!',
      ],
      neighborhood: [
        'Esse quarteirão tá ficando chique! Casa nova pra todo lado e calçada larga pra desfilar!',
        'O pessoal aqui do bairro é figuraça, cada um tem um jeito único.',
        'Adoro morar por aqui, dá pra resolver quase tudo a pé sem estresse.',
      ],
      advice: [
        'Nunca saia de casa com fome — barriga vazia deixa qualquer um rabugento!',
        'Rir dos próprios tropeços é o melhor remédio grátis que existe.',
        'Trabalhe direitinho, mas não esqueça de aproveitar o caminho!',
      ],
    },
    farewells: [
      'Valeu, vizinho! Não some não, hein!',
      'Tamo junto! Qualquer coisa, dá um alô!',
      'Falou! Vai pela sombra e se cuida!',
    ],
  },

  desconfiado: {
    greetings: {
      morning: [
        'Bom dia... você é novo aqui no quarteirão?',
        'Oi. Fiquei te observando passar, tudo certo?',
        'Bom dia. Hoje em dia a gente tem que andar sempre atento, né.',
      ],
      afternoon: [
        'Boa tarde. O que te traz por este lado da rua?',
        'Oi. Está só passeando ou procurando alguém?',
        'Boa tarde. A rua parece calma, mas nunca se sabe.',
      ],
      night: [
        'Boa noite. Não é muito bom ficar dando bobeira na rua tão tarde.',
        'Oi. Já estou trancando tudo e indo pra casa.',
        'Boa noite. Fique de olho aberto por aí.',
      ],
    },
    topics: {
      routine: [
        'Eu sempre confiro a fechadura duas vezes antes de sair. Seguro morreu de velho.',
        'Costumo fazer caminhos diferentes de vez em quando, só por precaução.',
        'Gosto de saber quem mora em cada casa daqui. Ajuda a evitar surpresas.',
      ],
      work: [
        'Como {occupation}, aprendi a não acreditar na primeira versão de nada.',
        'Meu trabalho de {occupation} me mostrou como o mundo exige atenção redobrada.',
        'Prefiro não dar muitos detalhes sobre meu serviço de {occupation}, mas dá pro gasto.',
      ],
      hobby: [
        'No tempo livre eu costumo {hobby}. Pelo menos nisso eu tenho controle total.',
        'Gosto de {hobby} porque me mantém focado e longe de confusão.',
        'Não é algo que eu saia espalhando, mas eu curto {hobby}.',
      ],
      neighborhood: [
        'O bairro até que é bom, mas já ouvi falar de uns estranhos rondando de vez em quando.',
        'Todas as casas daqui vivem bem trancadas, e eu acho certíssimo.',
        'Se você vir alguém suspeito na rua, melhor não arriscar bancar o herói.',
      ],
      advice: [
        'Ande sempre com algum trocado separado. Se algo der errado, sua vida vale mais que dinheiro.',
        'Não confie cegamente em todo mundo, mas saiba reconhecer os bons vizinhos.',
        'Mantenha a cabeça fria e olhe sempre ao redor.',
      ],
    },
    farewells: [
      'Certo. Vou seguir meu rumo. Fique esperto.',
      'Até mais. Tranca bem a porta quando chegar em casa.',
      'Tchau. Cuidado por aí.',
    ],
  },

  sonhador: {
    greetings: {
      morning: [
        'Bom dia! Acordei com a cabeça cheia de ideias novas hoje!',
        'Oi! Olha a cor do céu hoje, parece cena de filme!',
        'Bom dia, vizinho! Sinto que algo muito legal vai acontecer hoje.',
      ],
      afternoon: [
        'Boa tarde! Estava aqui viajando nos meus pensamentos enquanto caminho.',
        'Oi! Já imaginou como seria esse bairro daqui a dez anos?',
        'Boa tarde! O vento hoje está com cheiro de novidade.',
      ],
      night: [
        'Boa noite! As luzes da cidade à noite sempre me inspiram.',
        'Oi! Gosto desse horário em que tudo parece mais poético.',
        'Boa noite! Espero que tenha bons sonhos hoje.',
      ],
    },
    topics: {
      routine: [
        'Tento colocar um pouquinho de criatividade até nos dias mais comuns.',
        'Às vezes saio pra andar sem destino só pra deixar a imaginação fluir.',
        'Anota o que eu digo: grandes projetos começam numa caminhada despretensiosa.',
      ],
      work: [
        'Atualmente sou {occupation}, mas ainda tenho vários planos grandes pra realizar.',
        'Mesmo trabalhando como {occupation}, sempre encontro um jeito de colocar minha marca pessoal.',
        'Ser {occupation} é só um capítulo — ainda quero explorar tantos outros caminhos!',
      ],
      hobby: [
        'Quando estou dedicado a {hobby}, esqueço até das horas passando!',
        'Meu sonho mesmo é transformar {hobby} em algo ainda maior um dia.',
        'Acho que {hobby} dá cor pra vida da gente, sabe?',
      ],
      neighborhood: [
        'Gosto muito das cores diferentes das casas daqui, deixa a rua com personalidade.',
        'Imagino abrir um espaço cultural aqui no quarteirão um dia desses.',
        'Cada esquina tem um potencial incrível se a gente olhar com carinho.',
      ],
      advice: [
        'Nunca abandone os seus sonhos só porque a rotina apertou um pouco.',
        'Permita-se tentar coisas novas, mesmo que pareçam pequenas no começo.',
        'A vida é curta demais pra viver no piloto automático!',
      ],
    },
    farewells: [
      'Foi uma delícia conversar! Continue sonhando grande!',
      'Até logo, vizinho! Que seu dia seja cheio de inspiração!',
      'Tchauzinho! A gente se encontra por aí!',
    ],
  },

  pragmatico: {
    greetings: {
      morning: [
        'Bom dia. Dia produtivo pela frente.',
        'Olá. Começando cedo pra render bem, certo?',
        'Bom dia, vizinho. Tudo em ordem?',
      ],
      afternoon: [
        'Boa tarde. Como estão andando as suas metas de hoje?',
        'Olá. Aproveitando o intervalo pra esticar as pernas.',
        'Boa tarde. Tudo sob controle por aí?',
      ],
      night: [
        'Boa noite. Hora de descansar bem pra render amanhã.',
        'Olá. Fechando o dia com tudo resolvido.',
        'Boa noite. Sono em dia é metade do sucesso.',
      ],
    },
    topics: {
      routine: [
        'Planejamento é tudo: dormir bem, comer na hora certa e manter as contas em dia.',
        'Prefiro resolver os problemas assim que aparecem, antes que virem bola de neve.',
        'Uma caminhada moderada todo dia faz maravilhas pela saúde a longo prazo.',
      ],
      work: [
        'Sou {occupation}. Gosto de trabalho claro, resultado mensurável e pagamento em dia.',
        'Como {occupation}, aprendi que constância vence talento sem disciplina.',
        'No ofício de {occupation}, organização evita 90% dos imprevistos.',
      ],
      hobby: [
        'No meu tempo livre costumo {hobby}. Ajuda a manter o equilíbrio entre corpo e mente.',
        'Reservo um horário fixo na semana para {hobby}. Lazer também precisa de espaço.',
        'Gosto de {hobby} porque dá pra ver evolução real com a prática.',
      ],
      neighborhood: [
        'O bairro é muito funcional: mercado perto, calçadas largas e boa vizinhança.',
        'Ter tudo acessível a pé economiza tempo e dinheiro no fim do mês.',
        'Gosto de como os quarteirões daqui foram bem distribuídos.',
      ],
      advice: [
        'Sempre carregue um lanche na mochila. Ficar sem comer derruba sua saúde rápido.',
        'Trabalhe com regularidade, mas respeite o limite da sua energia.',
        'Pequenas decisões certas todos os dias constroem uma vida longa e estável.',
      ],
    },
    farewells: [
      'Bom trabalho por aí. Até a próxima.',
      'Vou seguir minha programação. Cuide-se.',
      'Até mais. Foco e saúde!',
    ],
  },

  nostalgico: {
    greetings: {
      morning: [
        'Bom dia, meu jovem! Essa brisa da manhã me lembra tanto os velhos tempos...',
        'Olá! Que bom ver gente caminhando pela rua como se fazia antigamente.',
        'Bom dia! Aos {age} anos, ainda me encanto com o nascer do sol.',
      ],
      afternoon: [
        'Boa tarde! Nada como uma boa prosa à tarde na calçada.',
        'Olá, vizinho! Estava aqui lembrando de como esse bairro era anos atrás.',
        'Boa tarde! O tempo voa, não é mesmo?',
      ],
      night: [
        'Boa noite! Antigamente a gente colocava cadeira na calçada nesse horário.',
        'Olá! Já vou me recolher, a idade pede um descanso mais cedo.',
        'Boa noite, querido. Que a noite seja tranquila.',
      ],
    },
    topics: {
      routine: [
        'Gosto de fazer tudo sem pressa, saboreando o momento como se fazia antes.',
        'Caminho devagar olhando as casas e lembrando das histórias que já vivi.',
        'Um cafezinho fresco e uma boa conversa ainda são os melhores luxos da vida.',
      ],
      work: [
        'Como {occupation}, aprendi muito com os mestres antigos. Hoje em dia tudo mudou tanto!',
        'Dediquei bons anos ao ofício de {occupation}, e tenho muito orgulho disso.',
        'O trabalho de {occupation} me deu amigos que levo no coração até hoje.',
      ],
      hobby: [
        'Eu ainda adoro {hobby}. Me traz lembranças maravilhosas da juventude.',
        'Sempre que vou {hobby}, parece que volto no tempo por algumas horinhas.',
        'É bonito manter tradições vivas, por isso não largo de {hobby}.',
      ],
      neighborhood: [
        'Vi muitas dessas casas serem construídas! É bonito ver o quarteirão cheio de vida.',
        'O mercado da esquina mudou de fachada, mas o cheiro de pão quentinho continua igual.',
        'Bairro bom é aquele onde a gente conhece os vizinhos pelo nome.',
      ],
      advice: [
        'Aproveite bem cada fase da vida — quando a gente pisca, décadas já passaram.',
        'Valorize as pessoas boas ao seu redor, são elas que ficam na memória.',
        'Não tenha pressa de chegar, curta a paisagem enquanto pode.',
      ],
    },
    farewells: [
      'Foi uma alegria falar com você! Volte sempre pra conversar!',
      'Vá com cuidado, meu caro. Até breve!',
      'Um abraço, vizinho! Deus abençoe seu caminho.',
    ],
  },

  curioso: {
    greetings: {
      morning: [
        'Oi, bom dia! Posso te fazer uma pergunta? Você mora naquela casa ali da esquina?',
        'Bom dia! Adoro conhecer gente nova por aqui, qual é a sua história?',
        'Olá! Estava justamente reparando no movimento da rua hoje!',
      ],
      afternoon: [
        'Boa tarde! O que você descobriu de interessante hoje?',
        'Oi! Você já explorou os outros quarteirões da cidade?',
        'Boa tarde! Sempre fico curioso pra saber o que cada vizinho faz da vida.',
      ],
      night: [
        'Boa noite! Como foi o seu dia? Aconteceu alguma coisa fora do comum?',
        'Oi! Já viu quantas casas diferentes existem nessa região?',
        'Boa noite! Adoro ouvir histórias de quem anda bastante pela cidade.',
      ],
    },
    topics: {
      routine: [
        'Todo dia eu tento reparar em algum detalhe novo da rua que eu não tinha visto ontem.',
        'Adoro puxar assunto com os vizinhos, cada pessoa sabe de algo que eu nunca imaginei!',
        'Se eu vejo um caminho novo, fico louco pra explorar e ver onde vai dar.',
      ],
      work: [
        'Trabalho como {occupation}, e o mais legal é que sempre aparece um desafio diferente pra investigar.',
        'Ser {occupation} alimenta muito a minha curiosidade. Nunca paro de aprender!',
        'E você, trabalha aqui perto? Adoraria saber como é a sua rotina também!',
      ],
      hobby: [
        'Ultimamente estou obcecado por {hobby}! Você já pesquisou sobre isso?',
        'Sempre que sobra um tempinho, mergulho fundo em {hobby}.',
        'Acho fascinante como {hobby} conecta a gente com tanta coisa diferente.',
      ],
      neighborhood: [
        'Já reparou que quase todo quarteirão tem uma arquitetura um pouco diferente?',
        'Dizem que há outros mercados mais afastados com movimento bem diferente daqui.',
        'Estou tentando mapear todas as ruas bonitas aqui da região.',
      ],
      advice: [
        'Nunca perca a curiosidade! Fazer perguntas é o jeito mais rápido de crescer.',
        'Explore a cidade aos poucos, mas sempre de olho na sua energia e comida.',
        'Converse com todo tipo de gente — cada pessoa é um livro aberto.',
      ],
    },
    farewells: [
      'Adorei saber mais! Depois me conta o que você descobrir pela cidade!',
      'Até mais! Da próxima vez quero ouvir mais histórias suas!',
      'Tchau! Boa exploração por aí!',
    ],
  },
};

function getDayPeriod(hour: number): DayPeriod {
  if (hour >= 5 && hour < 12) {
    return 'morning';
  }
  if (hour >= 12 && hour < 18) {
    return 'afternoon';
  }
  return 'night';
}

function pick<T>(list: ReadonlyArray<T>, seed: number): T {
  const idx = Math.abs(seed) % list.length;
  return list[idx]!;
}

function formatPersonaText(template: string, persona: NpcPersona): string {
  return template
    .replaceAll('{name}', persona.name)
    .replaceAll('{occupation}', persona.occupation.toLowerCase())
    .replaceAll('{hobby}', persona.hobby)
    .replaceAll('{age}', String(persona.age));
}

function buildOptionsForTurn(
  turn: number,
  usedTopics: ReadonlySet<DialogueTopic>,
  context?: DialogueContext,
): DialogueOption[] {
  const pool: DialogueOption[] = [
    {
      id: 'topic_routine',
      label: 'Como está sendo o seu dia?',
      tone: 'friendly',
      topic: 'routine',
    },
    {
      id: 'topic_work',
      label: 'Me conta sobre o seu trabalho.',
      tone: 'curious',
      topic: 'work',
    },
    {
      id: 'topic_hobby',
      label: 'O que você gosta de fazer no tempo livre?',
      tone: 'curious',
      topic: 'hobby',
    },
    {
      id: 'topic_neighborhood',
      label: 'O que você acha aqui do bairro?',
      tone: 'friendly',
      topic: 'neighborhood',
    },
    {
      id: 'topic_advice',
      label: 'Algum conselho para a vida?',
      tone: 'direct',
      topic: 'advice',
    },
  ];

  const available = pool.filter((opt) => !usedTopics.has(opt.topic));
  const selected = turn >= 3 ? [] : available.slice(0, 2);

  if (turn < 3 && context?.giftItemLabel && !usedTopics.has('gift')) {
    selected.push({
      id: 'give_gift',
      label: `Presentear com ${context.giftItemLabel}`,
      tone: 'gift',
      topic: 'gift',
    });
  }

  if (turn < 3 && !usedTopics.has('rude')) {
    selected.push({
      id: 'tone_rude',
      label: 'Estou sem paciência agora, fala rápido.',
      tone: 'rude',
      topic: 'rude',
    });
  }

  selected.push({
    id: 'farewell',
    label: turn === 0 ? 'Desculpa, preciso ir andando.' : 'Obrigado pela conversa! Até logo.',
    tone: 'farewell',
    topic: 'farewell',
  });

  return selected;
}

const GIFT_REPLIES: ReadonlyArray<string> = [
  'Nossa, isso é pra mim?! Muito obrigado, você fez meu dia bem melhor!',
  'Que gesto gentil! Vou lembrar disso com carinho, obrigado mesmo!',
  'Uau, não esperava por esse presente! Você é uma pessoa incrível!',
];

const RUDE_REPLIES: ReadonlyArray<string> = [
  'Nossa, não precisava falar nesse tom comigo. Que grosseria...',
  'Ei, calma lá! Eu só estava tentando ser educado. Não vou esquecer disso.',
  'Tudo bem, se está sem paciência nem precisava ter me parado.',
];

function buildMemoryGreetingPrefix(
  rel: NpcRelationshipMemory | undefined,
  currentDay: number | undefined,
): string | null {
  if (!rel || rel.meetingsCount <= 1) {
    return null;
  }

  const recentMem =
    rel.memories.length > 0 ? rel.memories[rel.memories.length - 1] : undefined;

  if (rel.tier === 'hostil') {
    return 'De novo você? Depois do jeito que me tratou, não espere muita simpatia.';
  }
  if (recentMem?.kind === 'horn_startled') {
    return 'Ei, lembrei de você! Vê se pega leve na buzina da próxima vez, hein!';
  }
  if (recentMem?.kind === 'rude') {
    return 'Oi... espero que hoje você esteja mais calmo do que da última vez.';
  }
  if (recentMem?.kind === 'gift') {
    return 'Oi, amigo! Ainda lembro do presente que você me deu — muito obrigado de novo!';
  }
  if (rel.tier === 'melhor_amigo') {
    return 'Meu grande amigo! Que alegria esbarrar com você por aqui!';
  }
  if (rel.tier === 'amigo') {
    return 'E aí, amigo! Sempre bom te encontrar pela cidade!';
  }

  if (currentDay !== undefined && currentDay > rel.lastMetDay) {
    const gap = currentDay - rel.lastMetDay;
    return gap === 1
      ? 'Oi de novo! Nos falamos ontem, lembra?'
      : `Quanto tempo! Faz ${gap} dias desde a nossa última conversa.`;
  }

  return 'Olha só, nos encontramos de novo hoje!';
}

export const WEATHER_DIALOGUE_REMARKS: Record<
  'overcast' | 'rain' | 'storm',
  ReadonlyArray<string>
> = {
  overcast: [
    'O céu está bem fechado hoje, parece que vem mudança no tempo.',
    'Dia nublado e fresco — ótimo para caminhar sem pressa.',
    'Essas nuvens cinzentas deixam a cidade com um ar mais calmo.',
  ],
  rain: [
    'Que chuva teimosa! Espero que você esteja com guarda-chuva.',
    'O asfalto fica escorregadio com essa chuva — todo cuidado é pouco.',
    'Estou tentando chegar logo em casa antes de me molhar ainda mais.',
  ],
  storm: [
    'Essa tempestade está forte demais! Melhor procurar abrigo logo.',
    'Com esse vento e temporal, ninguém aguenta ficar na rua.',
    'Trovão e chuva pesada — hoje o melhor lugar é dentro de casa.',
  ],
};

export const CITY_DIALOGUE_REMARKS: Record<CityId, ReadonlyArray<string>> = {
  vila_aurora: [
    'Aqui em Vila Aurora todo mundo se conhece pelo nome e a praça é sempre acolhedora.',
    'Vila Aurora tem esse ritmo residencial arborizado que dá paz de espírito.',
    'Morar em Vila Aurora é bom porque o mercado e a padaria ficam a poucos passos.',
  ],
  porto_sol: [
    'Porto Sol é sempre mais movimentada — o centro comercial não para um minuto.',
    'Aqui em Porto Sol a brisa do porto e os cafés movimentados dão vida ao bairro.',
    'Trabalhar e circular por Porto Sol exige ritmo, mas tem tudo por perto.',
  ],
  serra_verde: [
    'Em Serra Verde o ar da montanha e os pinheiros deixam qualquer passeio mais leve.',
    'As estradas sinuosas de Serra Verde valem cada curva pela vista do parque.',
    'Serra Verde é mais tranquila que o centro — ótima para respirar fundo.',
  ],
};

export type ContextualDialogueActivity =
  | 'sitting'
  | 'visiting_shop'
  | 'plaza_social'
  | 'working_counter'
  | 'working_desk'
  | 'cooking'
  | 'sitting_table'
  | 'browsing_shop'
  | 'conversing_npc'
  | 'home_routine'
  | 'sleeping';

export const ACTIVITY_DIALOGUE_REMARKS: Record<
  ContextualDialogueActivity,
  ReadonlyArray<string>
> = {
  sitting: [
    'Estava só descansando um pouco neste banco e observando o movimento.',
    'Nada como sentar uns minutos ao ar livre para recuperar o fôlego.',
    'Esse banco é meu ponto favorito para ver o dia passar.',
  ],
  visiting_shop: [
    'Passei aqui em {target} para resolver umas compras do dia.',
    'Sempre dou uma parada em {target} quando estou por este quarteirão.',
    'Vim conferir as novidades de {target} antes de seguir caminho.',
  ],
  plaza_social: [
    'Adoro passar um tempo perto de {target} e sentir a cidade viva.',
    'A praça perto de {target} é sempre o melhor lugar para espairecer.',
    'Vim dar uma volta por {target} para aproveitar o clima da praça.',
  ],
  working_counter: [
    'Hoje o movimento aqui em {target} está bem constante no balcão.',
    'Bem-vindo a {target}! Se precisar de algo, estou aqui no atendimento.',
    'O turno em {target} está rendendo bem — sempre bom receber vizinhos por aqui.',
  ],
  working_desk: [
    'Estou fechando algumas tarefas aqui na mesa em {target}, mas sempre dá para trocar uma ideia.',
    'O expediente em {target} hoje tem bastante organização e papelada.',
    'Dei uma breve pausa aqui na minha mesa em {target} para respirar um pouco.',
  ],
  cooking: [
    'Estou preparando a fornada e os pedidos aqui na cozinha de {target}.',
    'O cheiro da cozinha em {target} hoje está ótimo — quase tudo saindo fresco.',
    'Só um instante com o preparo por aqui em {target}, já consigo conversar.',
  ],
  sitting_table: [
    'Sentei aqui nesta mesa em {target} para fazer uma pausa tranquila.',
    'Gosto muito de passar um tempo sentado aqui em {target} acompanhando o dia.',
    'Nada como uma mesa calma em {target} para colocar as ideias em ordem.',
  ],
  browsing_shop: [
    'Estava dando uma olhada nas prateleiras de {target} procurando algumas coisas.',
    'Sempre descubro algo útil circulando pelos corredores de {target}.',
    'Vim escolher uns itens com calma aqui dentro de {target}.',
  ],
  conversing_npc: [
    'Estávamos justamente colocando o papo em dia sobre as novidades do bairro.',
    'Boa hora — estávamos numa conversa animada por aqui na praça.',
    'Sempre bom encontrar vizinhos para conversar um pouco no meio do dia.',
  ],
  home_routine: [
    'Estou organizando umas coisas em casa agora, aproveitando a calma.',
    'Tirei este horário para cuidar da rotina aqui dentro de casa.',
    'Fico bem tranquilo por aqui em casa entre os compromissos do dia.',
  ],
  sleeping: [
    'Desculpe o bocejo — eu estava descansando um pouco agora há pouco.',
    'Ainda estou meio sonolento, estava tentando tirar um cochilo tranquilo.',
    'Acabei acordando agora, o dia foi longo por aqui.',
  ],
};

function isContextualDialogueActivity(
  activity: NpcActivity | undefined,
): activity is ContextualDialogueActivity {
  return activity !== undefined && Object.prototype.hasOwnProperty.call(ACTIVITY_DIALOGUE_REMARKS, activity);
}

function formatActivityRemark(template: string, target?: string): string {
  return template.replaceAll('{target}', target ?? 'o comércio local');
}

export function createDialogueSession(
  npcId: string,
  persona: NpcPersona,
  hour: number,
  seed: number,
  context?: DialogueContext,
): ActiveDialogue {
  const pack = DIALOGUE_DICTIONARY[persona.profile];
  const period = getDayPeriod(hour);
  const rawGreeting = pick(pack.greetings[period], seed);
  let npcText = formatPersonaText(rawGreeting, persona);

  const memoryPrefix = buildMemoryGreetingPrefix(context?.relationship, context?.currentDay);
  if (memoryPrefix) {
    npcText = memoryPrefix;
  }

  if (context) {
    const ctxSeed = Math.abs(seed >>> 3);
    const targetLabel = context.buildingName ?? context.activityTarget;
    if (context.weatherKind === 'rain' || context.weatherKind === 'storm') {
      npcText = `${npcText} ${pick(WEATHER_DIALOGUE_REMARKS[context.weatherKind], ctxSeed)}`;
    } else if (isContextualDialogueActivity(context.npcActivity)) {
      const remark = pick(ACTIVITY_DIALOGUE_REMARKS[context.npcActivity], ctxSeed);
      npcText = `${npcText} ${formatActivityRemark(remark, targetLabel)}`;
    } else if (context.weatherKind === 'overcast' && Math.abs(seed) % 3 === 0) {
      npcText = `${npcText} ${pick(WEATHER_DIALOGUE_REMARKS.overcast, ctxSeed)}`;
    }
  }

  return {
    npcId,
    personaId: persona.id,
    npcName: persona.name,
    npcAge: persona.age,
    npcOccupation: persona.occupation,
    npcProfile: persona.profile,
    npcProfileLabel: persona.profileLabel,
    npcAppearance: { ...persona.appearance },
    npcText,
    turn: 0,
    options: buildOptionsForTurn(0, new Set(), context),
    relationship: context?.relationship
      ? toDialogueRelationshipSummary(context.relationship)
      : undefined,
  };
}

export function advanceDialogueSession(
  session: ActiveDialogue,
  persona: NpcPersona,
  optionId: string,
  usedTopics: Set<DialogueTopic>,
  seed: number,
  context?: DialogueContext,
): {
  next: ActiveDialogue | null;
  farewellText: string | null;
  chosenTone: DialogueTone | null;
  chosenTopic: DialogueTopic | null;
} {
  const chosen = session.options.find((o) => o.id === optionId);
  if (!chosen) {
    return { next: session, farewellText: null, chosenTone: null, chosenTopic: null };
  }

  const pack = DIALOGUE_DICTIONARY[persona.profile];

  if (chosen.topic === 'farewell') {
    const rawFarewell = pick(pack.farewells, seed);
    return {
      next: null,
      farewellText: formatPersonaText(rawFarewell, persona),
      chosenTone: chosen.tone,
      chosenTopic: chosen.topic,
    };
  }

  usedTopics.add(chosen.topic);
  let npcText: string;
  if (chosen.topic === 'gift') {
    npcText = pick(GIFT_REPLIES, seed);
  } else if (chosen.topic === 'rude') {
    npcText = pick(RUDE_REPLIES, seed);
  } else {
    const rawReply = pick(pack.topics[chosen.topic], seed);
    npcText = formatPersonaText(rawReply, persona);
  }

  if (context) {
    const ctxSeed = Math.abs(seed >>> 2);
    if (chosen.topic === 'neighborhood' && context.cityId) {
      npcText = `${npcText} ${pick(CITY_DIALOGUE_REMARKS[context.cityId], ctxSeed)}`;
    } else if (
      chosen.topic === 'routine' &&
      isContextualDialogueActivity(context.npcActivity)
    ) {
      const remark = pick(ACTIVITY_DIALOGUE_REMARKS[context.npcActivity], ctxSeed + 1);
      npcText = `${npcText} ${formatActivityRemark(remark, context.buildingName ?? context.activityTarget)}`;
    }
  }

  const nextTurn = session.turn + 1;

  return {
    next: {
      ...session,
      npcText,
      turn: nextTurn,
      options: buildOptionsForTurn(nextTurn, usedTopics, context),
      relationship: context?.relationship
        ? toDialogueRelationshipSummary(context.relationship)
        : session.relationship,
    },
    farewellText: null,
    chosenTone: chosen.tone,
    chosenTopic: chosen.topic,
  };
}
