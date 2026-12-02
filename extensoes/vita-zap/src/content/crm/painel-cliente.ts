// Painel do cliente (botão de etiqueta no cabeçalho da conversa): fase do funil, etiquetas com
// cor, notas, telefone/vínculo. Também o chip "Etiquetas" da barra: filtro da lista.
// Os dados passam sempre pelo repositório (estado.fazer); aqui não há acesso direto ao storage.

import { acharContato, opcoesDeFiltro } from '../../shared/crm-contatos';
import { chaveDaConversa, classificar, estaDispensada } from '../../shared/crm-regras';
import { CORES_ETIQUETA, FASES, rotuloDaFase, type Contato, type RefContato } from '../../shared/crm-tipos';
import { MAX_OBS_TRANSFERENCIA, textoEvento, textoResponsavel, type Atendente, type EventoHistorico } from '../../shared/funil-remoto';
import { ehGestorCrm, subirPendentes, historicoDoContato, listarAtendentes, repoDoFunil, transferirContato, type DepsFunil } from '../../shared/funil-sync';
import type { Estado } from './estado';
import { abrirPopover, mostrarAviso } from './popover';
import { h, icone } from './ui';

export interface ContextoCliente {
  estado: Estado;
  agora: () => Date;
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
  const secNotas = h('div', {});
  const secTelefone = h('div', {});
  const msgNota = h('div', { class: 'msg' });
  const campoNota = h('textarea', { class: 'campo', rows: 3, placeholder: 'Preço combinado, prazo, objeção, o que o cliente pediu...', 'aria-label': 'Nova nota' });
  let editando: string | null = null;
  let confirmandoExclusao: string | null = null;
  let criandoEtiqueta = false;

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
        h('div', { class: 'linha2' }, h('span', { class: 'dica' }, 'Dispensada de "Precisa de resposta" até chegar mensagem nova.'), h('button', { class: 'btn', type: 'button', onclick: () => void ctx.estado.fazer((r) => r.reativar(refAtual())).then(() => redesenhar(renderDispensa)) }, 'Voltar para a lista')),
      );
    } else if (classificar(conversa, c).precisa) {
      secDispensa.replaceChildren(
        h('div', { class: 'linha2' }, h('button', { class: 'btn', type: 'button', title: 'Some de "Precisa de resposta" até chegar mensagem nova', onclick: () => void ctx.estado.fazer((r) => r.dispensar(refAtual(), conversa.ass)).then(() => redesenhar(renderDispensa)) }, 'Dispensar: não preciso responder')),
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
                  redesenhar(renderFase, renderEquipe);
                  subirFaseAoCrm();
                }),
          },
          atual === f.id ? h('span', { 'aria-hidden': 'true' }, '✓ ') : null,
          f.rotulo,
        ),
      ),
    );
  };

  // ── Etiquetas ──
  const renderEtiquetas = (): void => {
    const marcadas = new Set(contato()?.etiquetas ?? []);
    const nomeNova = h('input', { class: 'campo', placeholder: 'Nome da etiqueta', maxlength: 30, 'aria-label': 'Nome da nova etiqueta' });
    let corNova: string = CORES_ETIQUETA[0];
    const msg = h('div', { class: 'msg' });
    const paleta = h('div', { class: 'cores' });
    const pintar = (): void => {
      paleta.replaceChildren(
        ...CORES_ETIQUETA.map((c) =>
          h('button', { class: `cor${c === corNova ? ' sel' : ''}`, type: 'button', style: `background:${c}`, title: c, onclick: () => { corNova = c; pintar(); } }),
        ),
      );
    };
    pintar();
    const lista = dados().etiquetas;
    secEtiquetas.replaceChildren(
      h(
        'div',
        { class: 'linha2' },
        ...(lista.length === 0 ? [h('span', { class: 'dica' }, 'Nenhuma etiqueta criada ainda.')] : []),
        ...lista.map((e) =>
          h(
            'button',
            {
              class: marcadas.has(e.id) ? 'tag' : 'tag fora',
              type: 'button',
              style: marcadas.has(e.id) ? `background:${e.cor}` : `border-color:${e.cor}`,
              'aria-pressed': marcadas.has(e.id) ? 'true' : 'false',
              onclick: () => void ctx.estado.fazer((r) => r.alternarEtiqueta(refAtual(), e.id)).then(() => redesenhar(renderEtiquetas)),
            },
            e.nome,
          ),
        ),
        h('button', { class: 'btn', type: 'button', onclick: () => { criandoEtiqueta = !criandoEtiqueta; redesenhar(renderEtiquetas); } }, icone('mais', 12), ' Nova'),
      ),
      ...(criandoEtiqueta
        ? [
            h(
              'div',
              {},
              nomeNova,
              paleta,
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
                        const r = await ctx.estado.fazer((repo) => repo.criarEtiqueta(nomeNova.value, corNova));
                        if ('erro' in r) {
                          msg.textContent = r.erro;
                          return;
                        }
                        await ctx.estado.fazer((repo) => repo.alternarEtiqueta(refAtual(), r.etiqueta.id));
                        criandoEtiqueta = false;
                        redesenhar(renderEtiquetas);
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
  const renderTelefone = (): void => {
    const c = contato();
    const campo = h('input', { class: 'campo', placeholder: 'DDD + número (ex.: 84 99999-0000)', value: c?.telefone ? `+${c.telefone}` : '', 'aria-label': 'Telefone do contato' });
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
                redesenhar(renderTelefone, renderNotas, renderEtiquetas, renderFase, renderDispensa, renderEquipe);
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

  pop.corpo.append(
    badge,
    secDispensa,
    h('h5', {}, 'Fase do funil'),
    secFase,
    secEquipe,
    h('h5', {}, 'Etiquetas'),
    secEtiquetas,
    h('h5', {}, 'Notas'),
    campoNota,
    msgNota,
    h('div', { class: 'linha2' }, h('button', { class: 'btn pri', type: 'button', onclick: () => void salvarNota() }, 'Salvar nota')),
    secNotas,
    h('h5', {}, 'Telefone'),
    secTelefone,
  );
  renderBadge();
  renderDispensa();
  renderFase();
  renderEquipe();
  renderEtiquetas();
  renderNotas();
  renderTelefone();
  pop.reposicionar();
}

// ── Chip "Etiquetas" da barra: filtro por etiqueta/fase ──────────────────────

export interface ContextoFiltroEtiquetas {
  estado: Estado;
  marcadas: () => string[];
  aoMudar: (ids: string[]) => void;
}

export function abrirFiltroEtiquetas(ancora: HTMLElement, ctx: ContextoFiltroEtiquetas): void {
  const pop = abrirPopover({ ancora, titulo: 'Filtrar por etiqueta', largura: 300 });
  const busca = h('input', { class: 'campo', placeholder: 'Buscar etiquetas', 'aria-label': 'Buscar etiquetas' });
  const lista = h('div', {});

  const render = (): void => {
    const marcadas = new Set(ctx.marcadas());
    const opcoes = opcoesDeFiltro(ctx.estado.dados, busca.value);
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
              title: o.tipo === 'fase' ? 'Fase do funil' : 'Etiqueta',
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
  pop.corpo.append(busca, lista, h('div', { class: 'dica' }, 'Mostra só as conversas de contatos com alguma das marcas escolhidas. Crie etiquetas no painel do cliente (cabeçalho da conversa).'));
  render();
}
