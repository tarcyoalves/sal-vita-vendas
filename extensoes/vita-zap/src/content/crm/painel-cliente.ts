// Painel do cliente (botão de etiqueta no cabeçalho da conversa): fase do funil, etiquetas com
// cor, notas, telefone/vínculo. Também o chip "Etiquetas" da barra: filtro da lista.
// Os dados passam sempre pelo repositório (estado.fazer); aqui não há acesso direto ao storage.

import { formatarVencimento, PRAZOS_DE_NOVO, prazoRapido } from '../../shared/crm-lembretes';
import { acharContato, opcoesDeFiltro } from '../../shared/crm-contatos';
import { chaveDaConversa, classificar, estaDispensada } from '../../shared/crm-regras';
import { CORES_ETIQUETA, FASES, rotuloDaFase, type Contato, type Etiqueta, type RefContato } from '../../shared/crm-tipos';
import { CHAVES_CRM, type LeadCrm } from '../../shared/crm-remoto';
import { candidatosDoContato, candidatosRepetidos, fraseCarteiraDaFusao, textoDoAviso } from '../../shared/duplicados';
import { abaEhDeCliente, abasDeEtiquetas, GRUPO_CLIENTE, GRUPO_OUTRAS, grupoDaEtiqueta, nomeDoGrupo } from '../../shared/grupos-etiqueta';
import { DICA_ORIGEM, origemDaEtiqueta, ROTULO_ORIGEM } from '../../shared/carteira-remoto';
import { criarEtiquetaDeCliente, podeCriarEtiquetaDeCliente, repoEtiquetaCliente, tornarEtiquetaDeCliente } from '../../shared/etiqueta-cliente';
import { ehReservada, idDoCrm, nomesDasEtiquetas, paraLevarAoLead, registrarPendencia, totalPendente, unirCatalogo, type ItemCatalogo, type TagDoCrm } from '../../shared/etiquetas-crm';
import type { LeadsCRM } from '../../shared/leads';
import { normalizarTexto } from '../../shared/nomes';
import { MAX_OBS_TRANSFERENCIA, textoEvento, textoResponsavel, type Atendente, type EventoHistorico } from '../../shared/funil-remoto';
import { ehGestorCrm, subirPendentes, historicoDoContato, listarAtendentes, repoDoFunil, transferirContato, type DepsFunil } from '../../shared/funil-sync';
import type { Estado } from './estado';
import { abrirPopover, mostrarAviso } from './popover';
import { h, icone } from './ui';
import { secaoTransporte } from './painel-transporte';

export interface ContextoCliente {
  estado: Estado;
  agora: () => Date;
  /** 0.7.76: o serviço do CRM (só existe com o repositório com CRM). Sem ele, as etiquetas são só locais. */
  leads?: LeadsCRM | null;
  /** 0.7.80: o telefone deste contato foi lido sozinho: o lead achado não é vinculado sem perguntar. */
  confirmarVinculo?: (ref: RefContato) => boolean;
}

function dataCurta(ms: number): string {
  return new Date(ms).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'America/Fortaleza' });
}

export function abrirPainelCliente(ancora: HTMLElement, ctx: ContextoCliente, ref: RefContato): void {
  const pop = abrirPopover({ ancora, titulo: ref.nome, largura: 360 });
  const dados = () => ctx.estado.dados;
  const contato = (): Contato | undefined => acharContato(dados(), ref);
  /** Referência com o id interno, assim que o contato existe (o nome pode mudar; o id não). */
  const refAtual = (): RefContato => ({ ...ref, contatoId: contato()?.id });

  const secDispensa = h('div', {});
  const secFase = h('div', { class: 'linha2' });
  const secEquipe = h('div', {});
  const secEtiquetas = h('div', {});
  const secChips = h('div', { class: 'linha2', 'data-etiquetas-marcadas': '' });
  const secOferta = h('div', {});
  const secNotas = h('div', {});
  const secTelefone = h('div', {});
  const msgNota = h('div', { class: 'msg' });
  const campoNota = h('textarea', { class: 'campo', rows: 3, placeholder: 'Preço combinado, prazo, objeção, o que o cliente pediu...', 'aria-label': 'Nova nota' });
  let editando: string | null = null;
  let confirmandoExclusao: string | null = null;
  let criandoEtiqueta = false;
  // 0.7.83: a aba de etiquetas aberta ('cliente' = etiquetas de cliente, que vão para a Carteira). "+ Nova" cria na aba aberta.
  let abaEtiqueta: string = GRUPO_CLIENTE;
  let criandoAba = false;
  let nomeAbaTexto = '';
  let renomeandoAba = false;
  let confirmandoExcluirAba = false;
  let msgAba = '';
  let nomeNovaTexto = '';
  let corNova: string = CORES_ETIQUETA[0];
  let msgCriar = '';

  // Depois de cada gravação o estado local já foi atualizado (estado.fazer): só redesenhar.
  const redesenhar = (...partes: Array<() => void>): void => {
    for (const p of partes) p();
    renderBadge();
    pop.reposicionar();
  };

  // ── Dispensar de "Precisa de resposta" ──
  const renderDispensa = (): void => {
    const conversa = dados().conversas[chaveDaConversa(ref.nome)];
    if (!conversa || conversa.grupo || conversa.arquivada) {
      secDispensa.replaceChildren();
      return;
    }
    const c = contato();
    if (c && estaDispensada(conversa, c)) {
      secDispensa.replaceChildren(
        h('div', { class: 'linha2' }, h('span', { class: 'dica' }, 'Dispensada de "Cliente esperando você" até chegar mensagem nova.'), h('button', { class: 'btn', type: 'button', onclick: () => void ctx.estado.fazer((r) => r.reativar(refAtual())).then(() => redesenhar(renderDispensa)) }, 'Voltar para a lista')),
      );
    } else if (classificar(conversa, c).precisa) {
      secDispensa.replaceChildren(
        h('div', { class: 'linha2' }, h('button', { class: 'btn', type: 'button', title: 'Some de "Cliente esperando você" até chegar mensagem nova', onclick: () => void ctx.estado.fazer((r) => r.dispensar(refAtual(), conversa.ass)).then(() => redesenhar(renderDispensa)) }, 'Dispensar: não preciso responder')),
      );
    } else secDispensa.replaceChildren();
  };

  // ── Funil sincronizado com o CRM (0.7.72): a fase já foi gravada aqui; agora sobe ao CRM (uma chamada, só por ação do usuário) ──
  const depFunil = (): DepsFunil | null => {
    const repo = repoDoFunil(ctx.estado.repo);
    return repo ? { repo, agora: () => Date.now() } : null;
  };
  const subirFaseAoCrm = (): void => {
    const dep = depFunil();
    if (!dep) return;
    void subirPendentes(dep)
      .then(async (r) => {
        await ctx.estado.recarregar();
        if (r.recusados.length > 0) mostrarAviso(`O CRM não aceitou: ${r.recusados[0].motivo}`);
        redesenhar(renderFase, renderEquipe);
      })
      .catch(() => undefined);
  };

  // ── "Lembrar de novo?" (0.7.97): depois de marcar Orçamento ou Fechado; só cria o lembrete no clique ──
  let lembrarDeNovo = false;
  const blocoLembrarDeNovo = (): HTMLElement => {
    const fechar = (): void => {
      lembrarDeNovo = false;
      redesenhar(renderFase);
    };
    const criar = (id: (typeof PRAZOS_DE_NOVO)[number]['id']): void => {
      const agora = new Date();
      void ctx.estado
        .fazer((r) => r.criarLembrete({ ref: refAtual(), venceEm: prazoRapido(id, agora) }, agora))
        .then((r) => {
          mostrarAviso(r.ok ? `Lembrete criado: ${formatarVencimento(r.lembrete.venceEm, agora)}.` : r.erro, r.ok ? undefined : 'erro');
          fechar();
        });
    };
    return h(
      'div',
      { class: 'linha2 lembrar-de-novo', role: 'group', 'aria-label': 'Lembrar de novo?' },
      h('span', { class: 'dica' }, 'Lembrar de novo?'),
      PRAZOS_DE_NOVO.map((p) => h('button', { class: 'btn', type: 'button', onclick: () => criar(p.id) }, p.rotulo)),
      h('button', { class: 'btn', type: 'button', onclick: fechar }, 'Agora não'),
    );
  };

  // ── Fase do funil (etiqueta especial) ──
  const renderFase = (): void => {
    const atual = contato()?.fase;
    secFase.replaceChildren(
      ...FASES.map((f) =>
        h(
          'button',
          {
            class: 'tag',
            type: 'button',
            style: atual === f.id ? `background:${f.cor}` : `background:var(--fundo2);color:var(--texto);border:1px solid ${f.cor}`,
            'aria-pressed': atual === f.id ? 'true' : 'false',
            onclick: () =>
              void ctx.estado
                .fazer((r) => r.definirFase(refAtual(), atual === f.id ? null : f.id))
                .then(() => {
                  mostrarAviso(atual === f.id ? 'Fase removida' : `Fase salva: ${f.rotulo}`);
                  lembrarDeNovo = atual !== f.id && (f.id === 'orcamento' || f.id === 'fechado');
                  redesenhar(renderFase, renderEquipe);
                  subirFaseAoCrm();
                }),
          },
          atual === f.id ? h('span', { 'aria-hidden': 'true' }, '✓ ') : null,
          f.rotulo,
        ),
      ),
      ...(lembrarDeNovo ? [blocoLembrarDeNovo()] : []),
    );
  };

  // ── Etiquetas (0.7.76): as locais e as do CRM juntas, com marcação múltipla ──
  // O catálogo do CRM só é buscado AQUI, ao abrir o painel (o serviço guarda por 1 h; sem login devolve o último guardado). O lead vem do
  // cache/vínculo que a faixa já usa (no máximo 1 consulta, que a faixa também faria). Marcar ou desmarcar grava no contato e, havendo lead
  // vinculado, manda ao lead pelo MESMO caminho do botão "Etiquetas"/"Acompanhar" da faixa (leads.alterarEtiquetas -> tasks.update).
  let catalogoCrm: TagDoCrm[] = [];
  let leadDaConversa: LeadCrm | null = null;
  let buscaEtiqueta = '';
  let msgEtiquetas = '';
  let ofertaDispensada = false;
  let enviandoAoLead = false;

  const nomeDaEtiquetaLocal = (id: string): string | undefined => dados().etiquetas.find((e) => e.id === id)?.nome;

  const renderChips = (): void => {
    const marcadas = (contato()?.etiquetas ?? []).map((id) => dados().etiquetas.find((e) => e.id === id)).filter((e): e is NonNullable<typeof e> => e != null);
    secChips.replaceChildren(...marcadas.map((e) => { const o = origemDaEtiqueta(e); return h('span', { class: o === 'cliente' ? 'tag' : 'tag interna', style: `background:${e.cor}`, 'data-chip-etiqueta': e.nome, 'data-origem': o, title: DICA_ORIGEM[o] }, e.nome); }));
  };

  /** Guarda o que o lead deve ter (ANTES de enviar: se a aba fechar no meio, a próxima ação reenvia) e manda numa chamada só. */
  const mandarPendencias = async (): Promise<void> => {
    const pend = contato()?.etiquetasPendentes;
    if (!ctx.leads || !leadDaConversa || !pend || enviandoAoLead) return;
    enviandoAoLead = true;
    let r: Awaited<ReturnType<LeadsCRM['alterarEtiquetas']>> | null = null;
    let motivo = '';
    try {
      r = await ctx.leads.alterarEtiquetas(refAtual(), { adicionar: pend.adicionar, remover: pend.remover });
    } catch (e) {
      motivo = e instanceof Error ? e.message : String(e);
    }
    enviandoAoLead = false;
    if (r && (r.ok || r.guardado)) {
      // Chegou ao CRM, ou o serviço guardou na fila dele (que reenvia sozinho quando a conexão ou a sessão voltarem): nada fica pendente aqui.
      await ctx.estado.fazer((repo) => repo.definirPendenciaEtiquetas(refAtual(), null));
      if (r.ok) leadDaConversa = r.lead;
      msgEtiquetas = r.ok ? (r.pendente ? 'Sem conexão: guardei e envio ao lead quando voltar.' : 'Etiquetas enviadas ao lead no CRM.') : 'Guardei para mandar ao lead quando a sessão do CRM voltar.';
      return;
    }
    if (r && !r.ok) motivo = r.erro.mensagem;
    msgEtiquetas = `Não consegui mandar ao lead no CRM${motivo ? ` (${motivo})` : ''}. Fica pendente de envio; tento de novo na sua próxima ação.`;
  };

  /** Contato COM lead vinculado: registra o desejo e envia. Sem lead (ou etiqueta reservada do CRM): fica só no contato local. */
  const levarAoLead = async (mudancas: Array<{ nome: string; ligada: boolean }>): Promise<void> => {
    if (!ctx.leads || !leadDaConversa) return;
    let pend = contato()?.etiquetasPendentes;
    for (const m of mudancas) if (!ehReservada(m.nome)) pend = registrarPendencia(pend, m.nome, m.ligada);
    if (!pend) return;
    await ctx.estado.fazer((repo) => repo.definirPendenciaEtiquetas(refAtual(), pend ?? null));
    await mandarPendencias();
  };

  /** 0.7.80: etiqueta interna que passa a ser de cliente (vai ao CRM e passa a subir com os contatos). */
  const tornarDeCliente = async (item: ItemCatalogo): Promise<void> => {
    const repoC = repoEtiquetaCliente(ctx.estado.repo);
    const local = item.localId ? dados().etiquetas.find((e) => e.id === item.localId) : undefined;
    if (!repoC || !local) return;
    const pode = await podeCriarEtiquetaDeCliente(repoC);
    if (!pode.pode) {
      msgEtiquetas = pode.motivo;
      return redesenhar(renderEtiquetas);
    }
    const r = await tornarEtiquetaDeCliente(repoC, local);
    msgEtiquetas = r.ok ? `A etiqueta "${local.nome}" agora é de cliente: vai para o CRM junto com os contatos.` : r.motivo;
    await ctx.estado.recarregar();
    redesenhar(renderChips, renderEtiquetas);
  };

  const alternar = async (item: ItemCatalogo): Promise<void> => {
    msgEtiquetas = '';
    let localId = item.localId;
    if (!localId) {
      const tag = catalogoCrm.find((t) => `crm:${idDoCrm(t.id) ?? t.id}` === item.chave) ?? { id: item.crmId ?? 0, name: item.nome, color: item.cor };
      localId = (await ctx.estado.fazer((repo) => repo.garantirEtiquetaDoCrm(tag))).id;
    }
    const id = localId;
    const ligada = await ctx.estado.fazer((repo) => repo.alternarEtiqueta(refAtual(), id));
    await levarAoLead([{ nome: nomeDaEtiquetaLocal(id) ?? item.nome, ligada }]);
    redesenhar(renderChips, renderEtiquetas, renderOferta);
  };

  const renderOferta = (): void => {
    const c = contato();
    const pend = c?.etiquetasPendentes;
    const partes: HTMLElement[] = [];
    if (totalPendente(pend) > 0) {
      partes.push(
        h(
          'div',
          { class: 'linha2', 'data-pendente-etiquetas': '' },
          h('span', { class: 'dica' }, `Pendente de envio ao CRM: ${totalPendente(pend)} etiqueta${totalPendente(pend) === 1 ? '' : 's'}.`),
          leadDaConversa ? h('button', { class: 'btn', type: 'button', onclick: () => void mandarPendencias().then(() => redesenhar(renderOferta, renderEtiquetas)) }, 'Mandar agora') : null,
        ),
      );
    }
    if (leadDaConversa && !ofertaDispensada) {
      const faltam = paraLevarAoLead(nomesDasEtiquetas(c, dados().etiquetas), leadDaConversa.etiquetas).filter((n) => !(pend?.adicionar ?? []).some((p) => normalizarTexto(p) === normalizarTexto(n)));
      if (faltam.length > 0) {
        partes.push(
          h(
            'div',
            { class: 'linha2', 'data-oferta-lead': '' },
            h('span', {}, `Levar ${faltam.length === 1 ? 'a etiqueta' : `as ${faltam.length} etiquetas`} deste contato para o lead do CRM?`),
            h('button', { class: 'btn pri', type: 'button', onclick: () => void levarAoLead(faltam.map((nome) => ({ nome, ligada: true }))).then(() => redesenhar(renderOferta, renderEtiquetas)) }, 'Levar para o lead'),
            h('button', { class: 'btn', type: 'button', onclick: () => { ofertaDispensada = true; redesenhar(renderOferta); } }, 'Agora não'),
          ),
        );
      }
    }
    secOferta.replaceChildren(...partes);
  };

  /** De cliente = está no catálogo do CRM OU a etiqueta local já tem o id do CRM (criada há pouco: o catálogo guardado ainda não a conhece). */
  const deCliente = (i: ItemCatalogo): boolean => i.doCrm || i.crmId != null;

  /** 0.7.83: a aba em que o item aparece (etiqueta de cliente sempre na aba Cliente). */
  const abaDoItem = (i: ItemCatalogo): string => {
    if (deCliente(i)) return GRUPO_CLIENTE;
    const local = i.localId ? dados().etiquetas.find((e) => e.id === i.localId) : undefined;
    return local ? grupoDaEtiqueta(local, dados().config.gruposEtiqueta ?? []) : GRUPO_OUTRAS;
  };

  const renderEtiquetas = (): void => {
    const marcadas = new Set(contato()?.etiquetas ?? []);
    const personalizados = dados().config.gruposEtiqueta ?? [];
    // O que o usuário já escolheu (nome, cor, aba) e a mensagem de erro ficam guardados: o painel redesenha quando o catálogo do CRM chega.
    const nomeNova = h('input', { class: 'campo', placeholder: 'Nome da etiqueta', maxlength: 30, 'aria-label': 'Nome da nova etiqueta', value: nomeNovaTexto });
    nomeNova.addEventListener('input', () => { nomeNovaTexto = nomeNova.value; });
    const msg = h('div', { class: 'msg' }, msgCriar);
    const falhaCriar = (t: string): void => { msgCriar = t; msg.textContent = t; };
    const paleta = h('div', { class: 'cores' });
    const pintar = (): void => {
      paleta.replaceChildren(
        ...CORES_ETIQUETA.map((c) =>
          h('button', { class: `cor${c === corNova ? ' sel' : ''}`, type: 'button', style: `background:${c}`, title: c, onclick: () => { corNova = c; pintar(); } }),
        ),
      );
    };
    pintar();
    const q = normalizarTexto(buscaEtiqueta);
    const catalogo = unirCatalogo(dados().etiquetas, catalogoCrm);
    const abas = abasDeEtiquetas(dados().etiquetas, personalizados);
    if (!abas.some((a) => a.id === abaEtiqueta)) abaEtiqueta = GRUPO_CLIENTE;
    // A busca procura em TODAS as abas (e mostra o nome da aba ao lado); sem busca, só a aba aberta.
    const itens = catalogo.filter((i) => (q === '' ? abaDoItem(i) === abaEtiqueta : normalizarTexto(i.nome).includes(q)));
    const marcadasNaAba = (id: string): number => catalogo.filter((i) => abaDoItem(i) === id && i.localId != null && marcadas.has(i.localId)).length;
    const busca = h('input', { class: 'campo', placeholder: 'Buscar etiquetas (em todas as abas)', 'aria-label': 'Buscar etiquetas', value: buscaEtiqueta });
    busca.addEventListener('input', () => {
      buscaEtiqueta = busca.value;
      redesenhar(renderEtiquetas);
      secEtiquetas.querySelector('input')?.focus();
    });
    const irParaAba = (id: string): void => {
      abaEtiqueta = id;
      criandoAba = false;
      renomeandoAba = false;
      confirmandoExcluirAba = false;
      msgAba = '';
      criandoEtiqueta = false;
      msgCriar = '';
      redesenhar(renderEtiquetas);
    };
    const abaPersonalizada = personalizados.find((g) => g.id === abaEtiqueta);
    const nomeAba = h('input', { class: 'campo', placeholder: 'Nome da aba (ex.: Corretor de imóveis)', maxlength: 24, 'aria-label': 'Nome da aba', value: nomeAbaTexto });
    nomeAba.addEventListener('input', () => { nomeAbaTexto = nomeAba.value; });
    const barraDeAbas = h(
      'div',
      { class: 'eti-abas', 'data-abas-etiquetas': '' },
      ...abas.map((a) => {
        const n = marcadasNaAba(a.id);
        return h('button', { class: `eti-aba${a.id === abaEtiqueta && q === '' ? ' sel' : ''}`, type: 'button', 'data-aba-etiqueta': a.id, title: a.id === GRUPO_CLIENTE ? 'Etiquetas de cliente: vão para a Carteira do CRM' : 'Etiquetas internas: ficam só neste computador', onclick: () => irParaAba(a.id) }, n > 0 ? `${a.nome} (${n})` : a.nome);
      }),
      h('button', { class: 'eti-aba', type: 'button', 'data-nova-aba': '', title: 'Criar uma aba nova de etiquetas', onclick: () => { criandoAba = !criandoAba; renomeandoAba = false; nomeAbaTexto = ''; msgAba = ''; redesenhar(renderEtiquetas); } }, '+'),
    );
    const acaoDeAba = (): HTMLElement[] => {
      const saida: HTMLElement[] = [];
      if (criandoAba || (renomeandoAba && abaPersonalizada)) {
        saida.push(
          h(
            'div',
            { class: 'linha2', 'data-form-aba': '' },
            nomeAba,
            h('button', { class: 'btn mini pri', type: 'button', 'data-salvar-aba': '', onclick: () => void (async () => {
              if (criandoAba) {
                const r = await ctx.estado.fazer((repo) => repo.criarGrupoEtiqueta(nomeAba.value));
                if ('erro' in r) { msgAba = r.erro; return redesenhar(renderEtiquetas); }
                abaEtiqueta = r.grupo.id;
              } else {
                const erro = await ctx.estado.fazer((repo) => repo.renomearGrupoEtiqueta(abaEtiqueta, nomeAba.value));
                if (erro) { msgAba = erro; return redesenhar(renderEtiquetas); }
              }
              criandoAba = false; renomeandoAba = false; nomeAbaTexto = ''; msgAba = '';
              redesenhar(renderEtiquetas);
            })() }, criandoAba ? 'Criar aba' : 'Salvar nome'),
          ),
        );
      } else if (abaPersonalizada && q === '') {
        saida.push(
          h(
            'div',
            { class: 'linha2', 'data-acoes-aba': '' },
            h('button', { class: 'btn mini', type: 'button', 'data-renomear-aba': '', onclick: () => { renomeandoAba = true; nomeAbaTexto = abaPersonalizada.nome; msgAba = ''; redesenhar(renderEtiquetas); } }, 'Renomear aba'),
            confirmandoExcluirAba
              ? h('button', { class: 'btn mini', type: 'button', 'data-confirmar-excluir-aba': '', onclick: () => void (async () => {
                  const n = await ctx.estado.fazer((repo) => repo.excluirGrupoEtiqueta(abaEtiqueta));
                  msgAba = n > 0 ? `Aba excluída. ${n === 1 ? 'A etiqueta dela foi' : `As ${n} etiquetas dela foram`} para a aba "Outras" (nenhuma etiqueta foi apagada).` : 'Aba excluída.';
                  abaEtiqueta = GRUPO_CLIENTE; confirmandoExcluirAba = false;
                  redesenhar(renderChips, renderEtiquetas);
                })() }, 'Confirmar: excluir (as etiquetas vão para "Outras")')
              : h('button', { class: 'btn mini', type: 'button', 'data-excluir-aba': '', onclick: () => { confirmandoExcluirAba = true; redesenhar(renderEtiquetas); } }, 'Excluir aba'),
          ),
        );
      }
      if (msgAba) saida.push(h('div', { class: 'msg', 'data-msg-aba': '' }, msgAba));
      return saida;
    };
    /** Mover uma etiqueta INTERNA: para outra aba interna (grava) ou para a aba Cliente (= "Tornar de cliente", com confirmação). */
    const mover = (i: ItemCatalogo, destino: string): void => {
      void (async () => {
        if (destino === GRUPO_CLIENTE) {
          if (!window.confirm(`Mover "${i.nome}" para a aba Cliente faz esta etiqueta ir para o CRM e para a Carteira. Continuar?`)) return redesenhar(renderEtiquetas);
          return void (await tornarDeCliente(i));
        }
        if (!i.localId) return;
        const erro = await ctx.estado.fazer((repo) => repo.moverEtiquetaDeGrupo(i.localId as string, destino));
        msgEtiquetas = erro ?? `A etiqueta "${i.nome}" foi para a aba "${nomeDoGrupo(destino, personalizados)}".`;
        redesenhar(renderEtiquetas);
      })();
    };
    const opcoesMover = (i: ItemCatalogo): HTMLElement => {
      const atual = abaDoItem(i);
      const sel = h(
        'select',
        { class: 'campo mini', 'aria-label': `Mover ${i.nome} para outra aba`, 'data-mover-etiqueta': i.nome, onchange: (ev: Event) => { const v = (ev.currentTarget as HTMLSelectElement).value; if (v) mover(i, v); } },
        h('option', { value: '' }, 'Mover para...'),
        ...[...abas.filter((a) => a.id !== GRUPO_OUTRAS || atual !== GRUPO_OUTRAS), ...(abas.some((a) => a.id === GRUPO_OUTRAS) ? [] : [{ id: GRUPO_OUTRAS, nome: 'Outras' }])]
          .filter((a) => a.id !== atual)
          .map((a) => h('option', { value: a.id }, a.id === GRUPO_CLIENTE ? 'Cliente (vai para o CRM)' : a.nome)),
      );
      return sel;
    };
    const naAbaCliente = abaEhDeCliente(abaEtiqueta);
    secEtiquetas.replaceChildren(
      busca,
      barraDeAbas,
      ...acaoDeAba(),
      h(
        'div',
        { class: 'eti-lista', 'data-lista-etiquetas': '' },
        ...(catalogo.length === 0 ? [h('span', { class: 'dica' }, 'Nenhuma etiqueta criada ainda.')] : itens.length === 0 ? [h('span', { class: 'dica' }, q === '' ? 'Nenhuma etiqueta nesta aba ainda. Use "+ Nova".' : 'Sem resultados')] : []),
        ...itens.map((i) =>
          h(
            'label',
            { class: 'eti-linha', 'data-etiqueta': i.nome },
            h('input', { type: 'checkbox', checked: i.localId != null && marcadas.has(i.localId), 'aria-label': i.nome, onchange: () => void alternar(i) }),
            h('span', { class: 'eti-cor', style: `background:${i.cor}` }),
            h('span', { class: 'eti-nome', title: i.nome }, i.nome),
            ...(q !== '' ? [h('span', { class: 'eti-grupo', 'data-aba-do-item': abaDoItem(i), title: 'A aba desta etiqueta' }, nomeDoGrupo(abaDoItem(i), personalizados))] : []),
            h('span', { class: `eti-origem ${deCliente(i) ? 'cliente' : 'interna'}`, 'data-origem': deCliente(i) ? 'cliente' : 'interna', title: DICA_ORIGEM[deCliente(i) ? 'cliente' : 'interna'] }, ROTULO_ORIGEM[deCliente(i) ? 'cliente' : 'interna']),
            !deCliente(i) && i.localId
              ? h(
                  'span',
                  { class: 'eti-acoes' },
                  repoEtiquetaCliente(ctx.estado.repo) ? h('button', { class: 'btn mini', type: 'button', 'data-tornar-cliente': i.nome, title: 'Cria esta etiqueta no CRM e passa a enviá-la com os contatos', onclick: (ev: Event) => { ev.preventDefault(); void tornarDeCliente(i); } }, 'Tornar de cliente') : null,
                  opcoesMover(i),
                )
              : null,
          ),
        ),
      ),
      h('div', { class: 'dica' }, leadDaConversa ? 'Este contato tem lead no CRM: marcar ou desmarcar aqui também muda as etiquetas do lead.' : 'Etiqueta interna fica só neste computador; a de cliente vai para a Carteira do CRM (e para o lead, quando o contato tiver um).'),
      ...(msgEtiquetas ? [h('div', { class: 'msg', 'data-msg-etiquetas': '' }, msgEtiquetas)] : []),
      h('div', { class: 'linha2' }, h('button', { class: 'btn', type: 'button', onclick: () => { criandoEtiqueta = !criandoEtiqueta; redesenhar(renderEtiquetas); } }, icone('mais', 12), ' Nova')),
      ...(criandoEtiqueta
        ? [
            h(
              'div',
              { 'data-nova-etiqueta': '' },
              nomeNova,
              paleta,
              h('div', { class: 'dica', 'data-tipo-da-aba': naAbaCliente ? 'cliente' : 'interna' }, naAbaCliente ? 'Será criada na aba Cliente: etiqueta de cliente (vai para o CRM e para a Carteira).' : `Será criada na aba "${nomeDoGrupo(abaEtiqueta, personalizados)}": etiqueta interna (só neste computador).`),
              h(
                'div',
                { class: 'linha2' },
                h(
                  'button',
                  {
                    class: 'btn pri',
                    type: 'button',
                    onclick: () =>
                      void (async () => {
                        let etiqueta: Etiqueta;
                        if (naAbaCliente) {
                          const repoC = repoEtiquetaCliente(ctx.estado.repo);
                          const pode = await podeCriarEtiquetaDeCliente(repoC);
                          if (!pode.pode || !repoC) {
                            falhaCriar(pode.pode ? 'O CRM não está ligado.' : `${pode.motivo} Ou crie em outra aba (etiqueta interna).`);
                            return;
                          }
                          const r = await criarEtiquetaDeCliente(repoC, nomeNova.value, corNova);
                          if (!r.ok) {
                            falhaCriar(r.motivo);
                            return;
                          }
                          etiqueta = r.etiqueta;
                          await ctx.estado.recarregar();
                        } else {
                          const r = await ctx.estado.fazer((repo) => repo.criarEtiqueta(nomeNova.value, corNova, undefined, abaEtiqueta));
                          if ('erro' in r) {
                            falhaCriar(r.erro);
                            return;
                          }
                          etiqueta = r.etiqueta;
                        }
                        const ligada = await ctx.estado.fazer((repo) => repo.alternarEtiqueta(refAtual(), etiqueta.id));
                        await levarAoLead([{ nome: etiqueta.nome, ligada }]);
                        criandoEtiqueta = false;
                        nomeNovaTexto = '';
                        msgCriar = '';
                        redesenhar(renderChips, renderEtiquetas, renderOferta);
                      })(),
                  },
                  'Criar e aplicar',
                ),
              ),
              msg,
            ),
          ]
        : []),
    );
  };

  /** Ao abrir: catálogo do CRM (cache de 1 h), o lead da conversa (cache/vínculo) e o que ficou pendente de uma ação anterior. */
  const prepararEtiquetasDoCrm = async (): Promise<void> => {
    const servico = ctx.leads;
    if (!servico) return;
    try {
      const r = await servico.catalogoTags();
      if (r?.ok && Array.isArray(r.tags)) {
        catalogoCrm = r.tags;
        await ctx.estado.fazer((repo) => repo.sincronizarEtiquetasCrm(r.tags));
      }
    } catch {
      // sem catálogo: só as etiquetas locais
    }
    try {
      // Telefone lido sozinho: este painel também só consulta, nunca vincula (a pergunta "Vincular?" fica na faixa do lead).
      const e = await servico.leadDoContato(refAtual(), ctx.confirmarVinculo?.(refAtual()) ? { semVincular: true } : undefined);
      leadDaConversa = e.tipo === 'lead' ? e.lead : null;
    } catch {
      leadDaConversa = null;
    }
    await mandarPendencias();
    redesenhar(renderChips, renderEtiquetas, renderOferta);
  };

  // ── Notas ──
  const renderNotas = (): void => {
    const notas = contato()?.notas ?? [];
    secNotas.replaceChildren(
      ...(notas.length === 0 ? [h('div', { class: 'dica' }, 'Nenhuma nota ainda.')] : []),
      ...notas.map((n) => {
        if (editando === n.id) {
          const campo = h('textarea', { class: 'campo', rows: 3, value: n.texto, 'aria-label': 'Editar nota' });
          const erro = h('div', { class: 'msg' });
          return h(
            'div',
            { class: 'item' },
            h(
              'div',
              { class: 'txt' },
              campo,
              erro,
              h(
                'div',
                { class: 'linha2' },
                h('button', { class: 'btn pri', type: 'button', onclick: () => void (async () => {
                  const e = await ctx.estado.fazer((r) => r.editarNota(refAtual(), n.id, campo.value));
                  if (e) { erro.textContent = e; return; }
                  editando = null;
                  redesenhar(renderNotas);
                })() }, 'Salvar'),
                h('button', { class: 'btn', type: 'button', onclick: () => { editando = null; redesenhar(renderNotas); } }, 'Cancelar'),
              ),
            ),
          );
        }
        return h(
          'div',
          { class: 'item' },
          h('div', { class: 'txt' }, n.texto, h('div', { class: 'dica' }, `${dataCurta(n.criadaEm)}${n.editadaEm ? ' (editada)' : ''}`)),
          h(
            'div',
            { class: 'linha2' },
            h('button', { class: 'btn', type: 'button', onclick: () => { editando = n.id; confirmandoExclusao = null; redesenhar(renderNotas); } }, 'Editar'),
            confirmandoExclusao === n.id
              ? h('button', { class: 'btn perigo', type: 'button', onclick: () => void ctx.estado.fazer((r) => r.excluirNota(refAtual(), n.id)).then(() => { confirmandoExclusao = null; redesenhar(renderNotas); }) }, 'Confirmar')
              : h('button', { class: 'btn perigo', type: 'button', onclick: () => { confirmandoExclusao = n.id; redesenhar(renderNotas); } }, 'Excluir'),
          ),
        );
      }),
    );
  };

  const salvarNota = async (): Promise<void> => {
    const e = await ctx.estado.fazer((r) => r.adicionarNota(refAtual(), campoNota.value));
    msgNota.textContent = e ?? '';
    if (e) return;
    campoNota.value = '';
    redesenhar(renderNotas);
  };

  // ── Telefone e vínculo ──
  // 0.7.79: sem contato gravado ainda, o campo já traz o telefone lido da conversa (id das mensagens); antes aparecia vazio.
  const renderTelefone = (): void => {
    const c = contato();
    const campo = h('input', { class: 'campo', placeholder: 'DDD + número (ex.: 84 99999-0000)', value: (c?.telefone ?? ref.telefone) ? `+${c?.telefone ?? ref.telefone}` : '', 'aria-label': 'Telefone do contato' });
    const msg = h('div', { class: 'msg' });
    secTelefone.replaceChildren(
      campo,
      h(
        'div',
        { class: 'linha2' },
        h(
          'button',
          {
            class: 'btn',
            type: 'button',
            title: 'Guarda o telefone (só dígitos, com 55). Se já houver outro contato com ele, os dois viram um só.',
            onclick: () =>
              void (async () => {
                const base = await ctx.estado.fazer((r) => r.registrarContato(refAtual()));
                const r = await ctx.estado.fazer((repo) => repo.vincular(base.id, { telefone: campo.value }));
                if (!r.ok) {
                  msg.textContent = r.erro;
                  return;
                }
                redesenhar(renderTelefone, renderNotas, renderChips, renderEtiquetas, renderFase, renderDispensa, renderEquipe);
              })(),
          },
          'Vincular telefone',
        ),
      ),
      msg,
      h('div', { class: 'dica' }, 'O telefone liga este contato ao mesmo cliente em outros sistemas e junta registros duplicados.'),
    );
  };

  // ── Responsável, transferir e histórico (0.7.72). Só para contato que está no funil e com o serviço do CRM; o seletor e o histórico só vão ao CRM quando abertos. ──
  let equipeModo: 'fechado' | 'transferir' | 'confirmar' | 'historico' = 'fechado';
  let atendentes: Atendente[] | null = null;
  let destinoId = '';
  let obsTransf = '';
  let erroEquipe = '';
  let eventos: EventoHistorico[] | null = null;
  const renderEquipe = (): void => {
    const c = contato();
    const dep = depFunil();
    if (!dep || !c?.fase) {
      secEquipe.replaceChildren();
      return;
    }
    const nomeDestino = atendentes?.find((a) => String(a.id) === destinoId)?.nome;
    const abrirTransferir = (): void => {
      erroEquipe = '';
      equipeModo = 'transferir';
      renderEquipe();
      if (atendentes) return;
      void listarAtendentes(dep).then((r) => {
        if (r.ok) atendentes = r.itens;
        else erroEquipe = `Não consegui buscar os atendentes: ${r.motivo}.`;
        redesenhar(renderEquipe);
      });
    };
    const abrirHistorico = (): void => {
      if (equipeModo === 'historico') {
        equipeModo = 'fechado';
        return redesenhar(renderEquipe);
      }
      erroEquipe = '';
      equipeModo = 'historico';
      eventos = null;
      redesenhar(renderEquipe);
      void historicoDoContato(dep, { nome: c.nome, telefone: c.telefone }).then((r) => {
        if (r.ok) eventos = r.itens;
        else {
          eventos = [];
          erroEquipe = `Não consegui buscar o histórico: ${r.motivo}.`;
        }
        redesenhar(renderEquipe);
      });
    };
    const confirmar = (): void => {
      const destino = atendentes?.find((a) => String(a.id) === destinoId);
      if (!destino) return;
      void (async () => {
        const conta = await dep.repo.conta().catch(() => null);
        const r = await transferirContato(dep, { contatoId: c.id, nome: c.nome, telefone: c.telefone }, destino, obsTransf, ehGestorCrm(conta?.usuario?.role));
        await ctx.estado.recarregar();
        if (!r.ok) {
          erroEquipe = r.motivo;
          equipeModo = 'transferir';
        } else {
          equipeModo = 'fechado';
          erroEquipe = '';
          destinoId = '';
          obsTransf = '';
          mostrarAviso(r.mensagem);
        }
        redesenhar(renderEquipe, renderFase);
      })();
    };
    const partes: Array<HTMLElement | null> = [
      h('h5', {}, 'Responsável'),
      h('div', { class: 'linha2' }, h('span', { class: 'resp-funil' }, textoResponsavel(c.responsavel) ?? 'Ainda não confirmado pelo CRM.'), c.pendenteFunil || !c.responsavel ? h('span', { class: 'dica' }, 'Pendente de envio ao CRM') : null),
      c.recusaFunil ? h('div', { class: 'msg' }, `O CRM não aceitou: ${c.recusaFunil.motivo}`) : null,
      h(
        'div',
        { class: 'linha2' },
        h('button', { class: 'btn', type: 'button', onclick: () => (equipeModo === 'transferir' || equipeModo === 'confirmar' ? ((equipeModo = 'fechado'), redesenhar(renderEquipe)) : abrirTransferir()) }, 'Transferir'),
        h('button', { class: 'btn', type: 'button', onclick: abrirHistorico }, 'Histórico'),
      ),
    ];
    if (equipeModo === 'transferir' || equipeModo === 'confirmar') {
      const seletor = h(
        'select',
        { class: 'campo', 'aria-label': 'Passar para', onchange: (e) => { destinoId = (e.currentTarget as HTMLSelectElement).value; redesenhar(renderEquipe); } },
        h('option', { value: '' }, atendentes ? 'Escolha o atendente' : 'Buscando atendentes…'),
        ...(atendentes ?? []).filter((a) => a.id !== c.responsavel?.userId).map((a) => h('option', { value: String(a.id), selected: String(a.id) === destinoId }, a.nome)),
      );
      if (equipeModo === 'confirmar') seletor.setAttribute('disabled', '');
      const campoObs = h('input', { class: 'campo', maxlength: MAX_OBS_TRANSFERENCIA, placeholder: 'Observação (opcional, até 200 letras)', 'aria-label': 'Observação da transferência', value: obsTransf, oninput: (e) => { obsTransf = (e.currentTarget as HTMLInputElement).value; } });
      if (equipeModo === 'confirmar') campoObs.setAttribute('disabled', '');
      partes.push(
        seletor,
        campoObs,
        equipeModo === 'transferir'
          ? h('div', { class: 'linha2' }, h('button', { class: 'btn pri', type: 'button', disabled: !nomeDestino, onclick: () => { equipeModo = 'confirmar'; redesenhar(renderEquipe); } }, 'Transferir…'))
          : h('div', { class: 'linha2' }, h('span', {}, `Transferir ${c.nome} para ${nomeDestino}?`), h('button', { class: 'btn pri', type: 'button', onclick: confirmar }, 'Confirmar'), h('button', { class: 'btn', type: 'button', onclick: () => { equipeModo = 'transferir'; redesenhar(renderEquipe); } }, 'Voltar')),
      );
    }
    if (equipeModo === 'historico') {
      partes.push(
        eventos === null
          ? h('div', { class: 'dica' }, 'Buscando o histórico…')
          : eventos.length === 0
            ? h('div', { class: 'dica' }, erroEquipe ? 'Sem histórico para mostrar.' : 'Nada registrado no CRM para este contato ainda.')
            : h('div', { class: 'historico-funil' }, ...eventos.map((e) => h('div', { class: 'item' }, h('div', { class: 'txt' }, textoEvento(e, (f) => (f ? rotuloDaFase(f) : 'sem etapa')), h('div', { class: 'dica' }, `${dataCurta(e.quando)}${e.autorNome ? ` por ${e.autorNome}` : ''}${e.obs ? ` · ${e.obs}` : ''}`))))),
      );
    }
    if (erroEquipe) partes.push(h('div', { class: 'msg' }, erroEquipe));
    secEquipe.replaceChildren(...partes.filter((x): x is HTMLElement => x != null));
  };

  const badgeFase = h('strong', { class: 'fase-cabecalho' });
  const badgeContagem = h('span', { class: 'dica' });
  const badgeResp = h('span', { class: 'dica resp-cabecalho' });
  const badge = h('div', { class: 'linha2' }, badgeFase, badgeContagem, badgeResp);
  const renderBadge = (): void => {
    const c = contato();
    badgeFase.textContent = c?.fase ? `Fase: ${rotuloDaFase(c.fase)}` : 'Sem fase';
    const notas = c?.notas.length ?? 0;
    const etiquetas = c?.etiquetas.length ?? 0;
    badgeContagem.textContent = `${notas} nota${notas === 1 ? '' : 's'} · ${etiquetas} etiqueta${etiquetas === 1 ? '' : 's'}`;
    const resp = c?.fase ? textoResponsavel(c.responsavel) : null;
    badgeResp.textContent = resp ?? '';
  };

  // 0.7.86: transportadora/motorista (só a base local; nenhuma etiqueta é criada).
  const transporte = secaoTransporte({ repo: ctx.estado.repo, ...(contato()?.telefone ?? ref.telefone ? { telefone: (contato()?.telefone ?? ref.telefone)! } : {}) }, ref, () => pop.reposicionar());
  const secRepetido = h('div', { 'data-aviso-repetido': '' });
  // 0.7.83: "mesma pessoa, nome mudou": avisa (nunca junta sozinho) e deixa o usuário decidir.
  const renderRepetido = async (): Promise<void> => {
    const c = contato();
    if (!c) return secRepetido.replaceChildren();
    const repo = ctx.estado.repo as unknown as Partial<{ lerChave: (k: string) => Promise<unknown> }>;
    const vinculos = typeof repo.lerChave === 'function' ? (((await repo.lerChave(CHAVES_CRM.vinculos).catch(() => undefined)) as Record<string, number> | undefined) ?? undefined) : undefined;
    const meus = candidatosDoContato(candidatosRepetidos(dados(), vinculos), c.id);
    secRepetido.replaceChildren(
      ...meus.map((m) =>
        h(
          'div',
          { class: 'oferta', 'data-repetido': m.par },
          h('span', {}, textoDoAviso(m, dados(), c.id)),
          h(
            'div',
            { class: 'linha2' },
            h('button', { class: 'btn pri', type: 'button', 'data-juntar': '', onclick: () => void (async () => {
              const r = await ctx.estado.fazer((rep) => rep.juntarRepetidos(m.atualId, m.antigoId));
              msgEtiquetas = 'erro' in r ? r.erro : [`Juntei "${r.nomeAntigo}" em "${r.nomeAtual}". Fase: ${r.fase}.`, fraseCarteiraDaFusao(r.carteira)].filter(Boolean).join(' ');
              await ctx.estado.recarregar();
              redesenhar(renderBadge, renderDispensa, renderFase, renderEquipe, renderChips, renderOferta, renderEtiquetas, renderNotas);
              void renderRepetido();
            })() }, 'Juntar'),
            h('button', { class: 'btn', type: 'button', 'data-nao-sao-iguais': '', onclick: () => void (async () => {
              await ctx.estado.fazer((rep) => rep.recusarRepetido(m.atualId, m.antigoId));
              void renderRepetido();
            })() }, 'Não são a mesma pessoa'),
          ),
        ),
      ),
    );
  };

  pop.corpo.append(
    badge,
    secRepetido,
    secChips,
    secDispensa,
    h('h5', {}, 'Fase do funil'),
    secFase,
    secEquipe,
    h('h5', {}, 'Etiquetas'),
    secOferta,
    secEtiquetas,
    h('h5', {}, 'Notas'),
    campoNota,
    msgNota,
    h('div', { class: 'linha2' }, h('button', { class: 'btn pri', type: 'button', onclick: () => void salvarNota() }, 'Salvar nota')),
    secNotas,
    h('h5', {}, 'Telefone'),
    secTelefone,
    transporte.el,
  );
  renderBadge();
  renderDispensa();
  renderFase();
  renderEquipe();
  renderChips();
  renderOferta();
  renderEtiquetas();
  renderNotas();
  renderTelefone();
  void transporte.render();
  void renderRepetido().then(() => pop.reposicionar());
  pop.reposicionar();
  void prepararEtiquetasDoCrm();
}

// ── Chip "Etiquetas" da barra: filtro por etiqueta/fase ──────────────────────

export interface ContextoFiltroEtiquetas {
  estado: Estado;
  /** 0.7.76: com o serviço do CRM, as etiquetas do CRM (cache de 1 h) entram no filtro junto com as locais. */
  leads?: LeadsCRM | null;
  marcadas: () => string[];
  aoMudar: (ids: string[]) => void;
}

export function abrirFiltroEtiquetas(ancora: HTMLElement, ctx: ContextoFiltroEtiquetas): void {
  const pop = abrirPopover({ ancora, titulo: 'Filtrar por etiqueta', largura: 300 });
  const busca = h('input', { class: 'campo', placeholder: 'Buscar etiquetas', 'aria-label': 'Buscar etiquetas' });
  const lista = h('div', {});
  let catalogoCrm: TagDoCrm[] = [];

  const render = (): void => {
    const marcadas = new Set(ctx.marcadas());
    const opcoes = opcoesDeFiltro(ctx.estado.dados, busca.value, catalogoCrm);
    lista.replaceChildren(
      ...(opcoes.length === 0 ? [h('div', { class: 'vazio' }, 'Sem resultados')] : []),
      h(
        'div',
        { class: 'linha2' },
        ...opcoes.map((o) =>
          h(
            'button',
            {
              class: marcadas.has(o.id) ? 'tag' : 'tag fora',
              type: 'button',
              style: marcadas.has(o.id) ? `background:${o.cor}` : `border-color:${o.cor}`,
              'aria-pressed': marcadas.has(o.id) ? 'true' : 'false',
              title: o.tipo === 'fase' ? 'Fase do funil' : o.semContatos ? 'Etiqueta do CRM (nenhum contato daqui tem ainda)' : o.doCrm ? 'Etiqueta do CRM' : 'Etiqueta',
              onclick: () => {
                const proximas = marcadas.has(o.id) ? [...marcadas].filter((x) => x !== o.id) : [...marcadas, o.id];
                ctx.aoMudar(proximas);
                render();
              },
            },
            o.rotulo,
          ),
        ),
      ),
      ...(marcadas.size > 0 ? [h('div', { class: 'linha2' }, h('button', { class: 'btn', type: 'button', onclick: () => { ctx.aoMudar([]); render(); } }, 'Limpar filtro'))] : []),
    );
    pop.reposicionar();
  };
  busca.addEventListener('input', render);
  pop.corpo.append(busca, lista, h('div', { class: 'dica' }, 'Mostra só as conversas de contatos com alguma das marcas escolhidas (basta uma). Marque etiquetas no painel do cliente (cabeçalho da conversa).'));
  render();
  void ctx.leads?.catalogoTags().then((r) => {
    if (r?.ok && Array.isArray(r.tags)) {
      catalogoCrm = r.tags;
      render();
    }
  }).catch(() => undefined);
}
