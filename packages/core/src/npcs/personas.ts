import { createPrng, hashCoords } from '../rng/prng.js';

export type NpcProfile =
  | 'extrovertido'
  | 'reservado'
  | 'filosofo'
  | 'estressado'
  | 'bem_humorado'
  | 'desconfiado'
  | 'sonhador'
  | 'pragmatico'
  | 'nostalgico'
  | 'curioso';

export const NPC_PROFILE_LABELS: Record<NpcProfile, string> = {
  extrovertido: 'Extrovertido',
  reservado: 'Reservado',
  filosofo: 'Filósofo',
  estressado: 'Estressado',
  bem_humorado: 'Bem-humorado',
  desconfiado: 'Desconfiado',
  sonhador: 'Sonhador',
  pragmatico: 'Pragmático',
  nostalgico: 'Nostálgico',
  curioso: 'Curioso',
};

export interface NpcAppearance {
  skinHex: number;
  hairHex: number;
  shirtHex: number;
  pantsHex: number;
  accentHex: number;
}

export interface NpcPersona {
  id: string;
  name: string;
  age: number;
  occupation: string;
  profile: NpcProfile;
  profileLabel: string;
  hobby: string;
  appearance: NpcAppearance;
}

const SKIN_TONES = [0xf5d0b5, 0xe8b896, 0xd49b72, 0xb87b52, 0x8d5532, 0x5c3720];
const HAIR_COLORS = [0x1c1917, 0x3b2416, 0x6b4423, 0x9a6b32, 0xb45309, 0x64748b, 0xd6d3d1];
const SHIRT_COLORS = [
  0x2563eb, 0xdc2626, 0x059669, 0xd97706, 0x7c3aed, 0xdb2777,
  0x0891b2, 0x4f46e5, 0x65a30d, 0xea580c, 0x334155, 0x0d9488,
];
const PANTS_COLORS = [0x1e293b, 0x334155, 0x1e3a5f, 0x3f3f46, 0x44403c, 0x27272a];
const ACCENT_COLORS = [0xfbbf24, 0x38bdf8, 0xf43f5e, 0x34d399, 0xa78bfa, 0xfb923c];

type RawPersonaTuple = readonly [string, number, string, NpcProfile, string];

const RAW_PERSONAS: ReadonlyArray<RawPersonaTuple> = [
  ['Ana Paula Ribeiro', 29, 'Padeira', 'extrovertido', 'testar receitas de pão artesanal'],
  ['Bruno Henrique Costa', 34, 'Motorista de Aplicativo', 'bem_humorado', 'ouvir podcasts de comédia no trânsito'],
  ['Carla Mendes Silva', 42, 'Enfermeira', 'pragmatico', 'fazer caminhadas bem cedo'],
  ['Diego Oliveira Santos', 26, 'Programador', 'reservado', 'montar teclados mecânicos'],
  ['Eduarda Ferreira Lima', 22, 'Estudante de Arquitetura', 'sonhador', 'desenhar fachadas antigas num caderno'],
  ['Fábio Augusto Pereira', 51, 'Mecânico', 'pragmatico', 'restaurar bicicletas dos anos 80'],
  ['Gabriela Souza Rocha', 31, 'Fotógrafa', 'curioso', 'registrar detalhes escondidos do bairro'],
  ['Henrique Almeida Dias', 64, 'Marceneiro Aposentado', 'nostalgico', 'esculpir pequenas peças de madeira'],
  ['Isabela Martins Gomes', 27, 'Veterinária', 'extrovertido', 'cuidar dos gatos da vizinhança'],
  ['João Pedro Carvalho', 38, 'Contador', 'estressado', 'organizar planilhas de finanças pessoais'],
  ['Karina Teixeira Alves', 33, 'Professora de História', 'filosofo', 'visitar sebos e ler biografias'],
  ['Lucas Gabriel Moreira', 24, 'Entregador', 'bem_humorado', 'jogar futebol de salão às quintas'],
  ['Mariana Cardoso Nunes', 45, 'Bibliotecária', 'reservado', 'catalogar livros raros'],
  ['Nicolas Duarte Barbosa', 21, 'Barista', 'curioso', 'experimentar novos métodos de café'],
  ['Olívia Nascimento Pinto', 58, 'Florista', 'nostalgico', 'cultivar orquídeas na varanda'],
  ['Paulo César Monteiro', 49, 'Vigilante Noturno', 'desconfiado', 'observar a movimentação da rua'],
  ['Quésia Ramos Batista', 36, 'Dentista', 'pragmatico', 'correr 5 km no fim da tarde'],
  ['Rafael Correia Moura', 28, 'Músico Independente', 'sonhador', 'compor no violão à noite'],
  ['Sabrina Lopes Vieira', 39, 'Jornalista', 'curioso', 'conversar com moradores antigos'],
  ['Thiago Freitas Barros', 32, 'Eletricista', 'bem_humorado', 'fazer churrasco com os amigos'],
  ['Úrsula Azevedo Campos', 67, 'Costureira', 'nostalgico', 'fazer colchas de retalhos'],
  ['Vinícius Rezende Farias', 25, 'Designer Gráfico', 'sonhador', 'colecionar pôsteres de cinema'],
  ['Wanda Soares Macedo', 54, 'Comerciante', 'estressado', 'acompanhar os preços do atacado'],
  ['Xavier Nogueira Sales', 44, 'Filósofo e Professor', 'filosofo', 'escrever ensaios sobre o tempo'],
  ['Yasmin Cunha Tavares', 23, 'Esteticista', 'extrovertido', 'gravar dicas de cuidados pessoais'],
  ['Zeca Peixoto Guimarães', 61, 'Barbeiro', 'bem_humorado', 'contar causos antigos do bairro'],
  ['Aline Vasconcelos Melo', 30, 'Nutricionista', 'pragmatico', 'preparar marmitas saudáveis'],
  ['Bernardo Siqueira Cruz', 35, 'Advogado', 'estressado', 'estudar jurisprudência até tarde'],
  ['Camila Borges Santana', 28, 'Ilustradora', 'sonhador', 'pintar aquarelas ao ar livre'],
  ['Danilo Queiroz Brito', 41, 'Cozinheiro', 'extrovertido', 'criar molhos apimentados'],
  ['Eliane Pires Andrade', 56, 'Técnica de Laboratório', 'reservado', 'fazer palavras cruzadas'],
  ['Felipe Medeiros Araújo', 29, 'Personal Trainer', 'extrovertido', 'treinar calistenia na praça'],
  ['Gisele Fonseca Castro', 37, 'Psicóloga', 'filosofo', 'meditar ao amanhecer'],
  ['Heitor Braga Coelho', 48, 'Chaveiro', 'desconfiado', 'consertar fechaduras antigas'],
  ['Ingrid Pacheco Teles', 24, 'Atendente de Farmácia', 'curioso', 'aprender idiomas por aplicativo'],
  ['Júlio César Fonseca', 53, 'Taxista', 'nostalgico', 'ouvir MPB clássica no rádio'],
  ['Kelly Cristina Prado', 32, 'Cabeleireira', 'extrovertido', 'trocar novidades com as clientes'],
  ['Leonardo Xavier Leite', 40, 'Engenheiro Civil', 'pragmatico', 'analisar reformas e estruturas'],
  ['Mônica Caldas Figueiredo', 46, 'Confeiteira', 'bem_humorado', 'decorar bolos de aniversário'],
  ['Nathan Ribeiro Aguiar', 19, 'Jovem Aprendiz', 'curioso', 'explorar jogos retro'],
  ['Otávio Guimarães Neto', 69, 'Relojoeiro', 'nostalgico', 'dar corda em relógios mecânicos'],
  ['Patrícia Moraes Cordeiro', 34, 'Fisioterapeuta', 'pragmatico', 'praticar pilates'],
  ['Renato Assis Dantas', 43, 'Serralheiro', 'desconfiado', 'reforçar portões do bairro'],
  ['Simone Alencar Bastos', 50, 'Diretora Escolar', 'estressado', 'planejar reuniões pedagógicas'],
  ['Tadeu Lacerda Brandão', 62, 'Livreiro', 'filosofo', 'debater literatura clássica'],
  ['Valéria Moura Sampaio', 38, 'Corretora de Imóveis', 'extrovertido', 'conhecer cada rua da cidade'],
  ['Wagner Neves Pinheiro', 33, 'Técnico de TI', 'reservado', 'montar servidores caseiros'],
  ['Yara Domingues Serra', 27, 'Bióloga', 'curioso', 'observar pássaros urbanos'],
  ['André Luiz Cavalcanti', 47, 'Padeiro Noturno', 'estressado', 'dormir durante a tarde'],
  ['Beatriz Nobre Esteves', 25, 'Atriz de Teatro', 'sonhador', 'ensaiar monólogos na praça'],
  ['Caio Eduardo Magalhães', 31, 'Carteiro', 'bem_humorado', 'decorar o nome de todos os cachorros da rota'],
  ['Débora Santana Ferraz', 41, 'Arquiteta', 'pragmatico', 'fotografar projetos de urbanismo'],
  ['Emanuel Rocha Bandeira', 55, 'Sapateiro', 'nostalgico', 'consertar botas de couro antigas'],
  ['Fernanda Lima Coutinho', 29, 'Redatora', 'filosofo', 'anotar frases soltas que ouve na rua'],
  ['Gustavo Henrique Matos', 36, 'Bombeiro', 'pragmatico', 'manter preparo físico rigoroso'],
  ['Helena Vidal Carneiro', 60, 'Professora Aposentada', 'nostalgico', 'fazer tricô na varanda'],
  ['Igor Batista Mendonça', 22, 'Skatista e Estudante', 'bem_humorado', 'filmar manobras com os amigos'],
  ['Jéssica Amaral Duarte', 33, 'Farmacêutica', 'reservado', 'cuidar de suculentas em casa'],
  ['Kleber Júnior Vasques', 45, 'Motorista de Ônibus', 'estressado', 'tomar café forte antes do turno'],
  ['Larissa Campos Peixoto', 26, 'Social Media', 'extrovertido', 'descobrir cafeterias novas'],
  ['Marcelo Viana Barreto', 52, 'Açougueiro', 'bem_humorado', 'dar dicas de cortes de carne'],
  ['Natália Franco Ribeiro', 30, 'Musicoterapeuta', 'sonhador', 'tocar flauta transversal'],
  ['Orlando Silveira Costa', 66, 'Ex-Ferroviário', 'nostalgico', 'colecionar fotos antigas da cidade'],
  ['Priscila Andrade Mota', 35, 'Gerente de Banco', 'estressado', 'acompanhar o mercado financeiro'],
  ['Rodrigo Tavares Lopes', 28, 'Cinegrafista', 'curioso', 'gravar documentários de rua'],
  ['Sônia Regina Toledo', 57, 'Feirante', 'extrovertido', 'escolher as melhores frutas da estação'],
  ['Tiago Augusto Rangel', 39, 'Pintor Residencial', 'pragmatico', 'misturar tons de tinta'],
  ['Vanessa Cristina Guedes', 31, 'Advogada Trabalhista', 'desconfiado', 'ler contratos com lupa'],
  ['Wesley Oliveira Paiva', 24, 'Barbeiro Jovem', 'extrovertido', 'ouvir rap nacional enquanto trabalha'],
  ['Zuleide Ferreira Barros', 72, 'Benzedeira e Jardineira', 'filosofo', 'preparar chás de ervas do quintal'],
  ['Adriano Mello Nogueira', 42, 'Pizzaiolo', 'bem_humorado', 'girar massa de pizza no ar'],
  ['Bianca Torres Alencar', 23, 'Estudante de Medicina', 'estressado', 'revisar resumos de anatomia'],
  ['Cláudio Roberto Sena', 59, 'Encanador', 'pragmatico', 'resolver vazamentos difíceis'],
  ['Daniela Castro Pacheco', 34, 'Tradutora', 'reservado', 'ler romances em três idiomas'],
  ['Érico Vinicius Prado', 48, 'Astrônomo Amador', 'sonhador', 'observar a lua com telescópio'],
  ['Flávia Regina Monteiro', 40, 'Artesã', 'nostalgico', 'pintar cerâmicas à mão'],
  ['Gilberto Alves Fonseca', 54, 'Porteiro', 'desconfiado', 'anotar quem entra e sai da quadra'],
  ['Heloísa Martins Braga', 28, 'Bailarina', 'sonhador', 'praticar coreografias contemporâneas'],
  ['Ivanildo Souza Bezerra', 46, 'Pedreiro', 'pragmatico', 'construir churrasqueiras de tijolinho'],
  ['Joana Darc Pereira', 63, 'Costureira de Noivas', 'nostalgico', 'bordar rendas delicadas'],
  ['Kauan Victor Nascimento', 20, 'Estudante de Música', 'curioso', 'testar pedais de guitarra'],
  ['Lúcia Helena Siqueira', 51, 'Assistente Social', 'filosofo', 'ouvir histórias de vida das famílias'],
  ['Matheus Eduardo Cunha', 27, 'Analista de Dados', 'reservado', 'resolver quebra-cabeças lógicos'],
  ['Nádia Cristina Borges', 37, 'Chef de Confeitaria', 'estressado', 'acertar o ponto do caramelo'],
  ['Osvaldo Luiz Teixeira', 68, 'Jornaleiro', 'nostalgico', 'guardar edições históricas de jornais'],
  ['Pâmela Rodrigues Leal', 29, 'Fotógrafa de Casamento', 'extrovertido', 'editar álbuns ouvindo pop'],
  ['Raimundo Nonato Dias', 56, 'Vendedor de Água de Coco', 'bem_humorado', 'fazer amizade com todo mundo que passa'],
  ['Sueli Aparecida Gomes', 49, 'Cozinheira Escolar', 'extrovertido', 'inventar bolos de milho'],
  ['Túlio César Vasconcelos', 33, 'Corredor de Maratona', 'pragmatico', 'cronometrar voltas no quarteirão'],
  ['Verônica Maia Lacerda', 44, 'Curadora de Arte', 'filosofo', 'visitar exposições independentes'],
  ['William Douglas Farias', 30, 'Motoboy', 'desconfiado', 'conhecer todos os atalhos da cidade'],
  ['Xênia Oliveira Barreto', 36, 'Astróloga', 'sonhador', 'estudar mapas astrais e tarô'],
  ['Yuri Alexandre Campos', 25, 'Desenvolvedor Indie', 'curioso', 'prototipar mecânicas de jogos'],
  ['Zélia Maria Cavalcante', 74, 'Avó e Doceira', 'nostalgico', 'fazer compota de figo caseira'],
  ['Arthur Miguel Rezende', 18, 'Estudante Pré-Vestibular', 'estressado', 'fazer simulados cronometrados'],
  ['Bárbara Luiza Ferraz', 32, 'Policial Civil', 'desconfiado', 'analisar padrões de comportamento'],
  ['César Augusto Pinheiro', 47, 'Sommelier de Cafés', 'filosofo', 'conversar sobre torras e origens'],
  ['Diana Beatriz Santana', 26, 'Guia Turística', 'curioso', 'descobrir histórias esquecidas das ruas'],
  ['Emerson Tiago Correia', 38, 'Luthier', 'reservado', 'ajustar violinos e violões antigos'],
  ['Fátima Aparecida Rocha', 61, 'Síndica', 'desconfiado', 'fiscalizar a limpeza da calçada'],
];

export const NPC_PERSONAS: ReadonlyArray<NpcPersona> = RAW_PERSONAS.map((tuple, index) => {
  const [name, age, occupation, profile, hobby] = tuple;
  const id = `npc_${String(index + 1).padStart(3, '0')}`;
  return {
    id,
    name,
    age,
    occupation,
    profile,
    profileLabel: NPC_PROFILE_LABELS[profile],
    hobby,
    appearance: {
      skinHex: SKIN_TONES[(index * 3 + 1) % SKIN_TONES.length]!,
      hairHex: HAIR_COLORS[(index * 5 + 2) % HAIR_COLORS.length]!,
      shirtHex: SHIRT_COLORS[(index * 7 + 3) % SHIRT_COLORS.length]!,
      pantsHex: PANTS_COLORS[(index * 2 + 1) % PANTS_COLORS.length]!,
      accentHex: ACCENT_COLORS[(index * 4 + 1) % ACCENT_COLORS.length]!,
    },
  };
});

export function getPersonaByIndex(index: number): NpcPersona {
  const safe = ((index % NPC_PERSONAS.length) + NPC_PERSONAS.length) % NPC_PERSONAS.length;
  return NPC_PERSONAS[safe]!;
}

const ALL_NPC_PROFILES: ReadonlyArray<NpcProfile> = [
  'extrovertido',
  'reservado',
  'filosofo',
  'estressado',
  'bem_humorado',
  'desconfiado',
  'sonhador',
  'pragmatico',
  'nostalgico',
  'curioso',
];

// 52 Portuguese first names x 53 surnames = 2,756 guaranteed-unique combinations
// (all 100 curated RAW_PERSONAS have 3-word names, so zero overlap with NPC_PERSONAS)
const PROCEDURAL_FIRST_NAMES: ReadonlyArray<string> = [
  'Amanda', 'Antônio', 'Aparecida', 'Augusto', 'Breno', 'Bruna', 'Caetano', 'Carolina',
  'Cauã', 'Cecília', 'Cíntia', 'Cristiane', 'Davi', 'Denise', 'Diogo', 'Elisa',
  'Enzo', 'Estela', 'Evelyn', 'Fábio', 'Flávio', 'Francisco', 'Gabriel', 'Giovana',
  'Guilherme', 'Hélio', 'Hugo', 'Iara', 'Ismael', 'Júlia', 'Lauro', 'Letícia',
  'Lívia', 'Lorena', 'Luana', 'Luan', 'Manuela', 'Marcos', 'Mateus', 'Maurício',
  'Melissa', 'Miguel', 'Milena', 'Murilo', 'Nélson', 'Otávia', 'Pedro', 'Raquel',
  'Regina', 'Ricardo', 'Rogério', 'Vitória',
];

const PROCEDURAL_SURNAMES: ReadonlyArray<string> = [
  'Albuquerque', 'Almeida', 'Amorim', 'Andrade', 'Antunes', 'Araújo', 'Assunção', 'Azevedo',
  'Barbosa', 'Barros', 'Batista', 'Bezerra', 'Borges', 'Braga', 'Brito', 'Cabral',
  'Caldeira', 'Camargo', 'Cardoso', 'Carvalho', 'Castro', 'Cavalcante', 'Coelho', 'Correia',
  'Costa', 'Cruz', 'Cunha', 'Dantas', 'Dias', 'Duarte', 'Farias', 'Fernandes',
  'Ferreira', 'Figueiredo', 'Fonseca', 'Freitas', 'Furtado', 'Gomes', 'Guedes', 'Guimarães',
  'Lacerda', 'Leite', 'Lima', 'Lopes', 'Macedo', 'Machado', 'Magalhães', 'Martins',
  'Medeiros', 'Mendes', 'Monteiro', 'Moraes', 'Moreira',
];

const PROCEDURAL_MIDDLE_NAMES: ReadonlyArray<string> = [
  'Silva', 'Santos', 'Oliveira', 'Souza', 'Pereira', 'Rocha', 'Nunes', 'Ribeiro',
];

const PROCEDURAL_OCCUPATIONS: ReadonlyArray<string> = [
  'Professor de Matemática', 'Enfermeira de Posto', 'Técnico de Manutenção', 'Vendedora de Loja',
  'Motorista de Van', 'Estudante Universitário', 'Contadora Autônoma', 'Auxiliar Administrativo',
  'Cozinheira de Restaurante', 'Marceneiro', 'Jardineiro Urbano', 'Atendente de Padaria',
  'Analista de Sistemas', 'Fisioterapeuta', 'Fotógrafo Freelancer', 'Artesã de Bairro',
  'Mecânico Automotivo', 'Eletricista Predial', 'Cabeleireira', 'Barbeiro',
  'Entregador de Bicicleta', 'Bibliotecário', 'Farmacêutica', 'Recepcionista de Clínica',
  'Vendedor de Feira', 'Costureira', 'Designer de Interiores', 'Pedreiro',
  'Pintor de Fachadas', 'Músico de Barzinho', 'Florista', 'Aposentado',
  'Comerciante Local', 'Corretor de Seguros', 'Técnica de Enfermagem', 'Veterinário',
];

const PROCEDURAL_HOBBIES: ReadonlyArray<string> = [
  'caminhar pelo parque ao entardecer', 'cultivar temperos na janela',
  'ouvir rádio antigo na varanda', 'fazer palavras cruzadas no café',
  'colecionar vinis clássicos', 'fotografar o pôr do sol nas pontes',
  'testar receitas de bolo caseiro', 'pedalar pelas avenidas da cidade',
  'ler romances policiais', 'jogar xadrez na praça',
  'cuidar das plantas do jardim', 'desenhar paisagens da serra',
  'consertar aparelhos antigos', 'acompanhar campeonatos de futebol',
  'conversar com os vizinhos no portão', 'tocar violão nos fins de semana',
  'fazer trilhas perto da floresta', 'pintar telas em aquarela',
  'cozinhar massas artesanais', 'visitar a feira de domingo',
  'escrever crônicas do cotidiano', 'observar pássaros no parque',
  'correr cedo pelas calçadas', 'montar quebra-cabeças gigantes',
  'fazer artesanato em madeira', 'experimentar cafés especiais',
  'colecionar cartões-postais antigos', 'praticar alongamento ao ar livre',
  'assistir filmes clássicos à noite', 'estudar história local',
  'fazer crochê na sala', 'pescar nos fins de semana no rio',
];

const PROCEDURAL_NAME_COMBOS = PROCEDURAL_FIRST_NAMES.length * PROCEDURAL_SURNAMES.length;
// 1097 is prime and coprime to 52 * 53 = 2756
const PROCEDURAL_NAME_STRIDE = 1097;

/**
 * Deterministically generates a unique procedural NpcPersona for index >= 100
 * (ID format `npc_0101`, `npc_0102`, ...), using seeded PRNG and bijective
 * name permutation over rich Portuguese pools. Zero `Math.random()`.
 */
export function generateProceduralPersona(seedHash: number, index: number): NpcPersona {
  const finiteSeed = Number.isFinite(seedHash) ? Math.trunc(seedHash) : 0;
  const finiteIndex = Number.isFinite(index) ? Math.floor(index) : NPC_PERSONAS.length;
  const safeIndex = Math.max(NPC_PERSONAS.length, finiteIndex);
  const procIdx = safeIndex - NPC_PERSONAS.length;
  const rng = createPrng(hashCoords(finiteSeed ^ 0x4b7d, safeIndex, 17));

  const startOffset =
    ((finiteSeed % PROCEDURAL_NAME_COMBOS) + PROCEDURAL_NAME_COMBOS) % PROCEDURAL_NAME_COMBOS;
  const cycle = Math.floor(procIdx / PROCEDURAL_NAME_COMBOS);
  const slot = (startOffset + (procIdx % PROCEDURAL_NAME_COMBOS) * PROCEDURAL_NAME_STRIDE) % PROCEDURAL_NAME_COMBOS;
  const firstName = PROCEDURAL_FIRST_NAMES[Math.floor(slot / PROCEDURAL_SURNAMES.length)]!;
  const surname = PROCEDURAL_SURNAMES[slot % PROCEDURAL_SURNAMES.length]!;
  const name =
    cycle === 0
      ? `${firstName} ${surname}`
      : `${firstName} ${PROCEDURAL_MIDDLE_NAMES[(cycle - 1) % PROCEDURAL_MIDDLE_NAMES.length]!} ${surname}`;

  const age = 18 + Math.floor(rng() * 58); // 18..75
  const profile = ALL_NPC_PROFILES[Math.floor(rng() * ALL_NPC_PROFILES.length)]!;
  const occupation = PROCEDURAL_OCCUPATIONS[Math.floor(rng() * PROCEDURAL_OCCUPATIONS.length)]!;
  const hobby = PROCEDURAL_HOBBIES[Math.floor(rng() * PROCEDURAL_HOBBIES.length)]!;

  const id = `npc_${String(safeIndex + 1).padStart(4, '0')}`;

  return {
    id,
    name,
    age,
    occupation,
    profile,
    profileLabel: NPC_PROFILE_LABELS[profile],
    hobby,
    appearance: {
      skinHex: SKIN_TONES[Math.floor(rng() * SKIN_TONES.length)]!,
      hairHex: HAIR_COLORS[Math.floor(rng() * HAIR_COLORS.length)]!,
      shirtHex: SHIRT_COLORS[Math.floor(rng() * SHIRT_COLORS.length)]!,
      pantsHex: PANTS_COLORS[Math.floor(rng() * PANTS_COLORS.length)]!,
      accentHex: ACCENT_COLORS[Math.floor(rng() * ACCENT_COLORS.length)]!,
    },
  };
}

/**
 * Returns the curated persona for indices 0..99 (`npc_001`..`npc_100`) and a
 * deterministic procedural persona (`npc_0101`+) for indices >= 100.
 */
export function getResidentPersona(seedHash: number, index: number): NpcPersona {
  const finiteIndex = Number.isFinite(index) ? Math.floor(index) : 0;
  const safeIndex = Math.max(0, finiteIndex);
  if (safeIndex < NPC_PERSONAS.length) {
    return NPC_PERSONAS[safeIndex]!;
  }
  return generateProceduralPersona(seedHash, safeIndex);
}
