// Filtros da campanha. Cada contato sai com uma decisão e o MOTIVO, que a prévia mostra.

import { maisRecenteIso } from './equipe';
import { DIAS_SEM_REPETIR } from './constantes';
import type { RegistroMemoriaCrm } from './memoria-comercial';

/** A reativação respeita o mesmo piso entre campanhas da política (quem recebeu campanha há menos disso não entra). */
export const DIAS_SEM_REPETIR_PADRAO_REATIVACAO = DIAS_SEM_REPETIR;
import type { ContatoVarrido } from './contatos';
import { rotuloDaFase, type Contato, type Fase } from './crm-tipos';
import { bloqueioVigente, motivoDoBloqueio } from './bloqueio';
import type { NaoEnviar } from './exportar';
import { conferenciaNegativaVale, PARTE_MOTIVO_ENTROU, PREFIXO_MOTIVO_CONFERIDO, type ConversaMinha } from './conversa-minha';
import { diferencaDias, formatarDataBr, hojeNoFuso, type DataIso } from './datas';
import { MOTIVO_SAIU_SEM_TELEFONE, saiuDoWhatsapp } from './memoria-contato';
import { nomeTemTermo, normalizarTexto, palavrasDoNome } from './nomes';
import { dddDoTelefone, lerRegiao, regiaoVazia } from './regiao';
import { avaliarExtras, avaliarTagsExtras, type FiltrosExtras, type GrupoFiltravel, type MapaCompras } from './filtros-avancados';
import type { SituacaoRelatorio } from './relatorio-campanha';

/** 0.7.78: tags com modo, última compra, grupo da Triagem, campanha anterior e faixa de dias vêm de `FiltrosExtras` (todos opcionais). */
export interface Filtros extends FiltrosExtras {
  /** Nome precisa conter TODOS estes termos (sem diferenciar maiúscula/acento). */
  contem: string[];
  /** Nome não pode conter NENHUM destes. */
  naoContem: string[];
  /** Última conversa nesta data ou antes (inclusive). */
  ultimaConversaAntesDe: DataIso | null;
  /** Última conversa nesta data ou depois (inclusive). */
  ultimaConversaDepoisDe: DataIso | null;
  /** Excluir quem recebeu campanha há menos de N dias (nunca menos que DIAS_SEM_REPETIR). */
  excluirContatadosHaDias: number;
  incluirSemConversa?: boolean;
  /** Tags do CRM selecionadas: se houver alguma, o contato precisa ter ao menos UMA delas. */
  tags?: string[];
  /** Fases do funil do CRM selecionadas: se houver alguma, o contato precisa estar em uma delas. */
  fases?: Fase[];
  /** Se true, filtra conversas onde o atendente falou por último (aguardando resposta). */
  aguardandoResposta?: boolean;
  /**
   * "Só contatos com conversa já feita por mim": fica de fora quem não tem nenhum sinal de que o atendente já
   * mandou mensagem (ver `falouComOContato`). Ligado por padrão no painel (aba Varredura); aqui o padrão é desligado.
   */
  soComMensagemMinha?: boolean;
  /**
   * Termos "contém"/"não contém" casam por PALAVRA inteira do nome ("PR" não casa com "COMPRAS"). Ausente ou false = comportamento
   * antigo (pedaço do texto): filtro salvo antes da 0.7.63 não muda. O painel cria os novos com isto LIGADO.
   */
  palavraInteira?: boolean;
  /**
   * Região (v0.7.63): itens "PR", "45" (ver `lerRegiao`). O contato atende se o nome tem a UF como palavra inteira ou se o
   * telefone conhecido tem um dos DDDs. Vazio/ausente = sem filtro de região.
   */
  regiao?: string[];
  /**
   * Região rigorosa (0.7.66): com região preenchida, contato sem a UF no nome e sem telefone conhecido fica FORA (motivo claro).
   * true = comportamento antigo (0.7.63-0.7.65): esse contato vai para "revisar". Ausente/false = rigoroso.
   */
  regiaoMostrarIncertos?: boolean;
}

export const FILTROS_PADRAO: Filtros = {
  contem: [],
  naoContem: [],
  ultimaConversaAntesDe: null,
  ultimaConversaDepoisDe: null,
  excluirContatadosHaDias: DIAS_SEM_REPETIR,
  incluirSemConversa: false,
  tags: [],
  fases: [],
  aguardandoResposta: false,
  soComMensagemMinha: false,
};

export interface ContextoFiltro {
  agora: Date;
  /** Chaves marcadas "Não enviar mais" (ou "Não é cliente"). */
  naoEnviar: ReadonlySet<string>;
  /**
   * Registro de cada "Não enviar mais" (0.7.68), só para o MOTIVO (prazo, observação, quem marcou). O bloqueio em si é `naoEnviar`:
   * quem monta o contexto põe aqui só o que bloqueia agora (ver `bloqueiosParaFiltro`). Com um registro cuja pausa venceu, nada bloqueia.
   */
  naoEnviarDetalhes?: ReadonlyMap<string, NaoEnviar>;
  /** Último envio de campanha por chave (ISO data-hora), de qualquer campanha. */
  ultimoEnvioPorChave: ReadonlyMap<string, string>;
  /** Mapa chave do contato → conjunto de tags do CRM (nomes normalizados). */
  tagsPorChave?: ReadonlyMap<string, ReadonlySet<string>>;
  /** Mapa chave do contato → fase do funil no CRM. */
  fasePorChave?: ReadonlyMap<string, Fase>;
  /** Mapa chave do contato → boolean indicando se está aguardando resposta do cliente. */
  aguardandoPorChave?: ReadonlyMap<string, boolean>;
  /** Chaves de contatos com registro do atendente no CRM da extensão (nota, fase ou conversão). */
  comRegistroDoAtendente?: ReadonlySet<string>;
  /** Telefone conhecido por chave (normalizado 55+DDD+número), do CRM da extensão. Usado só no filtro de região. */
  telefonePorChave?: ReadonlyMap<string, string>;
  /**
   * Último contato da EQUIPE por chave (ISO, de qualquer atendente/computador; v0.7.60). Só entra no intervalo mínimo entre contatos
   * (NÃO conta como "o atendente já falou com este contato": quem decide isso é `ultimoEnvioPorChave`).
   */
  contatadoPelaEquipePorChave?: ReadonlyMap<string, string>;
  /**
   * "Conversa minha conferida" (0.7.67): por chave, se a conversa ABERTA tem mensagem nossa (gravado por "Conferir nas conversas").
   * `temMensagemMinha: true` conta como sinal de que o atendente já falou com o contato; `false` (conferido há menos de 30 dias) tira o contato.
   */
  conversaMinhaPorChave?: ReadonlyMap<string, ConversaMinha>;
  /**
   * 0.7.76: chaves de contatos que têm lead/tarefa no CRM casado por TELEFONE (ou vínculo gravado), calculado só com o que a extensão já tem
   * em memória (ver `chavesComLeadNoCrm`). Conta como sinal de que o atendente já falou com o contato; casamento por NOME nunca entra aqui.
   */
  leadNoCrmPorChave?: ReadonlySet<string>;
  /** 0.7.78: compras do CRM por telefone (zapCrm.ultimasCompras), só do cache da extensão. Ausente/null = ainda não consultadas. */
  compras?: MapaCompras | null;
  /** 0.7.78: por que não há compras (sem login ou falha), para o motivo. */
  semCompras?: string;
  /** 0.7.78: grupo da Triagem por chave (o mesmo `triar()` da aba Hoje). Ausente/null = não calculado. */
  grupoTriagemPorChave?: ReadonlyMap<string, GrupoFiltravel | 'naoEnviar'> | null;
  /** 0.7.78: situação de cada contato na campanha escolhida (relatório da campanha). Ausente/null = campanha não achada. */
  resultadoCampanhaPorChave?: ReadonlyMap<string, SituacaoRelatorio> | null;
  nomeDaCampanha?: string;
  /** 0.7.94: data comercial conhecida fora do WhatsApp Web (vz.conversas, CRM, compras, envios) para contatos sem conversa visível. */
  memoriaCrmPorChave?: ReadonlyMap<string, RegistroMemoriaCrm>;
}

export type Situacao = 'incluido' | 'excluido' | 'revisar';

export interface Decisao {
  situacao: Situacao;
  motivo: string;
}

export function diasSemRepetir(filtros: Filtros): number {
  const n = Number.isFinite(filtros.excluirContatadosHaDias) ? Math.floor(filtros.excluirContatadosHaDias) : 0;
  return Math.max(DIAS_SEM_REPETIR, n);
}

export const MOTIVO_SEM_TELEFONE_PARA_DDD = 'sem telefone conhecido para conferir o DDD';
/**
 * 0.7.76: "a lista não mostra mensagem sua" deixou de ser FORA: é "Revisar" com motivo "a conferir" (a extensão confere sozinha depois da
 * varredura completa, ou pelo botão "Conferir nas conversas"). Só a conferência NEGATIVA válida (30 dias) continua deixando o contato fora.
 */
export const MOTIVO_SEM_MENSAGEM_MINHA = 'a conferir: a lista não mostra mensagem sua (o cliente falou por último ou a mensagem foi apagada) — use Conferir nas conversas';
export const MOTIVO_A_CONFERIR = MOTIVO_SEM_MENSAGEM_MINHA;
/** Sinais extras que fazem o contato ENTRAR sem abrir conversa (0.7.76): o texto vem depois de "entrou: ". */
export const SINAL_LEAD_NO_CRM = 'tem lead no CRM';
export const SINAL_CONTATADO_PELA_EQUIPE = 'contatado pela equipe';
export const MOTIVO_POSSIVEL_GRUPO = 'pode ser grupo (a prévia da lista começa com "Fulano:") — confira antes de incluir';
export const MOTIVO_SINAL_DESCONHECIDO = 'sinal de conversa sua desconhecido — varra de novo';

/** É o motivo de quem não tem mensagem sua provada: "a conferir" (ainda não conferido) ou conferido na conversa e sem mensagem sua? */
export function ehMotivoSemMensagemMinha(motivo: string): boolean {
  return motivo === MOTIVO_SEM_MENSAGEM_MINHA || motivo.startsWith(PREFIXO_MOTIVO_CONFERIDO);
}

/** É "a conferir" (0.7.76): vale a conferência nas conversas. */
export const ehMotivoAConferir = (motivo: string): boolean => motivo === MOTIVO_A_CONFERIR;

/** "conferido na conversa em 05/11: nenhuma mensagem sua" (dia/mês no fuso de Fortaleza). */
export function motivoConferidoSemMensagem(c: Pick<ConversaMinha, 'conferidoEm'>): string {
  const [, mes, dia] = hojeNoFuso(new Date(c.conferidoEm)).split('-');
  return `${PREFIXO_MOTIVO_CONFERIDO}${dia}/${mes}: nenhuma mensagem sua`;
}

/** Ajuda do campo "Só contatos com conversa já feita por mim" (aba Varredura). */
export const TEXTO_AJUDA_SO_MINHA =
  'Entra quem tem algum sinal de que você já mandou mensagem: a última mensagem da lista é sua (✓, ✓✓, relógio, "Você:" ou "Você apagou esta mensagem"), o contato está no histórico de envios da extensão, tem nota/fase/conversão sua no CRM da extensão, tem lead no CRM com o mesmo telefone, foi contatado pela equipe, ou a conferência na conversa achou mensagem sua. ' +
  'Limites: se o cliente respondeu por último, ou a última mensagem foi apagada ("Mensagem apagada" não diz quem apagou), a lista não mostra nada seu: o contato vai para "revisar" com o motivo "a conferir". Depois de uma varredura completa a extensão confere sozinha essas conversas (só abre para LER, sem escrever nem enviar nada; opção abaixo); também dá para usar "Conferir nas conversas" na Prévia, ou incluir à mão. Só quem foi conferido e não tem mensagem sua (por 30 dias) fica fora. ' +
  'Contatos varridos antes da versão 0.7.67 com a prévia "Mensagem apagada" precisam ser varridos de novo (a extensão não guarda o texto da prévia) ou conferidos; contatos varridos antes da 0.7.21 também.';

/** Contato do CRM da extensão em que o atendente já mexeu: nota, fase do funil ou conversão. */
export function temRegistroDoAtendente(c: Pick<Contato, 'notas' | 'fase' | 'convertidoEm'>): boolean {
  return c.notas.length > 0 || c.fase != null || c.convertidoEm != null;
}

/**
 * O atendente já falou com este contato? Verdade se QUALQUER sinal existir:
 * (a) a prévia da última mensagem na lista é minha (ícone de entrega/leitura ou "Você:");
 * (b) o contato está no histórico de envios da extensão;
 * (c) o contato tem registro do atendente no CRM da extensão (nota, fase ou conversão);
 * (d) 0.7.67: a conversa foi CONFERIDA aberta e tem mensagem minha (`conversaMinhaPorChave`, gravado por "Conferir nas conversas").
 * Limite: se a conversa é antiga e o cliente respondeu por último, a lista não mostra nada meu; sem (b), (c) nem (d) o
 * contato fica de fora (dá para conferir na Prévia ou incluir à mão).
 */
export function falouComOContato(c: ContatoVarrido, ctx: ContextoFiltro): boolean {
  return sinaisPropriosDeFala(c, ctx) || sinaisExtras(c, ctx).length > 0;
}

/** Sinais "de casa": a lista, os envios da extensão e o registro do atendente no CRM da extensão. */
function sinaisPropriosDeFala(c: ContatoVarrido, ctx: ContextoFiltro): boolean {
  return c.ultimaDeMim === true || ctx.ultimoEnvioPorChave.has(c.chave) || ctx.comRegistroDoAtendente?.has(c.chave) === true;
}

/**
 * 0.7.76: os sinais extras, que valem SEM abrir conversa: lead/tarefa no CRM casado por telefone, contato da equipe e conferência positiva
 * anterior (permanente). Cada um volta como texto para o motivo ("entrou: tem lead no CRM"). Lista vazia = nenhum.
 */
export function sinaisExtras(c: ContatoVarrido, ctx: ContextoFiltro): string[] {
  const sinais: string[] = [];
  const conferida = ctx.conversaMinhaPorChave?.get(c.chave);
  if (conferida?.temMensagemMinha === true) sinais.push(motivoConferidoComMensagem(conferida));
  // Conferência NEGATIVA válida (conversa aberta, nenhuma mensagem sua, há menos de 30 dias) é observação direta: vale mais que lead/equipe, que são indícios.
  const negativaValida = conferida != null && conferenciaNegativaVale(conferida, ctx.agora);
  if (!negativaValida && ctx.leadNoCrmPorChave?.has(c.chave) === true) sinais.push(SINAL_LEAD_NO_CRM);
  if (!negativaValida && ctx.contatadoPelaEquipePorChave?.has(c.chave) === true) sinais.push(SINAL_CONTATADO_PELA_EQUIPE);
  return sinais;
}

/** "conferido na conversa em 02/12" (dia/mês no fuso de Fortaleza). */
export function motivoConferidoComMensagem(c: Pick<ConversaMinha, 'conferidoEm'>): string {
  const [, mes, dia] = hojeNoFuso(new Date(c.conferidoEm)).split('-');
  return `conferido na conversa em ${dia}/${mes}`;
}

/** O que a extensão sabe sobre "já falei com este contato?" sem abrir conversa (usado pela Triagem). */
export type RelacaoComContato = 'ja-falei' | 'nunca-falei' | 'a-conferir';

/**
 * 'ja-falei': algum sinal prova (lista, envio, registro, conferência positiva, lead no CRM por telefone, equipe).
 * 'nunca-falei': a conversa foi aberta (conferência) há menos de 30 dias e não tinha mensagem sua, e nenhum sinal "de casa" contradiz.
 * 'a-conferir': nada prova nem em um sentido nem no outro.
 */
export function relacaoComOContato(c: ContatoVarrido, ctx: ContextoFiltro): RelacaoComContato {
  if (falouComOContato(c, ctx)) return 'ja-falei';
  const conferida = ctx.conversaMinhaPorChave?.get(c.chave);
  if (conferida && conferenciaNegativaVale(conferida, ctx.agora)) return 'nunca-falei';
  return 'a-conferir';
}

export function avaliarContato(c: ContatoVarrido, filtros: Filtros, ctx: ContextoFiltro): Decisao {
  const d = avaliarSemFiltroDeMensagemMinha(c, filtros, ctx);
  if (filtros.soComMensagemMinha && d.situacao !== 'excluido') {
    // Possível grupo (grupo com foto): fica em "revisar" mesmo sem sinal meu; nunca vira "sem mensagem sua + incluir".
    if (c.possivelGrupo && d.situacao === 'revisar') return d;
    if (falouComOContato(c, ctx)) {
      // Sinal "de casa" (lista, envio, registro): o motivo não muda. Só sinais extras: o motivo diz qual deles fez o contato entrar.
      if (sinaisPropriosDeFala(c, ctx)) return d;
      return { situacao: d.situacao, motivo: `${d.motivo}; ${PARTE_MOTIVO_ENTROU}${sinaisExtras(c, ctx).join(', ')}` };
    }
    // Conferido na conversa há menos de 30 dias e sem mensagem minha: fica FORA com a data da conferência.
    const conferida = ctx.conversaMinhaPorChave?.get(c.chave);
    if (conferida && conferenciaNegativaVale(conferida, ctx.agora)) {
      return { situacao: 'excluido', motivo: motivoConferidoSemMensagem(conferida) };
    }
    // 0.7.76: nenhum sinal e o cliente falou por último: "a conferir" (REVISAR), não mais fora. Duplicado e região incerta mantêm o próprio motivo.
    if (c.ultimaDeMim === false) {
      return d.situacao === 'revisar' ? d : { situacao: 'revisar', motivo: MOTIVO_A_CONFERIR };
    }
    // Contato sem o campo ultimaDeMim (varrido antes da 0.7.21, valor undefined) ou desconhecido:
    // Trata como 'revisar' com motivo "sinal de conversa sua desconhecido — varra de novo"
    if (d.situacao === 'revisar') {
      return d;
    }
    return { situacao: 'revisar', motivo: MOTIVO_SINAL_DESCONHECIDO };
  }
  return d;
}

/** "a palavra "PR"" / "as palavras "salto do lontra"" (palavra inteira) ou só `"PR"` (comportamento antigo). */
export function descreverTermo(termo: string, palavraInteira: boolean): string {
  if (!palavraInteira) return `"${termo}"`;
  return palavrasDoNome(termo).length > 1 ? `as palavras "${termo}"` : `a palavra "${termo}"`;
}

interface DecisaoRegiao {
  /** 'incluido' = atende (ou não há filtro: motivo vazio); 'excluido' = fora; 'revisar' = não dá para conferir. */
  situacao: Situacao;
  motivo: string;
}

/** Motivo de quem não dá para conferir a região: `sem "PR" no nome e sem telefone conhecido para conferir o DDD`. */
export function motivoRegiaoNaoConferida(ufs: readonly string[]): string {
  if (ufs.length === 0) return MOTIVO_SEM_TELEFONE_PARA_DDD;
  return `sem ${ufs.map((u) => `"${u}"`).join(' nem ')} no nome e ${MOTIVO_SEM_TELEFONE_PARA_DDD}`;
}

/**
 * Filtro de região. Atende se (a) o nome tem a UF como palavra inteira ou (b) o telefone conhecido tem um dos DDDs.
 * Sem UF no nome e sem telefone conhecido: EXCLUÍDO com motivo claro (0.7.66); com `regiaoMostrarIncertos`: revisar (modo antigo).
 */
function avaliarRegiao(c: ContatoVarrido, nomeNormalizado: string, filtros: Filtros, ctx: Pick<ContextoFiltro, 'telefonePorChave'>): DecisaoRegiao {
  const r = lerRegiao(filtros.regiao);
  if (regiaoVazia(r)) return { situacao: 'incluido', motivo: '' };
  const palavras = palavrasDoNome(nomeNormalizado);
  const ufNoNome = r.ufs.find((uf) => palavras.includes(uf.toLowerCase()));
  if (ufNoNome) return { situacao: 'incluido', motivo: `UF ${ufNoNome} no nome` };
  const telefone = ctx.telefonePorChave?.get(c.chave);
  if (!telefone) {
    if (filtros.regiaoMostrarIncertos === true) return { situacao: 'revisar', motivo: MOTIVO_SEM_TELEFONE_PARA_DDD };
    return { situacao: 'excluido', motivo: motivoRegiaoNaoConferida(r.ufs) };
  }
  const ddd = dddDoTelefone(telefone);
  if (ddd && r.ddds.includes(ddd)) return { situacao: 'incluido', motivo: `DDD ${ddd}` };
  return { situacao: 'excluido', motivo: `fora da região (${ddd ? `DDD ${ddd}` : 'telefone fora do Brasil'})` };
}

/** Motivo de exclusão pelo NOME ("contém" / "não contém"), ou null se o nome passa. */
function motivoDeNomeReprovado(c: ContatoVarrido, filtros: Filtros): string | null {
  const inteira = filtros.palavraInteira === true;
  for (const termo of filtros.contem) {
    if (!nomeTemTermo(c.nome, termo, inteira)) return `nome não contém ${descreverTermo(termo, inteira)}`;
  }
  for (const termo of filtros.naoContem) {
    if (normalizarTexto(termo) === '' || (inteira && palavrasDoNome(termo).length === 0)) continue;
    if (nomeTemTermo(c.nome, termo, inteira)) return `nome contém ${descreverTermo(termo, inteira)}`;
  }
  return null;
}

/**
 * O contato atende ao nome ("contém"/"não contém") E à região (UF no nome ou DDD conferido; sem filtro de região = atende),
 * independentemente de qualquer outra regra (não enviar, campanha recente, data, agendamento, tags...). Serve ao bloco da prévia
 * "Batem com o nome e a região, mas ficaram fora por outra regra". Quem não dá para conferir a região NÃO atende.
 */
export function atendeNomeERegiao(c: ContatoVarrido, filtros: Filtros, ctx: Pick<ContextoFiltro, 'telefonePorChave'>): boolean {
  if (motivoDeNomeReprovado(c, filtros) != null) return false;
  return avaliarRegiao(c, normalizarTexto(c.nome), filtros, ctx).situacao === 'incluido';
}

function avaliarSemFiltroDeMensagemMinha(c: ContatoVarrido, filtros: Filtros, ctx: ContextoFiltro): Decisao {
  const nome = normalizarTexto(c.nome);

  if (ctx.naoEnviar.has(c.chave)) {
    const reg = ctx.naoEnviarDetalhes?.get(c.chave);
    // Pausa vencida que escapou para o conjunto: não bloqueia (o contato volta a ser avaliado normalmente).
    if (!reg || bloqueioVigente(reg, ctx.agora)) return { situacao: 'excluido', motivo: reg ? motivoDoBloqueio(reg) : 'marcado "Não enviar mais" (definitivo)' };
  }
  if (c.soNumero) return { situacao: 'excluido', motivo: 'não salvo na agenda (aparece só o número)' };
  if (c.pareceGrupo) return { situacao: 'excluido', motivo: 'grupo ou lista de transmissão' };
  const memCrm = !c.temConversa ? ctx.memoriaCrmPorChave?.get(c.chave) : undefined;
  const temHistoricoEfetivo = c.temConversa || memCrm != null;
  const ultimaConversaEfetiva = c.ultimaConversa ?? memCrm?.data ?? null;
  if (!filtros.incluirSemConversa && !temHistoricoEfetivo) return { situacao: 'excluido', motivo: 'sem conversa anterior' };

  const motivoNome = motivoDeNomeReprovado(c, filtros);
  if (motivoNome) return { situacao: 'excluido', motivo: motivoNome };
  const inteira = filtros.palavraInteira === true;
  const telConhecido = ctx.telefonePorChave?.get(c.chave);
  // 0.7.82: conversa que saiu do WhatsApp Web conta como contato com conversa (na data guardada), mas só vira destinatário se a extensão sabe o telefone:
  // sem ele a execução não tem como abrir a conversa certa com segurança.
  if (saiuDoWhatsapp(c) && !telConhecido) return { situacao: 'excluido', motivo: MOTIVO_SAIU_SEM_TELEFONE };

  const regiao = avaliarRegiao(c, nome, filtros, ctx);
  if (regiao.situacao === 'excluido') return { situacao: 'excluido', motivo: regiao.motivo };

  const envioLocal = ctx.ultimoEnvioPorChave.get(c.chave);
  const envioEquipe = ctx.contatadoPelaEquipePorChave?.get(c.chave);
  const ultimoEnvio = maisRecenteIso(envioLocal, envioEquipe);
  if (ultimoEnvio) {
    const dias = diferencaDias(hojeNoFuso(ctx.agora), hojeNoFuso(new Date(ultimoEnvio)));
    const limite = diasSemRepetir(filtros);
    if (dias < limite) {
      const deOutro = envioEquipe != null && ultimoEnvio === envioEquipe && ultimoEnvio !== envioLocal;
      return { situacao: 'excluido', motivo: `recebeu campanha há ${dias} dia(s) ${deOutro ? 'em outro computador seu ' : ''}(mínimo ${limite})` };
    }
  }

  if (c.duplicado) return { situacao: 'revisar', motivo: 'mais de uma conversa com este nome' };

  // 0.7.78: "não tem nenhuma destas" e o modo "tem todas" (o "qualquer uma" abaixo é o de sempre).
  const tagsExtras = avaliarTagsExtras(ctx.tagsPorChave?.get(c.chave), filtros.tags ?? [], filtros);
  if (tagsExtras.excluir) return { situacao: 'excluido', motivo: tagsExtras.excluir };
  if (filtros.tags && filtros.tags.length > 0 && filtros.tagsModo !== 'todas') {
    const tagsContato = ctx.tagsPorChave?.get(c.chave);
    const temTag = tagsContato && filtros.tags.some((t) => tagsContato.has(normalizarTexto(t)));
    if (!temTag) {
      return { situacao: 'excluido', motivo: `não possui as tags do CRM selecionadas (${filtros.tags.join(', ')})` };
    }
  }

  if (filtros.fases && filtros.fases.length > 0) {
    const faseContato = ctx.fasePorChave?.get(c.chave);
    if (!faseContato || !filtros.fases.includes(faseContato)) {
      const rotulos = filtros.fases.map((f) => rotuloDaFase(f)).join(', ');
      return { situacao: 'excluido', motivo: `fase do CRM não é (${rotulos})` };
    }
  }

  if (filtros.aguardandoResposta) {
    const estaAguardando = ctx.aguardandoPorChave?.get(c.chave);
    if (estaAguardando === false) {
      return { situacao: 'excluido', motivo: 'conversa não está aguardando resposta (cliente já respondeu)' };
    }
  }

  // 0.7.78: grupo da Triagem, campanha anterior, última compra e faixa de dias sem conversa.
  const extras = avaliarExtras(
    { ...c, ultimaConversa: ultimaConversaEfetiva, temConversa: temHistoricoEfetivo },
    filtros,
    {
      agora: ctx.agora,
      telefonePorChave: ctx.telefonePorChave,
      compras: ctx.compras,
      semCompras: ctx.semCompras,
      grupoPorChave: ctx.grupoTriagemPorChave,
      resultadoCampanhaPorChave: ctx.resultadoCampanhaPorChave,
      nomeDaCampanha: ctx.nomeDaCampanha,
    },
  );
  if (extras.excluir) return { situacao: 'excluido', motivo: extras.excluir };

  const usaData = filtros.ultimaConversaAntesDe != null || filtros.ultimaConversaDepoisDe != null;
  const partes: string[] = [];
  for (const termo of filtros.contem) partes.push(`contém ${descreverTermo(termo, inteira)}`);
  if (regiao.situacao === 'incluido' && regiao.motivo) partes.push(regiao.motivo);
  partes.push(...extras.partes);

  if (usaData) {
    if (ultimaConversaEfetiva == null) {
      if (!temHistoricoEfetivo) {
        if (!filtros.incluirSemConversa) {
          return { situacao: 'excluido', motivo: 'sem conversa anterior (agenda)' };
        }
        return { situacao: 'revisar', motivo: 'contato da agenda (sem data recente no WhatsApp)' };
      }
      return { situacao: 'revisar', motivo: `data da última conversa incerta (${c.revisarData ?? 'sem data'})` };
    }
    if (filtros.ultimaConversaAntesDe && !(diferencaDias(ultimaConversaEfetiva, filtros.ultimaConversaAntesDe) <= 0)) {
      return {
        situacao: 'excluido',
        motivo: `última conversa posterior a ${formatarDataBr(filtros.ultimaConversaAntesDe)}`,
      };
    }
    if (filtros.ultimaConversaDepoisDe && !(diferencaDias(ultimaConversaEfetiva, filtros.ultimaConversaDepoisDe) >= 0)) {
      return {
        situacao: 'excluido',
        motivo: `última conversa anterior a ${formatarDataBr(filtros.ultimaConversaDepoisDe)}`,
      };
    }
    partes.push(
      memCrm
        ? `histórico parcial (${memCrm.rotulo} ${formatarDataBr(memCrm.data)})`
        : `última conversa ${formatarDataBr(ultimaConversaEfetiva)}`,
    );
  } else if (ultimaConversaEfetiva) {
    partes.push(
      memCrm
        ? `histórico parcial (${memCrm.rotulo} ${formatarDataBr(memCrm.data)})`
        : `última conversa ${formatarDataBr(ultimaConversaEfetiva)}`,
    );
  }

  const tagsContato = ctx.tagsPorChave?.get(c.chave);
  if (tagsContato && tagsContato.size > 0 && filtros.tags && filtros.tags.length > 0) {
    const marcadas = filtros.tags.filter((t) => tagsContato.has(normalizarTexto(t)));
    if (marcadas.length > 0) partes.push(`tag: ${marcadas.join(', ')}`);
  }

  if (filtros.fases && filtros.fases.length > 0) {
    const faseContato = ctx.fasePorChave?.get(c.chave);
    if (faseContato) partes.push(`fase: ${rotuloDaFase(faseContato)}`);
  }

  if (filtros.aguardandoResposta) {
    partes.push('aguardando resposta');
  }

  // Região sem como conferir (sem a UF no nome e sem telefone conhecido): nunca entra sozinho e nunca some.
  if (regiao.situacao === 'revisar') return { situacao: 'revisar', motivo: regiao.motivo };

  // 0.7.78: filtro novo sem como decidir (compras não consultadas, telefone desconhecido...): revisar, nunca entra sozinho.
  if (extras.revisar) return { situacao: 'revisar', motivo: extras.revisar };

  // Grupo com foto não tem o ícone padrão: só a prévia "Fulano: texto" denuncia. Nunca entra sozinho.
  if (c.possivelGrupo) return { situacao: 'revisar', motivo: MOTIVO_POSSIVEL_GRUPO };

  if (memCrm && !telConhecido) {
    return {
      situacao: 'revisar',
      motivo: `histórico parcial (${memCrm.rotulo} ${formatarDataBr(memCrm.data)}) — sem telefone salvo para abrir fora da lista`,
    };
  }

  return { situacao: 'incluido', motivo: partes.length ? partes.join('; ') : 'contato salvo com conversa' };
}

export interface ContatoAvaliado {
  contato: ContatoVarrido;
  decisao: Decisao;
}

export function aplicarFiltros(contatos: ContatoVarrido[], filtros: Filtros, ctx: ContextoFiltro): ContatoAvaliado[] {
  const ordem: Record<Situacao, number> = { incluido: 0, revisar: 1, excluido: 2 };
  return contatos
    .map((contato) => ({ contato, decisao: avaliarContato(contato, filtros, ctx) }))
    .sort((a, b) => {
      // 1. Agrupamento por situação: incluídos primeiro, depois revisar, depois excluídos
      const diffSituacao = ordem[a.decisao.situacao] - ordem[b.decisao.situacao];
      if (diffSituacao !== 0) return diffSituacao;

      // 2. Ordem por data da última conversa decrescente (mais recente primeiro: 10/09, 09/09, 08/09, etc.)
      const dataA = a.contato.ultimaConversa ?? ctx.memoriaCrmPorChave?.get(a.contato.chave)?.data ?? '';
      const dataB = b.contato.ultimaConversa ?? ctx.memoriaCrmPorChave?.get(b.contato.chave)?.data ?? '';
      if (dataA && dataB && dataA !== dataB) {
        return dataB.localeCompare(dataA);
      }
      if (dataA && !dataB) return -1;
      if (!dataA && dataB) return 1;

      // 3. Desempate por nome alfabético
      return a.contato.nome.localeCompare(b.contato.nome, 'pt-BR');
    });
}

/** Mapa chave → último envio (ISO), a partir do histórico de envios. */
export function ultimoEnvioPorChave(envios: ReadonlyArray<{ chave: string; enviadoEm: string }>): Map<string, string> {
  const mapa = new Map<string, string>();
  for (const e of envios) {
    const atual = mapa.get(e.chave);
    if (!atual || e.enviadoEm > atual) mapa.set(e.chave, e.enviadoEm);
  }
  return mapa;
}
