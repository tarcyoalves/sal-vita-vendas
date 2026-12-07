// @vitest-environment jsdom
//
// 0.7.80: telefone descoberto sozinho. (a) o `data-id` das mensagens (só @c.us; @lid e grupo @g.us não são telefone); (b) sem número ali, "Dados do contato" é aberto
// no máximo 1 vez por contato a cada 7 dias, nunca com envio/varredura/conferência/triagem usando o WhatsApp e nunca com o atendente digitando; (c) o telefone novo
// NUNCA vincula o lead sem perguntar ("Lead encontrado: TÍTULO. Vincular?" [Vincular] [Não]); sem lead: "Criar lead" já com o telefone. Dados fictícios.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { iniciarCrm, type ControladorCrm } from '../src/content/crm';
import { TelefoneAutomatico } from '../src/content/crm/telefone-automatico';
import { limparAvisos } from '../src/content/crm/ui';
import { esquecerOcupacao, marcarOcupado } from '../src/content/ocupacao';
import { CHAVES_CRM } from '../src/shared/crm-remoto';
import { dadosVazios } from '../src/shared/crm-store';
import { telefoneDoJid } from '../src/shared/telefone';
import { JANELA_DADOS_MS, marcarLeitura, marcarNaoVincular, marcarSucesso, normalizarMapaTelefone, podeAbrirDados, vinculaSemPerguntar } from '../src/shared/telefone-auto';
import { criarRepositorioCRM } from '../src/shared/repositorio-crm';
import { RepositorioLocal } from '../src/shared/repositorio-local';
import { ServicoCrm } from '../src/shared/servico-crm';
import { instalarChromeFalso, type ChromeFalso } from './ajuda/chrome-falso';
import { BASE, criarCrmFalso, EMAIL, SENHA, task, type CrmFalso } from './ajuda/crm-falso';
import { contato, contatoLegado, gravadoPorNome, porId } from './ajuda/fabrica';
import { montarWhatsApp } from './ajuda/whatsapp-falso';

const AGORA = new Date('2026-12-03T15:00:00Z');
const DIA = 86_400_000;

describe('regras puras', () => {
  it('só @c.us é telefone: @lid, grupo (@g.us) e lixo não', () => {
    expect(telefoneDoJid('false_5584999990000@c.us_3EB0AAA')).toBe('5584999990000');
    expect(telefoneDoJid('true_5584999990000@c.us_3EB0AAA')).toBe('5584999990000');
    expect(telefoneDoJid('false_123456789012345@lid_ABC')).toBeNull();
    expect(telefoneDoJid('false_120363025246125486@g.us_ABC')).toBeNull();
    expect(telefoneDoJid('')).toBeNull();
  });

  it('abrir os Dados: 1 vez a cada 7 dias por contato; passou 7 dias, pode; relógio que voltou conta como recente', () => {
    const t0 = Date.parse('2026-12-03T15:00:00Z');
    let m = {};
    expect(podeAbrirDados(m, 'ana', t0)).toBe(true);
    m = marcarLeitura(m, 'ana', t0);
    // 0.7.83: antes de saber o resultado vale como falha (1 dia); só leitura com SUCESSO vale 7 dias.
    expect(podeAbrirDados(m, 'ana', t0 + 0.5 * DIA)).toBe(false);
    expect(podeAbrirDados(m, 'ana', t0 + 1 * DIA)).toBe(true);
    m = marcarSucesso(m, 'ana', t0);
    expect(podeAbrirDados(m, 'ana', t0 + 6 * DIA)).toBe(false);
    expect(podeAbrirDados(m, 'ana', t0 + 7 * DIA)).toBe(true);
    expect(podeAbrirDados(m, 'ana', t0 - 3_600_000)).toBe(false);
    expect(podeAbrirDados(m, 'bia', t0)).toBe(true); // outro contato
    expect(JANELA_DADOS_MS).toBe(7 * DIA);
  });

  it('o mapa guardado é saneado e apara o que passou de 7 dias, mas guarda o "Não" para sempre', () => {
    const t0 = Date.parse('2026-12-03T15:00:00Z');
    let m = marcarLeitura({}, 'velha', t0 - 10 * DIA);
    m = marcarNaoVincular(m, 'recusada', t0);
    m = marcarLeitura(m, 'nova', t0);
    expect(Object.keys(m).sort()).toEqual(['nova', 'recusada']);
    expect(normalizarMapaTelefone({ a: { em: 5 }, b: 'lixo', c: {}, d: { naoVincular: true } })).toEqual({ a: { em: 5 }, d: { naoVincular: true } });
    expect(normalizarMapaTelefone(null)).toEqual({});
  });

  it('só vincula sem perguntar quem já tinha o telefone de antes (sem origem) ou digitado à mão', () => {
    expect(vinculaSemPerguntar(undefined)).toBe(false);
    expect(vinculaSemPerguntar({ telefone: undefined })).toBe(false);
    expect(vinculaSemPerguntar({ telefone: '5584999990000', telefoneOrigem: 'automatico' })).toBe(false);
    expect(vinculaSemPerguntar({ telefone: '5584999990000', telefoneOrigem: 'manual' })).toBe(true);
    expect(vinculaSemPerguntar({ telefone: '5584999990000' })).toBe(true);
  });
});

describe('abrir "Dados do contato" só nas condições certas', () => {
  let t = AGORA.getTime();
  const armazem = new Map<string, unknown>();
  let lidos: number;
  const estadoFalso = (contatos = {}) => ({ dados: { ...dadosVazios(), contatos }, repo: { lerChave: async (k: string) => armazem.get(k), gravarChave: async (k: string, v: unknown) => void armazem.set(k, JSON.parse(JSON.stringify(v))) } }) as never;
  const novo = () => new TelefoneAutomatico({ estado: estadoFalso(), agora: () => t, lerDados: async () => { lidos += 1; return '5584999990000'; }, aoMudar: () => undefined, esperaMs: 2500 });
  const ref = { nome: 'Ana Souza Cliente' };
  const passar = async (ms: number) => {
    t += ms;
    await new Promise((r) => setTimeout(r, 5));
  };

  beforeEach(() => {
    t = AGORA.getTime();
    armazem.clear();
    lidos = 0;
    esquecerOcupacao();
    montarWhatsApp([{ nome: 'Ana Souza Cliente', data: '11:40', previa: 'x' }], 'Ana Souza Cliente');
  });

  it('lê uma vez, depois de a conversa ficar aberta um instante; não repete na mesma conversa nem em outra janela de 7 dias', async () => {
    const a = novo();
    a.atualizar(ref);
    await passar(100);
    expect(lidos).toBe(0); // as mensagens ainda estão chegando
    await passar(2600);
    a.atualizar(ref);
    await passar(10);
    expect(lidos).toBe(1);
    a.atualizar(ref);
    await passar(10);
    expect(lidos).toBe(1);
    expect((armazem.get(CHAVES_CRM.telefoneLido) as Record<string, { em: number }>)['ana souza cliente']?.em).toBeGreaterThan(0);
    // painel fechou e abriu de novo (objeto novo): o mapa guardado impede de abrir antes de 7 dias
    a.parar();
    const b = novo();
    await passar(50);
    b.atualizar(ref);
    await passar(2600);
    b.atualizar(ref);
    await passar(10);
    expect(lidos).toBe(1);
    b.parar();
    await passar(7 * DIA);
    const c = novo();
    await passar(50);
    c.atualizar(ref);
    await passar(2600);
    c.atualizar(ref);
    await passar(10);
    expect(lidos).toBe(2);
    c.parar();
  });

  it('não lê se já há telefone, se o contato é pessoal (sem CLIENTE e sem anotação) ou se a conversa mudou', async () => {
    const a = novo();
    a.atualizar({ nome: 'Ana Souza Cliente', telefone: '5584999990000' });
    await passar(2600);
    a.atualizar({ nome: 'Ana Souza Cliente', telefone: '5584999990000' });
    await passar(10);
    expect(lidos).toBe(0);
    a.atualizar({ nome: 'Tio João' });
    await passar(2600);
    a.atualizar({ nome: 'Tio João' });
    await passar(10);
    expect(lidos).toBe(0);
    a.parar();
  });

  it('contato pessoal que o atendente já anotou conta como importante', async () => {
    const e = estadoFalso(porId(contato('Tio João')));
    const a = new TelefoneAutomatico({ estado: e, agora: () => t, lerDados: async () => { lidos += 1; return null; }, aoMudar: () => undefined, esperaMs: 100 });
    a.atualizar({ nome: 'Tio João' });
    await passar(150);
    a.atualizar({ nome: 'Tio João' });
    await passar(10);
    expect(lidos).toBe(1);
    a.parar();
  });

  it('espera quando há operação longa (envio, varredura, conferência, triagem) e por 3 minutos depois dela', async () => {
    const a = novo();
    marcarOcupado(true, t);
    a.atualizar(ref);
    await passar(2600);
    a.atualizar(ref);
    await passar(10);
    expect(lidos).toBe(0);
    marcarOcupado(false, t);
    await passar(60_000);
    a.atualizar(ref);
    await passar(10);
    expect(lidos).toBe(0);
    await passar(3 * 60_000);
    a.atualizar(ref);
    await passar(10);
    expect(lidos).toBe(1);
    a.parar();
  });

  it('espera quando o painel está segurando o WhatsApp (campanha, follow-up, etc.)', async () => {
    armazem.set(CHAVES_CRM.travaPainel, { dono: 'campanha', em: t });
    const a = novo();
    await passar(20);
    a.atualizar(ref);
    await passar(2600);
    a.atualizar(ref);
    await passar(10);
    expect(lidos).toBe(0);
    a.parar();
  });

  it('não lê enquanto o atendente digita (texto na caixa ou tecla nos últimos 5 s)', async () => {
    const a = novo();
    (document.querySelector('[contenteditable]') as HTMLElement).textContent = 'Oi, tudo b';
    a.atualizar(ref);
    await passar(2600);
    a.atualizar(ref);
    await passar(10);
    expect(lidos).toBe(0);
    (document.querySelector('[contenteditable]') as HTMLElement).textContent = '';
    document.dispatchEvent(new Event('input'));
    await passar(10);
    a.atualizar(ref);
    await passar(10);
    expect(lidos).toBe(0);
    await passar(5200);
    a.atualizar(ref);
    await passar(10);
    expect(lidos).toBe(1);
    a.parar();
  });
});

describe('lead achado pelo telefone: pergunta, nunca vincula sozinho', () => {
  let ctrl: ControladorCrm | null = null;
  let chrome: ChromeFalso;
  let crm: CrmFalso;
  let servico: ServicoCrm;
  let repo: ReturnType<typeof criarRepositorioCRM>;
  const faixa = (): ShadowRoot | null => document.getElementById('vita-zap-lead')?.shadowRoot ?? null;
  const textoFaixa = (): string => faixa()?.textContent ?? '';
  const overlay = (): ShadowRoot => document.getElementById('vita-zap-overlay')!.shadowRoot!;
  const vinculos = () => (chrome.dados.get('vz.crm.vinculos') ?? {}) as Record<string, number>;

  async function iniciar(inicial: Record<string, unknown> = {}, leads = true): Promise<void> {
    chrome = instalarChromeFalso({ 'vz.config': { barraSuperior: false }, ...inicial });
    crm = criarCrmFalso(leads ? [task({ id: 1, title: 'Padaria da Ana', phone: '84999990000' })] : [], () => AGORA.getTime());
    const local = new RepositorioLocal();
    servico = new ServicoCrm(local, crm.transporte);
    repo = criarRepositorioCRM(local, servico);
    montarWhatsApp([{ nome: 'Ana Souza Cliente', data: '11:40', previa: 'Quanto fica?' }], 'Ana Souza Cliente'); // as mensagens têm o telefone 5584999990000
    await servico.definirUrl(BASE);
    expect((await servico.entrar(EMAIL, SENHA)).ok).toBe(true);
    ctrl = await iniciarCrm({ agora: () => AGORA, periodicoMs: 0, repositorio: repo });
  }

  beforeEach(() => {
    limparAvisos();
    esquecerOcupacao();
  });
  afterEach(() => {
    ctrl?.parar();
    ctrl = null;
  });

  it('1 lead com o telefone: mostra "Lead encontrado: TÍTULO. Vincular?" e NÃO vincula; [Vincular] liga; o vínculo fica gravado', async () => {
    await iniciar();
    await vi.waitFor(() => expect(textoFaixa()).toContain('Lead encontrado: Padaria da Ana.'));
    expect(textoFaixa()).toContain('Vincular?');
    expect(vinculos()).toEqual({});
    expect(crm.chamadas('tasks.findForWhatsapp')).toHaveLength(1);
    (faixa()!.querySelector('[data-vincular-sugerido]') as HTMLButtonElement).click();
    await vi.waitFor(() => expect(textoFaixa()).toContain('Lead: Padaria da Ana'));
    expect(Object.values(vinculos())).toContain(1);
  });

  it('[Não]: some a pergunta, continua sem vínculo e NÃO pergunta de novo nem depois de reabrir', async () => {
    await iniciar();
    await vi.waitFor(() => expect(textoFaixa()).toContain('Lead encontrado'));
    (faixa()!.querySelector('[data-recusar-sugerido]') as HTMLButtonElement).click();
    await vi.waitFor(() => expect(textoFaixa()).toContain('Sem lead no CRM'));
    expect(textoFaixa()).toContain('Criar lead');
    expect(vinculos()).toEqual({});
    expect((chrome.dados.get(CHAVES_CRM.telefoneLido) as Record<string, { naoVincular?: boolean }>)['ana souza cliente']?.naoVincular).toBe(true);
    ctrl?.parar();
    document.getElementById('vita-zap-lead')?.remove();
    ctrl = await iniciarCrm({ agora: () => AGORA, periodicoMs: 0, repositorio: repo });
    await vi.waitFor(() => expect(textoFaixa()).toContain('Sem lead no CRM'));
    expect(textoFaixa()).not.toContain('Lead encontrado');
    expect(vinculos()).toEqual({});
  });

  it('nenhum lead com o telefone: "Criar lead" já vem com o telefone preenchido', async () => {
    await iniciar({}, false);
    await vi.waitFor(() => expect(textoFaixa()).toContain('Sem lead no CRM'));
    const criar = [...faixa()!.querySelectorAll('button')].find((b) => b.textContent === 'Criar lead') as HTMLButtonElement;
    criar.click();
    const campos = overlay().querySelectorAll<HTMLInputElement>('input');
    expect(campos[1]!.value).toBe('5584999990000');
  });

  it('telefone guardado de antes da 0.7.80 (sem origem): continua vinculando sozinho, como antes', async () => {
    await iniciar({ 'vz.contatos': porId(contatoLegado()) });
    await vi.waitFor(() => expect(textoFaixa()).toContain('Lead: Padaria da Ana'));
    expect(textoFaixa()).not.toContain('Lead encontrado');
  });

  it('o telefone lido entra no contato com origem "automatico" (e telefone digitado vira "manual")', async () => {
    await iniciar({ 'vz.contatos': porId(contato('Ana Souza Cliente')) });
    await vi.waitFor(() => expect(gravadoPorNome(chrome, 'Ana Souza Cliente')?.telefone).toBe('5584999990000'));
    expect(gravadoPorNome(chrome, 'Ana Souza Cliente')?.telefoneOrigem).toBe('automatico');
    const id = gravadoPorNome(chrome, 'Ana Souza Cliente')!.id;
    await repo.vincular(id, { telefone: '84 99999-0000' });
    expect(gravadoPorNome(chrome, 'Ana Souza Cliente')?.telefoneOrigem).toBe('manual');
  });
});
