// Painéis da barra superior: "+" (nova aba por etiqueta ou fase), ajustes de filtro (dias sem resposta, ocultar
// grupos, abas visíveis), guia curto de ajuda e menu da conta. Só mexem na configuração e filtram a lista:
// nenhum deles envia mensagem.

import { abaVisivel, todasAsAbas } from '../../shared/crm-abas';
import { CORES_ETIQUETA, FASES, OPCOES_DIAS, type AbaPersonalizada, type ConfigCrm, type Etiqueta, type Fase } from '../../shared/crm-tipos';
import { abrirPopover } from './popover';
import { h } from './ui';

export interface ContextoAbas {
  config: () => ConfigCrm;
  etiquetas: () => Etiqueta[];
  criarAba: (aba: Omit<AbaPersonalizada, 'id'>) => string | null;
  /** 0.7.80: troca nome, etiquetas, fases e cor de uma aba que já existe. Devolve o erro em texto, ou null. */
  editarAba: (id: string, aba: Omit<AbaPersonalizada, 'id'>) => string | null;
  /** 0.7.80: sobe (-1) ou desce (1) a aba na barra. */
  moverAba: (id: string, delta: -1 | 1) => void;
  excluirAba: (id: string) => void;
  escolherDias: (dias: number | null) => void;
  alternarGrupos: () => void;
  alternarAbaVisivel: (id: string) => void;
  /** Conversas por aba agora (as abas de funil sem conversas ficam escondidas por padrão). */
  contagens: () => Record<string, number>;
}

/** "+": cria ou EDITA uma aba que filtra por etiqueta e/ou fase (nome, etiquetas, fases, cor e ordem). */
export function abrirNovaAba(ancora: HTMLElement, ctx: ContextoAbas): void {
  const pop = abrirPopover({ ancora, titulo: 'Nova aba', largura: 340 });
  const marcadasEtiquetas = new Set<string>();
  const marcadasFases = new Set<Fase>();
  let cor: string | null = null;
  let editando: string | null = null;
  const nome = h('input', { class: 'campo', placeholder: 'Nome da aba (ex.: Padarias)', maxlength: 40, 'aria-label': 'Nome da aba' });
  const msg = h('div', { class: 'msg' });

  const limpar = (): void => {
    editando = null;
    marcadasEtiquetas.clear();
    marcadasFases.clear();
    cor = null;
    nome.value = '';
    msg.textContent = '';
  };
  const editar = (a: AbaPersonalizada): void => {
    editando = a.id;
    marcadasEtiquetas.clear();
    marcadasFases.clear();
    for (const e of a.etiquetas) marcadasEtiquetas.add(e);
    for (const f of a.fases) marcadasFases.add(f);
    cor = a.cor ?? null;
    nome.value = a.nome;
    msg.textContent = '';
    render();
  };

  const render = (): void => {
    const etiquetas = ctx.etiquetas();
    const proprias = ctx.config().abasPersonalizadas ?? [];
    pop.corpo.replaceChildren(
      h('div', { class: 'dica' }, editando ? 'Editando a aba. Troque o nome, as etiquetas, as fases ou a cor e salve.' : 'A aba mostra as conversas dos contatos que têm alguma das etiquetas ou fases marcadas.'),
      h('div', { style: 'height:6px' }),
      nome,
      h('h5', {}, 'Etiquetas'),
      etiquetas.length === 0
        ? h('div', { class: 'dica' }, 'Nenhuma etiqueta ainda. Crie no botão Cliente do cabeçalho de uma conversa.')
        : h(
            'div',
            { class: 'grade' },
            etiquetas.map((e) =>
              h('button', { class: `chip${marcadasEtiquetas.has(e.id) ? ' ativo' : ''}`, type: 'button', onclick: () => { alternar(marcadasEtiquetas, e.id); render(); } }, e.nome),
            ),
          ),
      h('h5', {}, 'Fases do funil'),
      h(
        'div',
        { class: 'grade' },
        FASES.map((f) => h('button', { class: `chip${marcadasFases.has(f.id) ? ' ativo' : ''}`, type: 'button', onclick: () => { alternar(marcadasFases, f.id); render(); } }, f.rotulo)),
      ),
      h('h5', {}, 'Cor da aba'),
      h(
        'div',
        { class: 'cores', 'data-cores-aba': '' },
        h('button', { class: `cor sem${cor == null ? ' sel' : ''}`, type: 'button', title: 'Sem cor', 'aria-label': 'Sem cor', 'data-cor-aba': '', onclick: () => { cor = null; render(); } }, '×'),
        ...CORES_ETIQUETA.map((c) => h('button', { class: `cor${c === cor ? ' sel' : ''}`, type: 'button', style: `background:${c}`, title: c, 'data-cor-aba': c, onclick: () => { cor = c; render(); } })),
      ),
      msg,
      h(
        'div',
        { class: 'linha2' },
        h('button', {
          class: 'btn pri',
          type: 'button',
          'data-salvar-aba': '',
          onclick: () => {
            const dados = { nome: nome.value.trim(), etiquetas: [...marcadasEtiquetas], fases: [...marcadasFases], ...(cor ? { cor } : {}) };
            const erro = editando ? ctx.editarAba(editando, dados) : ctx.criarAba(dados);
            if (erro) {
              msg.textContent = erro;
              return;
            }
            if (editando) {
              limpar();
              msg.textContent = 'Aba salva.';
              render();
            } else pop.fechar();
          },
        }, editando ? 'Salvar alterações' : 'Criar aba'),
        editando ? h('button', { class: 'btn', type: 'button', onclick: () => { limpar(); render(); } }, 'Cancelar edição') : null,
      ),
      ...(proprias.length > 0 ? [h('h5', {}, 'Suas abas')] : []),
      ...proprias.map((a, i) =>
        h(
          'div',
          { class: 'item', 'data-aba-propria': a.nome },
          h('div', { class: 'txt' }, a.cor ? h('span', { class: 'fase', style: `background:${a.cor}` }) : null, h('strong', {}, a.nome)),
          h(
            'div',
            { class: 'linha2' },
            h('button', { class: 'btn mini', type: 'button', disabled: i === 0, 'data-subir-aba': a.nome, onclick: () => { ctx.moverAba(a.id, -1); render(); } }, 'Subir'),
            h('button', { class: 'btn mini', type: 'button', disabled: i === proprias.length - 1, 'data-descer-aba': a.nome, onclick: () => { ctx.moverAba(a.id, 1); render(); } }, 'Descer'),
            h('button', { class: 'btn mini', type: 'button', 'data-editar-aba': a.nome, onclick: () => editar(a) }, 'Editar'),
            h('button', { class: 'btn perigo mini', type: 'button', onclick: () => { if (editando === a.id) limpar(); ctx.excluirAba(a.id); render(); } }, 'Excluir'),
          ),
        ),
      ),
    );
    pop.reposicionar();
  };
  const alternar = <T>(conj: Set<T>, v: T): void => void (conj.has(v) ? conj.delete(v) : conj.add(v));
  render();
}

/** Ícone de ajustes: sem resposta há X dias, ocultar grupos e quais abas aparecem. */
export function abrirAjustesFiltro(ancora: HTMLElement, ctx: ContextoAbas): void {
  const pop = abrirPopover({ ancora, titulo: 'Ajustes de filtro', largura: 330 });
  const render = (): void => {
    const c = ctx.config();
    const contagens = ctx.contagens();
    pop.corpo.replaceChildren(
      h('h5', {}, 'Dias sem resposta (aba Esperando o cliente)'),
      h(
        'div',
        { class: 'grade' },
        h('button', { class: `chip${c.diasSemResposta == null ? ' ativo' : ''}`, type: 'button', onclick: () => { ctx.escolherDias(null); render(); } }, 'Qualquer prazo'),
        OPCOES_DIAS.map((d) => h('button', { class: `chip${c.diasSemResposta === d ? ' ativo' : ''}`, type: 'button', onclick: () => { ctx.escolherDias(d); render(); } }, `${d} ${d === 1 ? 'dia' : 'dias'}`)),
      ),
      h('h5', {}, 'Conversas'),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: c.ocultarGrupos === true, onchange: () => { ctx.alternarGrupos(); render(); } }), 'Ocultar grupos da lista e dos contadores'),
      h('h5', {}, 'Abas visíveis'),
      ...todasAsAbas(c).map((a) =>
        h(
          'label',
          { class: 'check' },
          h('input', { type: 'checkbox', checked: abaVisivel(c, a, contagens), disabled: a.id === 'todas', onchange: () => { ctx.alternarAbaVisivel(a.id); render(); } }),
          a.rotulo,
        ),
      ),
    );
    pop.reposicionar();
  };
  render();
}

/** "?": guia curto (o README completo está na pasta da extensão). */
export function abrirAjuda(ancora: HTMLElement): void {
  const pop = abrirPopover({ ancora, titulo: 'Como usar o Vita Zap', largura: 340 });
  pop.corpo.append(
    h(
      'ul',
      { class: 'guia' },
      h('li', {}, h('strong', {}, 'Abas'), ': filtram a lista de conversas. "Cliente esperando você" = o cliente falou por último; "Esperando o cliente" = você falou por último.'),
      h('li', {}, h('strong', {}, 'Ponto verde'), ': a aba tem conversas novas desde a última vez que você clicou nela.'),
      h('li', {}, h('strong', {}, '+'), ': cria uma aba por etiqueta ou fase. O ícone de ajustes escolhe as abas visíveis, os dias sem resposta e oculta grupos.'),
      h('li', {}, h('strong', {}, 'Fases do funil'), ': "Negociando" fica sempre na barra; Novo, Orçamento, Fechado e Perdido aparecem quando há conversas nelas. A fase também aparece como selo na conversa e na lista.'),
      h('li', {}, h('strong', {}, 'Respostas rápidas'), ' (raio) e ', h('strong', {}, 'Lembrete'), ' (relógio) também estão na caixa de digitação. Só colam texto ou agendam: quem manda é você, com Enter.'),
      h('li', {}, h('strong', {}, 'Clientes'), ': abre o painel lateral com notas, etiquetas e fases.'),
      h('li', {}, h('strong', {}, 'Conectar ao CRM'), ': liga o CRM Lembretes (se você já está logado no site, não pede senha; fica na aba Dados do painel). Sem conectar tudo funciona só neste computador.'),
    ),
    h('div', { class: 'dica', style: 'margin-top:8px' }, 'Detalhes completos: README.md na pasta da extensão. Dá para desligar esta barra em Dados, "Mostrar barra superior".'),
  );
  pop.reposicionar();
}

export interface ContextoConta {
  nome: string;
  email: string;
  abrirPainel: () => void;
  sair: () => void;
}

/** Menu da conta quando há login: quem está logado, abrir o painel e Sair. */
export function abrirMenuConta(ancora: HTMLElement, ctx: ContextoConta): void {
  const pop = abrirPopover({ ancora, titulo: 'CRM Lembretes', largura: 290 });
  pop.corpo.append(
    h('div', {}, h('strong', {}, ctx.nome), h('div', { class: 'dica' }, ctx.email)),
    h(
      'div',
      { class: 'linha2' },
      h('button', { class: 'btn', type: 'button', onclick: () => { pop.fechar(); ctx.abrirPainel(); } }, 'Abrir conta no painel'),
      h('button', { class: 'btn perigo', type: 'button', onclick: () => { pop.fechar(); ctx.sair(); } }, 'Sair'),
    ),
  );
  pop.reposicionar();
}
