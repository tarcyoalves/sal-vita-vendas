import { useEffect, useMemo, useRef, useState } from 'react';
import { bloqueiosParaFiltro } from '../shared/bloqueio';
import { guardarAnexos, listarConversasMinhas, salvarCampanha, type Banco } from '../shared/banco';
import { montarMetadados, validarAnexos } from '../shared/anexos';
import { CampoAnexos, ListaAnexos } from './Anexos';
import { type Campanha, criarItens, type ItemCampanha, novoId, textoDoItem, validarParaAprovar } from '../shared/campanha';
import { DIAS_SEM_REPETIR, MARCADOR_PRIMEIRO_NOME, MAX_VARIACOES } from '../shared/constantes';
import { formatarDataBr, lerDataIso, hojeNoFuso, somarDias, diferencaDias } from '../shared/datas';
import { agruparForaPorOutraRegra, conferirContatos, exigeConfirmacao, formatarDataHoraBr, resumoDaVarredura, TEXTO_NENHUM_CONTATO_VARRIDO } from '../shared/conferir-contato';
import { filtrosDaCampanhaPorEtiqueta, nomeDaCampanhaPorEtiqueta, type ModoEtiqueta } from '../shared/campanha-etiqueta';
import { aplicarFiltros, type ContatoAvaliado, ehMotivoAConferir, ehMotivoSemMensagemMinha, type Filtros, MOTIVO_SEM_MENSAGEM_MINHA, MOTIVO_SINAL_DESCONHECIDO, temRegistroDoAtendente, ultimoEnvioPorChave } from '../shared/filtros';
import { LIMITE_CONFERENCIA, mapaConversasMinhas, type ConversaMinha } from '../shared/conversa-minha';
import { separarTermos } from '../shared/nomes';
import { DDDS_POR_UF, ddsDaUf, incluirDddsDaUf, lerRegiao } from '../shared/regiao';
import { validarModelos } from '../shared/texto';
import type { DadosLocais } from './App';
import { carregarRotinasSalvas, lerPreferencia, lerSoComConversaMinha, salvarPreferencia, salvarRotinas, salvarSoComConversaMinha } from './preferencias';
import type { CrmPainel } from './crm';
import { acharContato } from '../shared/crm-contatos';
import { contatoIdsPorChave, telefonesConhecidosPorChave } from '../shared/crm-telefone-conhecido';
import { chavesComLeadNoCrm, lerFontesDeLead, SEM_FONTES_DE_LEAD } from '../shared/sinais-lead';
import { lerEstadoTriagem } from '../shared/banco';
import { ConferenciaAuto } from './ConferenciaAuto';
import { conferirAutomaticamente, useConferenciaAuto } from './conferencia-automatica';
import { CORES_ETIQUETA, FASES, type Fase } from '../shared/crm-tipos';
import { chaveDaConversa } from '../shared/crm-regras';
import { novaRotina, type Rotina } from '../shared/rotinas';
import { CAMPANHA_ULTIMA, temExtras, type FiltrosExtras, type GrupoFiltravel } from '../shared/filtros-avancados';
import type { SituacaoRelatorio } from '../shared/relatorio-campanha';
import { ContadorAoVivo, ESTADO_EXTRAS_VAZIO, estadoDeExtras, MaisFiltros, paraFiltrosExtras, TagsExtras, type EstadoExtras, type SituacaoDasCompras } from './FiltrosAvancados';
import { lerCacheCompras, obterCompras, type CacheCompras } from './compras-motor';
import { gruposDaTriagem, resultadoDaCampanha, ultimaCampanhaComEnvios } from './previa-fontes';
import { normalizarTexto } from '../shared/nomes';
import { unirCatalogo } from '../shared/etiquetas-crm';
import { agruparPorAba, grupoDaEtiqueta } from '../shared/grupos-etiqueta';
import type { ResultadoTrava } from '../shared/trava-agendamento';
import { useTrava } from './trava';
import { useEquipe, useVersaoEquipe } from './equipe';
import { AvisoOptOutPendente } from './SeloOptOut';
import { contatadoPelaEquipe, indisponibilidadeDaEquipe } from './sincronia-equipe';
import { conferirConversas, type DependenciasConferir } from './conferir-conversas-motor';
import { assinarTrava, donoDaTrava, liberar, ROTULO_DONO, tentarTravar } from './trava-whatsapp';
import { pedir } from './whatsapp';

interface Props {
  db: Banco;
  dados: DadosLocais;
  aoAprovar: (campanhaId: string) => Promise<void>;
  crm?: CrmPainel;
  aoIrParaVarredura?: () => void;
  /** Os dados locais mudaram por fora (ex.: o "não enviar mais" de outro atendente chegou): recarrega. */
  aoMudar?: () => Promise<void>;
  /** 0.7.80: campanha por etiqueta (lista, filtros e nome vêm do `CampanhaPorEtiqueta`; a Prévia normal não é alterada nem grava preferência). */
  campanhaEtiqueta?: ModoEtiqueta | null;
  /** Só para testes: troca o pedido ao WhatsApp, a pausa e o sorteio da "Conferir nas conversas". */
  dependenciasConferir?: Partial<Pick<DependenciasConferir, 'pedir' | 'esperar' | 'aleatorio'>>;
}

const TEXTO_EXEMPLO = `Boa tarde, ${MARCADOR_PRIMEIRO_NOME}, tudo bem? Como estão de sal por aí?`;

export function Previa({ db, dados, aoAprovar, crm, aoIrParaVarredura, aoMudar, dependenciasConferir, campanhaEtiqueta }: Props) {
  const hojeBr = new Date().toLocaleDateString('pt-BR');
  const [nome, setNome] = useState(`Campanha ${hojeBr}`);
  const chaveModoEtiqueta = campanhaEtiqueta ? JSON.stringify([campanhaEtiqueta.etiquetas, campanhaEtiqueta.modo, campanhaEtiqueta.naoTem]) : '';
  useEffect(() => {
    // O nome acompanha a escolha das etiquetas (o atendente pode trocar depois); ao sair do modo, volta ao nome padrão.
    setNome(campanhaEtiqueta ? nomeDaCampanhaPorEtiqueta(campanhaEtiqueta, new Date()) : `Campanha ${new Date().toLocaleDateString('pt-BR')}`);
  }, [chaveModoEtiqueta]); // eslint-disable-line react-hooks/exhaustive-deps
  const [contem, setContem] = useState(() => lerPreferencia('termo', 'CLIENTE'));
  const [incluirSemConversa, setIncluirSemConversa] = useState(false);
  const [naoContem, setNaoContem] = useState('');
  // 0.7.63: palavra inteira (ligada por padrão nos filtros NOVOS do painel) e região por UF/DDD.
  const [palavraInteira, setPalavraInteira] = useState(() => lerPreferencia('palavraInteira', '1') !== '0');
  const [regiao, setRegiao] = useState(() => lerPreferencia('regiao', ''));
  // 0.7.66: região rigorosa por padrão (quem não dá para conferir fica FORA); ligado = mostra esses contatos em "revisar".
  const [regiaoMostrarIncertos, setRegiaoMostrarIncertos] = useState(() => lerPreferencia('regiaoMostrarIncertos', '0') === '1');
  const [conferir, setConferir] = useState('');
  // 0.7.67: "conversa minha conferida" (gravada por "Conferir nas conversas") + estado da conferência em andamento.
  const [conversasMinhas, setConversasMinhas] = useState<ConversaMinha[]>([]);
  const [progressoConf, setProgressoConf] = useState<{ feitos: number; total: number; nome: string } | null>(null);
  const [resultadoConf, setResultadoConf] = useState<string | null>(null);
  const [avisoConf, setAvisoConf] = useState<string | null>(null);
  const [donoConf, setDonoConf] = useState(donoDaTrava());
  const pararConfRef = useRef(false);
  useEffect(() => assinarTrava(() => setDonoConf(donoDaTrava())), []);
  useEffect(() => {
    let vivo = true;
    void listarConversasMinhas(db).then((l) => {
      if (vivo) setConversasMinhas(l);
    });
    return () => {
      vivo = false;
    };
  }, [db]);
  const conversaMinhaPorChave = useMemo(() => mapaConversasMinhas(conversasMinhas), [conversasMinhas]);
  // 0.7.76: quem tem lead no CRM por telefone (ou vínculo gravado) conta como "já falei": só leitura do que a extensão já guardou (nenhuma chamada ao CRM).
  const [leadNoCrmPorChave, setLeadNoCrmPorChave] = useState<ReadonlySet<string>>(() => new Set());
  const autoConf = useConferenciaAuto();
  useEffect(() => {
    let vivo = true;
    void (async () => {
      const armazem = crm?.repo;
      const fontes = armazem?.lerChave ? await lerFontesDeLead(armazem, (await lerEstadoTriagem(db).catch(() => null))?.crm ?? null).catch(() => SEM_FONTES_DE_LEAD) : SEM_FONTES_DE_LEAD;
      const tel = telefonesConhecidosPorChave(crm?.dados, dados.contatos);
      const conjunto = chavesComLeadNoCrm(dados.contatos, tel, contatoIdsPorChave(crm?.dados, dados.contatos), fontes);
      if (vivo) setLeadNoCrmPorChave(conjunto);
    })();
    return () => {
      vivo = false;
    };
  }, [db, crm?.repo, crm?.dados, dados.contatos, autoConf.rodando]);
  const regiaoLida = useMemo(() => lerRegiao(regiao), [regiao]);
  const regiaoItens = useMemo(() => [...regiaoLida.ufs, ...regiaoLida.ddds], [regiaoLida]);
  const [antesDe, setAntesDe] = useState('');
  const [depoisDe, setDepoisDe] = useState('');
  const [dias, setDias] = useState(DIAS_SEM_REPETIR);
  const [base, setBase] = useState(() => lerPreferencia('textoBase', TEXTO_EXEMPLO));
  const [variacoes, setVariacoes] = useState<string[]>(() => Array.from({ length: MAX_VARIACOES }, () => ''));
  const [anexosArquivos, setAnexosArquivos] = useState<File[]>([]);
  const [itens, setItens] = useState<ItemCampanha[] | null>(null);
  const [assinaturaPrevia, setAssinaturaPrevia] = useState('');
  const [errosAprovacao, setErrosAprovacao] = useState<string[]>([]);
  const [salvando, setSalvando] = useState(false);
  const [tagsSelecionadas, setTagsSelecionadas] = useState<string[]>([]);
  const [criandoTag, setCriandoTag] = useState(false);
  const [novaTagNome, setNovaTagNome] = useState('');
  const [novaTagCor, setNovaTagCor] = useState<string>(CORES_ETIQUETA[0]);
  const [erroTag, setErroTag] = useState<string | null>(null);
  const [fasesSelecionadas, setFasesSelecionadas] = useState<Fase[]>([]);
  const [aguardandoResposta, setAguardandoResposta] = useState(false);
  // Mesma preferência do painel Varredura (ligada por padrão): as duas telas têm de mostrar a mesma escolha.
  const [soMinha, setSoMinha] = useState(() => lerSoComConversaMinha());
  const [rotinas, setRotinas] = useState<Rotina[]>(() => carregarRotinasSalvas());
  const [rotinaAtivaId, setRotinaAtivaId] = useState<string | null>(null);
  const [modalCriarRotina, setModalCriarRotina] = useState(false);
  const [tagsCrmRemotas, setTagsCrmRemotas] = useState<Array<{ id: number | string; nome: string; cor: string }>>([]);

  // 0.7.78: filtros novos (tags com modo, última compra, grupo da Triagem, campanha anterior, faixa de dias).
  const [extras, setExtras] = useState<EstadoExtras>(ESTADO_EXTRAS_VAZIO);
  const [loginCrm, setLoginCrm] = useState(false);
  const [cacheCompras, setCacheCompras] = useState<CacheCompras | null>(() => lerCacheCompras(Date.now()));
  const [statusCompras, setStatusCompras] = useState<'ocioso' | 'consultando' | { erro: string }>('ocioso');
  const [grupoMapa, setGrupoMapa] = useState<ReadonlyMap<string, GrupoFiltravel | 'naoEnviar'> | null>(null);
  const [campanhaMapa, setCampanhaMapa] = useState<{ id: string; mapa: ReadonlyMap<string, SituacaoRelatorio> } | null>(null);
  const [avisoRotina, setAvisoRotina] = useState<string | null>(null);
  // Só leitura local (a conta fica no service worker, sem chamada ao CRM): refaz quando o CRM local muda.
  useEffect(() => {
    let vivo = true;
    const repo = crm?.repo;
    if (!repo || typeof repo.conta !== 'function') {
      setLoginCrm(false);
      return;
    }
    void repo.conta().then(
      (c) => vivo && setLoginCrm(c.usuario != null),
      () => vivo && setLoginCrm(false),
    );
    return () => {
      vivo = false;
    };
  }, [crm?.repo, crm?.dados]);
  const ultimaCampanha = useMemo(() => ultimaCampanhaComEnvios(dados.campanhas), [dados.campanhas]);
  const campanhasParaEscolher = useMemo(
    () => dados.campanhas.filter((c) => c.tipo == null && c.itens.some((i) => i.status === 'enviado' || i.progresso?.textoEnviado === true)).sort((a, b) => b.criadaEm.localeCompare(a.criadaEm)).map((c) => ({ id: c.id, nome: `${c.nome} (${formatarDataBr(c.criadaEm.slice(0, 10))})`, criadaEm: c.criadaEm })),
    [dados.campanhas],
  );
  const campanhaEscolhida = extras.campanhaId === '' ? null : extras.campanhaId === CAMPANHA_ULTIMA ? ultimaCampanha : (dados.campanhas.find((c) => c.id === extras.campanhaId) ?? null);
  // Os grupos da Triagem só são calculados (leitura local, sem CRM) quando o filtro está ligado.
  const precisaGrupos = extras.grupos.length > 0;
  useEffect(() => {
    if (!precisaGrupos || !crm?.repo) return;
    let vivo = true;
    void gruposDaTriagem(db, crm.repo, new Date()).then(
      (m) => vivo && setGrupoMapa(m),
      () => vivo && setGrupoMapa(null),
    );
    return () => {
      vivo = false;
    };
  }, [db, crm?.repo, crm?.dados, dados.contatos, dados.naoEnviar, precisaGrupos]);
  useEffect(() => {
    if (!campanhaEscolhida) return;
    let vivo = true;
    const id = campanhaEscolhida.id;
    void resultadoDaCampanha(db, campanhaEscolhida, dados.envios).then(
      (mapa) => vivo && setCampanhaMapa({ id, mapa }),
      () => undefined,
    );
    return () => {
      vivo = false;
    };
  }, [db, campanhaEscolhida, dados.envios]);

  useEffect(() => {
    void crm?.repo?.catalogoTags?.().then((r) => {
      if (r?.ok && Array.isArray(r.tags) && r.tags.length > 0) {
        setTagsCrmRemotas(r.tags.map((t) => ({ id: t.id, nome: t.name, cor: t.color || '#6366f1' })));
        // Renomeou no CRM: as etiquetas locais que espelham a do CRM ganham o nome novo (casa por id).
        void crm?.fazer((rep) => rep.sincronizarEtiquetasCrm(r.tags)).catch(() => undefined);
      }
    }).catch(() => undefined);
  }, [crm?.repo]);

  const [novaRotinaNome, setNovaRotinaNome] = useState('');
  const [novaRotinaDesc, setNovaRotinaDesc] = useState('');
  const [novaRotinaIcone, setNovaRotinaIcone] = useState('⚡');
  const [novaRotinaDias, setNovaRotinaDias] = useState<number | ''>(30);
  const [novaRotinaAguardando, setNovaRotinaAguardando] = useState(false);
  const [novaRotinaTextoBase, setNovaRotinaTextoBase] = useState(base);
  const [erroNovaRotina, setErroNovaRotina] = useState<string | null>(null);

  const { tagsPorChave, tagsExibicaoPorChave, catalogoTags, fasePorChave, aguardandoPorChave, comRegistroDoAtendente } = useMemo(() => {
    const mapaNorm = new Map<string, Set<string>>();
    const mapaExibicao = new Map<string, Array<{ nome: string; cor: string }>>();
    const contagemPorTag = new Map<string, number>();
    const mapaFases = new Map<string, Fase>();
    const mapaAguardando = new Map<string, boolean>();
    const comRegistro = new Set<string>();

    const etiquetasCrm = crm?.dados?.etiquetas ?? [];
    const mapaEtqPorId = new Map(etiquetasCrm.map((e) => [e.id, e]));

    for (const c of dados.contatos) {
      const tagsDoContato: Array<{ nome: string; cor: string }> = [];
      const setNorm = new Set<string>();

      if (crm?.dados) {
        const crmC = acharContato(crm.dados, { nome: c.nome });
        if (crmC) {
          if (crmC.fase) mapaFases.set(c.chave, crmC.fase);
          if (temRegistroDoAtendente(crmC)) comRegistro.add(c.chave);
          for (const etqId of crmC.etiquetas) {
            const etq = mapaEtqPorId.get(etqId);
            if (etq) {
              tagsDoContato.push({ nome: etq.nome, cor: etq.cor });
              setNorm.add(normalizarTexto(etq.nome));
            }
          }
        }

        const chaveConv = chaveDaConversa(c.nome);
        const conv = crm.dados.conversas?.[chaveConv];
        if (conv) {
          mapaAguardando.set(c.chave, conv.ultimaDeMim === true && !conv.naoLida);
        }
      }

      if (setNorm.size > 0) {
        mapaNorm.set(c.chave, setNorm);
        mapaExibicao.set(c.chave, tagsDoContato);
        for (const t of tagsDoContato) {
          const k = normalizarTexto(t.nome);
          contagemPorTag.set(k, (contagemPorTag.get(k) ?? 0) + 1);
        }
      }
    }

    // 0.7.76: um catálogo só (locais + CRM): a etiqueta local que espelha uma do CRM aparece uma vez, com o nome atual do CRM.
    const catalogo = unirCatalogo(etiquetasCrm, tagsCrmRemotas.map((t) => ({ id: t.id, name: t.nome, color: t.cor }))).map((i) => {
      const local = i.localId ? etiquetasCrm.find((e) => e.id === i.localId) : undefined;
      // 0.7.83: a aba de etiquetas (Cliente, Corretor de sal...) para o agrupamento dos chips.
      const aba = i.doCrm || i.crmId != null ? 'cliente' : local ? grupoDaEtiqueta(local, crm?.dados?.config.gruposEtiqueta ?? []) : 'outras';
      return { id: i.localId ?? i.chave, nome: i.nome, cor: i.cor, aba, contagem: contagemPorTag.get(normalizarTexto(i.nome)) ?? 0 };
    });

    return {
      tagsPorChave: mapaNorm,
      tagsExibicaoPorChave: mapaExibicao,
      catalogoTags: catalogo,
      fasePorChave: mapaFases,
      aguardandoPorChave: mapaAguardando,
      comRegistroDoAtendente: comRegistro,
    };
  }, [crm?.dados, dados.contatos, tagsCrmRemotas]);

  const filtros: Filtros = useMemo(() => {
    const normal: Filtros = {
      contem: separarTermos(contem),
      naoContem: separarTermos(naoContem),
      ultimaConversaAntesDe: lerDataIso(antesDe),
      ultimaConversaDepoisDe: lerDataIso(depoisDe),
      excluirContatadosHaDias: Math.max(DIAS_SEM_REPETIR, dias),
      incluirSemConversa,
      tags: tagsSelecionadas,
      fases: fasesSelecionadas.length > 0 ? fasesSelecionadas : undefined,
      aguardandoResposta: aguardandoResposta || undefined,
      soComMensagemMinha: soMinha || undefined,
      palavraInteira,
      regiao: regiaoItens.length > 0 ? regiaoItens : undefined,
      regiaoMostrarIncertos: regiaoMostrarIncertos && regiaoItens.length > 0 ? true : undefined,
      ...paraFiltrosExtras(extras, { comLogin: loginCrm, temTags: tagsSelecionadas.length > 0, campanhaReal: extras.campanhaId === '' ? null : (campanhaEscolhida?.id ?? '__sem-campanha__') }),
    };
    return campanhaEtiqueta ? filtrosDaCampanhaPorEtiqueta(normal, campanhaEtiqueta) : normal;
  }, [campanhaEtiqueta, palavraInteira, regiaoItens, regiaoMostrarIncertos, contem, naoContem, antesDe, depoisDe, dias, incluirSemConversa, tagsSelecionadas, fasesSelecionadas, aguardandoResposta, soMinha, extras, loginCrm, campanhaEscolhida?.id, extras.campanhaId],
  );
  /** O que os filtros novos leem (só memória: nunca chama o CRM). */
  const ctxExtras = useMemo(
    () => ({
      compras: cacheCompras?.mapa ?? null,
      ...(typeof statusCompras === 'object' ? { semCompras: `não consegui consultar as compras do CRM (${statusCompras.erro})` } : {}),
      grupoTriagemPorChave: grupoMapa,
      resultadoCampanhaPorChave: campanhaEscolhida ? (campanhaMapa?.id === campanhaEscolhida.id ? campanhaMapa.mapa : new Map<string, SituacaoRelatorio>()) : null,
      ...(campanhaEscolhida ? { nomeDaCampanha: campanhaEscolhida.nome } : {}),
    }),
    [cacheCompras, statusCompras, grupoMapa, campanhaEscolhida, campanhaMapa],
  );
  // Telefone por contato: também para o filtro de compra (casa só por telefone).
  const precisaTelefone = regiaoItens.length > 0 || extras.compraTipo !== '';
  const fontesProntas = (!precisaGrupos || grupoMapa != null) && (!campanhaEscolhida || campanhaMapa?.id === campanhaEscolhida.id);

  // Telefone conhecido por contato (CRM da extensão), só para o filtro de região. Sem região, nem calcula.
  const telefonePorChave = useMemo(
    () => (precisaTelefone ? telefonesConhecidosPorChave(crm?.dados, dados.contatos) : undefined),
    [precisaTelefone, crm?.dados, dados.contatos],
  );

  // Equipe (0.7.60): "não enviar mais" de qualquer atendente (vai para a lista local) e contato recente de qualquer atendente.
  const equipe = useEquipe(db, crm);
  const versaoEquipe = useVersaoEquipe();
  const daEquipe = useMemo(() => contatadoPelaEquipe(), [versaoEquipe]);
  const equipeIndisponivel = useMemo(() => indisponibilidadeDaEquipe(), [versaoEquipe]);

  const avaliadosBase = useMemo(
    () =>
      aplicarFiltros(dados.contatos, filtros, {
        agora: new Date(),
        ...bloqueiosParaFiltro(dados.naoEnviar, new Date()),
        ultimoEnvioPorChave: ultimoEnvioPorChave(dados.envios),
        contatadoPelaEquipePorChave: daEquipe,
        tagsPorChave,
        fasePorChave,
        aguardandoPorChave,
        comRegistroDoAtendente,
        telefonePorChave,
        conversaMinhaPorChave,
        leadNoCrmPorChave,
        ...ctxExtras,
      }),
    [dados, filtros, tagsPorChave, fasePorChave, aguardandoPorChave, comRegistroDoAtendente, daEquipe, telefonePorChave, conversaMinhaPorChave, leadNoCrmPorChave, ctxExtras],
  );

  // Trava de agendamento (0.7.56): quem tem agendamento futuro no CRM NÃO entra na campanha (o agendamento prevalece).
  // Uma consulta ao CRM por varredura (cache de 5 min no serviço); o Executor confere de novo antes de abrir cada contato.
  const trava = useTrava(db, crm);
  const [travas, setTravas] = useState<ReadonlyMap<string, ResultadoTrava>>(() => new Map());
  useEffect(() => {
    if (!trava) return;
    const alvo = dados.contatos.filter((c) => c.temConversa && !c.soNumero && !c.pareceGrupo).map((c) => ({ nome: c.nome, chave: c.chave }));
    if (alvo.length === 0) {
      setTravas(new Map());
      return;
    }
    let vivo = true;
    void trava.varios(alvo, true).then((rs) => {
      if (vivo) setTravas(new Map(alvo.map((c, i) => [c.chave, rs[i]] as const)));
    });
    return () => {
      vivo = false;
    };
  }, [trava, dados.contatos]);
  // Antes de montar a prévia: o "não enviar mais" fresco (se mudou, o painel recarrega) e quem a equipe já contatou. Cache de 5 min.
  const aoMudarRef = useRef(aoMudar);
  aoMudarRef.current = aoMudar;
  useEffect(() => {
    if (!equipe) return;
    const alvo = dados.contatos.filter((c) => c.temConversa && !c.soNumero && !c.pareceGrupo).map((c) => ({ nome: c.nome, chave: c.chave }));
    let vivo = true;
    void equipe.preparar(alvo).then((r) => {
      if (vivo && r.mudouLista) void aoMudarRef.current?.();
    });
    return () => {
      vivo = false;
    };
  }, [equipe, dados.contatos]);
  const travaIndisponivel = useMemo(() => [...travas.values()].find((t) => t.tipo === 'indisponivel') ?? null, [travas]);
  const comTrava = (lista: ContatoAvaliado[]): ContatoAvaliado[] =>
    lista.map((a) => {
      const t = travas.get(a.contato.chave);
      return t?.tipo === 'agendado' && a.decisao.situacao !== 'excluido' ? { ...a, decisao: { situacao: 'excluido' as const, motivo: t.motivo } } : a;
    });
  const avaliados = useMemo(() => comTrava(avaliadosBase), [avaliadosBase, travas]);

  const situacaoCompras: SituacaoDasCompras = !loginCrm
    ? { tipo: 'sem-login' }
    : statusCompras === 'consultando'
      ? { tipo: 'consultando' }
      : typeof statusCompras === 'object'
        ? { tipo: 'falhou', motivo: statusCompras.erro }
        : cacheCompras
          ? { tipo: 'consultadas', em: cacheCompras.em, total: cacheCompras.total, truncado: cacheCompras.truncado }
          : { tipo: 'nao-consultadas' };

  /** UMA consulta ao CRM (cache de 30 min). Só por clique (Consultar/Atualizar compras) ou ao gerar a prévia com o filtro ligado. */
  async function consultarCompras(forcar: boolean): Promise<CacheCompras | null> {
    if (!crm?.repo || !loginCrm) return null;
    setStatusCompras('consultando');
    const r = await obterCompras(crm.repo, Date.now, forcar);
    if (!r.ok) {
      setStatusCompras({ erro: r.motivo });
      return null;
    }
    setStatusCompras('ocioso');
    setCacheCompras(r.cache);
    return r.cache;
  }

  const contagemPorRotina = useMemo(() => {
    const res = new Map<string, number | null>();
    const agora = new Date();
    const hojeIso = hojeNoFuso(agora);

    for (const r of rotinas) {
      const antesIso = r.diasSemContato && r.diasSemContato > 0 ? somarDias(hojeIso, -r.diasSemContato) : null;
      const f: Filtros = {
        contem: separarTermos(contem),
        naoContem: [],
        ultimaConversaAntesDe: antesIso,
        ultimaConversaDepoisDe: null,
        excluirContatadosHaDias: DIAS_SEM_REPETIR,
        incluirSemConversa: false,
        tags: r.tags,
        fases: r.fases,
        aguardandoResposta: r.aguardandoResposta,
        soComMensagemMinha: false,
        palavraInteira,
        regiao: regiaoItens.length > 0 ? regiaoItens : undefined,
        regiaoMostrarIncertos: regiaoMostrarIncertos && regiaoItens.length > 0 ? true : undefined,
        ...(r.extras ?? {}),
      };
      // Rotina que depende de dado ainda não carregado (compras, grupos, campanha): sem número ("—"), para não prometer o que não se sabe.
      const x = r.extras ?? {};
      const faltaDado = (x.ultimaCompra != null && !cacheCompras) || ((x.gruposTriagem?.length ?? 0) > 0 && !grupoMapa);
      const campanhaDaRotina = x.campanhaAnterior ? (x.campanhaAnterior.campanhaId === CAMPANHA_ULTIMA ? ultimaCampanha : (dados.campanhas.find((c) => c.id === x.campanhaAnterior?.campanhaId) ?? null)) : null;
      if (faltaDado || (x.campanhaAnterior && (!campanhaDaRotina || campanhaMapa?.id !== campanhaDaRotina.id))) {
        res.set(r.id, null);
        continue;
      }
      if (x.campanhaAnterior && campanhaDaRotina) f.campanhaAnterior = { ...x.campanhaAnterior, campanhaId: campanhaDaRotina.id };
      const av = aplicarFiltros(dados.contatos, f, {
        agora,
        ...bloqueiosParaFiltro(dados.naoEnviar, new Date()),
        ultimoEnvioPorChave: ultimoEnvioPorChave(dados.envios),
        contatadoPelaEquipePorChave: daEquipe,
        tagsPorChave,
        fasePorChave,
        aguardandoPorChave,
        comRegistroDoAtendente,
        telefonePorChave: x.ultimaCompra ? telefonesConhecidosPorChave(crm?.dados, dados.contatos) : telefonePorChave,
        ...ctxExtras,
      });
      const qtd = av.filter((x) => x.decisao.situacao === 'incluido').length;
      res.set(r.id, qtd);
    }
    return res;
  }, [rotinas, dados, tagsPorChave, fasePorChave, aguardandoPorChave, comRegistroDoAtendente, contem, daEquipe, palavraInteira, regiaoItens, regiaoMostrarIncertos, telefonePorChave, ctxExtras, cacheCompras, grupoMapa, campanhaMapa, ultimaCampanha, crm?.dados]);
  const motivoPorChave = useMemo(() => new Map(avaliados.map((a) => [a.contato.chave, a.decisao.motivo])), [avaliados]);
  const contatoPorChave = useMemo(() => new Map(dados.contatos.map((c) => [c.chave, c])), [dados.contatos]);

  const { modelos, erros: errosTexto } = validarModelos(base, variacoes);
  const assinatura = JSON.stringify({ filtros, modelos });
  const desatualizada = itens != null && assinatura !== assinaturaPrevia;

  const incluidos = avaliados.filter((a) => a.decisao.situacao === 'incluido');
  const revisar = avaliados.filter((a) => a.decisao.situacao === 'revisar');
  const excluidos = avaliados.filter((a) => a.decisao.situacao === 'excluido');

  // 0.7.66: quem bate com nome e região mas ficou fora por OUTRA regra (agrupado por motivo) e a busca "Conferir um contato".
  const chavesComTrava = useMemo(() => new Set([...travas].filter(([, t]) => t.tipo === 'agendado').map(([k]) => k)), [travas]);
  const foraPorOutraRegra = useMemo(
    () => agruparForaPorOutraRegra(excluidos, filtros, { telefonePorChave }, chavesComTrava),
    [avaliados, filtros, telefonePorChave, chavesComTrava],
  );
  const totalForaPorOutraRegra = foraPorOutraRegra.reduce((n, g) => n + g.itens.length, 0);
  const incluiveisForaPorOutraRegra = useMemo(
    () => new Map(foraPorOutraRegra.filter((g) => g.incluivel).flatMap((g) => g.itens.map((a) => [a.contato.chave, g] as const))),
    [foraPorOutraRegra],
  );
  const resultadoConferir = useMemo(() => conferirContatos(avaliados, conferir), [avaliados, conferir]);
  const resumoVarredura = useMemo(() => resumoDaVarredura(dados.contatos), [dados.contatos]);
  const motivosRevisar = useMemo(() => {
    const contagem = new Map<string, number>();
    for (const a of revisar) contagem.set(a.decisao.motivo, (contagem.get(a.decisao.motivo) ?? 0) + 1);
    return Array.from(contagem.entries()).sort((a, b) => b[1] - a[1]);
  }, [avaliados]);

  const motivosExclusao = useMemo(() => {
    const contagem = new Map<string, number>();
    for (const a of excluidos) {
      const m = a.decisao.motivo.startsWith('recebeu campanha há')
        ? 'já recebeu campanha recentemente (intervalo de segurança)'
        : a.decisao.motivo;
      contagem.set(m, (contagem.get(m) ?? 0) + 1);
    }
    return Array.from(contagem.entries()).sort((a, b) => b[1] - a[1]);
  }, [excluidos]);
  const naPrevia = new Set((itens ?? []).map((i) => i.chave));
  const contatosLegados = useMemo(
    () => dados.contatos.filter((c) => c.ultimaDeMim === undefined).length,
    [dados.contatos],
  );
  const todosExcluidosPorNome =
    excluidos.length > 0 &&
    excluidos.every((a) => a.decisao.motivo.startsWith('nome não contém') || a.decisao.motivo.startsWith('nome contém'));
  const semMensagemSua = useMemo(
    () => excluidos.filter((a) => ehMotivoSemMensagemMinha(a.decisao.motivo)),
    [excluidos],
  );
  // Quem a lista não prova nada (motivo "a conferir", ainda NÃO conferido) e pode ter a conversa aberta para ler: o alvo do "Conferir nas conversas".
  // 0.7.76: esses contatos agora ficam em "revisar" (não mais fora); só a conferência negativa válida deixa o contato fora.
  const paraConferir = useMemo(
    () => [...revisar, ...excluidos].filter((a) => ehMotivoAConferir(a.decisao.motivo) && !a.contato.duplicado),
    [avaliados],
  );
  const conferindo = progressoConf != null || autoConf.rodando;
  const bloqueadoConf = donoConf && donoConf !== 'conferencia' ? ROTULO_DONO[donoConf] : null;
  const agendaExcluidos = useMemo(
    () => excluidos.filter((a) => a.decisao.motivo.includes('agenda') || a.decisao.motivo === 'sem conversa anterior'),
    [excluidos],
  );
  const itensMarcados = useMemo(() => (itens ?? []).filter((i) => i.marcado !== false), [itens]);

  async function gerarPrevia() {
    if (regiaoLida.erros.length > 0) return;
    salvarPreferencia('textoBase', base);
    setErrosAprovacao([]);
    let listaIncluidos = incluidos;
    let listaRevisar = revisar;
    // 0.7.78: com o filtro "Última compra" ligado, UMA consulta ao CRM aqui (ou o cache de 30 min). Mexer nos filtros nunca consulta.
    if (filtros.ultimaCompra) {
      const cache = await consultarCompras(false);
      if (cache && cache !== cacheCompras) {
        const av = comTrava(
          aplicarFiltros(dados.contatos, filtros, {
            agora: new Date(),
            ...bloqueiosParaFiltro(dados.naoEnviar, new Date()),
            ultimoEnvioPorChave: ultimoEnvioPorChave(dados.envios),
            contatadoPelaEquipePorChave: daEquipe,
            tagsPorChave,
            fasePorChave,
            aguardandoPorChave,
            comRegistroDoAtendente,
            telefonePorChave,
            conversaMinhaPorChave,
            leadNoCrmPorChave,
            ...ctxExtras,
            compras: cache.mapa,
          }),
        );
        listaIncluidos = av.filter((a) => a.decisao.situacao === 'incluido');
        listaRevisar = av.filter((a) => a.decisao.situacao === 'revisar');
      }
    }
    const contatosInc = listaIncluidos.map((a) => a.contato);
    const contatosRev = listaRevisar.filter((a) => !a.contato.duplicado).map((a) => a.contato);
    const itensInc = criarItens(contatosInc, modelos, filtros.contem).map((i) => ({ ...i, marcado: true }));
    const itensRev = criarItens(contatosRev, modelos, filtros.contem).map((i) => ({
      ...i,
      marcado: filtros.incluirSemConversa && motivoPorChave.get(i.chave)?.includes('agenda') ? true : false,
    }));
    setItens([...itensInc, ...itensRev]);
    setAssinaturaPrevia(assinatura);
  }

  function aplicarRotina(r: Rotina) {
    setAvisoRotina(null);
    // 0.7.78: rotina com filtros novos só CARREGA os filtros e o texto (nunca gera prévia nem envia): o atendente confere e gera.
    const comExtras = r.extras != null && temExtras(r.extras);
    if (comExtras && r.extras?.ultimaCompra && !loginCrm) {
      setAvisoRotina('Esta rotina usa as compras do CRM. Entre no CRM (aba Dados) e escolha a rotina de novo.');
      return;
    }
    if (comExtras && r.extras?.campanhaAnterior?.campanhaId === CAMPANHA_ULTIMA && !ultimaCampanha) {
      setAvisoRotina('Esta rotina usa a última campanha enviada, e ainda não há campanha com envios nesta extensão.');
      return;
    }
    setRotinaAtivaId(r.id);
    setNome(`${r.nome} - ${hojeBr}`);

    let antesIso = '';
    let incSemConv = true;
    if (r.diasSemContato && r.diasSemContato > 0) {
      antesIso = somarDias(hojeNoFuso(new Date()), -r.diasSemContato);
      setAntesDe(antesIso);
      setDepoisDe('');
      incSemConv = false;
      setIncluirSemConversa(false);
    } else {
      setAntesDe('');
      setDepoisDe('');
      incSemConv = true;
      setIncluirSemConversa(true);
    }

    setFasesSelecionadas(r.fases ?? []);
    setTagsSelecionadas(r.tags ?? []);
    setAguardandoResposta(r.aguardandoResposta ?? false);

    setBase(r.textoBase);
    salvarPreferencia('textoBase', r.textoBase);
    const novasVar = Array.from({ length: MAX_VARIACOES }, (_, i) => r.variacoes[i] ?? '');
    setVariacoes(novasVar);

    const termoAtual = contem.trim() || lerPreferencia('termo', 'CLIENTE');
    setContem(termoAtual);
    const termos = termoAtual ? termoAtual.split(',').map((s) => s.trim()).filter(Boolean) : [];
    setNaoContem('');
    setSoMinha(false);
    salvarSoComConversaMinha(false);
    setExtras(estadoDeExtras(r.extras));
    if (comExtras) {
      setItens(null);
      setErrosAprovacao([]);
      setAvisoRotina(`Modelo "${r.nome}" carregado: confira os filtros e o texto e clique em Gerar prévia. Nada é enviado.`);
      return;
    }

    const filtrosRotina: Filtros = {
      contem: termos,
      naoContem: [],
      ultimaConversaAntesDe: antesIso ? antesIso : null,
      ultimaConversaDepoisDe: null,
      excluirContatadosHaDias: DIAS_SEM_REPETIR,
      incluirSemConversa: incSemConv,
      tags: r.tags,
      fases: r.fases,
      aguardandoResposta: r.aguardandoResposta,
      soComMensagemMinha: false,
      palavraInteira,
      regiao: regiaoItens.length > 0 ? regiaoItens : undefined,
      regiaoMostrarIncertos: regiaoMostrarIncertos && regiaoItens.length > 0 ? true : undefined,
    };
    const { modelos: mods } = validarModelos(r.textoBase, novasVar);
    const av = comTrava(aplicarFiltros(dados.contatos, filtrosRotina, {
      agora: new Date(),
      ...bloqueiosParaFiltro(dados.naoEnviar, new Date()),
      ultimoEnvioPorChave: ultimoEnvioPorChave(dados.envios),
      contatadoPelaEquipePorChave: daEquipe,
      tagsPorChave,
      fasePorChave,
      aguardandoPorChave,
      comRegistroDoAtendente,
      telefonePorChave,
    }));
    const contatosInc = av.filter((x) => x.decisao.situacao === 'incluido').map((x) => x.contato);
    const contatosRev = av.filter((x) => x.decisao.situacao === 'revisar' && !x.contato.duplicado).map((x) => x.contato);
    const itensInc = criarItens(contatosInc, mods, termos).map((i) => ({ ...i, marcado: true }));
    const itensRev = criarItens(contatosRev, mods, termos).map((i) => ({ ...i, marcado: false }));
    setItens([...itensInc, ...itensRev]);
    setAssinaturaPrevia(JSON.stringify({ filtros: filtrosRotina, modelos: mods }));
    setErrosAprovacao([]);
  }

  /** Os filtros novos como ficam na rotina salva (a campanha "última" continua sendo "a última": vale para a próxima vez). */
  const extrasParaRotina: FiltrosExtras = paraFiltrosExtras(extras, { comLogin: true, temTags: tagsSelecionadas.length > 0, campanhaReal: extras.campanhaId === '' ? null : extras.campanhaId });

  function desativarRotina() {
    setRotinaAtivaId(null);
    setExtras(ESTADO_EXTRAS_VAZIO);
    setAvisoRotina(null);
    setAntesDe('');
    setDepoisDe('');
    setFasesSelecionadas([]);
    setAguardandoResposta(false);
    setItens(null);
  }

  function removerRotinaCustom(id: string) {
    const atualizadas = rotinas.filter((r) => r.id !== id);
    salvarRotinas(atualizadas);
    setRotinas(atualizadas);
    if (rotinaAtivaId === id) setRotinaAtivaId(null);
  }

  function incluirManual(chave: string) {
    const a =
      revisar.find((x) => x.contato.chave === chave) ??
      excluidos.find((x) => x.contato.chave === chave && ehMotivoSemMensagemMinha(x.decisao.motivo)) ??
      incluiveisForaPorOutraRegra.get(chave)?.itens.find((x) => x.contato.chave === chave);
    if (!a || a.contato.duplicado) return;
    // "Recebeu campanha há X dias" fura o intervalo de segurança entre campanhas: só com confirmação.
    if (exigeConfirmacao(a.decisao.motivo) && !window.confirm(`${a.contato.nome} ${a.decisao.motivo}. Incluir mesmo assim na campanha, furando o intervalo de segurança entre mensagens?`)) return;
    salvarPreferencia('textoBase', base);
    const baseItens =
      itens ??
      criarItens(
        incluidos.map((x) => x.contato),
        modelos,
        filtros.contem,
      ).map((i) => ({ ...i, marcado: true }));
    if (baseItens.some((i) => i.chave === chave)) {
      setItens(baseItens.map((i) => (i.chave === chave ? { ...i, marcado: true } : i)));
    } else {
      setItens([...baseItens, ...criarItens([a.contato], modelos, filtros.contem).map((i) => ({ ...i, marcado: true }))]);
    }
  }

  function incluirTodosRevisar() {
    // Possível grupo (grupo com foto) nunca entra em lote: só um a um, depois de conferir.
    const alvos = revisar.filter((a) => !a.contato.duplicado && !a.contato.possivelGrupo).map((a) => a.contato);
    if (alvos.length === 0) return;
    salvarPreferencia('textoBase', base);
    const baseItens =
      itens ??
      criarItens(
        incluidos.map((a) => a.contato),
        modelos,
        filtros.contem,
      ).map((i) => ({ ...i, marcado: true }));
    const alvosChaves = new Set(alvos.map((c) => c.chave));
    const existentes = new Set(baseItens.map((i) => i.chave));
    const atualizados = baseItens.map((i) => (alvosChaves.has(i.chave) ? { ...i, marcado: true } : i));
    const aAdicionar = alvos.filter((c) => !existentes.has(c.chave));
    const novos = criarItens(aAdicionar, modelos, filtros.contem).map((i) => ({ ...i, marcado: true }));
    setItens([...atualizados, ...novos]);
  }

  function incluirContatosAgenda() {
    setIncluirSemConversa(true);
    salvarPreferencia('textoBase', base);
    setErrosAprovacao([]);
    const f: Filtros = { ...filtros, incluirSemConversa: true };
    const av = comTrava(aplicarFiltros(dados.contatos, f, {
      agora: new Date(),
      ...bloqueiosParaFiltro(dados.naoEnviar, new Date()),
      ultimoEnvioPorChave: ultimoEnvioPorChave(dados.envios),
      contatadoPelaEquipePorChave: daEquipe,
      tagsPorChave,
      fasePorChave,
      aguardandoPorChave,
      comRegistroDoAtendente,
      telefonePorChave,
      conversaMinhaPorChave,
      leadNoCrmPorChave,
      ...ctxExtras,
    }));
    const contatosInc = av.filter((x) => x.decisao.situacao === 'incluido').map((x) => x.contato);
    const contatosRev = av.filter((x) => x.decisao.situacao === 'revisar' && !x.contato.duplicado).map((x) => x.contato);
    const itensInc = criarItens(contatosInc, modelos, f.contem).map((i) => ({ ...i, marcado: true }));
    const itensRev = criarItens(contatosRev, modelos, f.contem).map((i) => ({ ...i, marcado: true }));
    setItens([...itensInc, ...itensRev]);
    setAssinaturaPrevia(JSON.stringify({ filtros: f, modelos }));
  }

  /** "Conferir nas conversas": abre (só para LER) a conversa de cada contato e grava se há mensagem nossa. Nada é digitado nem enviado. */
  async function conferirNasConversas(lista: ContatoAvaliado[]) {
    const alvo = lista.filter((a) => !a.contato.duplicado).map((a) => ({ chave: a.contato.chave, nome: a.contato.nome }));
    if (alvo.length === 0 || conferindo) return;
    const dono0 = donoDaTrava();
    if (dono0 && dono0 !== 'conferencia') {
      setAvisoConf(`Agora não: ${ROTULO_DONO[dono0]}.`);
      return;
    }
    if (!tentarTravar('conferencia')) return;
    pararConfRef.current = false;
    setAvisoConf(null);
    setResultadoConf(null);
    setProgressoConf({ feitos: 0, total: Math.min(alvo.length, LIMITE_CONFERENCIA), nome: '' });
    try {
      const r = await conferirConversas(
        {
          db,
          pedir: dependenciasConferir?.pedir ?? pedir,
          agora: () => new Date(),
          aleatorio: dependenciasConferir?.aleatorio ?? Math.random,
          esperar: dependenciasConferir?.esperar ?? ((ms) => new Promise<void>((ok) => setTimeout(ok, ms))),
        },
        alvo,
        { parar: () => pararConfRef.current, aoProgredir: (feitos, total, nome) => setProgressoConf({ feitos, total, nome }) },
      );
      setConversasMinhas(await listarConversasMinhas(db));
      const partes = [`Conferi ${r.conferidas} conversa${r.conferidas === 1 ? '' : 's'}: ${r.comMensagemMinha} com mensagem sua (agora entram ou vão para revisar), ${r.semMensagemMinha} sem.`];
      if (r.parou) partes.push(r.aviso ? `Parei: ${r.aviso}` : 'Parei a pedido seu.');
      if (r.restantes > 0) partes.push(`Ficaram ${r.restantes} para a próxima rodada (máximo de ${LIMITE_CONFERENCIA} por vez).`);
      if (r.falhas.length > 0) partes.push(`Não consegui conferir (ficaram como estavam): ${r.falhas.map((f) => `${f.nome} (${f.motivo})`).join('; ')}`);
      setResultadoConf(partes.join(' '));
    } catch (e) {
      setAvisoConf(e instanceof Error ? e.message : String(e));
    } finally {
      setProgressoConf(null);
      liberar('conferencia');
    }
  }

  /** "Conferir os próximos N" da conferência automática: o mesmo motor, só leitura, até 60 por vez. */
  async function conferirProximos() {
    await conferirAutomaticamente(
      {
        db,
        repo: crm?.repo ?? null,
        dadosCrm: crm?.dados ?? null,
        pedir: dependenciasConferir?.pedir ?? pedir,
        agora: () => new Date(),
        aleatorio: dependenciasConferir?.aleatorio ?? Math.random,
        esperar: dependenciasConferir?.esperar ?? ((ms) => new Promise<void>((ok) => setTimeout(ok, ms))),
        aoTerminar: async () => {
          setConversasMinhas(await listarConversasMinhas(db));
          await aoMudar?.();
        },
      },
      'proximos',
    );
  }

  const botaoConferir = (lista: ContatoAvaliado[], estilo: React.CSSProperties = {}) => {
    const n = lista.filter((a) => !a.contato.duplicado).length;
    if (n === 0) return null;
    return (
      <button
        type="button"
        className="pequeno"
        style={{ fontSize: 11, padding: '1px 6px', cursor: 'pointer', ...estilo }}
        disabled={conferindo || bloqueadoConf != null}
        title={bloqueadoConf ? `Agora não: ${bloqueadoConf}.` : `Abre cada conversa só para ler (no máximo ${LIMITE_CONFERENCIA} por vez) e confere se há mensagem sua. Não escreve nem envia nada.`}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          void conferirNasConversas(lista);
        }}
      >
        Conferir nas conversas ({n})
      </button>
    );
  };

  function incluirTodosSemMensagemSua() {
    const alvos = semMensagemSua.filter((a) => !a.contato.duplicado).map((a) => a.contato);
    if (alvos.length === 0) return;
    salvarPreferencia('textoBase', base);
    const baseItens =
      itens ??
      criarItens(
        incluidos.map((a) => a.contato),
        modelos,
        filtros.contem,
      ).map((i) => ({ ...i, marcado: true }));
    const alvosChaves = new Set(alvos.map((c) => c.chave));
    const existentes = new Set(baseItens.map((i) => i.chave));
    const atualizados = baseItens.map((i) => (alvosChaves.has(i.chave) ? { ...i, marcado: true } : i));
    const aAdicionar = alvos.filter((c) => !existentes.has(c.chave));
    const novos = criarItens(aAdicionar, modelos, filtros.contem).map((i) => ({ ...i, marcado: true }));
    setItens([...atualizados, ...novos]);
  }

  function atualizarItem(chave: string, mudanca: Partial<ItemCampanha>) {
    setItens((atual) => (atual ?? []).map((i) => (i.chave === chave ? { ...i, ...mudanca } : i)));
  }

  async function aprovar() {
    if (!itens) return;
    const erros = [...errosTexto, ...validarAnexos(anexosArquivos), ...validarParaAprovar({ itens: itensMarcados, modelos })];
    setErrosAprovacao(erros);
    if (erros.length > 0 || desatualizada) return;
    setSalvando(true);
    try {
      const agora = new Date();
      const idCampanha = novoId(agora);
      const anexos = anexosArquivos.length > 0 ? await montarMetadados(anexosArquivos, () => `a${novoId(new Date())}`) : [];
      const campanha: Campanha = {
        id: idCampanha,
        nome: nome.trim() || `Campanha ${hojeBr}`,
        criadaEm: agora.toISOString(),
        aprovadaEm: agora.toISOString(),
        termoBusca: contem,
        filtros,
        modelos,
        status: 'pausada',
        motivoPausa: 'Aprovada. Clique em Iniciar quando estiver pronto.',
        itens: itensMarcados,
        problemasSeguidos: 0,
        ultimoEnvioEm: null,
        intervaloAtualSeg: null,
        ...(anexos.length > 0 ? { anexos } : {}),
      };
      // Os arquivos primeiro: a campanha nunca aparece prometendo um anexo que não foi guardado.
      if (anexos.length > 0) await guardarAnexos(db, campanha.id, anexos.map((m, i) => ({ anexoId: m.id, nome: m.nome, tipo: m.tipo, blob: anexosArquivos[i] })));
      await salvarCampanha(db, campanha);
      setAnexosArquivos([]);
      setItens(null);
      await aoAprovar(campanha.id);
    } finally {
      setSalvando(false);
    }
  }

  if (dados.contatos.length === 0) {
    return <p className="ajuda">Faça a varredura primeiro (aba 1).</p>;
  }

  const chipDaRotina = (r: Rotina) => {
    const qtd = contagemPorRotina.get(r.id);
    const ativa = rotinaAtivaId === r.id;
    return (
      <div
        key={r.id}
        style={{
          display: 'flex',
          alignItems: 'center',
          background: ativa ? '#166534' : '#fff',
          color: ativa ? '#fff' : '#166534',
          border: `1px solid ${ativa ? '#166534' : '#86efac'}`,
          borderRadius: 6,
          overflow: 'hidden',
          boxShadow: '0 1px 2px rgba(0,0,0,0.05)',
        }}
      >
        <button
          type="button"
          onClick={() => aplicarRotina(r)}
          title={r.descricao}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            padding: '6px 10px',
            fontSize: 12,
            fontWeight: 600,
            background: 'transparent',
            border: 'none',
            color: 'inherit',
            cursor: 'pointer',
          }}
        >
          {r.icone ? <span>{r.icone}</span> : null}
          <span>{r.nome}</span>
          <span
            style={{
              fontSize: 11,
              background: ativa ? '#15803d' : '#dcfce7',
              color: ativa ? '#fff' : '#166534',
              padding: '1px 6px',
              borderRadius: 10,
              fontWeight: 700,
            }}
          >
            {qtd ?? '—'}
          </span>
        </button>
        {!r.padrao && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              removerRotinaCustom(r.id);
            }}
            title="Excluir rotina"
            style={{
              background: 'transparent',
              border: 'none',
              color: ativa ? '#fff' : '#991b1b',
              padding: '4px 8px',
              cursor: 'pointer',
              fontSize: 12,
              fontWeight: 700,
            }}
          >
            ×
          </button>
        )}
      </div>
    );
  };


  return (
    <section>
      <AvisoOptOutPendente naoEnviar={dados.naoEnviar} equipe={equipe} aoMudar={aoMudar} />
      {equipeIndisponivel && (
        <p className="aviso" role="alert">
          Não consegui consultar o "não enviar mais" e os contatos da equipe no CRM ({equipeIndisponivel}). O "não enviar mais" deste computador continua valendo e o envio confere de novo antes de cada contato: o automático NÃO envia sem conferir, e o manual só avisa.
        </p>
      )}
      {travaIndisponivel && (
        <p className="aviso" role="alert">
          Não consegui conferir os agendamentos do CRM ({travaIndisponivel.motivo}). Confira antes de enviar: o envio automático NÃO envia sem conferir, e o manual só avisa.
        </p>
      )}
      {[...travas.values()].some((t) => t.tipo === 'agendado') && (
        <p className="info">
          {[...travas.values()].filter((t) => t.tipo === 'agendado').length} contato(s) com agendamento futuro no CRM ficam de fora (o agendamento prevalece): veja o motivo em "Excluídos".
        </p>
      )}
      <div className="cartao" style={{ background: '#f0fdf4', border: '1px solid #bbf7d0', padding: 12 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
          <h3 style={{ margin: 0, color: '#166534', display: 'flex', alignItems: 'center', gap: 6, fontSize: 14 }}>
            <span>⚡ Rotinas Rápidas</span>
            <span style={{ fontSize: 11, background: '#dcfce7', color: '#15803d', padding: '1px 6px', borderRadius: 10, fontWeight: 600 }}>1 clique</span>
          </h3>
          <button
            type="button"
            className="pequeno"
            onClick={() => setModalCriarRotina(!modalCriarRotina)}
            style={{ fontSize: 11, padding: '2px 8px', background: '#16a34a', color: '#fff', border: 'none', borderRadius: 4, cursor: 'pointer', fontWeight: 600 }}
          >
            {modalCriarRotina ? 'Fechar' : '+ Nova Rotina'}
          </button>
        </div>
        <p style={{ margin: '0 0 10px 0', fontSize: 12, color: '#15803d' }}>
          Execute rotinas automáticas de vendas com filtros e mensagens prontas:
        </p>

        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {rotinas.filter((r) => !r.exemplo).map(chipDaRotina)}
        </div>

        {rotinas.some((r) => r.exemplo) && (
          <details data-rotinas-exemplo style={{ marginTop: 8 }}>
            <summary style={{ fontSize: 12, fontWeight: 600, color: '#166534', cursor: 'pointer' }}>Modelos de exemplo ({rotinas.filter((r) => r.exemplo).length})</summary>
            <p style={{ margin: '4px 0 6px', fontSize: 12, color: '#15803d' }}>
              Eles só abrem os filtros e o texto para você conferir. Nada é gerado nem enviado até você clicar em Gerar prévia.
            </p>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>{rotinas.filter((r) => r.exemplo).map(chipDaRotina)}</div>
          </details>
        )}
        {avisoRotina && (
          <p className="aviso" role="status" data-aviso-rotina style={{ margin: '8px 0 0', fontSize: 12 }}>
            {avisoRotina}
          </p>
        )}

        {rotinaAtivaId && (
          <div style={{ marginTop: 10, padding: '8px 10px', background: '#fff', border: '1px solid #86efac', borderRadius: 6, fontSize: 12, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              <span style={{ fontWeight: 700, color: '#166534' }}>
                {rotinas.find((x) => x.id === rotinaAtivaId)?.icone} {rotinas.find((x) => x.id === rotinaAtivaId)?.nome} ativa:
              </span>{' '}
              <span style={{ color: '#374151' }}>{rotinas.find((x) => x.id === rotinaAtivaId)?.descricao}</span>
            </div>
            <button
              type="button"
              onClick={() => desativarRotina()}
              style={{ background: 'none', border: 'none', color: '#6b7280', fontSize: 11, cursor: 'pointer', textDecoration: 'underline' }}
            >
              Limpar rotina
            </button>
          </div>
        )}
      </div>

      {modalCriarRotina && (
        <div className="cartao" style={{ background: '#f8fafc', border: '2px solid #16a34a', padding: 12, marginBottom: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
            <h4 style={{ margin: 0, color: '#166534', fontSize: 13, fontWeight: 700 }}>+ Nova Rotina de Vendas</h4>
            <button
              type="button"
              className="pequeno"
              onClick={() => {
                setModalCriarRotina(false);
                setErroNovaRotina(null);
              }}
              style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: 15 }}
            >
              ✕
            </button>
          </div>

          <label style={{ display: 'block', marginBottom: 6 }}>
            Nome da rotina
            <input
              type="text"
              placeholder="ex: Cobrança 15 dias, Reativação..."
              value={novaRotinaNome}
              onChange={(e) => setNovaRotinaNome(e.target.value)}
              style={{ width: '100%', boxSizing: 'border-box' }}
            />
          </label>

          <div className="linha2" style={{ marginBottom: 6 }}>
            <label>
              Ícone
              <select value={novaRotinaIcone} onChange={(e) => setNovaRotinaIcone(e.target.value)}>
                {['⚡', '🔄', '⏳', '📦', '💬', '🎯', '💰', '⭐'].map((ic) => (
                  <option key={ic} value={ic}>{ic}</option>
                ))}
              </select>
            </label>
            <label>
              Dias sem contato (opcional)
              <input
                type="number"
                placeholder="ex: 30"
                value={novaRotinaDias}
                onChange={(e) => setNovaRotinaDias(e.target.value ? Number(e.target.value) : '')}
              />
            </label>
          </div>

          <label style={{ display: 'block', marginBottom: 6 }}>
            Descrição rápida
            <input
              type="text"
              placeholder="ex: Follow-up de cotações paradas"
              value={novaRotinaDesc}
              onChange={(e) => setNovaRotinaDesc(e.target.value)}
              style={{ width: '100%', boxSizing: 'border-box' }}
            />
          </label>

          <label className="check" style={{ margin: '8px 0', display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
            <input
              type="checkbox"
              checked={novaRotinaAguardando}
              onChange={(e) => setNovaRotinaAguardando(e.target.checked)}
            />
            <span>Apenas se estiver aguardando resposta (atendente falou por último)</span>
          </label>

          <label style={{ display: 'block', marginBottom: 6 }}>
            Texto base da mensagem
            <textarea
              rows={2}
              value={novaRotinaTextoBase}
              onChange={(e) => setNovaRotinaTextoBase(e.target.value)}
              placeholder={`ex: Olá, ${MARCADOR_PRIMEIRO_NOME}, tudo bem?`}
              style={{ width: '100%', boxSizing: 'border-box' }}
            />
          </label>

          {erroNovaRotina && <p className="erro" style={{ margin: '4px 0' }}>{erroNovaRotina}</p>}

          <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
            <button
              type="button"
              className="primario pequeno"
              onClick={() => {
                if (!novaRotinaNome.trim()) {
                  setErroNovaRotina('Digite o nome da rotina.');
                  return;
                }
                if (!novaRotinaTextoBase.trim()) {
                  setErroNovaRotina('Digite o texto base da mensagem.');
                  return;
                }
                const criada = novaRotina({
                  nome: novaRotinaNome.trim(),
                  descricao: novaRotinaDesc.trim() || 'Rotina personalizada',
                  icone: novaRotinaIcone,
                  diasSemContato: typeof novaRotinaDias === 'number' ? novaRotinaDias : undefined,
                  fases: fasesSelecionadas.length > 0 ? fasesSelecionadas : undefined,
                  tags: tagsSelecionadas.length > 0 ? tagsSelecionadas : undefined,
                  aguardandoResposta: novaRotinaAguardando || undefined,
                  ...(temExtras(extrasParaRotina) ? { extras: extrasParaRotina } : {}),
                  textoBase: novaRotinaTextoBase.trim(),
                  variacoes: [],
                });
                const atualizadas = [criada, ...rotinas];
                salvarRotinas(atualizadas);
                setRotinas(atualizadas);
                setModalCriarRotina(false);
                setErroNovaRotina(null);
                setNovaRotinaNome('');
                setNovaRotinaDesc('');
                aplicarRotina(criada);
              }}
            >
              Salvar e usar rotina
            </button>
            <button
              type="button"
              className="pequeno"
              onClick={() => {
                setModalCriarRotina(false);
                setErroNovaRotina(null);
              }}
            >
              Cancelar
            </button>
          </div>
        </div>
      )}
      <div className="cartao">
        <h3>Filtros</h3>
        <ContadorAoVivo
          entram={incluidos.length}
          revisar={revisar.length}
          aviso={
            filtros.ultimaCompra && !cacheCompras
              ? typeof statusCompras === 'object'
                ? 'Não consegui consultar as compras do CRM: quem depende delas fica em "para revisar" (veja o motivo em "Última compra").'
                : 'As compras do CRM ainda não foram consultadas: quem depende delas aparece em "para revisar" até você consultar (botão em "Última compra").'
              : precisaGrupos && !grupoMapa
                ? 'Calculando os grupos da Triagem...'
                : null
          }
        />
        <label>
          Nome contém (separe por vírgula)
          <input value={contem} onChange={(e) => setContem(e.target.value)} />
        </label>
        <label>
          Nome NÃO contém
          <input value={naoContem} onChange={(e) => setNaoContem(e.target.value)} placeholder="ex.: FORNECEDOR" />
        </label>
        <label className="check" style={{ margin: '4px 0', display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 13, fontWeight: 500 }}>
          <input
            type="checkbox"
            aria-label="Palavra inteira"
            checked={palavraInteira}
            onChange={(e) => {
              setPalavraInteira(e.target.checked);
              salvarPreferencia('palavraInteira', e.target.checked ? '1' : '0');
            }}
          />
          <span>Palavra inteira</span>
        </label>
        <p className="ajuda" style={{ margin: '0 0 6px' }}>
          Ligado: &quot;PR&quot; só casa com a palavra PR (&quot;CLIENTE (PR)&quot;, &quot;X-PR&quot;), não com &quot;COMPRAS&quot;. Vários termos separados por vírgula precisam estar todos no nome; &quot;salto do lontra&quot; casa como sequência. Desligado: casa por pedaço do nome.
        </p>
        <label>
          Região (UF ou DDD, separados por vírgula)
          <input
            aria-label="Região"
            value={regiao}
            onChange={(e) => {
              setRegiao(e.target.value);
              salvarPreferencia('regiao', e.target.value);
            }}
            placeholder="ex.: PR, 41, 45, 46"
            aria-invalid={regiaoLida.erros.length > 0}
          />
        </label>
        {regiaoLida.erros.length > 0 && (
          <p className="aviso" role="alert" style={{ margin: '4px 0' }}>
            Região inválida: {regiaoLida.erros.join('; ')}. Use a sigla do estado (PR) ou o DDD de 2 dígitos (45).
          </p>
        )}
        {regiaoLida.ufs
          .filter((uf) => ddsDaUf(uf).some((d) => !regiaoLida.ddds.includes(d)))
          .map((uf) => (
            <button
              key={uf}
              type="button"
              className="pequeno"
              style={{ fontSize: 11, padding: '2px 8px', margin: '2px 6px 2px 0' }}
              onClick={() => {
                const novo = incluirDddsDaUf(regiao, uf);
                setRegiao(novo);
                salvarPreferencia('regiao', novo);
              }}
            >
              + incluir os DDDs de {uf} ({DDDS_POR_UF[uf].join(', ')})
            </button>
          ))}
        <p className="ajuda" style={{ margin: '0 0 6px' }}>
          Atende quem tem a UF como palavra no nome (&quot;... SALTO DO LONTRA PR&quot;) ou o DDD no telefone que a extensão já conhece. Sem a UF no nome e sem telefone conhecido, o contato fica FORA (o motivo aparece na lista). Vazio = sem filtro de região.
        </p>
        {regiaoItens.length > 0 && (
          <label className="check" style={{ margin: '4px 0', display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 13, fontWeight: 500 }}>
            <input
              type="checkbox"
              aria-label="Mostrar para revisar quem não dá para conferir a região"
              checked={regiaoMostrarIncertos}
              onChange={(e) => {
                setRegiaoMostrarIncertos(e.target.checked);
                salvarPreferencia('regiaoMostrarIncertos', e.target.checked ? '1' : '0');
              }}
            />
            <span>Mostrar para revisar quem não dá para conferir a região</span>
          </label>
        )}
        <label className="check" style={{ margin: '8px 0', display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 13, fontWeight: 500 }}>
          <input
            type="checkbox"
            checked={incluirSemConversa}
            onChange={(e) => setIncluirSemConversa(e.target.checked)}
          />
          <span>Incluir contatos salvos da agenda (mesmo se a busca do WhatsApp não exibir a data da conversa)</span>
        </label>

        <div className="linha2">
          <label>
            Última conversa até o dia (inclusive)
            <input type="date" value={antesDe} onChange={(e) => setAntesDe(e.target.value)} />
          </label>
          <label>
            Última conversa a partir de (inclusive)
            <input type="date" value={depoisDe} onChange={(e) => setDepoisDe(e.target.value)} />
          </label>
        </div>
        {antesDe && (
          <p style={{ margin: '2px 0 8px 0', fontSize: 11, color: '#0369a1', background: '#f0f9ff', padding: '4px 8px', borderRadius: 4 }}>
            ℹ️ Filtra contatos cuja última conversa ocorreu até {formatarDataBr(antesDe)} (mais de {diferencaDias(hojeNoFuso(new Date()), antesDe)} dias atrás). Conversas mais recentes ficam de fora.
          </p>
        )}
        <label>
          Excluir quem recebeu campanha há menos de (dias, mínimo {DIAS_SEM_REPETIR})
          <input
            type="number"
            min={DIAS_SEM_REPETIR}
            value={dias}
            onChange={(e) => setDias(Math.max(DIAS_SEM_REPETIR, Number(e.target.value) || DIAS_SEM_REPETIR))}
          />
        </label>
        <div style={{ marginTop: 12, paddingTop: 10, borderTop: '1px solid var(--borda)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
            <span style={{ fontWeight: 600, fontSize: 13 }}>Tags do CRM (opcional)</span>
            <button
              type="button"
              className="pequeno"
              onClick={() => setCriandoTag(!criandoTag)}
              style={{ fontSize: 11, padding: '2px 8px' }}
            >
              {criandoTag ? 'Cancelar' : '+ Nova tag'}
            </button>
          </div>

          {criandoTag && (
            <div style={{ display: 'flex', gap: 6, marginBottom: 8, alignItems: 'center', flexWrap: 'wrap', padding: 8, background: '#f8fafc', borderRadius: 6, border: '1px solid var(--borda)' }}>
              <input
                type="text"
                placeholder="Nome da tag (ex: Ativo, Cotação)..."
                value={novaTagNome}
                onChange={(e) => setNovaTagNome(e.target.value)}
                style={{ flex: 1, minWidth: 140, padding: '3px 8px', fontSize: 12 }}
              />
              <select
                aria-label="Cor da nova tag"
                value={novaTagCor}
                onChange={(e) => setNovaTagCor(e.target.value)}
                style={{ padding: '3px', fontSize: 12 }}
              >
                {CORES_ETIQUETA.map((c) => (
                  <option key={c} value={c} style={{ background: c, color: '#fff' }}>
                    Cor
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="primario pequeno"
                disabled={!novaTagNome.trim()}
                onClick={async () => {
                  if (!crm || !novaTagNome.trim()) return;
                  setErroTag(null);
                  const res = await crm.fazer((r) => r.criarEtiqueta(novaTagNome.trim(), novaTagCor));
                  if ('erro' in res) {
                    setErroTag(res.erro);
                  } else {
                    setNovaTagNome('');
                    setCriandoTag(false);
                    setTagsSelecionadas((atuais) => [...atuais, res.etiqueta.nome]);
                  }
                }}
              >
                Salvar tag
              </button>
              {erroTag && <p className="erro" style={{ width: '100%', margin: '4px 0 0 0', fontSize: 11 }}>{erroTag}</p>}
            </div>
          )}

          {catalogoTags.length === 0 ? (
            <p className="ajuda" style={{ fontSize: 12, margin: '4px 0' }}>
              Nenhuma tag cadastrada ainda. Clique em <b>+ Nova tag</b> acima para criar.
            </p>
          ) : (
            <div data-tags-por-aba>
              {agruparPorAba(catalogoTags, (t) => t.aba, crm?.dados?.config.gruposEtiqueta ?? []).map((g) => (
                <div key={g.aba.id} data-aba-tags={g.aba.id} style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', margin: '4px 0' }}>
                  <span className="ajuda" style={{ fontSize: 11, margin: 0, minWidth: 92 }}>{g.aba.nome}:</span>
              {g.itens.map((t) => {
                const ativa = tagsSelecionadas.includes(t.nome);
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      if (ativa) setTagsSelecionadas(tagsSelecionadas.filter((x) => x !== t.nome));
                      else setTagsSelecionadas([...tagsSelecionadas, t.nome]);
                    }}
                    style={{
                      background: ativa ? t.cor : '#f1f5f9',
                      color: ativa ? '#fff' : '#334155',
                      border: ativa ? `1px solid ${t.cor}` : '1px solid #cbd5e1',
                      borderRadius: 14,
                      padding: '2px 9px',
                      fontSize: 11.5,
                      fontWeight: 600,
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                    }}
                  >
                    <span>{t.nome}</span>
                    <span style={{ opacity: 0.8, fontSize: 10 }}>({t.contagem})</span>
                    {ativa && <span>✓</span>}
                  </button>
                );
              })}
                </div>
              ))}
              {tagsSelecionadas.length > 0 && (
                <button
                  type="button"
                  onClick={() => setTagsSelecionadas([])}
                  style={{ background: 'none', border: 'none', color: '#dc2626', fontSize: 11, cursor: 'pointer', textDecoration: 'underline' }}
                >
                  Limpar filtro de tags
                </button>
              )}
            </div>
          )}
        </div>

        <TagsExtras catalogo={catalogoTags} tagsSelecionadas={tagsSelecionadas} valor={extras} aoMudar={setExtras} />

        <div style={{ marginTop: 12, paddingTop: 10, borderTop: '1px solid var(--borda)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
            <span style={{ fontWeight: 600, fontSize: 13 }}>Fase do Funil do CRM (opcional)</span>
            {fasesSelecionadas.length > 0 && (
              <button
                type="button"
                onClick={() => setFasesSelecionadas([])}
                style={{ background: 'none', border: 'none', color: '#dc2626', fontSize: 11, cursor: 'pointer', textDecoration: 'underline' }}
              >
                Limpar fases
              </button>
            )}
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {FASES.map((f) => {
              const ativa = fasesSelecionadas.includes(f.id);
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => {
                    setFasesSelecionadas((atuais) =>
                      atuais.includes(f.id) ? atuais.filter((x) => x !== f.id) : [...atuais, f.id],
                    );
                  }}
                  style={{
                    fontSize: 11,
                    padding: '2px 8px',
                    borderRadius: 12,
                    border: `1px solid ${f.cor}`,
                    background: ativa ? f.cor : '#fff',
                    color: ativa ? '#fff' : f.cor,
                    fontWeight: 600,
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 4,
                  }}
                >
                  <span style={{ width: 7, height: 7, borderRadius: '50%', background: ativa ? '#fff' : f.cor }} />
                  <span>{f.rotulo}</span>
                  {ativa && <span>✓</span>}
                </button>
              );
            })}
          </div>
        </div>

        <label className="check" style={{ margin: '10px 0 0 0', display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontSize: 12, fontWeight: 500 }}>
          <input
            type="checkbox"
            checked={aguardandoResposta}
            onChange={(e) => setAguardandoResposta(e.target.checked)}
          />
          <span>Apenas quem está aguardando resposta (você falou por último)</span>
        </label>
        <label className="check" style={{ margin: '8px 0 0 0', display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontSize: 12, fontWeight: 500 }}>
          <input
            type="checkbox"
            checked={soMinha}
            onChange={(e) => {
              setSoMinha(e.target.checked);
              salvarSoComConversaMinha(e.target.checked);
            }}
          />
          <span>Só contatos com conversa já feita por mim (atendente)</span>
        </label>
        <MaisFiltros
          valor={extras}
          aoMudar={setExtras}
          comLogin={loginCrm}
          compras={situacaoCompras}
          aoConsultarCompras={() => void consultarCompras(true)}
          campanhas={campanhasParaEscolher}
          nomeDaUltima={ultimaCampanha?.nome ?? null}
        />
        {contatosLegados > 0 && (
          <p className="aviso" style={{ fontSize: 12, margin: '6px 0 0 0' }}>
            ⚠️ {contatosLegados} contato{contatosLegados > 1 ? 's foram varridos' : ' foi varrido'} antes da 0.7.21; varra de novo para o filtro 'conversa feita por mim' funcionar.
          </p>
        )}
        <p className="info">
          {incluidos.length} entram · {revisar.length} para revisar · {excluidos.length} fora
        </p>
        {progressoConf && (
          <p role="status" className="aviso" style={{ fontSize: 12, margin: '6px 0', display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <span>
              Conferindo {progressoConf.feitos} de {progressoConf.total}
              {progressoConf.nome ? `: ${progressoConf.nome}` : ''} (só leitura: nada é digitado nem enviado)
            </span>
            <button type="button" className="pequeno" onClick={() => (pararConfRef.current = true)}>
              Parar
            </button>
          </p>
        )}
        {resultadoConf && <p role="status" className="info" style={{ fontSize: 12, margin: '6px 0' }}>{resultadoConf}</p>}
        {avisoConf && <p className="aviso" style={{ fontSize: 12, margin: '6px 0' }}>{avisoConf}</p>}
        <ConferenciaAuto
          aoConferirProximos={() => void conferirProximos()}
          bloqueio={donoConf && donoConf !== 'conferencia' ? ROTULO_DONO[donoConf] : null}
        />
        {motivosRevisar.length > 0 && (
          <p className="ajuda" style={{ margin: '0 0 4px' }}>
            Para revisar: {motivosRevisar.map(([motivo, qtd]) => `${qtd} — ${motivo}`).join(' · ')}
            {paraConferir.length > 0 && <> {botaoConferir(paraConferir, { marginLeft: 6 })}</>}
          </p>
        )}
        {motivosExclusao.length > 0 && (
          <div style={{ marginTop: 8, padding: '8px 10px', background: incluidos.length === 0 ? '#fef2f2' : '#f8fafc', border: `1px solid ${incluidos.length === 0 ? '#fecaca' : '#e2e8f0'}`, borderRadius: 6, fontSize: 12, color: incluidos.length === 0 ? '#991b1b' : '#334155' }}>
            <strong>{incluidos.length === 0 ? `Por que nenhum contato entrou (${excluidos.length} fora):` : `Motivos dos ${excluidos.length} contatos fora da campanha:`}</strong>
            <ul style={{ margin: '4px 0 0 16px', padding: 0 }}>
              {motivosExclusao.map(([motivo, qtd]) => (
                <li key={motivo} style={{ marginBottom: 6, display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                  <span><b>{qtd}</b> contato{qtd > 1 ? 's' : ''}: <i>{motivo}</i></span>
                  {(motivo.includes('agenda') || motivo.includes('sem conversa anterior')) && !incluirSemConversa && (
                    <button
                      type="button"
                      className="pequeno"
                      style={{ fontSize: 11, padding: '1px 6px', marginLeft: 6, cursor: 'pointer', background: '#0284c7', color: '#fff', border: 'none', borderRadius: 4 }}
                      onClick={incluirContatosAgenda}
                    >
                      + Incluir contatos da agenda ({qtd})
                    </button>
                  )}
                  {motivo.includes('nome não contém') && contem.trim() !== '' && (
                    <button
                      type="button"
                      className="pequeno"
                      style={{ fontSize: 11, padding: '1px 6px', marginLeft: 6, cursor: 'pointer' }}
                      onClick={() => setContem('')}
                    >
                      Limpar filtro de nome
                    </button>
                  )}
                  {ehMotivoSemMensagemMinha(motivo) && (
                    <>
                      {motivo === MOTIVO_SEM_MENSAGEM_MINHA && botaoConferir(paraConferir, { marginLeft: 6 })}
                      {soMinha && (
                        <button
                          type="button"
                          className="pequeno"
                          style={{ fontSize: 11, padding: '1px 6px', marginLeft: 6, cursor: 'pointer' }}
                          onClick={() => {
                            setSoMinha(false);
                            salvarSoComConversaMinha(false);
                          }}
                        >
                          Desmarcar 'só conversa minha'
                        </button>
                      )}
                      <button
                        type="button"
                        className="pequeno"
                        style={{ fontSize: 11, padding: '1px 6px', marginLeft: 4, cursor: 'pointer' }}
                        onClick={incluirTodosSemMensagemSua}
                      >
                        Incluir mesmo assim ({qtd})
                      </button>
                    </>
                  )}
                  {(motivo.includes('posterior a') || motivo.includes('anterior a')) && (antesDe || depoisDe) && (
                    <button
                      type="button"
                      className="pequeno"
                      style={{ fontSize: 11, padding: '1px 6px', marginLeft: 6, cursor: 'pointer' }}
                      onClick={() => {
                        setAntesDe('');
                        setDepoisDe('');
                      }}
                    >
                      Limpar data
                    </button>
                  )}
                  {(motivo.includes('varra de novo') || motivo === MOTIVO_SINAL_DESCONHECIDO) && (
                    <button
                      type="button"
                      className="pequeno"
                      style={{ fontSize: 11, padding: '1px 6px', marginLeft: 6, cursor: 'pointer' }}
                      onClick={() => aoIrParaVarredura?.()}
                    >
                      Varrer de novo
                    </button>
                  )}
                </li>
              ))}
            </ul>
            {todosExcluidosPorNome && contem.trim() !== '' && (
              <p style={{ margin: '6px 0 0 0', display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                <span>👉 Seus contatos não têm "{contem}" no nome.</span>
                <button
                  type="button"
                  style={{ fontSize: 11, padding: '2px 8px', cursor: 'pointer', background: '#fff', border: '1px solid #dc2626', borderRadius: 4, color: '#dc2626', fontWeight: 600 }}
                  onClick={() => setContem('')}
                >
                  Limpar filtro de nome
                </button>
              </p>
            )}
          </div>
        )}
        <div style={{ marginTop: 10, padding: '8px 10px', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 6, fontSize: 12 }}>
          <label style={{ fontWeight: 600 }}>
            Conferir um contato
            <input aria-label="Conferir um contato" value={conferir} onChange={(e) => setConferir(e.target.value)} placeholder="digite parte do nome (mínimo 2 letras)" />
          </label>
          <p className="ajuda" style={{ margin: '4px 0' }}>
            {resumoVarredura.total} contato{resumoVarredura.total === 1 ? ' varrido' : 's varridos'}
            {resumoVarredura.ultimaVarreduraEm ? ` · última varredura em ${formatarDataHoraBr(resumoVarredura.ultimaVarreduraEm)}` : ''}
          </p>
          {resultadoConferir.valida && resultadoConferir.total === 0 && <p className="aviso" style={{ margin: '4px 0' }}>{TEXTO_NENHUM_CONTATO_VARRIDO}</p>}
          {resultadoConferir.total > 0 && (
            <>
              <ul className="lista" aria-label="Resultado da conferência">
                {resultadoConferir.itens.map((i) => (
                  <li key={i.chave}>
                    <b>{i.nome}</b> — <b>{i.rotulo}</b>
                    <br />
                    <small>
                      {i.motivo}
                      {i.ultimaConversa ? ` · última conversa ${formatarDataBr(i.ultimaConversa)}` : ' · última conversa sem data'}
                    </small>
                  </li>
                ))}
              </ul>
              {resultadoConferir.total > resultadoConferir.itens.length && (
                <p className="ajuda" style={{ margin: '4px 0' }}>Mostrando {resultadoConferir.itens.length} de {resultadoConferir.total}; digite mais letras para afinar.</p>
              )}
            </>
          )}
        </div>
      </div>

      <div className="cartao">
        <h3>Texto</h3>
        <p className="ajuda">
          Use {MARCADOR_PRIMEIRO_NOME} para o primeiro nome. Sem link na primeira mensagem. Cada contato recebe um dos textos, sorteado.
        </p>
        <label>
          Texto base
          <textarea rows={3} value={base} onChange={(e) => setBase(e.target.value)} />
        </label>
        {variacoes.map((v, i) => (
          <label key={i}>
            Variação {i + 1} (opcional)
            <textarea rows={2} value={v} onChange={(e) => setVariacoes(variacoes.map((x, j) => (j === i ? e.target.value : x)))} />
          </label>
        ))}
        {errosTexto.map((e) => (
          <p key={e} className="erro">
            {e}
          </p>
        ))}
        <CampoAnexos arquivos={anexosArquivos} aoMudar={setAnexosArquivos} />
        <label>
          Nome da campanha
          <input value={nome} onChange={(e) => setNome(e.target.value)} />
        </label>
        {incluidos.length === 0 && (
          <p className="aviso" style={{ marginBottom: 8, fontSize: 12 }}>
            {revisar.length > 0
              ? `Nenhum contato entrou direto, mas há ${revisar.length} para revisar. Você pode gerar a prévia e marcar quem deseja incluir.`
              : 'O botão Gerar prévia só libera quando pelo menos 1 contato entra na campanha (ou há contatos para revisar). Ajuste ou limpe os filtros acima.'}
          </p>
        )}
        {agendaExcluidos.length > 0 && !incluirSemConversa && (
          <div style={{ background: '#e0f2fe', border: '1px solid #7dd3fc', borderRadius: 6, padding: '10px 12px', margin: '10px 0', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
            <div style={{ fontSize: 13, color: '#0369a1' }}>
              <strong>💡 Dica:</strong> Você tem <b>{agendaExcluidos.length}</b> contatos salvos da agenda que estão de fora por não terem data recente no WhatsApp.
            </div>
            <button
              type="button"
              className="primario pequeno"
              style={{ whiteSpace: 'nowrap', fontWeight: 600, padding: '4px 10px' }}
              onClick={incluirContatosAgenda}
            >
              + Incluir {agendaExcluidos.length} contatos da agenda
            </button>
          </div>
        )}
        <button
          type="button"
          className="primario"
          onClick={() => void gerarPrevia()}
          disabled={errosTexto.length > 0 || regiaoLida.erros.length > 0 || !fontesProntas || statusCompras === 'consultando' || (incluidos.length === 0 && revisar.length === 0 && !filtros.ultimaCompra)}
        >
          {itens ? 'Gerar prévia de novo (novo sorteio)' : 'Gerar prévia'}
        </button>
        <div style={{ marginTop: 8, display: 'flex', justifyContent: 'flex-end' }}>
          <button
            type="button"
            className="pequeno"
            onClick={() => {
              setNovaRotinaNome(`Rotina ${hojeBr}`);
              setNovaRotinaTextoBase(base);
              if (antesDe) {
                const diff = diferencaDias(hojeNoFuso(new Date()), antesDe);
                if (diff > 0) setNovaRotinaDias(diff);
              }
              setNovaRotinaAguardando(aguardandoResposta);
              setModalCriarRotina(true);
            }}
            style={{ fontSize: 11, background: '#f0fdf4', border: '1px solid #86efac', color: '#166534', fontWeight: 600, borderRadius: 4, padding: '4px 8px', cursor: 'pointer' }}
          >
            💾 Salvar estes filtros e mensagens como uma nova Rotina
          </button>
        </div>
        <button type="button" style={{ display: 'none' }}>
        </button>
      </div>

      {itens && (
        <div className="cartao">
          {anexosArquivos.length > 0 && (
            <div data-previa-anexos>
              <p className="info">
                <b>Anexos desta campanha</b> · modo: <b>texto primeiro, arquivos depois</b> (sem legenda). No envio manual, a prévia do WhatsApp fica aberta e você aperta o botão de enviar dela.
              </p>
              <ListaAnexos linhas={anexosArquivos.map((f, i) => ({ chave: `${i}:${f.name}`, nome: f.name, tipo: f.type || (f.name.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'image/jpeg'), tamanho: f.size, blob: f }))} />
            </div>
          )}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6, flexWrap: 'wrap', gap: 6 }}>
            <h3 style={{ margin: 0 }}>Prévia · {itensMarcados.length} marcado{itensMarcados.length !== 1 ? 's' : ''} (de {itens.length})</h3>
            {itens.some((i) => i.marcado === false) && (
              <button
                type="button"
                className="pequeno"
                style={{ fontSize: 11, padding: '2px 8px', fontWeight: 600, background: '#0288d1', color: '#fff', border: 'none', borderRadius: 4, cursor: 'pointer' }}
                onClick={incluirTodosRevisar}
              >
                + Incluir todos os para revisar
              </button>
            )}
          </div>
          {desatualizada && <p className="aviso">Filtros ou textos mudaram depois da prévia. Gere a prévia de novo antes de aprovar.</p>}
          <ul className="lista">
            {itens.map((i, idx) => (
              <li key={i.chave} style={{ opacity: i.marcado === false ? 0.65 : 1 }}>
                <div className="lista-topo">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <input
                      type="checkbox"
                      checked={i.marcado !== false}
                      onChange={(e) => atualizarItem(i.chave, { marcado: e.target.checked })}
                      style={{ cursor: 'pointer', width: 15, height: 15 }}
                      title={i.marcado !== false ? 'Desmarcar contato da campanha' : 'Marcar contato para a campanha'}
                    />
                    <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--suave)', minWidth: 22 }}>
                      #{idx + 1}
                    </span>
                    <b>{i.nome}</b>
                    {i.marcado === false && (
                      <span style={{ fontSize: 10, background: '#fef3c7', color: '#92400e', padding: '1px 6px', borderRadius: 8, fontWeight: 600 }}>
                        Revisar ({motivoPorChave.get(i.chave) ?? 'desmarcado'})
                      </span>
                    )}
                    {tagsExibicaoPorChave.get(i.chave)?.map((t) => (
                      <span key={t.nome} style={{ fontSize: 10, background: t.cor, color: '#fff', padding: '1px 6px', borderRadius: 8, fontWeight: 600 }}>
                        {t.nome}
                      </span>
                    ))}
                    {crm && (
                      <select
                        aria-label={`Tag para ${i.nome}`}
                        value=""
                        onChange={async (e) => {
                          const etqId = e.target.value;
                          if (!etqId) return;
                          // 0.7.79: aqui só se ADICIONA etiqueta. Escolher uma que o contato já tem (aparece com ✓) antes a REMOVIA sem avisar; remover é no painel Cliente.
                          const jaTem = tagsExibicaoPorChave.get(i.chave)?.some((x) => x.nome === (catalogoTags.find((t) => t.id === etqId)?.nome ?? ''));
                          if (jaTem) return;
                          await crm.fazer((r) => r.alternarEtiqueta({ nome: i.nome }, etqId));
                        }}
                        style={{ fontSize: 10, padding: '1px 4px', borderRadius: 4, border: '1px solid var(--borda)', background: '#fff', cursor: 'pointer', color: 'var(--suave)' }}
                      >
                        <option value="">+ tag</option>
                        {catalogoTags.map((t) => (
                          <option key={t.id} value={t.id}>
                            {tagsExibicaoPorChave.get(i.chave)?.some((x) => x.nome === t.nome) ? `✓ ${t.nome}` : t.nome}
                          </option>
                        ))}
                      </select>
                    )}
                    {(i.ultimaConversa || contatoPorChave.get(i.chave)?.ultimaConversa || contatoPorChave.get(i.chave)?.rotuloData) && (
                      <span style={{ fontSize: 11, background: '#e0f2fe', color: '#0369a1', padding: '1px 6px', borderRadius: 4, fontWeight: 600 }}>
                        {formatarDataBr(i.ultimaConversa ?? contatoPorChave.get(i.chave)?.ultimaConversa) !== '—'
                          ? formatarDataBr(i.ultimaConversa ?? contatoPorChave.get(i.chave)?.ultimaConversa)
                          : contatoPorChave.get(i.chave)?.rotuloData}
                      </span>
                    )}
                  </div>
                  <button type="button" className="pequeno" onClick={() => setItens(itens.filter((x) => x.chave !== i.chave))}>
                    Remover
                  </button>
                </div>
                <small>{motivoPorChave.get(i.chave)}</small>
                <label className="inline">
                  Primeiro nome
                  <input value={i.primeiroNome} onChange={(e) => atualizarItem(i.chave, { primeiroNome: e.target.value })} />
                </label>
                <div className="balao">{textoDoItem(i)}</div>
              </li>
            ))}
          </ul>
          {errosAprovacao.map((e) => (
            <p key={e} className="erro">
              {e}
            </p>
          ))}
          <button type="button" className="primario" onClick={() => void aprovar()} disabled={salvando || desatualizada || itensMarcados.length === 0}>
            Aprovar campanha ({itensMarcados.length})
          </button>
        </div>
      )}

      {revisar.length > 0 && (
        <details className="cartao" open>
          <summary style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', cursor: 'pointer' }}>
            <span>Revisar ({revisar.length}) — sem data ou sinal desconhecido</span>
            <button
              type="button"
              className="pequeno"
              style={{ fontSize: 11, padding: '2px 8px', fontWeight: 600, background: '#0288d1', color: '#fff', border: 'none', borderRadius: 4, cursor: 'pointer' }}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                incluirTodosRevisar();
              }}
            >
              + Incluir todos os para revisar ({revisar.length})
            </button>
          </summary>
          <ul className="lista">
            {revisar.map((a) => (
              <li key={a.contato.chave}>
                <div className="lista-topo">
                  <b>{a.contato.nome}</b>
                  {!a.contato.duplicado && (!naPrevia.has(a.contato.chave) || itens?.find((x) => x.chave === a.contato.chave)?.marcado === false) && (
                    <button type="button" className="pequeno" onClick={() => incluirManual(a.contato.chave)}>
                      Incluir mesmo assim
                    </button>
                  )}
                </div>
                <small>
                  {a.decisao.motivo} · lista mostrava "{a.contato.rotuloData ?? '—'}"
                </small>
              </li>
            ))}
          </ul>
        </details>
      )}

      {totalForaPorOutraRegra > 0 && (
        <section className="cartao" aria-label="Batem com o nome e a região, mas ficaram fora por outra regra" style={{ border: '2px solid #f59e0b', background: '#fffbeb' }}>
          <h3 style={{ margin: '0 0 4px' }}>Batem com o nome e a região, mas ficaram fora por outra regra ({totalForaPorOutraRegra})</h3>
          <p className="ajuda" style={{ margin: '0 0 6px' }}>
            Estes contatos têm o nome e a região que você pediu. O motivo de cada um está ao lado. Alguns motivos não permitem incluir (não enviar mais, grupo, só número e agendamento no CRM).
          </p>
          {foraPorOutraRegra.map((g) => (
            <details key={g.motivo + (g.incluivel ? '' : '|x')} open={g.itens.length <= 10} style={{ marginBottom: 6 }}>
              <summary style={{ cursor: 'pointer', fontSize: 12 }}>
                <b>{g.itens.length}</b> contato{g.itens.length > 1 ? 's' : ''}: <i>{g.motivo}</i>
                {g.motivo === MOTIVO_SEM_MENSAGEM_MINHA && <> {botaoConferir(g.itens)}</>}
              </summary>
              <ul className="lista">
                {g.itens.map((a) => (
                  <li key={a.contato.chave}>
                    <div className="lista-topo">
                      <b>{a.contato.nome}</b>
                      {g.incluivel && !a.contato.duplicado && (!naPrevia.has(a.contato.chave) || itens?.find((x) => x.chave === a.contato.chave)?.marcado === false) && (
                        <button type="button" className="pequeno" onClick={() => incluirManual(a.contato.chave)}>
                          Incluir mesmo assim
                        </button>
                      )}
                    </div>
                    <small>
                      {a.decisao.motivo}
                      {a.contato.ultimaConversa ? ` · última conversa ${formatarDataBr(a.contato.ultimaConversa)}` : ''}
                    </small>
                  </li>
                ))}
              </ul>
            </details>
          ))}
        </section>
      )}

      <details className="cartao" open={incluidos.length === 0}>
        <summary style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', cursor: 'pointer', flexWrap: 'wrap', gap: 6 }}>
          <span>Fora da campanha ({excluidos.length})</span>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {agendaExcluidos.length > 0 && !incluirSemConversa && (
              <button
                type="button"
                className="pequeno"
                style={{ fontSize: 11, padding: '2px 8px', fontWeight: 600, background: '#0284c7', color: '#fff', border: 'none', borderRadius: 4, cursor: 'pointer' }}
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setIncluirSemConversa(true);
                }}
              >
                + Incluir agenda ({agendaExcluidos.length})
              </button>
            )}
            {paraConferir.length > 0 && botaoConferir(paraConferir, { fontWeight: 600, padding: '2px 8px' })}
            {semMensagemSua.length > 0 && (
            <button
              type="button"
              className="pequeno"
              style={{ fontSize: 11, padding: '2px 8px', fontWeight: 600, background: '#4b5563', color: '#fff', border: 'none', borderRadius: 4, cursor: 'pointer' }}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                incluirTodosSemMensagemSua();
              }}
            >
              + Incluir mesmo assim ({semMensagemSua.length} sem mensagem sua)
            </button>
          )}
          </div>
        </summary>
        <ul className="lista">
          {excluidos.map((a) => (
            <li key={a.contato.chave}>
              <b>{a.contato.nome}</b> <small>— {a.decisao.motivo}</small>
              {a.contato.ultimaConversa && <small> · {formatarDataBr(a.contato.ultimaConversa)}</small>}
              {ehMotivoSemMensagemMinha(a.decisao.motivo) && !a.contato.duplicado && (!naPrevia.has(a.contato.chave) || itens?.find((x) => x.chave === a.contato.chave)?.marcado === false) && (
                <>
                  {' '}
                  <button type="button" className="pequeno" onClick={() => incluirManual(a.contato.chave)}>
                    Incluir mesmo assim
                  </button>
                </>
              )}
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}
