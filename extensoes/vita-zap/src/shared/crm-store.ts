// Formato dos dados do CRM no armazenamento: chaves, valores padrão e sanitização (o que vem do
// storage ou de um arquivo importado só entra se tiver forma válida). Quem LÊ e GRAVA é o
// repositório (repositorio-local.ts): este arquivo não acessa o storage.

import { limparPreviaDeIcones } from './previa-icones';
import { normalizarTelefone } from './telefone';
import { CORES_ETIQUETA, ehFase, type CarteiraContato, type PendenciaEtiquetas, type PendenciaFunil, type RecusaFunil, type ResponsavelFunil, type AbaId, type AbaPersonalizada, type AcaoPendente, type ConfigCrm, type Contato, type Conversa, type DadosCrm, type Etiqueta, type Lembrete, type Nota, type RespostaRapida } from './crm-tipos';
import { grupoInicial, sanearGrupos } from './grupos-etiqueta';
import { novoId } from './id';
import { normalizarConfigSugestoes } from './sugestoes';

export { novoId };

export const CHAVES = {
  contatos: 'vz.contatos',
  conversas: 'vz.conversas',
  etiquetas: 'vz.etiquetas',
  lembretes: 'vz.lembretes',
  respostas: 'vz.respostas',
  config: 'vz.config',
} as const;

export type Colecao = keyof typeof CHAVES;

/** Pedido "abrir a conversa e colar o rascunho", gravado pelo service worker/painel e consumido pelo content script. */
export const CHAVE_ACAO_PENDENTE = 'vz.acaoPendente';

export const CONFIG_PADRAO: ConfigCrm = { aba: 'todas', diasSemResposta: null, filtroEtiquetas: [], barraSuperior: true, ocultarGrupos: false, abasOcultas: [], abasMostradas: [], abasPersonalizadas: [], abasVistas: {} };

export const COLECOES = Object.keys(CHAVES) as Colecao[];

export function dadosVazios(): DadosCrm {
  return { contatos: {}, conversas: {}, etiquetas: [], lembretes: [], respostas: [], config: { ...CONFIG_PADRAO } };
}

export function ehAcaoPendente(v: unknown): v is AcaoPendente {
  return typeof v === 'object' && v !== null && (v as AcaoPendente).tipo === 'abrirConversa' && typeof (v as AcaoPendente).nome === 'string' && typeof (v as AcaoPendente).ts === 'number';
}

// ── Sanitização (leitura do storage e da importação) ─────────────────────────

function obj(v: unknown): Record<string, unknown> | null {
  return typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

const str = (v: unknown, max = 5000): string | null => (typeof v === 'string' ? v.slice(0, max) : null);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

function sanearNota(v: unknown): Nota | null {
  const o = obj(v);
  const id = str(o?.id, 80);
  const texto = str(o?.texto);
  const criadaEm = num(o?.criadaEm);
  if (!o || !id || texto == null || criadaEm == null) return null;
  const editadaEm = num(o.editadaEm);
  const autor = str(o.autor, 120);
  return { id, texto, criadaEm, ...(editadaEm != null ? { editadaEm } : {}), ...(autor ? { autor } : {}) };
}

function sanearResponsavel(v: unknown): ResponsavelFunil | null {
  const o = obj(v);
  if (!o || typeof o.meu !== 'boolean') return null;
  const userId = num(o.userId);
  const nome = str(o.nome, 200);
  return { userId, nome: nome && nome.trim() !== '' ? nome : null, meu: o.meu };
}

function sanearPendencia(v: unknown): PendenciaFunil | null {
  const o = obj(v);
  const antes = obj(o?.antes);
  const desde = num(o?.desde);
  if (!o || !antes || desde == null) return null;
  if (o.fase !== null && !ehFase(o.fase)) return null;
  const dataValida = (x: unknown): string | undefined => (typeof x === 'string' && x.length <= 40 && !Number.isNaN(Date.parse(x)) ? x : undefined);
  const faseDesde = dataValida(o.faseDesde);
  const antesFase = ehFase(antes.fase) ? antes.fase : undefined;
  const antesDesde = antesFase ? dataValida(antes.faseDesde) : undefined;
  const antesConv = num(antes.convertidoEm);
  return {
    fase: o.fase,
    ...(o.fase && faseDesde ? { faseDesde } : {}),
    antes: { ...(antesFase ? { fase: antesFase } : {}), ...(antesDesde ? { faseDesde: antesDesde } : {}), ...(antesConv != null ? { convertidoEm: antesConv } : {}) },
    desde,
  };
}

function sanearRecusa(v: unknown): RecusaFunil | null {
  const o = obj(v);
  const motivo = str(o?.motivo, 300);
  const em = num(o?.em);
  return o && motivo && em != null ? { motivo, em } : null;
}

function sanearCarteira(v: unknown): CarteiraContato | null {
  const o = obj(v);
  if (!o) return null;
  const r: CarteiraContato = {};
  const f = obj(o.enviado);
  if (f) {
    const ids = [...new Set((Array.isArray(f.etiquetas) ? f.etiquetas : []).filter((x): x is number => typeof x === 'number' && Number.isInteger(x) && x > 0))].sort((a, b) => a - b).slice(0, 60);
    const notas: Record<string, string> = {};
    for (const [k, t] of Object.entries(obj(f.notas) ?? {})) if (typeof t === 'string' && k.length <= 80) notas[k] = t.slice(0, 2000);
    const taskId = typeof f.taskId === 'number' && Number.isInteger(f.taskId) ? f.taskId : null;
    const tel = normalizarTelefone(str(f.telefone, 40));
    r.enviado = { etiquetas: ids, notas, taskId, telefone: tel ?? null };
  }
  const x = obj(o.recusa);
  const motivo = str(x?.motivo, 300);
  const codigo = str(x?.codigo, 60);
  const em = num(x?.em);
  const ass = str(x?.ass, 4000);
  if (x && motivo && codigo && em != null && ass != null) r.recusa = { codigo, motivo, em, ass, bloqueia: x.bloqueia === true };
  return r.enviado || r.recusa ? r : null;
}

function sanearContato(v: unknown): Contato | null {
  const o = obj(v);
  const id = str(o?.id, 80);
  const nome = str(o?.nome, 300);
  if (!o || !id || nome == null) return null;
  const agora = Date.now();
  const notas = (Array.isArray(o.notas) ? o.notas : []).map(sanearNota).filter((n): n is Nota => n != null);
  const etiquetas = (Array.isArray(o.etiquetas) ? o.etiquetas : []).filter((e): e is string => typeof e === 'string');
  const aliases = (Array.isArray(o.aliases) ? o.aliases : []).filter((a): a is string => typeof a === 'string' && a !== '').slice(0, 50);
  const c: Contato = { id, nome, aliases, etiquetas, notas, criadoEm: num(o.criadoEm) ?? agora, atualizadoEm: num(o.atualizadoEm) ?? agora };
  const telefone = normalizarTelefone(str(o.telefone, 40));
  if (telefone) c.telefone = telefone;
  if (telefone && (o.telefoneOrigem === 'manual' || o.telefoneOrigem === 'automatico' || o.telefoneOrigem === 'lead')) c.telefoneOrigem = o.telefoneOrigem;
  const carteira = sanearCarteira(o.carteira);
  if (carteira) c.carteira = carteira;
  const ultimo = num(o.ultimoContatoEm);
  if (ultimo != null) c.ultimoContatoEm = ultimo;
  const convertido = num(o.convertidoEm);
  if (convertido != null) c.convertidoEm = convertido;
  if (ehFase(o.fase)) {
    c.fase = o.fase;
    const desde = str(o.faseDesde, 40);
    if (desde && !Number.isNaN(Date.parse(desde))) c.faseDesde = desde;
  }
  const responsavel = sanearResponsavel(o.responsavel);
  if (responsavel) c.responsavel = responsavel;
  const pendencia = responsavel ? sanearPendencia(o.pendenteFunil) : null;
  if (pendencia) c.pendenteFunil = pendencia;
  const recusa = sanearRecusa(o.recusaFunil);
  if (recusa) c.recusaFunil = recusa;
  const pendEtq = sanearPendenciaEtiquetas(o.etiquetasPendentes);
  if (pendEtq) c.etiquetasPendentes = pendEtq;
  const ass = str(o.dispensadaAss, 2000);
  if (ass != null) {
    c.dispensadaAss = ass;
    const em = num(o.dispensadaEm);
    if (em != null) c.dispensadaEm = em;
  }
  return c;
}

function sanearConversa(v: unknown): Conversa | null {
  const o = obj(v);
  const chave = str(o?.chave, 200);
  const nome = str(o?.nome, 300);
  if (!o || !chave || nome == null) return null;
  const c: Conversa = {
    chave,
    nome,
    ultimaDeMim: typeof o.ultimaDeMim === 'boolean' ? o.ultimaDeMim : null,
    naoLida: o.naoLida === true,
    naoLidas: num(o.naoLidas) ?? 0,
    grupo: o.grupo === true,
    arquivada: o.arquivada === true,
    rotuloData: str(o.rotuloData, 40),
    dataMsg: str(o.dataMsg, 10),
    hora: str(o.hora, 5),
    previa: limparPreviaDeIcones(str(o.previa, 300)),
    ass: str(o.ass, 400) ?? '',
    desdeEm: num(o.desdeEm) ?? Date.now(),
    vistaEm: num(o.vistaEm) ?? Date.now(),
  };
  const telefone = normalizarTelefone(str(o.telefone, 40));
  if (telefone) c.telefone = telefone;
  return c;
}

function sanearEtiqueta(v: unknown): Etiqueta | null {
  const o = obj(v);
  const id = str(o?.id, 80);
  const nome = str(o?.nome, 60);
  if (!o || !id || !nome) return null;
  const cor = str(o.cor, 20);
  const crmId = num(o.crmId);
  const corFinal = cor && /^#[0-9a-f]{3,8}$/i.test(cor) ? cor : CORES_ETIQUETA[0];
  const crm = crmId != null && Number.isInteger(crmId) && crmId > 0 ? crmId : undefined;
  const gravado = str(o.grupo, 40);
  // 0.7.83: backup/dados de antes não têm aba: a classificação inicial é feita aqui, uma vez (grupos-etiqueta.ts).
  const grupo = gravado || grupoInicial({ nome, ...(crm != null ? { crmId: crm } : {}) });
  return { id, nome, cor: corFinal, ...(crm != null ? { crmId: crm } : {}), grupo };
}

function sanearPendenciaEtiquetas(v: unknown): PendenciaEtiquetas | null {
  const o = obj(v);
  if (!o) return null;
  const nomes = (x: unknown): string[] => [...new Set((Array.isArray(x) ? x : []).filter((n): n is string => typeof n === 'string' && n.trim() !== '').map((n) => n.trim().slice(0, 40)))].slice(0, 50);
  const adicionar = nomes(o.adicionar);
  const remover = nomes(o.remover).filter((n) => !adicionar.includes(n));
  return adicionar.length + remover.length > 0 ? { adicionar, remover } : null;
}

function sanearLembrete(v: unknown): Lembrete | null {
  const o = obj(v);
  const id = str(o?.id, 80);
  const contatoId = str(o?.contatoId, 80);
  const nome = str(o?.nome, 300);
  const venceEm = num(o?.venceEm);
  if (!o || !id || !contatoId || nome == null || venceEm == null) return null;
  const status = o.status === 'disparado' || o.status === 'concluido' ? o.status : 'pendente';
  const l: Lembrete = { id, contatoId, nome, venceEm, criadoEm: num(o.criadoEm) ?? Date.now(), status };
  const rascunho = str(o.rascunho);
  if (rascunho) l.rascunho = rascunho;
  const telefone = normalizarTelefone(str(o.telefone, 40));
  if (telefone) l.telefone = telefone;
  const disparadoEm = num(o.disparadoEm);
  if (disparadoEm != null) l.disparadoEm = disparadoEm;
  return l;
}

function sanearResposta(v: unknown): RespostaRapida | null {
  const o = obj(v);
  const id = str(o?.id, 80);
  const titulo = str(o?.titulo, 120);
  const texto = str(o?.texto);
  if (!o || !id || !titulo || !texto) return null;
  return { id, titulo, atalho: (str(o.atalho, 40) ?? '').replace(/^\/+/, '').trim(), texto };
}

function sanearAbaPersonalizada(v: unknown): AbaPersonalizada | null {
  const o = obj(v);
  const id = str(o?.id, 80);
  const nome = str(o?.nome, 40)?.trim();
  if (!o || !id || !nome) return null;
  const textos = (x: unknown): string[] => (Array.isArray(x) ? x : []).filter((e): e is string => typeof e === 'string');
  const cor = str(o.cor, 20);
  return { id, nome, etiquetas: textos(o.etiquetas), fases: textos(o.fases).filter(ehFase), ...(cor && /^#[0-9a-f]{6}$/i.test(cor) ? { cor } : {}) };
}

function sanearConfig(v: unknown): ConfigCrm {
  const o = obj(v);
  const abas: AbaId[] = ['todas', 'naoLidas', 'precisa', 'aguardando', 'acompanhar'];
  const aba = typeof o?.aba === 'string' && (abas.includes(o.aba as AbaId) || /^(fase|p):.+/.test(o.aba)) ? o.aba : 'todas';
  const vistas: Record<string, number> = {};
  for (const [k, n] of Object.entries(obj(o?.abasVistas) ?? {})) if (typeof n === 'number' && Number.isFinite(n)) vistas[k] = n;
  const pedido = obj(o?.pedidoPainel);
  const pedidoAba = pedido?.aba === 'clientes' || pedido?.aba === 'dados' || pedido?.aba === 'lembretes' ? pedido.aba : null;
  const pedidoTs = num(pedido?.ts);
  const lista = (x: unknown): string[] => (Array.isArray(x) ? x : []).filter((e): e is string => typeof e === 'string');
  return {
    aba,
    diasSemResposta: num(o?.diasSemResposta),
    filtroEtiquetas: lista(o?.filtroEtiquetas),
    barraSuperior: o?.barraSuperior !== false,
    ocultarGrupos: o?.ocultarGrupos === true,
    abasOcultas: lista(o?.abasOcultas),
    abasMostradas: lista(o?.abasMostradas),
    abasPersonalizadas: (Array.isArray(o?.abasPersonalizadas) ? o.abasPersonalizadas : []).map(sanearAbaPersonalizada).filter((x): x is AbaPersonalizada => x != null).slice(0, 30),
    abasVistas: vistas,
    ...(Array.isArray(o?.gruposEtiqueta) ? { gruposEtiqueta: sanearGrupos(o.gruposEtiqueta) } : {}),
    ...(Array.isArray(o?.naoSaoIguais) ? { naoSaoIguais: o.naoSaoIguais.filter((x): x is string => typeof x === 'string' && x.length <= 100 && x.includes('|')).slice(-500) } : {}),
    ...(pedidoAba && pedidoTs != null ? { pedidoPainel: { aba: pedidoAba, ts: pedidoTs } } : {}),
    ...(o?.sugestoes !== undefined ? { sugestoes: normalizarConfigSugestoes(o.sugestoes) } : {}),
  };
}

function mapa<T>(v: unknown, san: (x: unknown) => T | null, chaveDe: (x: T) => string): Record<string, T> {
  const o = obj(v);
  const r: Record<string, T> = {};
  if (!o) return r;
  for (const item of Object.values(o)) {
    const s = san(item);
    if (s) r[chaveDe(s)] = s;
  }
  return r;
}

function lista<T>(v: unknown, san: (x: unknown) => T | null): T[] {
  return (Array.isArray(v) ? v : []).map(san).filter((x): x is T => x != null);
}

/** Aceita qualquer coisa e devolve só o que tem forma válida. */
export function sanearDados(bruto: Partial<Record<Colecao, unknown>>): Partial<DadosCrm> {
  const r: Partial<DadosCrm> = {};
  if (bruto.contatos !== undefined) r.contatos = mapa(bruto.contatos, sanearContato, (c) => c.id);
  if (bruto.conversas !== undefined) r.conversas = mapa(bruto.conversas, sanearConversa, (c) => c.chave);
  if (bruto.etiquetas !== undefined) r.etiquetas = lista(bruto.etiquetas, sanearEtiqueta);
  if (bruto.lembretes !== undefined) r.lembretes = lista(bruto.lembretes, sanearLembrete);
  if (bruto.respostas !== undefined) r.respostas = lista(bruto.respostas, sanearResposta);
  if (bruto.config !== undefined) r.config = sanearConfig(bruto.config);
  return r;
}

