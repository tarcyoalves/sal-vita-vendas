// "Webmail com o nome da empresa" (dono, 29/11/2026): um Gmail/Hotmail do cadastro da Receita conta
// como caixa da LOJA (e não e-mail pessoal) quando o endereço traz uma palavra própria do nome da
// empresa — ex.: emporiodosertao@… para "Empório do Sertão". Função pura, testada em
// tests/sales-webmail-nome.test.ts.
//
// O risco é nome de pessoa: firma individual e MEI usam o nome do dono como razão social ("MARIA DA
// SILVA 12345678900"), e mariasilva@… é e-mail pessoal. Por isso: (1) razão social com CPF no fim é
// ignorada; (2) palavras que são nomes ou sobrenomes comuns no Brasil nunca contam; (3) palavras
// genéricas (ltda, comércio, produtos, natural, mercado…) nunca contam. É heurística: a aprovação do
// dono lote a lote (modo REVIEW) continua sendo a última trava.

/** Palavras que não identificam uma empresa: forma jurídica, ramo genérico, conectivos. */
const GENERICAS = new Set([
  'ltda', 'eireli', 'epp', 'me', 'mei', 'sociedade', 'limitada', 'empresa', 'empresarial', 'grupo', 'companhia',
  'comercio', 'comercial', 'comerciante', 'varejo', 'varejista', 'atacado', 'atacadista', 'distribuidora',
  'distribuicao', 'industria', 'industrial', 'servicos', 'servico', 'produtos', 'produto', 'alimentos',
  'alimenticios', 'alimentacao', 'natural', 'naturais', 'mercado', 'mercadinho', 'supermercado', 'minimercado',
  'loja', 'lojas', 'casa', 'brasil', 'brasileira', 'nordeste', 'nordestina', 'filho', 'filhos', 'junior',
  'neto', 'netos', 'sobrinho', 'irmaos', 'express', 'center', 'shop', 'store', 'online', 'delivery', 'geral',
  'nacional', 'regional', 'central', 'novo', 'nova', 'bom', 'boa', 'melhor', 'santa', 'santo', 'sao',
]);

/**
 * Nomes e sobrenomes muito comuns no Brasil (sem acento, minúsculos, 4+ letras). Não pretende ser
 * completa: o que escapar daqui passa pela aprovação do dono.
 */
const NOMES_PESSOA = new Set([
  // nomes masculinos
  'jose', 'joao', 'antonio', 'francisco', 'carlos', 'paulo', 'pedro', 'lucas', 'luiz', 'luis', 'marcos',
  'gabriel', 'rafael', 'daniel', 'marcelo', 'bruno', 'eduardo', 'felipe', 'raimundo', 'rodrigo', 'manoel',
  'manuel', 'mateus', 'matheus', 'andre', 'fernando', 'fabio', 'leonardo', 'gustavo', 'guilherme', 'leandro',
  'tiago', 'thiago', 'anderson', 'ricardo', 'marcio', 'jorge', 'sebastiao', 'alexandre', 'roberto', 'edson',
  'diego', 'vitor', 'victor', 'sergio', 'claudio', 'geraldo', 'adriano', 'luciano', 'julio', 'renato', 'alex',
  'vinicius', 'rogerio', 'samuel', 'ronaldo', 'mario', 'flavio', 'igor', 'douglas', 'davi', 'david',
  'jefferson', 'cicero', 'miguel', 'robson', 'mauricio', 'danilo', 'henrique', 'caio', 'reginaldo', 'joaquim',
  'benedito', 'gilberto', 'marco', 'alan', 'nelson', 'cristiano', 'elias', 'wilson', 'valdir', 'emerson',
  'luan', 'renan', 'severino', 'fabricio', 'mauro', 'jonas', 'gilmar', 'jean', 'fabiano', 'wesley', 'diogo',
  'adilson', 'jair', 'alessandro', 'everton', 'osvaldo', 'gilson', 'willian', 'william', 'joel', 'silvio',
  'helio', 'maicon', 'reinaldo', 'pablo', 'artur', 'arthur', 'vagner', 'wagner', 'valter', 'walter', 'celso',
  'ivan', 'cleiton', 'vanderlei', 'vicente', 'milton', 'domingos', 'sandro', 'moises', 'edilson', 'ademir',
  'adao', 'evandro', 'cesar', 'valmir', 'murilo', 'juliano', 'edvaldo', 'ailton', 'breno', 'nicolas', 'ruan',
  'alberto', 'rubens', 'nilton', 'augusto', 'cleber', 'osmar', 'nilson', 'hugo', 'otavio', 'erivaldo',
  'josue', 'isaac', 'israel', 'abraao', 'damiao', 'cosme', 'heitor', 'enzo', 'bernardo', 'lorenzo',
  'benjamin', 'theo', 'emanuel', 'italo', 'kaio', 'kauan', 'yuri', 'jonathan', 'wellington', 'washington',
  'ednaldo', 'genivaldo', 'josivaldo', 'valdemir', 'aldo', 'alcides', 'amaro', 'arnaldo', 'aurelio',
  'benicio', 'cassio', 'cristovao', 'deivid', 'denis', 'dimas', 'edmilson', 'eliseu', 'erick', 'eric',
  'everaldo', 'expedito', 'fausto', 'gean', 'gerson', 'gildo', 'givaldo', 'haroldo', 'humberto', 'inacio',
  'janio', 'jeferson', 'joilson', 'josias', 'juscelino', 'leonel', 'lindomar', 'marcone', 'marlon', 'messias',
  'nivaldo', 'orlando', 'pascoal', 'raul', 'romario', 'ronaldo', 'saulo', 'sidney', 'tarcisio', 'valdeci',
  'zacarias', 'zeca',
  // nomes femininos
  'maria', 'josefa', 'francisca', 'antonia', 'adriana', 'juliana', 'marcia', 'fernanda', 'patricia', 'aline',
  'sandra', 'camila', 'amanda', 'bruna', 'jessica', 'leticia', 'julia', 'luciana', 'vanessa', 'mariana',
  'gabriela', 'vera', 'vitoria', 'larissa', 'claudia', 'beatriz', 'luana', 'rita', 'sonia', 'renata',
  'eliane', 'simone', 'natalia', 'cristiane', 'carla', 'debora', 'rosangela', 'jaqueline', 'rosa', 'daniela',
  'aparecida', 'marlene', 'terezinha', 'tereza', 'teresa', 'raimunda', 'andreia', 'fabiana', 'lucia',
  'raquel', 'angela', 'rafaela', 'joana', 'luzia', 'elaine', 'daniele', 'danielle', 'regina', 'daiane',
  'suelen', 'alessandra', 'isabel', 'isabela', 'isabella', 'bianca', 'lais', 'thais', 'tatiane', 'priscila',
  'rosana', 'sabrina', 'lorena', 'helena', 'alice', 'laura', 'valentina', 'sophia', 'sofia', 'manuela',
  'giovanna', 'heloisa', 'livia', 'cecilia', 'clara', 'carolina', 'yasmin', 'marta', 'martha', 'ivone',
  'ivonete', 'edna', 'eliana', 'silvana', 'solange', 'vania', 'denise', 'monica', 'gloria', 'graca', 'gracas',
  'socorro', 'fatima', 'conceicao', 'lourdes', 'penha', 'dalva', 'neide', 'nilda', 'zilda', 'irene',
  'iracema', 'jandira', 'joelma', 'josiane', 'karla', 'katia', 'kelly', 'lidiane', 'lilian', 'lucilene',
  'madalena', 'margarida', 'michele', 'michelle', 'miriam', 'nadia', 'noemia', 'odete', 'paula', 'quiteria',
  'rejane', 'roberta', 'rosilene', 'rosimeire', 'sheila', 'silvia', 'suzana', 'tania', 'valeria', 'viviane',
  'zuleide', 'edileuza', 'genilda', 'jaciara', 'maiara', 'mayara', 'nayara', 'tais', 'ana', 'anna',
  // sobrenomes
  'silva', 'santos', 'oliveira', 'souza', 'sousa', 'rodrigues', 'ferreira', 'alves', 'pereira', 'lima',
  'gomes', 'costa', 'ribeiro', 'martins', 'carvalho', 'almeida', 'lopes', 'soares', 'fernandes', 'vieira',
  'barbosa', 'rocha', 'dias', 'nascimento', 'andrade', 'moreira', 'nunes', 'marques', 'machado', 'mendes',
  'freitas', 'cardoso', 'ramos', 'goncalves', 'santana', 'teixeira', 'araujo', 'cavalcante', 'cavalcanti',
  'melo', 'mello', 'bezerra', 'moura', 'cunha', 'castro', 'campos', 'pinto', 'monteiro', 'batista',
  'correia', 'correa', 'farias', 'faria', 'medeiros', 'queiroz', 'holanda', 'maia', 'xavier', 'nogueira',
  'sales', 'salles', 'braga', 'morais', 'moraes', 'paiva', 'siqueira', 'leite', 'tavares', 'pires', 'rezende',
  'resende', 'aguiar', 'borges', 'brito', 'vasconcelos', 'guimaraes', 'miranda', 'duarte', 'fonseca',
  'figueiredo', 'macedo', 'reis', 'viana', 'vianna', 'coelho', 'peixoto', 'rabelo', 'rebelo', 'magalhaes',
  'albuquerque', 'barros', 'bastos', 'brandao', 'camara', 'caldas', 'coutinho', 'diniz', 'dantas', 'esteves',
  'fagundes', 'feitosa', 'florencio', 'frota', 'galvao', 'garcia', 'gusmao', 'jesus', 'lacerda', 'leal',
  'lins', 'lobo', 'lucena', 'luna', 'matos', 'mattos', 'meireles', 'menezes', 'mesquita', 'montenegro',
  'neves', 'novais', 'pacheco', 'patricio', 'pessoa', 'pimentel', 'pinheiro', 'porto', 'prado', 'quintela',
  'rangel', 'rios', 'romero', 'sampaio', 'serra', 'simoes', 'tome', 'torres', 'trindade', 'valente', 'vale',
  'vidal', 'vilar', 'aquino', 'avelino', 'bandeira', 'benevides', 'bento', 'calado', 'cabral', 'carneiro',
  'chaves', 'cordeiro', 'cruz', 'damasceno', 'domingues', 'evangelista', 'farias', 'franca', 'freire',
  'gadelha', 'gurgel', 'jales', 'ladislau', 'linhares', 'loureiro', 'marinho', 'moreno', 'nobrega', 'onofre',
  'paixao', 'pontes', 'portela', 'quirino', 'rolim', 'rosado', 'sarmento', 'saraiva', 'severo', 'tabosa',
  'targino', 'veras', 'vital',
]);

/** Minúsculo, sem acento, só letras e espaços. */
function normalizar(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z]+/g, ' ').trim();
}

/** Razão social de firma individual/MEI: termina com o CPF do dono (11 dígitos). */
export function razaoSocialComCpf(razao: string | null | undefined): boolean {
  return /\d{11}\s*$/.test((razao ?? '').trim());
}

/** Palavras do nome que identificam a empresa: 4+ letras, nem genéricas, nem nome de pessoa. */
export function palavrasProprias(nome: string | null | undefined): string[] {
  return [...new Set(normalizar(nome ?? '').split(' ').filter((p) => p.length >= 4 && !GENERICAS.has(p) && !NOMES_PESSOA.has(p)))];
}

/**
 * O endereço (parte antes do @) traz uma palavra própria do nome fantasia ou da razão social?
 * `nomes` = [nome fantasia, razão social]. Razão social com CPF no fim (MEI) é ignorada.
 */
export function emailTemNomeDaEmpresa(email: string, nomes: readonly (string | null | undefined)[]): boolean {
  const local = normalizar((email.split('@')[0] ?? '')).replace(/ /g, '');
  if (!local) return false;
  const palavras = nomes.filter((n) => !razaoSocialComCpf(n)).flatMap((n) => palavrasProprias(n));
  return palavras.some((p) => local.includes(p));
}
