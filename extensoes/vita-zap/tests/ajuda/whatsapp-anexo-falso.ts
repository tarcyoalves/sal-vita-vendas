// ⚠️ HTML SINTÉTICO (não é cópia do WhatsApp real): acrescenta ao WhatsApp falso (whatsapp-envio-falso.ts) a COLAGEM DE ARQUIVO e a
// PRÉVIA DE MÍDIA que o WhatsApp Web abre depois dela. A prévia fica FORA de #main (como um painel por cima), com X, legenda
// (contenteditable), miniatura/nome e botões configuráveis. Conta o que o código clicou.
//
// jsdom não tem DataTransfer nem ClipboardEvent: classes mínimas no lugar.

import { vi } from 'vitest';
import type { EnvioFalso } from './whatsapp-envio-falso';

export type ModoPrevia =
  | 'normal' // X + legenda + Enviar
  | 'enviar_e_programar' // Programar (ANTES do Enviar no DOM) + Enviar
  | 'so_programar' // sem Enviar: só Programar
  | 'dois_enviar' // dois botões que parecem Enviar
  | 'abre_programar' // o clique no botão (rotulado Enviar) abre "Programar mensagem"
  | 'sem_arquivo' // a prévia abre mas não mostra o arquivo (sem miniatura, sem nome)
  | 'sem_x' // sem botão de fechar
  | 'nao_abre' // colar não abre prévia
  // 12/2026 (print do dono): barra de edição no topo, caixa de legenda, faixa de baixo com miniatura, "+", RELÓGIO (programar) e o verde de enviar.
  // O X abre o diálogo "Deseja descartar a seleção?". Jeitos de o verde se apresentar (a causa real não se sabe sem o retrato):
  | 'nova_testid' // o contêiner da legenda (media-caption-container) NÃO inclui a faixa de baixo; verde com aria-label "Enviar"
  | 'nova_icone' // sem testid; verde SEM rótulo, só o ícone "ic-send-filled" (fora de ICONES_BOTAO antes da 0.7.92)
  | 'nova_rotulo' // com testid; verde é um div role=button com aria-label "Enviar" e ícone sem nome conhecido
  | 'nova_ambigua'; // sem testid; dois verdes distintos (o WhatsApp mudou): não pode clicar

export interface AnexoFalso {
  colados: File[];
  cliques: { enviar: number; programar: number; fechar: number };
  /** Diálogo "Deseja descartar a seleção?" (só nos modos nova_*). */
  descartes: { descartar: number; cancelar: number };
  previa(): HTMLElement | null;
  /** O atendente aperta o botão de enviar DA PRÉVIA (envio manual). */
  atendenteEnvia(): void;
  dialogoProgramar(): HTMLElement | null;
  /** Tira o ouvinte de colagem do document (chame no afterEach). */
  desinstalar(): void;
}

class DataTransferFalso {
  files: File[] = [];
  items = { add: (f: File): void => void this.files.push(f) };
  setData(): void {}
}
class ClipboardEventFalso extends Event {
  clipboardData: DataTransferFalso | null;
  constructor(tipo: string, init?: { clipboardData?: DataTransferFalso; bubbles?: boolean; cancelable?: boolean }) {
    super(tipo, init);
    this.clipboardData = init?.clipboardData ?? null;
  }
}

export function instalarAnexoFalso(_f: EnvioFalso, modo: ModoPrevia = 'normal'): AnexoFalso {
  vi.stubGlobal('DataTransfer', DataTransferFalso);
  vi.stubGlobal('ClipboardEvent', ClipboardEventFalso);
  const app = document.getElementById('app')!;
  const estado: AnexoFalso = {
    colados: [],
    cliques: { enviar: 0, programar: 0, fechar: 0 },
    descartes: { descartar: 0, cancelar: 0 },
    previa: () => document.getElementById('previa'),
    dialogoProgramar: () => document.getElementById('dlg-programar'),
    atendenteEnvia: () => document.querySelector<HTMLElement>('#previa [data-k="enviar"]')?.click(),
    desinstalar: () => document.removeEventListener('paste', aoColar, true),
  };
  let n = 1;

  function ferramenta(rotulo: string, icone: string): string {
    return `<button aria-label="${rotulo}" data-k="ferramenta"><svg><title>${icone}</title></svg></button>`;
  }

  /** A prévia de 12/2026 como no print do dono (ver ModoPrevia). Só estrutura; sem dados reais. */
  function abrirPreviaNova(): void {
    const barra =
      '<div data-k="barra"><button aria-label="Fechar" data-k="fechar"><svg><title>wds-ic-close</title></svg></button>' +
      [['Desfazer', 'wds-ic-undo'], ['Refazer', 'wds-ic-redo'], ['Girar', 'wds-ic-rotate'], ['Varinha', 'wds-ic-magic-wand'], ['Lápis', 'wds-ic-pencil'], ['Texto', 'wds-ic-text-aa'], ['Recortar', 'wds-ic-crop'], ['Desfoque', 'wds-ic-blur'], ['Emoji', 'wds-ic-emoji'], ['Figurinha', 'wds-ic-sticker'], ['HD', 'wds-ic-hd']]
        .map(([r, i]) => ferramenta(r, i))
        .join('') +
      '</div>';
    const copiarBaixar = ferramenta('Copiar', 'wds-ic-copy') + ferramenta('Baixar', 'wds-ic-download');
    const imagem = '<div class="miniatura"><img src="blob:fake-miniatura" alt=""></div>';
    const testid = modo === 'nova_testid' || modo === 'nova_rotulo' ? ' data-testid="media-caption-container"' : '';
    const legenda = `<div${testid}><div contenteditable="true" aria-label="Adicione uma legenda"></div><button aria-label="Emoji" data-k="ferramenta"><svg><title>wds-ic-emoji</title></svg></button><button aria-label="Visualização única" data-k="ferramenta"><svg><title>wds-ic-view-once</title></svg></button></div>`;
    const relogio = '<button aria-label="Programar mensagem" data-k="programar"><svg><title>wds-ic-schedule-send</title></svg></button>';
    const verde =
      modo === 'nova_icone'
        ? '<button data-k="enviar"><svg><title>ic-send-filled</title></svg></button>'
        : modo === 'nova_rotulo'
          ? '<div role="button" tabindex="0" aria-label="Enviar" data-k="enviar"><svg><title>wds-ic-arrow-forward-filled</title></svg></div>'
          : modo === 'nova_ambigua'
            ? '<button aria-label="Enviar" data-k="enviar"><svg><title>wds-ic-send-filled</title></svg></button><div role="button" data-k="enviar2"><svg><title>ic-send</title></svg></div>'
            : '<button aria-label="Enviar" data-k="enviar"><svg><title>wds-ic-send-filled</title></svg></button>';
    const faixa = `<div data-k="faixa"><img src="blob:fake-faixa" alt=""><button aria-label="Adicionar" data-k="mais"><svg><title>wds-ic-add</title></svg></button>${relogio}${verde}</div>`;
    app.insertAdjacentHTML('beforeend', `<div id="previa"><div>${barra}${copiarBaixar}</div>${imagem}<div>${legenda}</div>${faixa}</div>`);
    document.getElementById('previa')!.addEventListener('click', (ev) => {
      const k = (ev.target as HTMLElement).closest('button, [role="button"]')?.getAttribute('data-k');
      if (k === 'fechar') {
        estado.cliques.fechar += 1;
        app.insertAdjacentHTML('beforeend', '<div role="dialog" id="dlg-descartar"><div>Deseja descartar a seleção?</div><button data-k="cancelar-dlg">Cancelar</button><button data-k="descartar-dlg">Descartar</button></div>');
        document.getElementById('dlg-descartar')!.addEventListener('click', (e2) => {
          const k2 = (e2.target as HTMLElement).closest('button')?.getAttribute('data-k');
          if (k2 === 'descartar-dlg') {
            estado.descartes.descartar += 1;
            document.getElementById('dlg-descartar')?.remove();
            document.getElementById('previa')?.remove();
          } else if (k2 === 'cancelar-dlg') {
            estado.descartes.cancelar += 1;
            document.getElementById('dlg-descartar')?.remove();
          }
        });
      } else if (k === 'programar') {
        estado.cliques.programar += 1;
      } else if (k === 'enviar' || k === 'enviar2') {
        estado.cliques.enviar += 1;
        document.getElementById('previa')?.remove();
        document.getElementById('conversa')!.insertAdjacentHTML('beforeend', `<div data-id="true_MIDIA${n++}" class="message-out"><img src="blob:fake-bolha" alt=""></div>`);
      }
    });
  }

  function abrirPrevia(arquivo: File): void {
    if (modo === 'nao_abre') return;
    if (modo.startsWith('nova_')) return abrirPreviaNova();
    const imagem = arquivo.type.startsWith('image/');
    const conteudo =
      modo === 'sem_arquivo'
        ? '<div class="vazio"></div>'
        : imagem
          ? '<div class="miniatura"><img src="blob:fake-miniatura" alt=""></div>'
          : `<div class="doc"><span data-icon="document-PDF-icon"></span><span>${arquivo.name}</span></div>`;
    const x = modo === 'sem_x' ? '' : '<button aria-label="Fechar" data-k="fechar"><span data-icon="x"></span></button>';
    const programar = '<button aria-label="Programar mensagem" data-k="programar"><span data-icon="schedule-send"></span></button>';
    const enviar = '<button aria-label="Enviar" data-k="enviar"><span data-icon="wds-ic-send-filled"></span></button>';
    const botoes =
      modo === 'enviar_e_programar'
        ? programar + enviar
        : modo === 'so_programar'
          ? programar
          : modo === 'dois_enviar'
            ? enviar + '<button data-k="enviar2"><span data-icon="send"></span></button>'
            : enviar;
    app.insertAdjacentHTML(
      'beforeend',
      `<div id="previa"><div>${x}</div>${conteudo}<div><div contenteditable="true" aria-label="Adicione uma legenda"></div>${botoes}</div></div>`,
    );
    document.getElementById('previa')!.addEventListener('click', (ev) => {
      const b = (ev.target as HTMLElement).closest('button');
      const k = b?.getAttribute('data-k');
      if (k === 'fechar') {
        estado.cliques.fechar += 1;
        document.getElementById('dlg-programar')?.remove();
        document.getElementById('previa')?.remove();
      } else if (k === 'programar') {
        estado.cliques.programar += 1;
      } else if (k === 'enviar' || k === 'enviar2') {
        estado.cliques.enviar += 1;
        if (modo === 'abre_programar') {
          app.insertAdjacentHTML(
            'beforeend',
            '<div role="dialog" id="dlg-programar" aria-label="Programar mensagem"><h2>Programar mensagem</h2><button aria-label="Fechar" data-k="fechar-dlg"><span data-icon="x"></span></button><button aria-label="Programar" data-k="ok-prog">Programar</button></div>',
          );
          document.querySelector('#dlg-programar [data-k="fechar-dlg"]')!.addEventListener('click', () => document.getElementById('dlg-programar')?.remove());
          return;
        }
        document.getElementById('previa')?.remove();
        document.getElementById('conversa')!.insertAdjacentHTML('beforeend', `<div data-id="true_MIDIA${n++}" class="message-out"><img src="blob:fake-bolha" alt=""></div>`);
      }
    });
  }

  function aoColar(ev: Event): void {
    const alvo = ev.target as HTMLElement;
    if (!alvo.closest?.('#main footer')) return;
    const arquivos = (ev as unknown as { clipboardData: DataTransferFalso | null }).clipboardData?.files ?? [];
    for (const a of arquivos) {
      estado.colados.push(a);
      abrirPrevia(a);
    }
  }
  document.addEventListener('paste', aoColar, true);
  return estado;
}
