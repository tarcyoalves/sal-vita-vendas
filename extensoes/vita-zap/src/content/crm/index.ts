// Controlador do CRM no WhatsApp Web: lê a lista de conversas (só DOM), guarda o estado, desenha
// a barra de abas e filtra a lista. Se algum seletor falhar, degrada em silêncio (um console.warn).
//
// Nada aqui envia mensagem: botões nossos só filtram, anotam e colam rascunho.

import { chaveDaConversa, classificar, diagnosticoDaLeitura, idadeDaUltima, passaNoFiltro, atualizarConversa, ehContatoCliente, type FiltroLista } from '../../shared/crm-regras';
import { contarVencidos } from '../../shared/crm-lembretes';
import { acharContato, acharNoIndice, criarIndice, lembretesDoContato } from '../../shared/crm-contatos';
import { textoResponsavel } from '../../shared/funil-remoto';
import { instanteDaUltima } from '../../shared/crm-clientes';
import { repositorioPadrao } from '../../shared/repositorio-local';
import type { ItemVisto, RepositorioContatos } from '../../shared/repositorio';
import type { ConfigCrm, Conversa, PedidoPainel, RefContato } from '../../shared/crm-tipos';
import { resumoAcompanhando } from '../../shared/crm-acompanhar';
import { abaEfetiva, abaVisivel, abasVisiveis, contarAbas, editarAba as editarAbaDe, filtroDaConfig, filtroLigado as haFiltro, idDaPersonalizada, moverAba as moverAbaDe, novaAba, temNovidade, todasAsAbas, usaListaPropria, validarAba } from '../../shared/crm-abas';
import { montarListaPropria, type ItemListaPropria } from '../../shared/lista-propria';
import { novoId } from '../../shared/crm-store';
import { textoDoCampo } from '../dom';
import { lerLinhaCrm } from '../extrair';
import { linhasDaLista } from '../lista';
import { nomeDaConversaAberta, tituloAberto } from '../execucao';
import { refDaConversaAberta } from './conversa-aberta';
import { esperarAte } from '../dom';
import { encontrar, encontrarTodos } from '../selectors';
import { algumaRelevante } from '../mutacoes';
import { desligarNestaAba } from '../desligada';
import { abrirConversaComRascunho, abrirConversaDaListaPropria, abrirConversaPorTelefoneNaPagina, avisoDeFalhaAoAbrir, consumirAcaoPendente } from './acao-pendente';
import { ligarTelefones } from './telefone-conhecido';
import { lerDadosDoContato, lerTelefoneDosDadosDoContato } from './dados-do-contato';
import { FaixaLead, type AcoesFaixa } from './faixa-lead';
import { TelefoneAutomatico } from './telefone-automatico';
import { SugestoesDaConversa } from './sugestoes-conversa';
import { SugestaoRespostaIa } from './sugestao-resposta';
import { abrirEmail } from './painel-email';
import { abrirConverter, abrirCriarLead, abrirDesvincular, alternarAcompanhar, abrirEtiquetas, abrirReagendar, abrirRegistrarContato, abrirVincular, type ContextoLead } from './painel-lead';
import { ehLeadsCRM, type Acompanhamento, type EstadoLead, type LeadsCRM, type MotivoAcompanhando } from '../../shared/leads';
import { Barra } from './barra';
import { BarraSuperior, iniciaisDe, type ContaTopo } from './barra-superior';
import { abrirAjuda, abrirAjustesFiltro, abrirMenuConta, abrirNovaAba, type ContextoAbas } from './painel-abas';
import { Cabecalho } from './cabecalho';
import { Estado } from './estado';
import { alinharContatoComLead } from '../../shared/alinhar-etiquetas';
import { ehLembreteCrm, type LeadCrm } from '../../shared/crm-remoto';
import { aplicarFiltroNaLista } from './filtro-lista';
import { ListaPropria } from './lista-propria';
import { abrirMenuRespostas, BotaoRespostas } from './painel-respostas';
import { consultaDeAtalho } from '../../shared/crm-modelos';
import { abrirFiltroEtiquetas, abrirPainelCliente } from './painel-cliente';
import { abrirCentral, abrirPainelNovoLembrete, type ContextoLembretes } from './painel-lembrete';
import { fecharPopover, mostrarAviso, popoverAbertoEm } from './popover';
import { chavesDoContato } from '../../shared/desvincular';
import { criarPilhaLembretes, type AvisoLembrete } from './avisos-lembrete';
import { anotarLinha, removerSelo, seloDeEtiquetas } from './linha-extra';
import { rolarELer } from './rolagem';
import { avisarUmaVez } from './ui';
import { TEXTO_MOTIVO_LEITURA } from '../../shared/telefone-auto';
import { BloqueioTelaCrm } from './bloqueio-tela';
import { ObservadorDeSaidas } from './atividade-conversa';
import { adotarUsuarioDaAtividade, registrarAtividade, type ArmazemSerial } from '../../shared/zap-extras';
import { hashDoNome } from '../../shared/equipe';
import { origemDaEtiqueta } from '../../shared/carteira-remoto';

export interface OpcoesCrm {
  agora?: () => Date;
  /** Espera (ms) entre a última mudança no DOM e a releitura da lista. */
  debounceMs?: number;
  /** Intervalo da releitura periódica (tempos decorridos, lembretes vencidos). 0 desliga. */
  periodicoMs?: number;
  /** Onde ficam os dados (padrão: chrome.storage.local via RepositorioLocal). */
  repositorio?: RepositorioContatos;
  /** Bloquear a tela do WhatsApp com vidro embaçado até logar no CRM (padrão: true se o repositório suportar CRM). */
  bloquearSemLogin?: boolean;
}

export interface ControladorCrm {
  estado: Estado;
  /** Relê a lista, grava o estado e redesenha. Seguro: nunca lança. */
  ciclo: () => void;
  parar: () => void;
  /** Contadores do observador de DOM (medição do trabalho evitado; só leitura). */
  metricas: Readonly<MetricasObservador>;
}

export interface MetricasObservador {
  /** Lotes de mudanças entregues pelo MutationObserver. */
  lotes: number;
  /** Lotes descartados por não terem nenhuma mudança relevante. */
  ignorados: number;
  /** Ciclos de leitura/desenho executados. */
  ciclos: number;
}

const MAX_ESPERA_MS = 1000;

/** A busca do WhatsApp está com texto: a lista mostra resultados de busca, não as conversas. */
function buscaAtiva(): boolean {
  const caixa = encontrar(document, 'caixaBusca');
  return caixa != null && textoDoCampo(caixa).trim() !== '';
}

/** A visão "Arquivadas" da coluna esquerda está aberta (o título dela aparece no cabeçalho). */
function emArquivadas(): boolean {
  for (const raiz of encontrarTodos(document, 'cabecalhoColunaEsquerda')) {
    for (const f of raiz.querySelectorAll<HTMLElement>('*')) {
      if (f.children.length > 0) continue;
      if (/^(arquivadas|archived)$/i.test((f.textContent ?? '').replace(/\s+/g, ' ').trim())) return true;
    }
  }
  return false;
}

export async function iniciarCrm(op: OpcoesCrm = {}): Promise<ControladorCrm> {
  const agoraFn = op.agora ?? (() => new Date());
  // Extensão atualizada (↻) com a aba aberta: o Chrome injeta um script novo, mas o antigo continua vivo e
  // desenhando a barra dele (aparecia duplicada). O novo apaga o que sobrou; o antigo se desliga sozinho no ciclo.
  for (const velho of document.querySelectorAll('[data-vita-zap]')) velho.remove();
  let pararTudo: (() => void) | null = null;
  const repo = op.repositorio ?? repositorioPadrao();
  const estado = new Estado(repo);
  await estado.iniciar(() => void consumirAcaoPendente(repo));
  ligarTelefones(estado);
  const barra = new Barra();
  const listaPropria = new ListaPropria();
  /** Aviso da lista própria (ex.: não consegui abrir a conversa). Some ao trocar de aba ou ao abrir outra conversa. */
  let avisoLista: string | null = null;
  let abrindoPelaLista = false;
  const topo = new BarraSuperior();
  const cabecalho = new Cabecalho();
  const bloqueio = new BloqueioTelaCrm();
  // Lead do CRM Lembretes (só existe com login; sem login a faixa não aparece e tudo segue local).
  const leads: LeadsCRM | null = ehLeadsCRM(repo) ? repo : null;
  const faixa = new FaixaLead();
  // 0.7.86: atividade do atendente (contadores do dia, só locais; o envio ao CRM acontece nos gatilhos que já existiam). Só leitura da tela.
  const armazem = repo as unknown as ArmazemSerial;
  const podeContar = typeof armazem.lerChave === 'function' && typeof armazem.gravarChave === 'function';
  const observadorSaidas = new ObservadorDeSaidas();
  let lendoTelefone = false;
  // 0.7.80: telefone descoberto sozinho (data-id das mensagens; senão "Dados do contato", no máximo 1 vez por contato a cada 7 dias, só com a conversa parada).
  const telefoneAuto = new TelefoneAutomatico({ estado, agora: () => Date.now(), lerDados: lerDadosDoContato, aoMudar: () => ciclo() });
  // 0.7.73: sugestões com um clique (só avaliadas aqui, quando a conversa aberta é desenhada; desligadas por padrão).
  const sugestoes = new SugestoesDaConversa({ estado, agora: agoraFn, caixa: () => encontrar(document, 'caixaMensagem'), redesenhar: () => ciclo() });
  // 0.7.74: sugestão de resposta com IA (opcional, desligada por padrão; só sugere texto; a IA só é chamada no clique).
  const sugestaoIa = new SugestaoRespostaIa({ estado, agora: agoraFn, caixa: () => encontrar(document, 'caixaMensagem'), leads, logado: () => contaTopo.tipo === 'logado', redesenhar: () => ciclo() });
  // `em` = quando a conversa pediu o lead ao service worker (quem decide se vai ao CRM é o ServicoCrm: cache de 30 min por contato).
  const leadCache: { chave: string; estado: EstadoLead | null; em: number } = { chave: '', estado: null, em: 0 };
  const ctxRespostas = { estado, nomeDaConversa: nomeDaConversaAberta, caixa: () => encontrar(document, 'caixaMensagem') };
  const botaoRespostas = new BotaoRespostas(ctxRespostas, (ancora) => abrirLembreteDaCaixa(ancora));
  // Estado da barra superior: conta do CRM (leitura local no service worker, sem rede), última contagem por aba, base do ponto verde.
  let contaTopo: ContaTopo = { tipo: 'oculta' };
  let contaEm = 0;
  // Lista "Acompanhar" (etiqueta do CRM): só o que o service worker já guardou; ir ao CRM só ao clicar na aba (máx. 1 a cada 15 min).
  let acomp: Acompanhamento | null = null;
  let chavesAcomp: ReadonlySet<string> = new Set();
  let acompOcupado = false;
  let contagensAtuais: Record<string, number> = {};
  const baseNovidade = new Map<string, number>();

  let lendoLista = false;
  let pararLeitura = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let primeiroPedido = 0;
  let encerrado = false;
  const metricas: MetricasObservador = { lotes: 0, ignorados: 0, ciclos: 0 };
  const inicio = Date.now();

  const ctxLembretes: ContextoLembretes = { estado, agora: agoraFn, abrirConversa: ({ nome, telefone, rascunho, remoto }) => {
      // Lembrete do CRM: pelo telefone (o nome do lead nem sempre é o salvo no WhatsApp). Os locais seguem por nome.
      if (remoto && telefone) {
        void abrirConversaPorTelefoneNaPagina(telefone, nome);
        return;
      }
      void abrirConversaComRascunho(nome, rascunho, telefone);
    },
  };

  /** `cache` = leitura local no service worker (sem rede). `aba` = clique na aba Acompanhar (o serviço limita a 1 consulta por 15 min). */
  function lerAcompanhando(motivo: MotivoAcompanhando): void {
    if (!leads || encerrado) return;
    leads.acompanhando(motivo).then(
      (r) => {
        acomp = r.ok ? r : null;
        chavesAcomp = new Set(r.ok ? r.chaves : []);
        if (!encerrado) ciclo();
      },
      () => undefined,
    );
  }

  /**
   * 0.7.90: contato e lead com as mesmas etiquetas de CLIENTE (só adiciona; interna nunca vai ao lead; uma vez por par contato+lead). Acontece ao abrir a faixa de
   * um contato com lead e ao vincular um lead; sem relógio. O catálogo do CRM vem do cache do serviço (1 h).
   */
  function alinharEtiquetas(ref: RefContato, lead: LeadCrm, chave: string): void {
    if (!leads || !podeContar) return;
    const idDoContato = acharContato(estado.dados, ref)?.id;
    const refComId = idDoContato ? { ...ref, contatoId: idDoContato } : ref;
    void alinharContatoComLead(
      {
        dados: () => estado.dados,
        repo: { garantirEtiquetaDoCrm: (t) => estado.fazer((r) => r.garantirEtiquetaDoCrm(t)), alternarEtiqueta: (rf, id) => estado.fazer((r) => r.alternarEtiqueta(rf, id)) },
        leads,
        arm: armazem,
      },
      refComId,
      lead,
      async () => {
        const c = await leads.catalogoTags();
        return c.ok ? c.tags : null;
      },
    )
      .then((r) => {
        if (encerrado) return;
        if (r.lead && leadCache.chave === chave) leadCache.estado = { tipo: 'lead', lead: r.lead, desatualizado: false, pendentes: 0 };
        if (r.paraOLead + r.paraOContato > 0) ciclo();
      })
      .catch(() => undefined);
  }

  function buscarLead(ref: RefContato, chave: string): void {
    if (!leads) return;
    leadCache.em = Date.now();
    // Telefone lido sozinho: o CRM só MOSTRA o lead achado ("Vincular?"); nunca vincula sem o clique. Quem já disse "Não" não é perguntado de novo.
    const semVincular = telefoneAuto.confirmarVinculo(ref);
    // 0.7.83: leva o id interno do contato (se ele já existe): o vínculo achado pela faixa também é guardado para o contato, e a Carteira o enxerga.
    const idDoContato = acharContato(estado.dados, ref)?.id;
    leads
      .leadDoContato(idDoContato ? { ...ref, contatoId: idDoContato } : ref, semVincular ? { semVincular: true } : undefined)
      .then(
        (e) => {
          if (leadCache.chave !== chave) return;
          leadCache.estado = e.tipo === 'sugerido' && telefoneAuto.recusado(ref) ? { tipo: 'nao-encontrado', semTelefone: false } : e;
          if (e.tipo === 'lead') alinharEtiquetas(ref, e.lead, chave);
        },
        (e: unknown) => {
          if (leadCache.chave === chave) leadCache.estado = { tipo: 'erro', erro: { tipo: 'rede', mensagem: e instanceof Error && e.message ? e.message : 'A extensão não respondeu.' } };
          avisarUmaVez('lead', 'Não consegui consultar o lead no CRM.', e);
        },
      )
      .finally(() => {
        if (!encerrado) ciclo();
      });
  }

  /**
   * Faixa do lead do CRM: pede o lead UMA vez ao abrir a conversa (o ciclo de 30 s e o MutationObserver só
   * redesenham com o que já está em memória, nunca fazem rede). Sem login, confere de novo a cada 20 s (sem rede)
   * para a faixa aparecer logo depois do login.
   */
  /** 0.7.72: "Responsável: ..." do contato que está no funil e que o CRM já conhece (leitura local, sem rede). */
  function textoResponsavelDoContato(ref: RefContato): string | null {
    const c = acharContato(estado.dados, ref);
    return c?.fase ? textoResponsavel(c.responsavel) : null;
  }

  function atualizarFaixa(header: HTMLElement | null, ref: RefContato | null, agora: Date): void {
    if (!leads) return;
    // Só contatos com "CLIENTE" no nome (padrão do dono) ganham faixa e consulta ao CRM: contato pessoal
    // não polui a tela nem acorda o banco.
    if (!header || !ref || !ehContatoCliente(ref.nome)) {
      faixa.remover();
      return;
    }
    const chave = `${chaveDaConversa(ref.nome)}|${ref.telefone ?? ''}`;
    if (leadCache.chave !== chave) {
      Object.assign(leadCache, { chave, estado: null, em: 0 });
      buscarLead(ref, chave);
    } else if (leadCache.estado?.tipo === 'sem-login' && Date.now() - leadCache.em > 20_000) {
      buscarLead(ref, chave);
    }
    const sobre = (abrir: (a: HTMLElement) => void) => (a: HTMLElement) => (popoverAbertoEm(a) ? fecharPopover() : abrir(a));
    const ctxLead: ContextoLead = {
      leads,
      agora: agoraFn,
      atividade: (tipo) => {
        if (podeContar) void registrarAtividade(armazem, { tipo });
      },
      lerTelefoneDosDados: lerTelefoneDosDadosDoContato,
      aplicar: (lead, pendente) => {
        const atual = leadCache.estado?.tipo === 'lead' ? leadCache.estado.pendentes : 0;
        leadCache.estado = { tipo: 'lead', lead, desatualizado: false, pendentes: pendente ? atual + 1 : 0 };
        alinharEtiquetas(ref, lead, leadCache.chave); // 0.7.90: lead acabou de ser vinculado (qualquer caminho): contato e lead ficam com as mesmas etiquetas de cliente
        lerAcompanhando('cache'); // a ação pode ter posto/tirado o lead da lista (leitura local, sem rede)
        ciclo();
      },
      // A ação do usuário já devolveu o lead atualizado (aplicar): não há nova consulta.
      recarregar: () => ciclo(),
      desvincular: async () => {
        // 0.7.96: tira o vínculo de TODAS as chaves deste contato (id, telefone, nome e nomes antigos), recusa o lead para ele e manda a remoção à Carteira.
        const contato = acharContato(estado.dados, ref);
        const refId: RefContato = contato ? { ...ref, contatoId: contato.id } : ref;
        const lead = await leads.desvincularLead(refId, chavesDoContato(refId, contato));
        if (lead == null) return false;
        let tel = ref.telefone;
        // O telefone que só veio do lead sai junto (a conversa não o confirmou); o que a conversa confirmou fica.
        if (contato && (await repo.limparTelefoneDeLead(contato.id))) tel = undefined;
        leadCache.estado = { tipo: 'nao-encontrado', semTelefone: !tel };
        lerAcompanhando('cache');
        ciclo();
        return true;
      },
    };
    const lead = leadCache.estado?.tipo === 'lead' ? leadCache.estado.lead : null;
    const acoes: AcoesFaixa = {
      registrarContato: sobre((a) => abrirRegistrarContato(a, ctxLead, ref)),
      reagendar: sobre((a) => lead && abrirReagendar(a, ctxLead, ref, lead)),
      etiquetas: sobre((a) => lead && abrirEtiquetas(a, ctxLead, ref, lead)),
      converter: sobre((a) => abrirConverter(a, ctxLead, ref)),
      acompanhar: () => {
        if (!lead || acompOcupado) return;
        acompOcupado = true;
        void alternarAcompanhar(ctxLead, ref, lead).finally(() => {
          acompOcupado = false;
        });
      },
      lerTelefone: () => {
        if (lendoTelefone) return;
        lendoTelefone = true;
        void lerDadosDoContato()
          .then((r) => {
            // Guarda no contato com as mesmas salvaguardas de sempre (só contato que já existe; número de outro contato não é misturado) e a faixa busca o lead de novo.
            telefoneAuto.registrarLeitura(ref, r);
            if (r.telefone) mostrarAviso('Li o telefone desta conversa. Procurando o lead no CRM...');
            else mostrarAviso(`Não consegui ler o telefone. ${TEXTO_MOTIVO_LEITURA[r.motivo]}`, 'erro');
          })
          .catch((e: unknown) => avisarUmaVez('ler-telefone', 'Não consegui ler o telefone desta conversa.', e))
          .finally(() => {
            lendoTelefone = false;
            ciclo();
          });
      },
      desvincular: sobre((a) => lead && abrirDesvincular(a, ctxLead, lead)),
      vincular: sobre((a) => abrirVincular(a, ctxLead, ref)),
      criar: sobre((a) => abrirCriarLead(a, ctxLead, ref)),
      email: sobre((a) => lead && abrirEmail(a, ctxLead, lead)),
      escolher: sobre((a) => abrirVincular(a, ctxLead, ref, leadCache.estado?.tipo === 'varios' ? leadCache.estado.candidatos : [])),
      vincularSugerido: (sugerido) => {
        void leads.vincularLead(ref, sugerido.id).then(
          (r) => {
            if (r.ok) ctxLead.aplicar(r.lead, false);
            else avisarUmaVez('vincular-sugerido', `Não consegui vincular o lead: ${r.erro.mensagem}`, null);
          },
          (e: unknown) => avisarUmaVez('vincular-sugerido', 'Não consegui vincular o lead.', e),
        );
      },
      recusarSugestao: () => {
        telefoneAuto.recusar(ref);
        leadCache.estado = { tipo: 'nao-encontrado', semTelefone: false };
        ciclo();
      },
    };
    faixa.atualizar(header, leadCache.estado, agora, acoes, textoResponsavelDoContato(ref), telefoneAuto.motivoDaEspera());
  }

  /** Mantém os botões do cabeçalho da conversa aberta (e fecha o painel se a conversa mudou). */
  function atualizarCabecalho(agora: Date, indice: ReturnType<typeof criarIndice>): void {
    const ref = refDaConversaAberta();
    const header = encontrar(document, 'cabecalhoConversa');
    if (!header || !ref) {
      observadorSaidas.esquecer();
      cabecalho.remover();
      atualizarFaixa(null, null, agora);
      sugestoes.remover();
      sugestaoIa.remover();
      return;
    }
    telefoneAuto.atualizar(ref);
    atualizarFaixa(header, ref, agora);
    // Sugestões: só para contato "CLIENTE" (como a faixa) e logo abaixo da faixa do lead, se ela estiver na tela.
    const faixaNaTela = faixa.h.host.isConnected && faixa.h.host.previousElementSibling === header;
    sugestoes.atualizar(ehContatoCliente(ref.nome) ? (faixaNaTela ? faixa.h.host : header) : null, ref);
    sugestaoIa.atualizar(ehContatoCliente(ref.nome) ? (sugestoes.host ?? (faixaNaTela ? faixa.h.host : header)) : null, ref);
    const contato = acharNoIndice(indice, ref);
    if (podeContar) {
      const novas = observadorSaidas.observar(hashDoNome(ref.nome), ref.nome, Date.now());
      if (novas > 0) {
        const cliente = ehContatoCliente(ref.nome) || !!contato?.fase || leadCache.estado?.tipo === 'lead' || !!contato?.etiquetas.some((id) => estado.dados.etiquetas.some((e) => e.id === id && origemDaEtiqueta(e) === 'cliente'));
        void registrarAtividade(armazem, { tipo: 'mensagem', chave: hashDoNome(ref.nome), cliente, fonte: 'conversa', quantidade: novas, em: Date.now() });
      }
    }
    // Qual conversa está aberta (para fechar o painel ao trocar de conversa): a chave da lista, que
    // não muda quando o contato passa a existir (ao salvar a primeira nota, por exemplo).
    const identidade = chaveDaConversa(ref.nome);
    if (cabecalho.chaveAtual && cabecalho.chaveAtual !== identidade) fecharPopover();
    // Telefone lido do HTML que o contato ainda não tinha: guarda (e junta duplicados pelo telefone).
    if (contato && ref.telefone && !contato.telefone) void estado.fazer((r) => r.registrarVistos([{ ref }]));
    const pendentes = contato ? lembretesDoContato(estado.dados, contato.id) : [];
    cabecalho.atualizar(
      header,
      { nome: ref.nome, chave: identidade, lembretes: pendentes.length, anotacoes: contato?.notas.length ?? 0, vencido: pendentes.some((l) => l.venceEm <= agora.getTime()), ...(contato?.fase ? { fase: contato.fase } : {}), ...(contato?.fase && textoResponsavel(contato.responsavel) ? { responsavel: textoResponsavel(contato.responsavel) as string } : {}) },
      {
        abrirLembrete: (ancora) => (popoverAbertoEm(ancora) ? fecharPopover() : abrirPainelNovoLembrete(ancora, ctxLembretes, ref)),
        abrirCliente: (ancora) => (popoverAbertoEm(ancora) ? fecharPopover() : abrirPainelCliente(ancora, { estado, agora: agoraFn, leads, confirmarVinculo: (r) => telefoneAuto.confirmarVinculo(r) }, ref)),
      },
    );
  }

  /** "Voltar para Todas": sai da aba e desliga o chip de etiquetas (os dois ligam a lista própria). */
  function voltarParaTodas(): void {
    avisoLista = null;
    mudarConfig({ aba: 'todas', filtroEtiquetas: [] });
  }

  /** Clique numa linha da lista própria: só ABRE a conversa (sem rascunho), pelo mesmo mecanismo dos lembretes. */
  async function abrirDaListaPropria(item: ItemListaPropria): Promise<void> {
    if (abrindoPelaLista || encerrado) return;
    abrindoPelaLista = true;
    avisoLista = null;
    // A lista própria sai da frente (invisível, sem clique) para não cobrir a busca e os resultados do WhatsApp; volta no fim, na mesma aba.
    listaPropria.sairDaFrente(true);
    try {
      const soLead = item.chave.startsWith('lead:') && item.quando === '';
      const r = await abrirConversaDaListaPropria(item.nome, item.telefone, soLead);
      if (!r.ok) {
        avisoLista = avisoDeFalhaAoAbrir(item.nome, r.aberta);
        mostrarAviso(avisoLista, 'erro');
      }
    } catch (e) {
      avisoLista = avisoDeFalhaAoAbrir(item.nome, tituloAberto());
      avisarUmaVez('abrir-lista-propria', 'Falha ao abrir a conversa pela lista própria.', e);
    } finally {
      listaPropria.sairDaFrente(false);
      abrindoPelaLista = false;
      if (!encerrado) ciclo();
    }
  }

  const barraSuperiorLigada = (): boolean => estado.dados.config.barraSuperior !== false;
  const logadoNoCrm = (): boolean => contaTopo.tipo === 'logado';
  const filtroAtual = (): FiltroLista => filtroDaConfig(estado.dados.config, !barraSuperiorLigada(), logadoNoCrm() ? chavesAcomp : null);

  function mudarConfig(parcial: Partial<ConfigCrm>): void {
    if (parcial.aba !== undefined) avisoLista = null;
    estado.dados.config = { ...estado.dados.config, ...parcial };
    void estado.repo.salvarConfig(estado.dados.config).catch((e: unknown) => avisarUmaVez('config', 'Não consegui gravar o filtro.', e));
    ciclo();
  }

  /** Lê a conta do CRM (cache local no service worker: não há rede). No máximo uma vez a cada 5 s. */
  function lerConta(forcar = false): void {
    if (!leads || encerrado) return;
    if (!forcar && Date.now() - contaEm < 5000) return;
    contaEm = Date.now();
    leads.conta().then(
      (c) => {
        const logado = !!c.usuario;
        contaTopo = logado ? { tipo: 'logado', nome: c.usuario!.name, email: c.usuario!.email, iniciais: iniciaisDe(c.usuario!.name, c.usuario!.email) } : { tipo: 'sem-login' };
        if (c.usuario && podeContar) void adotarUsuarioDaAtividade(armazem, c.usuario.id);
        if (c.usuario) lerAcompanhando('cache');
        else {
          acomp = null;
          chavesAcomp = new Set();
        }
        if (op.bloquearSemLogin !== false) {
          bloqueio.render({
            logado,
            aoEntrar: async (email, senha) => {
              const r = await leads.entrar(email, senha);
              if (r.ok) lerConta(true);
              return r.ok ? { ok: true } : { ok: false, mensagem: r.erro.mensagem };
            },
            aoConectarSessao: async () => {
              const r = await leads.conectarPelaSessao();
              if (r.ok) lerConta(true);
              return r.ok ? { ok: true } : { ok: false, mensagem: r.erro.mensagem };
            },
            aoUsarSemExtensao: () => {
              desligarNestaAba();
              pararTudo?.();
            },
          });
        }
        if (!encerrado) ciclo();
      },
      () => undefined,
    );
  }

  /** Abre o painel lateral na aba pedida: grava o pedido (o painel lê) e avisa o service worker, que abre o painel. */
  function abrirPainel(aba: PedidoPainel['aba']): void {
    mudarConfig({ pedidoPainel: { aba, ts: Date.now() } });
    try {
      void Promise.resolve(chrome.runtime.sendMessage({ vz: 'painel', aba })).catch(() => undefined);
    } catch {
      /* a extensão foi recarregada: o usuário abre o painel pelo ícone */
    }
  }

  /** Ícone de relógio da caixa de digitação: o mesmo popover de lembrete do cabeçalho da conversa. */
  function abrirLembreteDaCaixa(ancora: HTMLElement): void {
    if (popoverAbertoEm(ancora)) return fecharPopover();
    const ref = refDaConversaAberta();
    if (!ref) return mostrarAviso('Abra uma conversa para criar o lembrete.', 'erro');
    abrirPainelNovoLembrete(ancora, ctxLembretes, ref, true);
  }

  const ctxAbas: ContextoAbas = {
    config: () => estado.dados.config,
    etiquetas: () => estado.dados.etiquetas,
    criarAba: (a) => {
      const c = estado.dados.config;
      const erro = validarAba(c, a);
      if (erro) return erro;
      const id = novoId();
      mudarConfig({ abasPersonalizadas: [...(c.abasPersonalizadas ?? []), novaAba(id, a)], aba: idDaPersonalizada(id) });
      return null;
    },
    editarAba: (id, a) => {
      const c = estado.dados.config;
      const erro = validarAba(c, a, id);
      if (erro) return erro;
      mudarConfig({ abasPersonalizadas: editarAbaDe(c.abasPersonalizadas ?? [], id, a) });
      return null;
    },
    moverAba: (id, delta) => mudarConfig({ abasPersonalizadas: moverAbaDe(estado.dados.config.abasPersonalizadas ?? [], id, delta) }),
    excluirAba: (id) => {
      const c = estado.dados.config;
      const aba = idDaPersonalizada(id);
      mudarConfig({ abasPersonalizadas: (c.abasPersonalizadas ?? []).filter((x) => x.id !== id), aba: c.aba === aba ? 'todas' : c.aba, abasOcultas: (c.abasOcultas ?? []).filter((x) => x !== aba) });
    },
    escolherDias: (dias) => mudarConfig({ diasSemResposta: dias }),
    alternarGrupos: () => mudarConfig({ ocultarGrupos: estado.dados.config.ocultarGrupos !== true }),
    contagens: () => contagensAtuais,
    alternarAbaVisivel: (id) => {
      const c = estado.dados.config;
      const def = todasAsAbas(c).find((a) => a.id === id);
      // Ligar/desligar vale para o que o usuário vê agora (aba de funil sem conversas está escondida por padrão).
      const visivel = def ? abaVisivel(c, def, contagensAtuais) : !(c.abasOcultas ?? []).includes(id);
      const ocultas = visivel ? [...new Set([...(c.abasOcultas ?? []), id])] : (c.abasOcultas ?? []).filter((x) => x !== id);
      const mostradas = visivel ? (c.abasMostradas ?? []).filter((x) => x !== id) : [...new Set([...(c.abasMostradas ?? []), id])];
      mudarConfig({ abasOcultas: ocultas, abasMostradas: mostradas, aba: ocultas.includes(c.aba) ? 'todas' : c.aba });
    },
  };

  /** Clique numa aba da barra superior: filtra e zera o ponto verde (guarda quantas conversas ela tinha agora). */
  function escolherAbaTopo(id: string): void {
    const n = contagensAtuais[id] ?? 0;
    baseNovidade.set(id, n);
    avisoLista = null;
    if (id === 'acompanhar') lerAcompanhando('aba');
    mudarConfig({ aba: id, abasVistas: { ...(estado.dados.config.abasVistas ?? {}), [id]: n } });
  }

  function dispensar(conversa: Conversa): void {
    const ref: RefContato = { nome: conversa.nome, telefone: conversa.telefone };
    void estado.fazer((r) => r.dispensar(ref, conversa.ass)).then(() => ciclo());
  }

  /** Atualiza as conversas guardadas com o que a lista mostra agora. */
  function lerEstado(elementos: HTMLElement[], arquivadas: boolean): void {
    const agora = agoraFn();
    let mudou = false;
    const indice = criarIndice(estado.dados);
    const vistos: ItemVisto[] = [];
    for (const el of elementos) {
      const leitura = lerLinhaCrm(el);
      if (!leitura || leitura.digitando) continue;
      const anterior = estado.dados.conversas[leitura.chave];
      const nova = atualizarConversa(anterior, leitura, agora, arquivadas);
      if (anterior && JSON.stringify({ ...anterior, vistaEm: 0 }) === JSON.stringify({ ...nova, vistaEm: 0 }) && agora.getTime() - anterior.vistaEm < 6 * 3_600_000) continue;
      estado.dados.conversas[leitura.chave] = nova;
      mudou = true;
      // Contato que o usuário já anotou: guarda o telefone aprendido e o instante da última mensagem.
      const ref = { nome: nova.nome, telefone: nova.telefone };
      const contato = acharNoIndice(indice, ref);
      const instante = instanteDaUltima(nova);
      if (contato && ((nova.telefone && !contato.telefone) || instante > (contato.ultimoContatoEm ?? 0))) vistos.push({ ref, ultimoContatoEm: instante });
    }
    if (mudou) estado.conversasMudaram();
    if (vistos.length > 0) void estado.fazer((r) => r.registrarVistos(vistos)).catch((e: unknown) => avisarUmaVez('vistos', 'Não consegui gravar o último contato.', e));
  }

  function ciclo(): void {
    if (encerrado) return;
    metricas.ciclos += 1;
    if (scriptOrfao()) {
      pararTudo?.();
      return;
    }
    try {
      const lista = encontrar(document, 'painelLateral');
      if (!lista) {
        // O WhatsApp demora a montar a tela: só vira aviso se continuar sem lista depois de 30 s.
        if (Date.now() - inicio > 30_000) avisarUmaVez('lista', 'Lista de conversas não encontrada (seletor painelLateral); o CRM fica em silêncio até ela aparecer.');
        barra.remover();
        listaPropria.remover();
        topo.remover();
        return;
      }
      barra.garantirNoLugar(lista);
      const agora = agoraFn();
      const busca = buscaAtiva();
      const arquivadas = emArquivadas();
      const elementos = linhasDaLista();
      if (!busca) lerEstado(elementos, arquivadas);

      if (elementos.length > 0 && !elementos.some((el) => encontrar(el, 'tituloLinha'))) {
        avisarUmaVez('titulo', 'Não achei o nome das conversas nas linhas (seletor tituloLinha); contadores e filtros ficam parados.');
      }

      const dados = estado.dados;
      const indice = criarIndice(dados);
      const contatoDe = (c: Conversa) => acharNoIndice(indice, { nome: c.nome, telefone: c.telefone });
      const conversas = Object.values(dados.conversas);
      const filtro = filtroAtual();
      // 0.7.79: aba que depende de dados da extensão (fase, etiqueta, lead) = lista PRÓPRIA sobre a do WhatsApp (que é virtualizada).
      // Com a busca do WhatsApp em uso os resultados dela precisam aparecer (menos quando a própria lista está abrindo uma conversa).
      const abaDaLista = abaEfetiva(dados.config, !barraSuperiorLigada(), logadoNoCrm());
      const propria = (!busca || abrindoPelaLista) && !arquivadas && usaListaPropria(dados.config, abaDaLista);
      const filtroLigado = !busca && !arquivadas && !lendoLista && !propria && haFiltro(filtro);

      const leituras = elementos.map((el) => {
        const l = lerLinhaCrm(el);
        return { el, leitura: l, conversa: l ? dados.conversas[l.chave] : undefined };
      });
      aplicarFiltroNaLista(
        leituras.map(({ el, conversa }) => ({ el, mostrar: !filtroLigado || !conversa || passaNoFiltro(conversa, contatoDe(conversa), filtro, agora) })),
        filtroLigado,
      );
      if (propria) {
        const def = todasAsAbas(dados.config).find((a) => a.id === abaDaLista);
        const resultado = montarListaPropria({
          conversas,
          contatoDe,
          config: dados.config,
          contatos: Object.values(dados.contatos),
          filtro,
          aba: abaDaLista,
          tituloDaAba: def?.rotulo ?? (abaDaLista === 'todas' ? 'Todas' : 'Conversas'),
          agora,
          catalogo: dados.etiquetas,
          acompanhando: acomp?.leads ?? null,
        });
        listaPropria.garantirNoLugar(lista);
        listaPropria.render(
          {
            resultado,
            aviso: avisoLista,
            nota: resultado.cortadoPeloChip ? `O filtro de Etiquetas está ligado: ${resultado.itens.length} de ${resultado.totalDaAba} contatos.` : null,
          },
          { abrir: (item) => void abrirDaListaPropria(item), voltar: () => voltarParaTodas() },
        );
      } else {
        listaPropria.remover();
        avisoLista = null;
      }
      // Selos por linha: a fase do funil (sempre que o contato tem) e, nas abas Precisa/Aguardando, a idade e o "dispensar".
      // O selo só é refeito quando a chave dele muda (conversa, fase, idade): um ciclo sem mudança não toca no DOM.
      for (const { el, leitura, conversa } of leituras) {
        if (!conversa) {
          // Resultado de busca de contato que a extensão nunca viu na lista (a busca não grava conversas): o selo vem do contato
          // anotado, achado pelo nome (ou telefone) da linha, igual ao que o painel do cliente usa. Sem idade nem "dispensar".
          const doContato = leitura && !leitura.grupo ? acharNoIndice(indice, { nome: leitura.nome, telefone: leitura.telefone }) : undefined;
          const etiq = seloDeEtiquetas(doContato, dados.etiquetas);
          if (leitura && doContato && (doContato.fase || etiq.etiquetas)) anotarLinha(el, { ...(doContato.fase ? { fase: doContato.fase } : {}), ...etiq }, `${leitura.chave}|sem-conversa`);
          else removerSelo(el);
          continue;
        }
        const contato = contatoDe(conversa);
        const comIdade = filtroLigado && (filtro.aba === 'precisa' || filtro.aba === 'aguardando');
        const k = comIdade ? classificar(conversa, contato) : null;
        anotarLinha(
          el,
          {
            ...(contato?.fase ? { fase: contato.fase } : {}),
            ...seloDeEtiquetas(contato, dados.etiquetas),
            ...(comIdade ? { idade: idadeDaUltima(conversa, agora).texto, aoDispensar: filtro.aba === 'precisa' && k?.precisa ? () => dispensar(conversa) : undefined } : {}),
          },
          `${conversa.chave}|${conversa.ass}`,
        );
      }

      atualizarCabecalho(agora, indice);
      botaoRespostas.posicionar(encontrar(document, 'caixaMensagem'));

      const cfg = dados.config;
      contagensAtuais = { ...contarAbas(conversas, contatoDe, cfg, Object.values(dados.contatos)), acompanhar: acomp?.leads.length ?? 0 };
      const acompVencidos = acomp ? resumoAcompanhando(acomp.leads, agora).vencidos : 0;
      const vencidos = contarVencidos(dados.lembretes, agora);
      if (barraSuperiorLigada()) {
        topo.garantirNoLugar();
        const ativa = abaEfetiva(cfg, false, logadoNoCrm(), contagensAtuais);
        topo.render(
          {
            abas: abasVisiveis(cfg, logadoNoCrm(), contagensAtuais).map((a) => {
              const n = contagensAtuais[a.id] ?? 0;
              const salva = cfg.abasVistas?.[a.id];
              const base = salva === undefined ? undefined : Math.min(baseNovidade.get(a.id) ?? salva, salva, n);
              if (base !== undefined) baseNovidade.set(a.id, base);
              return { ...a, n, ativa: a.id === ativa, novidade: temNovidade(n, base), ...(a.id === 'acompanhar' && acompVencidos > 0 ? { alerta: true } : {}) };
            }),
            vencidos,
            conta: contaTopo,
          },
          {
            escolherAba: escolherAbaTopo,
            novaAba: (ancora) => (popoverAbertoEm(ancora) ? fecharPopover() : abrirNovaAba(ancora, ctxAbas)),
            ajustes: (ancora) => (popoverAbertoEm(ancora) ? fecharPopover() : abrirAjustesFiltro(ancora, ctxAbas)),
            respostas: (ancora) => (popoverAbertoEm(ancora) ? fecharPopover() : void abrirMenuRespostas(ancora, ctxRespostas, { acima: false })),
            lembretes: (ancora) => (popoverAbertoEm(ancora) ? fecharPopover() : abrirCentral(ancora, ctxLembretes)),
            clientes: () => abrirPainel('clientes'),
            ajuda: (ancora) => (popoverAbertoEm(ancora) ? fecharPopover() : abrirAjuda(ancora)),
            conta: (ancora) => {
              if (popoverAbertoEm(ancora)) return fecharPopover();
              if (contaTopo.tipo !== 'logado' || !leads) return abrirPainel('dados');
              abrirMenuConta(ancora, { nome: contaTopo.nome, email: contaTopo.email, abrirPainel: () => abrirPainel('dados'), sair: () => void leads.sair().then(() => lerConta(true), () => undefined) });
            },
          },
        );
      } else {
        topo.remover();
      }

      barra.render(
        {
          compacta: barraSuperiorLigada(),
          aba: abaEfetiva(cfg, !barraSuperiorLigada()),
          contagens: { todas: contagensAtuais.todas, naoLidas: contagensAtuais.naoLidas, precisa: contagensAtuais.precisa, aguardando: contagensAtuais.aguardando },
          dias: filtro.diasSemResposta,
          etiquetasMarcadas: filtro.etiquetas.length,
          vencidos,
          emArquivadas: arquivadas,
          lendoLista,
          avisos: diagnosticoDaLeitura(conversas.filter((c: Conversa) => !c.arquivada)),
        },
        {
          escolherAba: (id) => mudarConfig({ aba: id }),
          escolherDias: (dias) => mudarConfig({ diasSemResposta: dias }),
          abrirEtiquetas: (ancora) =>
            popoverAbertoEm(ancora)
              ? fecharPopover()
              : abrirFiltroEtiquetas(ancora, { estado, leads, marcadas: () => estado.dados.config.filtroEtiquetas, aoMudar: (ids) => mudarConfig({ filtroEtiquetas: ids }) }),
          abrirLembretes: (ancora) => (popoverAbertoEm(ancora) ? fecharPopover() : abrirCentral(ancora, ctxLembretes)),
          lerLista: () => void lerListaToda(),
        },
      );
    } catch (e) {
      avisarUmaVez('ciclo', 'Falha ao atualizar o CRM; seguindo em silêncio.', e);
    } finally {
      observador.takeRecords(); // descarta as mudanças de DOM que nós mesmos acabamos de fazer
    }
  }

  async function lerListaToda(): Promise<void> {
    if (lendoLista) {
      pararLeitura = true;
      return;
    }
    lendoLista = true;
    pararLeitura = false;
    ciclo();
    try {
      await rolarELer(() => ciclo(), () => pararLeitura || encerrado);
    } catch (e) {
      avisarUmaVez('rolagem', 'Falha ao rolar a lista de conversas.', e);
    } finally {
      lendoLista = false;
      ciclo();
    }
  }

  // Só agenda o ciclo quando alguma mudança importa (ver mutacoes.ts); `metricas` conta o trabalho evitado.
  const observador = new MutationObserver((registros) => {
    metricas.lotes += 1;
    if (!algumaRelevante(registros)) {
      metricas.ignorados += 1;
      return;
    }
    agendar();
  });
  function agendar(): void {
    if (encerrado) return;
    // NÃO pausar com a aba escondida (0.7.48 pausava e quebrou o envio): o Chrome marca a aba como escondida
    // também com a janela coberta por outra, e o envio automático roda assim. Sem o ciclo, o filtro das abas
    // continuava escondendo/deslocando as linhas dos resultados da busca e o clique caía no contato errado.
    const agora = Date.now();
    if (primeiroPedido === 0) primeiroPedido = agora;
    if (timer) clearTimeout(timer);
    const espera = Math.min(op.debounceMs ?? 250, Math.max(0, MAX_ESPERA_MS - (agora - primeiroPedido)));
    timer = setTimeout(() => {
      timer = null;
      primeiroPedido = 0;
      ciclo();
    }, espera);
  }

  // Digitar "/atalho" na caixa de mensagem abre o menu de respostas rápidas (só escuta; não escreve nada).
  const aoDigitar = (e: Event): void => {
    try {
      const caixa = encontrar(document, 'caixaMensagem');
      if (!caixa || !(e.target instanceof Node) || !caixa.contains(e.target)) return;
      botaoRespostas.aoDigitar(consultaDeAtalho(textoDoCampo(caixa)));
    } catch (erro) {
      avisarUmaVez('atalho', 'Falha ao ler o atalho digitado.', erro);
    }
  };
  document.addEventListener('input', aoDigitar, true);
  window.addEventListener('resize', ciclo);
  window.addEventListener('scroll', agendar, { capture: true, passive: true });
  // Voltou para a aba do WhatsApp (por exemplo depois de entrar no CRM pelo painel): confere a conta (leitura local, sem rede).
  const aoVoltar = (): void => {
    if (document.visibilityState !== 'hidden') lerConta();
  };
  window.addEventListener('focus', aoVoltar);
  document.addEventListener('visibilitychange', aoVoltar);

  observador.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['style', 'class'] });
  const removerOuvinte = estado.ouvir(() => agendar()); // só redesenha: mudança em outra parte não gera consulta ao CRM
  const periodico = op.periodicoMs === 0 ? null : setInterval(ciclo, op.periodicoMs ?? 30_000);
  ciclo();
  lerConta(true);
  const pilhaLembretes = criarPilhaLembretes({
    abrirConversa: (l) => ctxLembretes.abrirConversa({ nome: l.nome, telefone: l.telefone, rascunho: l.rascunho, remoto: ehLembreteCrm(l.id) }),
    abrirLista: () => abrirPainel('lembretes'),
  });
  const aoMensagemLembrete = (msg: unknown) => {
    if (typeof msg === 'object' && msg !== null && (msg as { tipo?: string }).tipo === 'vitaZap:lembreteDisparado') {
      const lembrete = (msg as { lembrete?: AvisoLembrete }).lembrete;
      if (lembrete && typeof lembrete.id === 'string' && typeof lembrete.nome === 'string') pilhaLembretes.mostrar(lembrete);
    }
  };
  chrome.runtime?.onMessage?.addListener?.(aoMensagemLembrete);

  // A aba do WhatsApp Web carregou: busca os lembretes do CRM (no máximo 1 por hora; sem login não faz nada).
  if (leads) void leads.sincronizarLembretes('aba-whatsapp').catch(() => undefined);
  // Pedido pendente (clique na notificação com o WhatsApp Web ainda carregando): espera a lista e executa.
  void esperarAte(() => encontrar(document, 'painelLateral'), 60_000, 500).then((lista) => (lista && !encerrado ? consumirAcaoPendente(repo) : undefined));

  const controlador: ControladorCrm = {
    estado,
    ciclo,
    metricas,
    parar: () => {
      encerrado = true;
      telefoneAuto.parar();
      ligarTelefones(null);
      observador.disconnect();
      removerOuvinte();
      if (timer) clearTimeout(timer);
      if (periodico) clearInterval(periodico);
      barra.remover();
      listaPropria.remover();
      topo.remover();
      cabecalho.remover();
      faixa.remover();
      sugestoes.remover();
      sugestaoIa.remover();
      botaoRespostas.remover();
      bloqueio.remover();
      document.removeEventListener('input', aoDigitar, true);
      window.removeEventListener('resize', ciclo);
      window.removeEventListener('scroll', agendar, true);
      window.removeEventListener('focus', aoVoltar);
      document.removeEventListener('visibilitychange', aoVoltar);
      chrome.runtime?.onMessage?.removeListener?.(aoMensagemLembrete);
      fecharPopover();
      pilhaLembretes.remover();
      estado.encerrar();
    },
  };
  pararTudo = controlador.parar;
  return controlador;
}

/** Script de uma versão anterior da extensão (o Chrome tirou o `runtime.id` dele): deve se desligar. */
function scriptOrfao(): boolean {
  try {
    return typeof chrome !== 'undefined' && !!chrome.runtime && 'id' in chrome.runtime && !chrome.runtime.id;
  } catch {
    return true;
  }
}

// Sinal de pausa da varredura: a varredura (content script) lê por aqui (o RepositorioLocal só entra pelos pontos de entrada).
export { lerPausaVarredura } from '../../shared/repositorio-local';
