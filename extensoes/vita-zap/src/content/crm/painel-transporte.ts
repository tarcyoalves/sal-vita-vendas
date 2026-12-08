// Seção "Transporte" do popover do contato (0.7.86): mostra "Transporte: Motorista · SE" quando o contato está na base de transportadoras e motoristas, deixa
// marcar "É transportadora/motorista" (mesmo sem palavra no nome, com tipo e estados de interesse) e "Não é transporte" (tira um contato detectado por engano e
// ele não volta sozinho). Nenhuma etiqueta é criada. Só mexe na base local (chave `vz.transporte`); a ida ao CRM é uma chamada por clique, como a Carteira.

import type { RefContato } from '../../shared/crm-tipos';
import { hashDoNome } from '../../shared/equipe';
import { lerRegiao } from '../../shared/regiao';
import { ROTULO_TIPO, TIPOS_TRANSPORTE, detectarTransporte, type TipoTransporte } from '../../shared/transporte';
import { resumoDoTransportador } from '../../shared/transporte-base';
import { lerTransporte, marcarTransporteNoRepo, naoEhTransporteNoRepo, repoDosExtras, subirExtras, versaoDaExtensao, type ArmazemSerial } from '../../shared/zap-extras';
import { mostrarAviso } from './popover';
import { h } from './ui';

export interface ContextoTransporte {
  /** O repositório (com chaves e, no WhatsApp, o serviço do CRM). */
  repo: unknown;
  /** Telefone conhecido da conversa, se houver. */
  telefone?: string;
}

/** Devolve o bloco (com título) e a função que o redesenha. Sem repositório com chaves, o bloco fica vazio. */
export function secaoTransporte(ctx: ContextoTransporte, ref: RefContato, aoMudar: () => void): { el: HTMLElement; render: () => Promise<void> } {
  const el = h('div', { 'data-secao-transporte': '' });
  const armazem = ctx.repo as ArmazemSerial;
  const usavel = typeof armazem.lerChave === 'function' && typeof armazem.gravarChave === 'function';
  let marcando = false;
  let tipoEscolhido: TipoTransporte = 'motorista';
  let ufsTexto = '';
  let mensagem = '';

  const subir = (): void => {
    const extras = repoDosExtras(ctx.repo);
    if (extras) void subirExtras({ repo: extras, versao: versaoDaExtensao() }, 'clique em transporte (popover do contato)').catch(() => undefined);
  };

  const render = async (): Promise<void> => {
    if (!usavel) return el.replaceChildren();
    const estado = await lerTransporte(armazem).catch(() => null);
    if (!estado) return el.replaceChildren();
    const item = estado.itens[hashDoNome(ref.nome)];
    const detectavel = detectarTransporte(ref.nome, { ...(estado.palavras ? { palavras: estado.palavras } : {}), telefone: ctx.telefone ?? null });
    const filhos: Array<HTMLElement | null> = [h('h5', {}, 'Transporte')];
    if (item) {
      filhos.push(
        h('div', { class: 'linha2' }, h('strong', { 'data-transporte-resumo': '' }, `Transporte: ${resumoDoTransportador(item)}`), h('span', { class: 'dica' }, item.origem === 'manual' ? 'marcado à mão' : 'achado pelo nome')),
        h('div', { class: 'linha2' }, h('button', {
          class: 'btn',
          type: 'button',
          'data-nao-transporte': '',
          title: 'Tira este contato da lista de transportadoras e motoristas deste computador e ele não volta sozinho. O que já está no CRM só um administrador remove.',
          onclick: () => void naoEhTransporteNoRepo(armazem, { nome: ref.nome }).then(() => {
            mostrarAviso('Pronto: este contato não é mais tratado como transporte.');
            mensagem = '';
            void render().then(aoMudar);
          }),
        }, 'Não é transporte')),
      );
    } else if (marcando) {
      const tipo = h('select', { class: 'campo', 'aria-label': 'Tipo', 'data-transporte-tipo': '' }, ...TIPOS_TRANSPORTE.map((t) => h('option', { value: t, ...(t === tipoEscolhido ? { selected: true } : {}) }, ROTULO_TIPO[t])));
      const ufs = h('input', { class: 'campo', type: 'text', placeholder: 'Estados em que atende (ex.: SE, BA, PE)', value: ufsTexto, 'aria-label': 'Estados de interesse', 'data-transporte-ufs': '' });
      filhos.push(
        h('div', { class: 'dica' }, 'Marque o tipo e, se souber, os estados em que atende. Pode deixar os estados em branco.'),
        tipo,
        ufs,
        h('div', { class: 'msg' }, mensagem),
        h('div', { class: 'linha2' },
          h('button', {
            class: 'btn pri',
            type: 'button',
            'data-salvar-transporte': '',
            onclick: () => {
              tipoEscolhido = (tipo as HTMLSelectElement).value === 'transportadora' ? 'transportadora' : 'motorista';
              ufsTexto = (ufs as HTMLInputElement).value;
              const lida = lerRegiao(ufsTexto);
              if (lida.erros.length > 0 || lida.ddds.length > 0) {
                mensagem = 'Escreva só siglas de estado, como SE, BA, PE.';
                void render();
                return;
              }
              void marcarTransporteNoRepo(armazem, { nome: ref.nome, ...(ctx.telefone ? { telefone: ctx.telefone } : {}) }, { tipo: tipoEscolhido, regioes: lida.ufs }).then(() => {
                marcando = false;
                mensagem = '';
                mostrarAviso('Marcado como transporte.');
                subir();
                void render().then(aoMudar);
              });
            },
          }, 'Salvar'),
          h('button', { class: 'btn', type: 'button', onclick: () => { marcando = false; mensagem = ''; void render().then(aoMudar); } }, 'Cancelar'),
        ),
      );
    } else {
      filhos.push(
        h('div', { class: 'linha2' }, h('button', {
          class: 'btn',
          type: 'button',
          'data-marcar-transporte': '',
          title: 'Põe este contato na base de transportadoras e motoristas, mesmo sem palavra no nome',
          onclick: () => {
            marcando = true;
            if (detectavel) tipoEscolhido = detectavel.tipo;
            void render().then(aoMudar);
          },
        }, 'É transportadora/motorista')),
      );
    }
    el.replaceChildren(...filhos.filter((x): x is HTMLElement => x != null));
  };

  return { el, render };
}
