// @vitest-environment jsdom
//
// 0.7.76: conferência AUTOMÁTICA depois da varredura completa (aba Varredura): dispara só no fim de uma varredura COMPLETA, respeita a opção,
// "Só conversa minha" e a trava do WhatsApp; até 60 por rodada, "Conferir os próximos N", Parar, resumo, sinais extras que dispensam abrir
// conversa, progresso também na Prévia, e a arquitetura (só leitura, sem timer novo). Nomes fictícios; WhatsApp falso.

import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { abrirBanco, listarConversasMinhas, salvarConversasMinhas, type Banco } from '../src/shared/banco';
import type { LinhaBruta } from '../src/shared/contatos';
import { CHAVES_CRM } from '../src/shared/crm-remoto';
import { dadosVazios } from '../src/shared/crm-store';
import type { PedidoConteudo, RespostaConteudo } from '../src/shared/mensagens';
import { chaveContato } from '../src/shared/nomes';
import type { DadosLocais } from '../src/sidepanel/App';
import { alvosDaConferencia, conferirAutomaticamente, estadoConferenciaAuto, reiniciarConferenciaAuto, type DependenciasAuto } from '../src/sidepanel/conferencia-automatica';
import type { CrmPainel } from '../src/sidepanel/crm';
import { Previa } from '../src/sidepanel/Previa';
import { liberar, tentarTravar } from '../src/sidepanel/trava-whatsapp';
import { Varredura } from '../src/sidepanel/Varredura';
import { instalarChromeFalso } from './ajuda/chrome-falso';

vi.mock('../src/sidepanel/whatsapp', () => ({ pedir: vi.fn() }));
import { pedir as pedirAoWhatsApp } from '../src/sidepanel/whatsapp';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let db: Banco;
let raiz: Root;
let el: HTMLElement;
let n = 0;

const linha = (nome: string, extra: Partial<LinhaBruta> = {}): LinhaBruta => ({ nome, rotuloData: '10/11/2026', posicao: n++, pareceGrupo: false, ultimaDeMim: false, ...extra });
const nomes = (qtd: number, prefixo = 'Cli'): string[] => Array.from({ length: qtd }, (_, i) => `${prefixo} ${String(i).padStart(3, '0')} CLIENTE`);

interface Cenario {
  linhas: LinhaBruta[];
  avisos?: string[];
  /** Quem tem mensagem nossa na conversa aberta. */
  eu?: ReadonlySet<string>;
  /** Respostas especiais por nome. */
  respostas?: Record<string, RespostaConteudo>;
}

function prepararWhatsApp(c: Cenario) {
  const leituras: string[] = [];
  const pedidos: PedidoConteudo[] = [];
  const lerConversaFalso = async (p: PedidoConteudo): Promise<RespostaConteudo> => {
    pedidos.push(p);
    if (p.tipo !== 'lerConversa') return { ok: false, codigo: 'interno', erro: 'pedido inesperado' };
    leituras.push(p.nome);
    return c.respostas?.[p.nome] ?? { ok: true, mensagens: [{ de: 'cliente', texto: 'oi', quando: null }, ...(c.eu?.has(p.nome) ? [{ de: 'eu' as const, texto: 'olá', quando: null }] : [])] };
  };
  vi.mocked(pedirAoWhatsApp).mockImplementation(async (p: PedidoConteudo) => {
    if (p.tipo === 'verificar') return { ok: true, avisos: [] };
    if (p.tipo === 'varrer') return { ok: true, linhas: c.linhas, avisos: c.avisos ?? [] };
    return lerConversaFalso(p);
  });
  return { leituras, pedidos, lerConversaFalso };
}

async function montarVarredura(opc: { crm?: CrmPainel; pedir: (p: PedidoConteudo) => Promise<RespostaConteudo>; aoMudar?: () => Promise<void> }) {
  instalarChromeFalso();
  db = await abrirBanco(`conferencia-auto-076-${Date.now()}-${(n += 1)}`);
  el = document.createElement('div');
  document.body.append(el);
  raiz = createRoot(el);
  const dados: DadosLocais = { contatos: [], campanhas: [], envios: [], naoEnviar: [] };
  await act(async () => {
    raiz.render(
      createElement(Varredura, {
        db,
        dados,
        aoMudar: opc.aoMudar ?? (async () => undefined),
        aoContinuar: () => undefined,
        ...(opc.crm ? { crm: opc.crm } : {}),
        dependenciasConferir: { pedir: opc.pedir, esperar: async () => undefined, aleatorio: () => 0 },
      }),
    );
  });
}

const texto = () => (el.textContent ?? '').replace(/\s+/g, ' ');
const botao = (t: string) => [...el.querySelectorAll('button')].find((b) => (b.textContent ?? '').includes(t)) as HTMLButtonElement | undefined;
async function esperarAte(cond: () => boolean, ms = 4000) {
  const fim = Date.now() + ms;
  while (!cond() && Date.now() < fim) await act(async () => new Promise<void>((ok) => setTimeout(ok, 15)));
  if (!cond()) throw new Error(`não chegou lá: ${texto().slice(0, 400)}`);
}
async function varrer() {
  await act(async () => botao('Varrer conversas')!.click());
}

beforeEach(() => {
  localStorage.clear();
  reiniciarConferenciaAuto();
  liberar('campanha');
  liberar('conferencia');
  n = 0;
});
afterEach(async () => {
  await act(async () => raiz?.unmount());
  el?.remove();
  liberar('campanha');
  liberar('conferencia');
  vi.mocked(pedirAoWhatsApp).mockReset();
});

describe('aba Varredura: opção "Conferir automaticamente depois da varredura"', () => {
  it('vem LIGADA por padrão, com a frase que explica que só abre para ler, e guarda a escolha', async () => {
    const w = prepararWhatsApp({ linhas: [] });
    await montarVarredura({ pedir: w.lerConversaFalso });
    const caixa = [...el.querySelectorAll('label')].find((l) => (l.textContent ?? '').includes('Conferir automaticamente depois da varredura'))?.querySelector('input') as HTMLInputElement;
    expect(caixa.checked).toBe(true);
    expect(texto()).toContain('Só abre as conversas para ler: não escreve nem envia nada.');
    await act(async () => caixa.click());
    expect(caixa.checked).toBe(false);
    expect(localStorage.getItem('vitaZap:conferirAuto')).toBe('0');
  });
});

describe('dispara depois da varredura COMPLETA', () => {
  it('confere sozinha só os "a conferir" (cliente por último e sem outro sinal), abre cada um uma vez e mostra o resumo de uma linha', async () => {
    const w = prepararWhatsApp({
      linhas: [linha('Ana CLIENTE', { ultimaDeMim: true }), linha('Bia CLIENTE'), linha('Caio CLIENTE'), linha('Duda CLIENTE')],
      eu: new Set(['Bia CLIENTE']),
    });
    const aoMudar = vi.fn(async () => undefined);
    await montarVarredura({ pedir: w.lerConversaFalso, aoMudar });
    await varrer();
    await esperarAte(() => texto().includes('Conferidas 3 conversas'));
    expect(w.leituras.sort()).toEqual(['Bia CLIENTE', 'Caio CLIENTE', 'Duda CLIENTE']); // Ana já tem sinal na lista: não abre
    expect(texto()).toContain('Conferidas 3 conversas: 1 com mensagem sua (entraram), 2 sem mensagem sua (ficaram fora).');
    expect(w.pedidos.every((p) => p.tipo === 'lerConversa' && p.conferir === true)).toBe(true);
    const sinais = new Map((await listarConversasMinhas(db)).map((s) => [s.chave, s.temMensagemMinha]));
    expect([sinais.get(chaveContato('Bia CLIENTE')), sinais.get(chaveContato('Caio CLIENTE'))]).toEqual([true, false]);
    expect(aoMudar).toHaveBeenCalled(); // a Prévia e a triagem são reavaliadas
    expect(estadoConferenciaAuto().rodando).toBe(false);
  });

  it('o caso do dono: 39 "a conferir", 38 com mensagem dele e 1 que não deu para ler: "Conferidas 39 conversas: 38 com mensagem sua (entraram), 1 não deu para ler."', async () => {
    const todos = nomes(39);
    const w = prepararWhatsApp({
      linhas: todos.map((x) => linha(x)),
      eu: new Set(todos.slice(0, 38)),
      respostas: { [todos[38]]: { ok: true, mensagens: [] } }, // abriu e nada carregou, nem na segunda tentativa
    });
    await montarVarredura({ pedir: w.lerConversaFalso });
    await varrer();
    await esperarAte(() => texto().includes('Conferidas 39 conversas'));
    expect(texto()).toContain('Conferidas 39 conversas: 38 com mensagem sua (entraram), 1 não deu para ler.');
    expect(w.leituras.filter((x) => x === todos[38])).toHaveLength(2); // uma segunda tentativa, no fim
    expect((await listarConversasMinhas(db)).filter((s) => s.temMensagemMinha)).toHaveLength(38);
  });

  it('varredura INCOMPLETA (pausada ou parou antes do fim) não confere nada', async () => {
    for (const aviso of ['Varredura pausada pelo usuário.', 'A varredura parou antes do final da lista.']) {
      const w = prepararWhatsApp({ linhas: [linha('Bia CLIENTE')], avisos: [aviso] });
      await montarVarredura({ pedir: w.lerConversaFalso });
      await varrer();
      await esperarAte(() => !(botao('Varrendo') != null));
      await act(async () => new Promise<void>((ok) => setTimeout(ok, 40)));
      expect(w.leituras, aviso).toEqual([]);
      await act(async () => raiz.unmount());
      el.remove();
    }
  });

  it('opção desligada, ou "Só contatos com conversa já feita por mim" desligado: não confere', async () => {
    localStorage.setItem('vitaZap:conferirAuto', '0');
    let w = prepararWhatsApp({ linhas: [linha('Bia CLIENTE')] });
    await montarVarredura({ pedir: w.lerConversaFalso });
    await varrer();
    await act(async () => new Promise<void>((ok) => setTimeout(ok, 60)));
    expect(w.leituras).toEqual([]);
    await act(async () => raiz.unmount());
    el.remove();
    localStorage.setItem('vitaZap:conferirAuto', '1');
    localStorage.setItem('vitaZap:soComConversaMinha', '0');
    w = prepararWhatsApp({ linhas: [linha('Bia CLIENTE')] });
    await montarVarredura({ pedir: w.lerConversaFalso });
    await varrer();
    await act(async () => new Promise<void>((ok) => setTimeout(ok, 60)));
    expect(w.leituras).toEqual([]);
  });

  it('respeita a trava do WhatsApp: com campanha enviando não abre nada e diz o motivo', async () => {
    const w = prepararWhatsApp({ linhas: [linha('Bia CLIENTE')] });
    await montarVarredura({ pedir: w.lerConversaFalso });
    tentarTravar('campanha');
    await varrer();
    await esperarAte(() => texto().includes('Não conferi agora: uma campanha está enviando'));
    expect(w.leituras).toEqual([]);
  });

  it('limite de 60 por rodada: lê 60, oferece "Conferir os próximos 10" e o clique lê os 10 que faltam', async () => {
    const todos = nomes(70);
    const w = prepararWhatsApp({ linhas: todos.map((x) => linha(x)), eu: new Set(todos) });
    await montarVarredura({ pedir: w.lerConversaFalso });
    await varrer();
    await esperarAte(() => texto().includes('Conferidas 60 conversas'));
    expect(w.leituras).toHaveLength(60);
    await esperarAte(() => botao('Conferir os próximos 10') != null);
    await act(async () => botao('Conferir os próximos 10')!.click());
    await esperarAte(() => texto().includes('Conferidas 10 conversas'));
    expect(w.leituras).toHaveLength(70);
    expect(new Set(w.leituras).size).toBe(70); // ninguém aberto duas vezes
    expect(botao('Conferir os próximos')).toBeUndefined();
  });

  it('Parar: interrompe, guarda o que já conferiu e diz que parou a pedido', async () => {
    const todos = nomes(5);
    let solta!: () => void;
    const w = prepararWhatsApp({ linhas: todos.map((x) => linha(x)), eu: new Set(todos) });
    let primeira = true;
    await montarVarredura({
      pedir: async (p) => {
        if (primeira) {
          primeira = false;
          await new Promise<void>((ok) => (solta = ok));
        }
        return w.lerConversaFalso(p);
      },
    });
    await varrer();
    await esperarAte(() => texto().includes('Conferindo automaticamente 1 de 5'));
    expect(botao('Parar')).toBeDefined();
    await act(async () => botao('Parar')!.click());
    await act(async () => solta());
    await esperarAte(() => texto().includes('Parei a pedido seu.'));
    expect(w.leituras).toHaveLength(1);
    expect(texto()).toContain('Conferida 1 conversa: 1 com mensagem sua (entraram). Parei a pedido seu.');
    expect(await listarConversasMinhas(db)).toHaveLength(1);
    await esperarAte(() => botao('Conferir os próximos 4') != null); // dá para continuar
  });
});

describe('sinais extras: quem não precisa abrir conversa não é aberto', () => {
  const guardado = (leads: unknown): CrmPainel =>
    ({
      dados: dadosVazios(),
      agora: new Date(),
      repo: {
        carregar: async () => dadosVazios(),
        lerChave: async (k: string) => ({ [CHAVES_CRM.conta]: { usuario: { id: 1 } }, ...(leads as Record<string, unknown>) })[k],
        situacaoLembretes: async () => ({ ok: false as const, situacao: 'sem-login' as const }),
      },
      fazer: async () => undefined,
      recarregar: async () => undefined,
    }) as unknown as CrmPainel;

  it('tem lead no CRM por telefone, foi conferido antes com mensagem sua ou já está contatado pela equipe: não abre; conferência negativa válida também não', async () => {
    instalarChromeFalso();
    db = await abrirBanco(`conferencia-auto-076-sinais-${(n += 1)}`);
    const { salvarContatos } = await import('../src/shared/banco');
    const agora = new Date();
    const contatos = ['Lia CLIENTE', 'Mara CLIENTE', 'Nina CLIENTE', 'Olga CLIENTE'].map((nome) => ({ chave: chaveContato(nome), nome, rotuloData: '10/11/2026', ultimaConversa: '2026-11-10', revisarData: null, soNumero: false, pareceGrupo: false, temConversa: true, ultimaDeMim: false, duplicado: false, varridoEm: agora.toISOString() }));
    await salvarContatos(db, contatos);
    await salvarConversasMinhas(db, [
      { chave: chaveContato('Mara CLIENTE'), temMensagemMinha: true, conferidoEm: '2025-01-10T12:00:00.000Z' }, // positiva: permanente
      { chave: chaveContato('Nina CLIENTE'), temMensagemMinha: false, conferidoEm: new Date(agora.getTime() - 5 * 86_400_000).toISOString() }, // negativa válida: fora
    ]);
    const crm = guardado({ [CHAVES_CRM.vinculos]: {}, [CHAVES_CRM.leads]: {} });
    const dados = crm.dados!;
    dados.contatos = { x: { id: 'x', nome: 'Lia CLIENTE', aliases: [chaveContato('Lia CLIENTE')], telefone: '5584991112222', etiquetas: [], notas: [], criadoEm: 1, atualizadoEm: 1 } };
    const crmComLead = guardado({ [CHAVES_CRM.leads]: { '9': { lead: { telefone: '84991112222' }, em: 1 } } });
    (crmComLead as { dados: unknown }).dados = dados;
    const alvos = await alvosDaConferencia({ db, repo: crmComLead.repo, dadosCrm: dados, agora: () => agora });
    // Lia: lead por telefone; Mara: positiva; Nina: negativa válida (fora); só Olga sobra "a conferir"
    expect(alvos.map((a) => a.nome)).toEqual(['Olga CLIENTE']);
    // o mesmo lead, mas só com o NOME igual e telefone diferente: não conta
    const crmOutroTel = guardado({ [CHAVES_CRM.leads]: { '9': { lead: { telefone: '84990000000', titulo: 'Lia CLIENTE' }, em: 1 } } });
    const alvos2 = await alvosDaConferencia({ db, repo: crmOutroTel.repo, dadosCrm: dados, agora: () => agora });
    expect(alvos2.map((a) => a.nome).sort()).toEqual(['Lia CLIENTE', 'Olga CLIENTE']);
  });
});

describe('Prévia: o progresso da conferência automática também aparece lá, com Parar', () => {
  it('mostra "Conferindo automaticamente N de M", o botão Parar e, depois, o resumo', async () => {
    instalarChromeFalso();
    db = await abrirBanco(`conferencia-auto-076-previa-${(n += 1)}`);
    const { salvarContatos } = await import('../src/shared/banco');
    const lista = ['Ana CLIENTE', 'Bia CLIENTE'].map((nome) => ({ chave: chaveContato(nome), nome, rotuloData: '10/11/2026', ultimaConversa: '2026-11-10', revisarData: null, soNumero: false, pareceGrupo: false, temConversa: true, ultimaDeMim: false, duplicado: false, varridoEm: new Date().toISOString() }));
    await salvarContatos(db, lista);
    const dados: DadosLocais = { contatos: lista, campanhas: [], envios: [], naoEnviar: [] };
    el = document.createElement('div');
    document.body.append(el);
    raiz = createRoot(el);
    await act(async () => {
      raiz.render(createElement(Previa, { db, dados, crm: { dados: dadosVazios(), agora: new Date() } as unknown as CrmPainel, aoAprovar: async () => undefined }));
    });
    expect(texto()).toContain('2 para revisar');
    let solta!: () => void;
    const deps: DependenciasAuto = {
      db,
      dadosCrm: null,
      pedir: async (p) => {
        if (p.tipo === 'lerConversa' && p.nome === 'Ana CLIENTE') await new Promise<void>((ok) => (solta = ok));
        return { ok: true, mensagens: [{ de: 'eu', texto: 'oi', quando: null }] };
      },
      agora: () => new Date(),
      aleatorio: () => 0,
      esperar: async () => undefined,
    };
    const rodada = conferirAutomaticamente(deps, 'varredura');
    await esperarAte(() => texto().includes('Conferindo automaticamente 1 de 2: Ana CLIENTE'));
    expect(botao('Parar')).toBeDefined();
    expect([...el.querySelectorAll('button')].filter((b) => (b.textContent ?? '').includes('Conferir nas conversas')).every((b) => b.disabled)).toBe(true);
    await act(async () => solta());
    await act(async () => void (await rodada));
    await esperarAte(() => texto().includes('Conferidas 2 conversas: 2 com mensagem sua (entraram).'));
  });
});

describe('arquitetura: só leitura, sem timer novo, sem chamada ao CRM', () => {
  const ler = (f: string) => readFileSync(resolve(f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');

  it('os arquivos novos da conferência não têm timer, nem escrita no WhatsApp, nem chamada de rede', () => {
    for (const f of ['src/sidepanel/conferencia-automatica.ts', 'src/sidepanel/sinais-da-conversa.ts', 'src/shared/sinais-lead.ts', 'src/shared/etiquetas-crm.ts', 'src/sidepanel/ConferenciaAuto.tsx']) {
      const c = ler(f);
      expect(c, f).not.toMatch(/setInterval|setTimeout|requestAnimationFrame|requestIdleCallback|chrome\.alarms/);
      expect(c, f).not.toMatch(/\bfetch\(|XMLHttpRequest|sendMessage|catalogoTags|situacaoLembretes|leadDoContato|alterarEtiquetas/);
      expect(c, f).not.toMatch(/abrirEColar|colarAnexo|limparCaixa|execCommand|\.click\(/);
    }
  });

  it('a conferência só fala com o WhatsApp pelo pedido lerConversa e o orquestrador só chama o motor conferirConversas', () => {
    const motor = ler('src/sidepanel/conferir-conversas-motor.ts');
    expect(motor.match(/tipo:\s*'(\w+)'/g)).toEqual(["tipo: 'lerConversa'"]);
    const orq = ler('src/sidepanel/conferencia-automatica.ts');
    expect(orq).toMatch(/conferirConversas\(/);
    expect(orq).not.toMatch(/tipo:\s*'/);
  });

  it('quem dispara a conferência automática: o fim da varredura COMPLETA e o clique em "Conferir os próximos" (mais ninguém)', () => {
    const usos = ['Varredura.tsx', 'Previa.tsx', 'Hoje.tsx', 'App.tsx', 'Triagem.tsx', 'automaticos-motor.ts', 'followup-motor.ts', 'reativacao-motor.ts', 'executor.ts']
      .filter((f) => /conferirAutomaticamente\(/.test(ler(`src/sidepanel/${f}`)))
      .sort();
    expect(usos).toEqual(['Previa.tsx', 'Varredura.tsx']);
    const v = ler('src/sidepanel/Varredura.tsx');
    expect(v).toMatch(/if \(varreduraCompleta0( && !pausaPos\.current)?\) (void|await) iniciarConferencia\('varredura'\)/);
    expect(ler('src/sidepanel/Previa.tsx')).toMatch(/'proximos'/);
  });

  it('o painel do cliente só usa os métodos de etiqueta que já existiam (catalogoTags, leadDoContato, alterarEtiquetas) e nenhum timer', () => {
    const p = ler('src/content/crm/painel-cliente.ts');
    expect(p).not.toMatch(/setInterval|setTimeout|requestAnimationFrame/);
    const metodos = new Set([...p.matchAll(/\b(?:ctx\.leads\??|servico)\.(\w+)\(/g)].map((m) => m[1]));
    expect([...metodos].sort()).toEqual(['alterarEtiquetas', 'catalogoTags', 'leadDoContato']);
    expect(p).not.toMatch(/tasks\.|fetch\(/);
  });
});
