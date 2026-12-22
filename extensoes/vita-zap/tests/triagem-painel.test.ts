// @vitest-environment jsdom
//
// A Triagem renderizada de verdade (React + IndexedDB falso + chrome falso) na aba Hoje e o fim da varredura. Dados fictícios.
// O WhatsApp é um espião (`pedir`): só pode receber `lerConversa`. Confere o que o atendente VÊ e cada clique: nada é enviado,
// marcado ou agendado sem clique; uma única consulta ao CRM por varredura completa ou por "Atualizar".

import 'fake-indexeddb/auto';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { abrirBanco, lerEstadoTriagem, listarNaoEnviar, salvarContatos, type Banco } from '../src/shared/banco';
import type { ContatoVarrido } from '../src/shared/contatos';
import { CHAVE_ACAO_PENDENTE } from '../src/shared/crm-store';
import { hojeNoFuso, somarDias } from '../src/shared/datas';
import type { MensagemLida, PedidoConteudo, RespostaConteudo } from '../src/shared/mensagens';
import { RepositorioLocal } from '../src/shared/repositorio-local';
import type { PedidoTriagemIa, ResultadoSituacaoLembretes, ResultadoTriagemIa } from '../src/shared/servico-triagem';
import { lerTriagemIa } from '../src/shared/triagem-estado';
import { useCrm } from '../src/sidepanel/crm';
import { Hoje } from '../src/sidepanel/Hoje';
import { Triagem } from '../src/sidepanel/Triagem';
import { Varredura } from '../src/sidepanel/Varredura';
import { donoDaTrava, liberar, tentarTravar } from '../src/sidepanel/trava-whatsapp';
import { instalarChromeFalso, type ChromeFalso } from './ajuda/chrome-falso';
import { contato, porId } from './ajuda/fabrica';

const espiao = vi.hoisted(() => ({ pedir: vi.fn() }));
vi.mock('../src/sidepanel/whatsapp', () => ({ pedir: (p: PedidoConteudo, f?: boolean) => espiao.pedir(p, f) }));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let raiz: Root;
let el: HTMLElement;
let chrome: ChromeFalso;
let db: Banco;
let n = 0;
const DIA = 86_400_000;
const dataHa = (d: number): string => hojeNoFuso(new Date(Date.now() - d * DIA));
const isoHa = (d: number): string => new Date(Date.now() - d * DIA - 3_600_000).toISOString();

const varrido = (nome: string, extra: Partial<ContatoVarrido> = {}): ContatoVarrido => ({
  chave: nome.toLowerCase(), nome, rotuloData: 'x', ultimaConversa: dataHa(2), revisarData: null, soNumero: false, pareceGrupo: false, temConversa: true, ultimaDeMim: true, duplicado: false, varridoEm: new Date().toISOString(), ...extra,
});
const esperando = (nome: string) => varrido(nome, { ultimaDeMim: false, ultimaConversa: dataHa(1) });

const BOA = (extra: Record<string, unknown> = {}) =>
  lerTriagemIa({ intencao: 'Quer 10 sacos.', precisaContatoAgora: 'sim', motivo: 'Pergunta sem resposta.', acaoSugerida: 'responder', ...extra }, hojeNoFuso(new Date()))!;

const ctl = { situacao: [] as number[], triar: [] as PedidoTriagemIa[], resposta: (): ResultadoSituacaoLembretes => ({ ok: true, valor: { em: Date.now(), truncado: false, itens: [] } }), ia: (): ResultadoTriagemIa => ({ ok: true, valor: BOA() }), reagendar: [] as Array<[number, number]> };

function novoRepo() {
  const local = new RepositorioLocal();
  return Object.assign(local, {
    situacaoLembretes: async () => {
      ctl.situacao.push(Date.now());
      return ctl.resposta();
    },
    triarConversa: async (p: PedidoTriagemIa) => {
      ctl.triar.push(p);
      return ctl.ia();
    },
    reagendarTask: async (id: number, em: number) => {
      ctl.reagendar.push([id, em]);
      return { ok: true as const };
    },
  });
}
let repo: ReturnType<typeof novoRepo>;

const pausa = (ms = 40) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
const botao = (texto: string | RegExp, dentro: ParentNode = el): HTMLButtonElement => [...dentro.querySelectorAll('button')].find((b) => (typeof texto === 'string' ? b.textContent?.trim() === texto : texto.test(b.textContent ?? ''))) as HTMLButtonElement;
const grupo = (g: string): HTMLElement => el.querySelector<HTMLElement>(`[data-grupo="${g}"]`) as HTMLElement;
const linhaDe = (nome: string): HTMLElement => [...el.querySelectorAll<HTMLElement>('[data-triagem-item]')].find((l) => l.querySelector('b')?.textContent === nome) as HTMLElement;
async function clicar(b: HTMLElement | undefined) {
  expect(b).toBeTruthy();
  await act(async () => (b as HTMLElement).click());
  await pausa();
}

const semPausa = async (): Promise<void> => undefined;
function Tela(props: { logado?: boolean; pausa?: boolean }) {
  const crm = useCrm(repo as never);
  // Os testes pulam a espera humana de 1,5 a 4 s entre conversas; um teste abaixo confere que ela existe.
  return props.pausa === false ? createElement(Triagem, { db, crm, ativa: true }) : createElement(Triagem, { db, crm, ativa: true, esperar: semPausa });
}
function TelaHoje() {
  const crm = useCrm(repo as never);
  return createElement(Hoje, { db, ativa: true, logadoNoCrm: true, ir: () => undefined, crm });
}
async function montar(props: { logado?: boolean; pausa?: boolean } = {}) {
  await act(async () => raiz.render(createElement(Tela, props)));
  await pausa(80);
}
const lidos = () => espiao.pedir.mock.calls.map((c) => c[0] as PedidoConteudo);

beforeEach(async () => {
  try { localStorage.clear(); } catch { /* sem armazenamento */ }
  chrome = instalarChromeFalso();
  repo = novoRepo();
  ctl.situacao = [];
  ctl.triar = [];
  ctl.reagendar = [];
  ctl.resposta = () => ({ ok: true, valor: { em: Date.now(), truncado: false, itens: [] } });
  ctl.ia = () => ({ ok: true, valor: BOA() });
  espiao.pedir.mockReset();
  espiao.pedir.mockImplementation(async (p: PedidoConteudo): Promise<RespostaConteudo> => {
    if (p.tipo === 'lerConversa') return { ok: true, mensagens: [{ de: 'cliente', texto: 'Quanto custa? cpf 123.456.789-09', quando: null } satisfies MensagemLida] };
    return { ok: true };
  });
  db = await abrirBanco(`triagem-painel-${Date.now()}-${(n += 1)}`);
  el = document.createElement('div');
  document.body.append(el);
  raiz = createRoot(el);
  if (donoDaTrava()) liberar(donoDaTrava()!);
});
afterEach(async () => {
  await act(async () => raiz.unmount());
  el.remove();
});

describe('a seção na aba Hoje', () => {
  it('fica NO TOPO da aba Hoje (logo depois dos avisos de erro e antes dos blocos de fase e dos cartões)', async () => {
    await salvarContatos(db, [esperando('Ana')]);
    chrome.dados.set('vz.contatos', porId(contato('Bia', { id: 'b', fase: 'negociando', faseDesde: isoHa(1) })));
    await act(async () => raiz.render(createElement(TelaHoje)));
    await pausa(80);
    const filhos = [...(el.querySelector('section[aria-label="Hoje"]') as HTMLElement).children].map((c) => c.getAttribute('data-triagem') !== null ? 'triagem' : c.getAttribute('data-fase-bloco') ? 'fase' : c.getAttribute('data-cartao') ? 'cartao' : c.className);
    expect(filhos.indexOf('triagem')).toBeLessThanOrEqual(1);
    expect(filhos.indexOf('triagem')).toBeLessThan(filhos.indexOf('fase'));
    expect(filhos.indexOf('triagem')).toBeLessThan(filhos.indexOf('cartao'));
    expect(el.querySelector('[data-triagem] h3')?.textContent).toBe('Triagem da última varredura');
  });

  it('sem varredura guardada: diz o que fazer; não consulta o CRM nem o WhatsApp sozinha', async () => {
    await montar();
    expect(el.querySelector('[data-triagem]')?.textContent).toMatch(/Ainda não há varredura guardada/);
    expect(ctl.situacao).toHaveLength(0);
    expect(espiao.pedir).not.toHaveBeenCalled();
  });

  it('mostra a linha-resumo, os grupos com contagem, sem emoji, e NÃO consulta o CRM ao abrir (só lê o que está guardado)', async () => {
    await salvarContatos(db, [esperando('Ana'), esperando('Bia'), varrido('Caio', { ultimaConversa: dataHa(50) }), varrido('Dora')]);
    await montar();
    expect(el.querySelector('[data-triagem-resumo]')?.textContent).toBe('2 esperando você (até 7 dias) · 1 sumido');
    expect(grupo('esperando').textContent).toContain('Cliente esperando você (até 7 dias)');
    expect(grupo('esperando').querySelector('.hoje-numero')?.textContent).toBe('2');
    expect(grupo('emDia').querySelector('.hoje-numero')?.textContent).toBe('1');
    expect(el.querySelector('[data-triagem]')?.textContent).not.toMatch(/\p{Extended_Pictographic}/u);
    expect(ctl.situacao).toHaveLength(0);
    expect(espiao.pedir).not.toHaveBeenCalled();
  });

  it('cada grupo abre e fecha; até 50 contatos por vez, com "Ver mais"', async () => {
    await salvarContatos(db, Array.from({ length: 120 }, (_, i) => esperando(`Cliente ${String(i).padStart(3, '0')}`)));
    await montar();
    expect(grupo('esperando').querySelectorAll('li')).toHaveLength(0);
    await clicar(botao('Ver', grupo('esperando')));
    expect(grupo('esperando').querySelectorAll('li')).toHaveLength(50);
    await clicar(botao(/Ver mais \(70 restantes\)/, grupo('esperando')));
    expect(grupo('esperando').querySelectorAll('li')).toHaveLength(100);
    await clicar(botao('Fechar', grupo('esperando')));
    expect(grupo('esperando').querySelectorAll('li')).toHaveLength(0);
  });

  it('cada linha: nome, motivo em palavras simples, data da última conversa e as quatro ações', async () => {
    await salvarContatos(db, [esperando('Ana')]);
    await montar();
    await clicar(botao('Ver', grupo('esperando')));
    const l = linhaDe('Ana');
    expect(l.textContent).toMatch(/O cliente escreveu por último, ontem\./);
    expect(l.textContent).toMatch(/Última conversa: \d\d\/\d\d\/\d{4}/);
    expect([...l.querySelectorAll('.botoes button')].map((b) => b.textContent?.trim())).toEqual(['Abrir conversa', 'Criar lembrete', 'Mover etapa', 'Não enviar mais']);
  });

  it('sem login no CRM: avisa que os grupos do CRM não aparecem e o botão da IA fica desligado', async () => {
    await salvarContatos(db, [esperando('Ana')]);
    await act(async () => { chrome.dados.set('vz.crm.estadoTriagem', 1); });
    ctl.resposta = () => ({ ok: false, situacao: 'sem-login', motivo: 'sem login no CRM' });
    await montar();
    await clicar(botao('Atualizar'));
    expect(el.querySelector('[data-triagem-crm]')?.textContent).toMatch(/Sem login no CRM.*Lembrete vencido.*Já agendado/);
    expect(botao(/Analisar com IA/).disabled).toBe(true);
    expect(el.querySelector('[data-triagem-resumo]')?.textContent).toBe('1 esperando você (até 7 dias)'); // a camada 1 continua
  });
});

describe('Atualizar: a única consulta ao CRM', () => {
  it('uma chamada por clique; traz o vencido e o agendado e guarda com a data', async () => {
    await salvarContatos(db, [varrido('Ana Souza'), varrido('Bia Lima')]);
    ctl.resposta = () => ({
      ok: true,
      valor: { em: Date.now(), truncado: false, itens: [
        { taskId: 1, titulo: 'Ana Souza', telefone: null, venceEm: Date.now() - 2 * DIA, situacao: 'vencido' },
        { taskId: 2, titulo: 'Bia Lima', telefone: null, venceEm: Date.now() + 9 * DIA, situacao: 'futuro' },
      ] },
    });
    await montar();
    expect(ctl.situacao).toHaveLength(0);
    await clicar(botao('Atualizar'));
    expect(ctl.situacao).toHaveLength(1);
    expect(el.querySelector('[data-triagem-resumo]')?.textContent).toBe('1 lembrete vencido · 1 já agendado');
    expect(el.querySelector('[data-triagem]')?.textContent).toMatch(/Lembretes do CRM consultados às/);
    expect((await lerEstadoTriagem(db)).crm?.itens).toHaveLength(2);
    // "Já agendado": o agendamento prevalece, então a linha não oferece "Criar lembrete"
    await clicar(botao('Ver', grupo('agendado')));
    expect([...linhaDe('Bia Lima').querySelectorAll('.botoes button')].map((b) => b.textContent?.trim())).not.toContain('Criar lembrete');
    // abrir e recarregar a aba não consulta de novo
    await montar();
    expect(ctl.situacao).toHaveLength(1);
  });

  it('CRM fora do ar: mantém a triagem, avisa e mostra o motivo', async () => {
    await salvarContatos(db, [esperando('Ana')]);
    ctl.resposta = () => ({ ok: false, situacao: 'falhou', motivo: 'CRM indisponível (rede caiu)' });
    await montar();
    await clicar(botao('Atualizar'));
    expect(el.querySelector('[data-triagem-crm]')?.textContent).toMatch(/Não consegui consultar o CRM \(CRM indisponível \(rede caiu\)\)/);
    expect(el.querySelector('[data-triagem-resumo]')?.textContent).toBe('1 esperando você (até 7 dias)');
  });
});

describe('ações: cada uma é um clique', () => {
  async function abrirAna() {
    await salvarContatos(db, [esperando('Ana')]);
    await montar();
    await clicar(botao('Ver', grupo('esperando')));
  }

  it('Abrir conversa só abre (nenhum rascunho) e não toca no WhatsApp pelo painel', async () => {
    await abrirAna();
    await clicar(botao('Abrir conversa', linhaDe('Ana')));
    const pedido = chrome.dados.get(CHAVE_ACAO_PENDENTE) as { nome: string; rascunho?: string; enviarAutomatico?: boolean } | undefined;
    expect(pedido).toMatchObject({ tipo: 'abrirConversa', nome: 'Ana' });
    expect(pedido?.rascunho).toBeUndefined();
    expect(pedido?.enviarAutomatico).toBeUndefined();
    expect(espiao.pedir).not.toHaveBeenCalled();
  });

  it('Criar lembrete: os quatro atalhos; sem lead no CRM, grava aqui (na extensão)', async () => {
    await abrirAna();
    await clicar(botao('Criar lembrete', linhaDe('Ana')));
    expect([...linhaDe('Ana').querySelectorAll('[aria-label="Quando lembrar"] button')].map((b) => b.textContent)).toEqual(['Daqui a 1 hora', 'Amanhã às 9h', 'Em 3 dias', 'Em 7 dias']);
    await clicar(botao('Amanhã às 9h', linhaDe('Ana')));
    const lembretes = (await repo.listarLembretes()).filter((l) => l.nome === 'Ana');
    expect(lembretes).toHaveLength(1);
    expect(new Date(lembretes[0].venceEm).toISOString().slice(11, 16)).toBe('12:00'); // 9h de Fortaleza
    expect(el.textContent).toMatch(/Lembrete criado para Ana \(só aqui, na extensão\)/);
    expect(ctl.reagendar).toHaveLength(0);
  });

  it('Criar lembrete com lead do CRM ligado (vínculo): muda o lembrete no CRM, não cria outro aqui', async () => {
    await salvarContatos(db, [varrido('Ana Souza', { ultimaDeMim: false, ultimaConversa: dataHa(1) })]);
    ctl.resposta = () => ({ ok: true, valor: { em: Date.now(), truncado: false, itens: [{ taskId: 5, titulo: 'Qualquer', telefone: '84999990000', venceEm: Date.now() - DIA, situacao: 'vencido' }] } });
    chrome.dados.set('vz.contatos', porId(contato('Ana Souza', { id: 'a', telefone: '5584999990000' })));
    await montar();
    await clicar(botao('Atualizar'));
    await clicar(botao('Ver', grupo('esperando')));
    await clicar(botao('Criar lembrete', linhaDe('Ana Souza')));
    await clicar(botao('Em 3 dias', linhaDe('Ana Souza')));
    expect(ctl.reagendar).toHaveLength(1);
    expect(ctl.reagendar[0][0]).toBe(5);
    expect(el.textContent).toMatch(/Lembrete criado para Ana Souza \(no CRM\)/);
    expect((await repo.listarLembretes()).filter((l) => l.nome === 'Ana Souza')).toHaveLength(0);
  });

  it('Mover etapa: grava a etapa pelo repositório do funil e a linha passa a valer na triagem', async () => {
    await abrirAna();
    await clicar(botao('Mover etapa', linhaDe('Ana')));
    await clicar(botao('Orçamento', linhaDe('Ana')));
    const c = (await repo.listarContatos()).find((x) => x.nome === 'Ana');
    expect(c?.fase).toBe('orcamento');
    expect(c?.faseDesde).toBeTruthy();
    expect(el.textContent).toMatch(/Ana foi para Orçamento\./);
  });

  it('Não enviar mais: abre a escolha de prazo; só ao confirmar grava, e o contato sai dos outros grupos', async () => {
    await abrirAna();
    await clicar(botao('Não enviar mais', linhaDe('Ana')));
    expect(el.querySelector('[data-escolher-bloqueio]')).toBeTruthy();
    expect(await listarNaoEnviar(db)).toHaveLength(0);
    await clicar(botao('Confirmar'));
    expect((await listarNaoEnviar(db)).map((x) => x.chave)).toEqual(['ana']);
    expect(el.querySelector('[data-triagem-resumo]')?.textContent).toBe('Ninguém precisa de contato agora.');
    expect(grupo('naoEnviar').querySelector('.hoje-numero')?.textContent).toBe('1');
  });
});

describe('camada 2: Analisar com IA', () => {
  async function pronto(nomes: string[] = ['Ana', 'Bia']) {
    await salvarContatos(db, nomes.map(esperando));
    await montar();
  }

  it('o botão existe SÓ nos grupos "Cliente esperando" e "Negociação parada"', async () => {
    const local = porId(contato('Caio', { id: 'c', fase: 'negociando', faseDesde: isoHa(20) }));
    chrome.dados.set('vz.contatos', local);
    await salvarContatos(db, [esperando('Ana'), varrido('Caio'), varrido('Dora', { ultimaConversa: dataHa(60) })]);
    await montar();
    const comBotao = [...el.querySelectorAll('[data-grupo]')].filter((g) => /Analisar com IA \(até 30\)/.test(g.textContent ?? '')).map((g) => g.getAttribute('data-grupo'));
    expect(comBotao).toEqual(['esperando', 'parada']);
  });

  it('lê cada conversa só para ler, manda à IA já limpo, mostra o que o cliente quer, "Precisa de contato agora" e o motivo; nada é enviado', async () => {
    await pronto();
    await clicar(botao(/Analisar com IA/, grupo('esperando')));
    expect(lidos().map((p) => p.tipo)).toEqual(['lerConversa', 'lerConversa']);
    expect(ctl.triar).toHaveLength(2);
    expect(JSON.stringify(ctl.triar)).not.toContain('123.456.789-09');
    await clicar(botao('Ver', grupo('esperando')));
    const t = linhaDe('Ana').textContent ?? '';
    expect(t).toMatch(/O cliente quer: Quer 10 sacos\./);
    expect(t).toMatch(/Precisa de contato agora: Sim/);
    expect(t).toMatch(/Motivo: Pergunta sem resposta\./);
    expect(el.querySelector('[data-triagem-fim]')?.textContent).toMatch(/2 analisada\(s\).*Nada foi enviado\./);
    expect(botao('Abrir conversa para responder', linhaDe('Ana'))).toBeTruthy();
    expect(botao('Ignorar', linhaDe('Ana'))).toBeTruthy();
  });

  it('mostra "Analisando 1 de 2" enquanto lê e o botão Parar; a trava do WhatsApp fica com a triagem e é solta no fim', async () => {
    await salvarContatos(db, ['Ana', 'Bia'].map(esperando));
    await montar({ pausa: false });
    let soltar: (v: RespostaConteudo) => void = () => undefined;
    espiao.pedir.mockImplementationOnce(() => new Promise<RespostaConteudo>((r) => (soltar = r)));
    await act(async () => botao(/Analisar com IA/, grupo('esperando')).click());
    await pausa();
    expect(el.querySelector('[data-triagem-progresso]')?.textContent).toMatch(/Analisando 1 de 2: /);
    expect(donoDaTrava()).toBe('triagem');
    expect(botao('Parar', grupo('esperando'))).toBeTruthy();
    await clicar(botao('Parar', grupo('esperando')));
    await act(async () => soltar({ ok: true, mensagens: [{ de: 'cliente', texto: 'oi', quando: null }] }));
    await pausa(80);
    expect(donoDaTrava()).toBe(null); // a trava é solta no fim, mesmo parando no meio
    expect(el.querySelector('[data-triagem-progresso]')).toBeNull();
  });

  it('há uma pausa humana (1,5 a 4 s) entre uma conversa e a próxima', async () => {
    await salvarContatos(db, ['Ana', 'Bia'].map(esperando));
    await montar({ pausa: false });
    const t0 = Date.now();
    await act(async () => botao(/Analisar com IA/, grupo('esperando')).click());
    await pausa(300);
    expect(lidos().filter((p) => p.tipo === 'lerConversa')).toHaveLength(1); // a segunda ainda não abriu
    expect(Date.now() - t0).toBeLessThan(1400);
    await act(async () => botao('Parar', grupo('esperando')).click());
  });

  it('Parar: para antes da próxima conversa e mostra "Parado por você" com o que já foi analisado', async () => {
    await pronto(['Ana', 'Bia', 'Caio']);
    let segurar: () => void = () => undefined;
    const primeira = new Promise<void>((r) => (segurar = r));
    espiao.pedir.mockImplementation(async (p: PedidoConteudo): Promise<RespostaConteudo> => {
      if (p.tipo === 'lerConversa') await primeira;
      return { ok: true, mensagens: [{ de: 'cliente', texto: 'oi', quando: null }] };
    });
    await act(async () => botao(/Analisar com IA/, grupo('esperando')).click());
    await pausa();
    await act(async () => botao('Parar', grupo('esperando')).click());
    await act(async () => segurar());
    await pausa(120);
    expect(el.querySelector('[data-triagem-fim]')?.textContent).toMatch(/Parado por você\. 1 analisada\(s\)/);
    expect(lidos().filter((p) => p.tipo === 'lerConversa')).toHaveLength(1);
    expect(donoDaTrava()).toBe(null);
  }, 15_000);

  it('não roda com outra coisa usando o WhatsApp: botão desligado com o motivo (campanha, follow-up, Pedir à IA, conferência)', async () => {
    await pronto();
    for (const outro of ['campanha', 'followup', 'reativacao', 'pedido', 'conferencia'] as const) {
      expect(tentarTravar(outro)).toBe(true);
      await act(async () => undefined);
      await pausa(10);
      expect(botao(/Analisar com IA/, grupo('esperando')).disabled).toBe(true);
      expect(botao(/Analisar com IA/, grupo('esperando')).title).toMatch(/Agora não:/);
      liberar(outro);
    }
    await pausa(10);
    expect(espiao.pedir).not.toHaveBeenCalled();
  });

  it('IA fora do ar: mensagem clara, o que já saiu fica e a camada 1 continua', async () => {
    await pronto(['Ana', 'Bia']);
    let k = 0;
    ctl.ia = () => (++k === 2 ? { ok: false, motivo: 'indisponivel', erro: { tipo: 'servidor', mensagem: 'A IA está indisponível agora. Tente de novo mais tarde; nada foi enviado nem alterado.' } } : { ok: true, valor: BOA() });
    await clicar(botao(/Analisar com IA/, grupo('esperando')));
    await pausa(100);
    expect(el.querySelector('[data-triagem-fim]')?.textContent).toMatch(/1 analisada\(s\).*A IA está indisponível agora\./);
    expect(el.querySelector('[data-triagem-resumo]')?.textContent).toBe('2 esperando você (até 7 dias)');
  });

  it('não reanalisa sozinho (resultado vale 7 dias); "Analisar de novo" refaz só aquele contato', async () => {
    await pronto(['Ana']);
    await clicar(botao(/Analisar com IA/, grupo('esperando')));
    expect(ctl.triar).toHaveLength(1);
    await clicar(botao(/Analisar com IA/, grupo('esperando')));
    expect(ctl.triar).toHaveLength(1);
    expect(el.querySelector('[data-grupo="esperando"]')?.textContent).toMatch(/1 já analisado\(s\) nos últimos 7 dias/);
    await clicar(botao('Ver', grupo('esperando')));
    await clicar(botao('Analisar de novo', linhaDe('Ana')));
    expect(ctl.triar).toHaveLength(2);
  });

  it('aplicar a sugestão é um clique: lembrete na data sugerida', async () => {
    const dia = somarDias(hojeNoFuso(new Date()), 6);
    ctl.ia = () => ({ ok: true, valor: BOA({ acaoSugerida: 'lembrete', dataSugeridaLembrete: dia }) });
    await pronto(['Ana']);
    await clicar(botao(/Analisar com IA/, grupo('esperando')));
    expect((await repo.listarLembretes()).filter((l) => l.nome === 'Ana')).toHaveLength(0); // nada agendado só por analisar
    await clicar(botao('Ver', grupo('esperando')));
    await clicar(botao(/^Criar lembrete para \d\d\/\d\d\/\d{4}$/, linhaDe('Ana')));
    const l = (await repo.listarLembretes()).filter((x) => x.nome === 'Ana');
    expect(l).toHaveLength(1);
    expect(new Date(l[0].venceEm).toISOString()).toBe(`${dia}T12:00:00.000Z`);
    expect(linhaDe('Ana').textContent).toMatch(/Você já aplicou a sugestão\./);
    expect((await lerEstadoTriagem(db)).ia.ana.estado).toBe('aplicado');
  });

  it('aplicar: mover etapa, abrir para responder e Não enviar mais (abre a escolha); Ignorar esconde a sugestão', async () => {
    await pronto(['Ana', 'Bia', 'Caio', 'Dora']);
    const porNome: Record<string, Record<string, unknown>> = { Ana: { acaoSugerida: 'fase', faseSugerida: 'fechado' }, Bia: { acaoSugerida: 'responder' }, Caio: { acaoSugerida: 'nao_enviar' }, Dora: { acaoSugerida: 'responder' } };
    ctl.ia = () => ({ ok: true, valor: BOA(porNome[['Ana', 'Bia', 'Caio', 'Dora'][ctl.triar.length - 1]]) });
    await clicar(botao(/Analisar com IA/, grupo('esperando')));
    await pausa(120);
    await clicar(botao('Ver', grupo('esperando')));
    await clicar(botao('Mover para Fechado', linhaDe('Ana')));
    expect((await repo.listarContatos()).find((c) => c.nome === 'Ana')?.fase).toBe('fechado');
    await clicar(botao('Abrir conversa para responder', linhaDe('Bia')));
    expect(chrome.dados.get(CHAVE_ACAO_PENDENTE)).toMatchObject({ nome: 'Bia' });
    await clicar(botao('Escolher Não enviar mais', linhaDe('Caio')));
    expect(el.querySelector('[data-escolher-bloqueio]')).toBeTruthy();
    expect(await listarNaoEnviar(db)).toHaveLength(0);
    await clicar(botao('Cancelar'));
    expect(await listarNaoEnviar(db)).toHaveLength(0);
    await clicar(botao('Ignorar', linhaDe('Dora')));
    expect(linhaDe('Dora').textContent).toMatch(/Sugestão da IA ignorada\./);
    expect(linhaDe('Dora').textContent).not.toMatch(/O cliente quer:/);
    expect(lidos().every((p) => p.tipo === 'lerConversa')).toBe(true);
  }, 15_000);
});

describe('fim da varredura', () => {
  const linha = (nome: string, rotuloData: string | null, ultimaDeMim: boolean | null) => ({ nome, rotuloData, posicao: null, pareceGrupo: false, ultimaDeMim });
  async function varrer(avisos: string[]) {
    espiao.pedir.mockImplementation(async (p: PedidoConteudo): Promise<RespostaConteudo> => {
      if (p.tipo === 'verificar') return { ok: true, avisos: [] };
      if (p.tipo === 'varrer') return { ok: true, linhas: [linha('Ana', 'hoje', false), linha('Bia', 'ontem', false), linha('Caio', '01/01/2020', true)], avisos };
      return { ok: true };
    });
    const crm = { repo, dados: null, agora: new Date(), fazer: async (f: (r: never) => unknown) => f(repo as never), recarregar: async () => undefined };
    const irParaHoje = vi.fn();
    await act(async () =>
      raiz.render(createElement(Varredura, { db, dados: { contatos: [], campanhas: [], envios: [], naoEnviar: [] }, aoMudar: async () => undefined, aoContinuar: () => undefined, crm: crm as never, irParaHoje })),
    );
    await pausa();
    await clicar(botao('Varrer conversas'));
    await pausa(150);
    return irParaHoje;
  }

  it('varredura completa: UMA consulta ao CRM e o aviso "Triagem pronta: ... Ver na aba Hoje"', async () => {
    const irParaHoje = await varrer([]);
    expect(ctl.situacao).toHaveLength(1);
    expect(el.querySelector('[data-triagem-pronta]')?.textContent).toMatch(/^Triagem pronta: 2 esperando você \(até 7 dias\) · 1 sumido/);
    expect(lidos().map((p) => p.tipo)).toEqual(['verificar', 'varrer']); // nenhuma conversa aberta, nenhuma IA
    expect(ctl.triar).toHaveLength(0);
    await clicar(botao('Ver na aba Hoje'));
    expect(irParaHoje).toHaveBeenCalledTimes(1);
  });

  it('varredura pausada (não foi até o fim): mostra a triagem com o que leu, sem consultar o CRM', async () => {
    await varrer(['Varredura pausada pelo usuário.']);
    expect(ctl.situacao).toHaveLength(0);
    expect(el.querySelector('[data-triagem-pronta]')?.textContent).toMatch(/o CRM não foi consultado/);
  });

  it('sem login: a triagem sai mesmo assim e o CRM falha em silêncio (a seção da aba Hoje explica)', async () => {
    ctl.resposta = () => ({ ok: false, situacao: 'sem-login', motivo: 'sem login no CRM' });
    await varrer([]);
    expect(ctl.situacao).toHaveLength(1);
    expect(el.querySelector('[data-triagem-pronta]')?.textContent).toMatch(/2 esperando você \(até 7 dias\)/);
    expect((await lerEstadoTriagem(db)).situacaoCrm).toBe('sem-login');
  });

  it('sem o CRM local no painel (crm ausente), a varredura funciona como sempre e não mostra triagem', async () => {
    espiao.pedir.mockImplementation(async (p: PedidoConteudo): Promise<RespostaConteudo> => (p.tipo === 'varrer' ? { ok: true, linhas: [linha('Ana', 'hoje', false)], avisos: [] } : { ok: true, avisos: [] }));
    await act(async () => raiz.render(createElement(Varredura, { db, dados: { contatos: [], campanhas: [], envios: [], naoEnviar: [] }, aoMudar: async () => undefined, aoContinuar: () => undefined })));
    await clicar(botao('Varrer conversas'));
    await pausa(100);
    expect(el.querySelector('[data-triagem-pronta]')).toBeNull();
  });
});
