// Sugestão de resposta com IA (v0.7.74). Funções PURAS: sem rede, sem chrome, sem DOM, sem timers.
//
// O atendente liga a opção (aba Dados) e, se o admin também ligou no servidor, um botão "Sugerir resposta" aparece na conversa aberta.
// Ao clicar, as últimas mensagens que JÁ estão na tela (até 12) vão ao CRM (zapIa.sugerirResposta), a IA devolve 1 ou 2 textos e o
// atendente decide: [Usar] só COLOCA o texto na caixa. Nada é enviado: quem revisa e aperta o envio é a pessoa.
//
// Privacidade: antes de sair do navegador, CPF, CNPJ, telefone, e-mail e chave PIX viram marcas ([CPF], [número]...). O servidor
// faz a mesma limpeza de novo (defesa em profundidade) e nunca registra o conteúdo.

/** Mesmos limites do servidor (server/lib/zapIaResposta.ts). */
export const MAX_MENSAGENS = 12;
export const MAX_TEXTO_MENSAGEM = 600;
export const MAX_NOME = 40;
export const MAX_ESTILO = 600;

/** [Outra]: no máximo 3 novos pedidos por conversa a cada 10 minutos (o primeiro pedido não conta). */
export const MAX_OUTRAS = 3;
export const JANELA_OUTRA_MS = 10 * 60_000;
/** O estado "o admin ligou?" vale 1 hora no service worker; o content script só pergunta de novo depois deste tempo. */
export const VALIDADE_ESTADO_ADMIN_MS = 60 * 60_000;
/** Se a consulta ao servidor falhou, não tenta de novo antes disto (sem insistir). */
export const ESPERA_APOS_FALHA_MS = 10 * 60_000;

/** Registro local de usos: no máximo isto, e só os dos últimos 90 dias. */
export const MAX_USOS = 300;
export const VALIDADE_USOS_MS = 90 * 24 * 3_600_000;

// ── Textos da tela (ficam aqui para o código do WhatsApp não falar em envio) ─────────────────────────────

export const TEXTOS = {
  botao: 'Sugerir resposta',
  carregando: 'Pensando em uma resposta...',
  aviso: 'Sugestão da IA: revise antes de enviar.',
  usar: 'Usar',
  outra: 'Outra',
  fechar: 'Fechar',
  caixaTemTexto: 'A caixa já tem texto. O que fazer com a sugestão?',
  substituir: 'Substituir',
  adicionar: 'Adicionar',
  cancelar: 'Cancelar',
  colocada: 'Texto colocado na caixa. Confira, edite se precisar e aperte Enter só se estiver certo.',
  semCaixa: 'Abra uma conversa para usar a sugestão.',
  semMensagemDoCliente: 'Não achei mensagem do cliente na tela para responder.',
  limiteOutra: 'Você já pediu 3 outras sugestões nesta conversa. Tente de novo em alguns minutos.',
  semLogin: 'Entre no CRM (aba Dados) para usar a sugestão de resposta.',
  desligadaPeloAdmin: 'A sugestão de resposta com IA está desligada pelo administrador.',
  indisponivel: 'A IA está indisponível agora. Tente de novo mais tarde; nada foi enviado.',
  limiteDiario: 'Limite diário de sugestões atingido. Volta a liberar amanhã.',
  insegura: 'A IA não gerou uma sugestão segura. Escreva a resposta você mesmo.',
  generico: 'Não consegui pedir a sugestão agora. Nada foi enviado.',
} as const;

export const AJUDA_DADOS = [
  'Quando ligada, aparece o botão "Sugerir resposta" na conversa aberta (só se o administrador também ligou no CRM).',
  'Ao clicar, um trecho recente da conversa vai para a IA pelo CRM, sem CPF, CNPJ, telefone nem e-mail.',
  'A IA só sugere um texto: nada é enviado sozinho, e você revisa antes de apertar Enter.',
] as const;

// ── Limpeza de dados pessoais (mesma regra do servidor) ──────────────────────────────────────────────────

const RX_EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;
const RX_CNPJ = /\b\d{2}\s?\.?\s?\d{3}\s?\.?\s?\d{3}\s?[/\\]?\s?\d{4}\s?-?\s?\d{2}\b/g;
const RX_CPF = /\b\d{3}\s?\.?\s?\d{3}\s?\.?\s?\d{3}\s?-?\s?\d{2}\b/g;
const RX_UUID = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
const RX_CHAVE = /\b(chave(?:\s+pix)?|pix)\s*(?:[:=-]|é|e)?\s*([^\s,;]{4,})/gi;
const RX_DIGITOS = /\+?\(?\d(?:[\d\s().\-/]*\d)?/g;

/**
 * CPF, CNPJ, telefone, e-mail, chave PIX e qualquer sequência com 8+ dígitos viram marcas. Números curtos (quantidade, "25 kg")
 * ficam, porque a IA precisa deles para responder.
 */
export function limparDadosPessoais(texto: string): string {
  return texto
    .replace(RX_EMAIL, '[e-mail]')
    .replace(RX_UUID, '[chave pix]')
    .replace(RX_CNPJ, '[CNPJ]')
    .replace(RX_CPF, '[CPF]')
    .replace(RX_CHAVE, (todo, rotulo: string, token: string) => (token.includes('@') || token.replace(/\D/g, '').length >= 6 || token.length >= 20 ? `${rotulo} [chave pix]` : todo))
    .replace(RX_DIGITOS, (m) => (m.replace(/\D/g, '').length >= 8 ? '[número]' : m));
}

function limparTexto(texto: string, max: number): string {
  const t = limparDadosPessoais(texto).replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

/** Só o primeiro nome (letras). Nome que traz número (contato salvo só com o telefone) ou marca de dado pessoal vira vazio. */
export function primeiroNomeDe(nome: string): string {
  const primeiro = nome.trim().split(/\s+/)[0] ?? '';
  if (/[\d@+]/.test(primeiro) || limparDadosPessoais(primeiro) !== primeiro) return '';
  return primeiro.replace(/[^\p{L}'-]/gu, '').slice(0, MAX_NOME);
}

// ── Pedido ao servidor ──────────────────────────────────────────────────────────────────────────────────

export interface MensagemLida {
  de: 'eu' | 'cliente';
  texto: string;
}

export interface MensagemParaIa {
  de: 'cliente' | 'nos';
  texto: string;
}

export interface PedidoSugestao {
  mensagens: MensagemParaIa[];
  primeiroNome?: string;
  /** O jeito de escrever do dono (aba Follow-up). As Orientações para a IA o serviço junta sozinho. */
  estilo?: string;
}

/** As últimas 12 mensagens, limpas, de "eu" para "nos". Mensagem sem texto (foto, áudio) vira "[mídia]". */
export function prepararMensagens(lidas: ReadonlyArray<MensagemLida>): MensagemParaIa[] {
  return lidas.slice(-MAX_MENSAGENS).map((m) => ({ de: m.de === 'eu' ? 'nos' : 'cliente', texto: limparTexto(m.texto, MAX_TEXTO_MENSAGEM) || '[mídia]' }));
}

/** Há alguma mensagem do cliente para responder? Sem isso o botão não pede nada à IA. */
export function temMensagemDoCliente(lidas: ReadonlyArray<MensagemLida>): boolean {
  return lidas.some((m) => m.de === 'cliente' && m.texto.trim() !== '');
}

export function montarPedido(lidas: ReadonlyArray<MensagemLida>, nomeDoContato: string, estilo: string): PedidoSugestao {
  const nome = primeiroNomeDe(nomeDoContato);
  const est = limparTexto(estilo, MAX_ESTILO);
  return { mensagens: prepararMensagens(lidas), ...(nome !== '' ? { primeiroNome: nome } : {}), ...(est !== '' ? { estilo: est } : {}) };
}

// ── Limite de "Outra" ───────────────────────────────────────────────────────────────────────────────────

/** Pedidos de "Outra" ainda dentro da janela de 10 min. */
export function outrasRecentes(pedidos: ReadonlyArray<number>, agora: number): number[] {
  return pedidos.filter((t) => agora - t < JANELA_OUTRA_MS);
}

export function podePedirOutra(pedidos: ReadonlyArray<number>, agora: number): boolean {
  return outrasRecentes(pedidos, agora).length < MAX_OUTRAS;
}

// ── Estado "o admin ligou?" (cache de 1 hora no service worker) ─────────────────────────────────────────

export interface EstadoAdminGuardado {
  ligado: boolean;
  /** Quando a consulta deu certo. */
  em: number;
  /** Última tentativa (certa ou errada). */
  tentativaEm: number;
}

export function normalizarEstadoAdmin(v: unknown): EstadoAdminGuardado | null {
  if (typeof v !== 'object' || v === null) return null;
  const o = v as Record<string, unknown>;
  const num = (x: unknown): number => (typeof x === 'number' && Number.isFinite(x) && x >= 0 ? x : 0);
  if (typeof o.ligado !== 'boolean') return null;
  return { ligado: o.ligado, em: num(o.em), tentativaEm: num(o.tentativaEm) };
}

/** Pode usar o estado guardado sem ir à rede? Vale 1 hora; depois de uma falha, espera 10 min antes de tentar de novo. */
export function estadoAdminValeSemRede(g: EstadoAdminGuardado | null, agora: number): 'usar' | 'esperar' | 'consultar' {
  if (g && g.em > 0 && agora - g.em < VALIDADE_ESTADO_ADMIN_MS) return 'usar';
  if (g && g.tentativaEm > g.em && agora - g.tentativaEm < ESPERA_APOS_FALHA_MS) return 'esperar';
  return 'consultar';
}

// ── Erros em português claro ────────────────────────────────────────────────────────────────────────────

export type MotivoFalha = 'desligada' | 'indisponivel' | 'limite' | 'insegura' | 'sessao' | 'rede' | 'outro';

export interface ErroSimples {
  tipo: string;
  mensagem: string;
  status?: number;
}

/** Erro do CRM (tRPC) → motivo + frase para a tela. A mensagem do servidor só é usada quando é a nossa conhecida. */
export function traduzirErro(e: ErroSimples): { motivo: MotivoFalha; mensagem: string } {
  const msg = e.mensagem ?? '';
  if (e.tipo === 'nao-autenticado' || e.tipo === 'credenciais' || e.tipo === 'ip') return { motivo: 'sessao', mensagem: TEXTOS.semLogin };
  if (e.tipo === 'rede') return { motivo: 'rede', mensagem: msg || TEXTOS.generico };
  if (e.status === 422 || /sugest[aã]o segura/i.test(msg)) return { motivo: 'insegura', mensagem: TEXTOS.insegura };
  if (e.tipo === 'proibido' && /desligada/i.test(msg)) return { motivo: 'desligada', mensagem: TEXTOS.desligadaPeloAdmin };
  if (e.status === 429 || e.tipo === 'limite') return { motivo: 'limite', mensagem: /limite di[aá]rio/i.test(msg) ? TEXTOS.limiteDiario : 'Muitos pedidos seguidos. Espere alguns minutos.' };
  if (e.status === 503 || /IA est[aá] indispon[ií]vel/i.test(msg)) return { motivo: 'indisponivel', mensagem: TEXTOS.indisponivel };
  return { motivo: 'outro', mensagem: TEXTOS.generico };
}

// ── Configuração local e registro de usos ───────────────────────────────────────────────────────────────

export type ResultadoUso = 'usou' | 'descartou';

export interface UsoSugestao {
  /** Quando a sugestão foi usada ou descartada (epoch ms). */
  em: number;
  /** Chave da conversa (a mesma das sugestões com um clique), nunca o telefone. */
  contato: string;
  resultado: ResultadoUso;
}

export interface ConfigSugestaoIa {
  /** Opção do atendente. Padrão: DESLIGADA. */
  ligada: boolean;
  usos: UsoSugestao[];
}

export function configSugestaoIaPadrao(): ConfigSugestaoIa {
  return { ligada: false, usos: [] };
}

export function normalizarConfigSugestaoIa(v: unknown): ConfigSugestaoIa {
  if (typeof v !== 'object' || v === null) return configSugestaoIaPadrao();
  const o = v as Record<string, unknown>;
  const usos: UsoSugestao[] = [];
  for (const u of Array.isArray(o.usos) ? o.usos : []) {
    if (typeof u !== 'object' || u === null) continue;
    const x = u as Record<string, unknown>;
    if (typeof x.em !== 'number' || !Number.isFinite(x.em) || typeof x.contato !== 'string' || x.contato.length === 0 || x.contato.length > 300) continue;
    if (x.resultado !== 'usou' && x.resultado !== 'descartou') continue;
    usos.push({ em: x.em, contato: x.contato, resultado: x.resultado });
  }
  return { ligada: o.ligada === true, usos: usos.slice(-MAX_USOS) };
}

/** Acrescenta um uso e poda (90 dias, no máximo 300). */
export function registrarUso(cfg: ConfigSugestaoIa, uso: UsoSugestao, agora: number): ConfigSugestaoIa {
  const dentro = [...cfg.usos, uso].filter((u) => agora - u.em < VALIDADE_USOS_MS);
  return { ...cfg, usos: dentro.slice(-MAX_USOS) };
}

export interface ResumoUsos {
  total: number;
  usadas: number;
  descartadas: number;
}

export function resumirUsos(cfg: ConfigSugestaoIa, agora: number, dias = 30): ResumoUsos {
  const limite = agora - dias * 24 * 3_600_000;
  const recentes = cfg.usos.filter((u) => u.em >= limite);
  const usadas = recentes.filter((u) => u.resultado === 'usou').length;
  return { total: recentes.length, usadas, descartadas: recentes.length - usadas };
}

/** Junta duas configurações (restauração de backup, modo "mesclar"): mantém a opção atual e une os usos sem repetir. */
export function mesclarConfigSugestaoIa(atual: ConfigSugestaoIa, vindo: ConfigSugestaoIa): ConfigSugestaoIa {
  const chave = (u: UsoSugestao): string => `${u.em}|${u.contato}|${u.resultado}`;
  const vistos = new Set(atual.usos.map(chave));
  const todos = [...atual.usos, ...vindo.usos.filter((u) => !vistos.has(chave(u)))].sort((a, b) => a.em - b.em);
  return { ligada: atual.ligada, usos: todos.slice(-MAX_USOS) };
}
