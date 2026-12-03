// @vitest-environment jsdom
//
// 0.7.80: EDITAR aba personalizada (pendente da auditoria da 0.7.79): renomear, trocar etiquetas e fases, cor e ordem, no mesmo painel de "Nova aba".
// Regras puras (validar, editar, mover) + o painel. Dados fictícios.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { abrirNovaAba, type ContextoAbas } from '../src/content/crm/painel-abas';
import { fecharPopover } from '../src/content/crm/popover';
import { editarAba, moverAba, novaAba, todasAsAbas, validarAba } from '../src/shared/crm-abas';
import { CONFIG_PADRAO, sanearDados } from '../src/shared/crm-store';
import type { AbaPersonalizada, ConfigCrm, Etiqueta } from '../src/shared/crm-tipos';

const abas = (): AbaPersonalizada[] => [
  { id: 'a1', nome: 'Padarias', etiquetas: ['e1'], fases: [] },
  { id: 'a2', nome: 'Quentes', etiquetas: [], fases: ['negociando'], cor: '#c62828' },
  { id: 'a3', nome: 'Mercados', etiquetas: ['e2'], fases: ['novo'] },
];
const cfg = (a: AbaPersonalizada[] = abas()): ConfigCrm => ({ ...CONFIG_PADRAO, abasPersonalizadas: a });

describe('regras puras', () => {
  it('validarAba: nome, ao menos uma etiqueta ou fase, nome repetido (a própria aba pode manter o nome) e limite só ao criar', () => {
    const c = cfg();
    expect(validarAba(c, { nome: ' ', etiquetas: ['e1'], fases: [] })).toBe('Dê um nome à aba.');
    expect(validarAba(c, { nome: 'Nova', etiquetas: [], fases: [] })).toBe('Marque ao menos uma etiqueta ou fase.');
    expect(validarAba(c, { nome: 'padarias', etiquetas: ['e1'], fases: [] })).toBe('Já existe uma aba com esse nome.');
    expect(validarAba(c, { nome: 'padarias', etiquetas: ['e1'], fases: [] }, 'a1')).toBeNull(); // a própria aba
    expect(validarAba(c, { nome: 'Quentes', etiquetas: ['e1'], fases: [] }, 'a1')).toBe('Já existe uma aba com esse nome.'); // o de outra
    expect(validarAba(c, { nome: 'Todas', etiquetas: ['e1'], fases: [] }, 'a1')).toBe('Já existe uma aba com esse nome.'); // aba fixa
    const trinta = Array.from({ length: 30 }, (_, i) => ({ id: `x${i}`, nome: `Aba ${i}`, etiquetas: ['e1'], fases: [] }));
    expect(validarAba(cfg(trinta), { nome: 'Mais uma', etiquetas: ['e1'], fases: [] })).toMatch(/Limite de 30/);
    expect(validarAba(cfg(trinta), { nome: 'Aba 3', etiquetas: ['e1'], fases: [] }, 'x3')).toBeNull(); // editar não esbarra no limite
  });

  it('editarAba troca nome, etiquetas, fases e cor e mantém id e posição; cor inválida ou vazia tira a cor', () => {
    const r = editarAba(abas(), 'a2', { nome: ' Muito quentes ', etiquetas: ['e1', 'e2'], fases: ['fechado'], cor: '#0288d1' });
    expect(r.map((a) => a.id)).toEqual(['a1', 'a2', 'a3']);
    expect(r[1]).toEqual({ id: 'a2', nome: 'Muito quentes', etiquetas: ['e1', 'e2'], fases: ['fechado'], cor: '#0288d1' });
    expect(r[0]).toEqual(abas()[0]);
    expect(editarAba(abas(), 'a2', { nome: 'Quentes', etiquetas: [], fases: ['negociando'], cor: null })[1]).not.toHaveProperty('cor');
    expect(editarAba(abas(), 'a2', { nome: 'Quentes', etiquetas: [], fases: ['negociando'], cor: 'vermelho' })[1]).not.toHaveProperty('cor');
  });

  it('moverAba sobe e desce; nas pontas não faz nada; a ordem da barra acompanha', () => {
    expect(moverAba(abas(), 'a3', -1).map((a) => a.id)).toEqual(['a1', 'a3', 'a2']);
    expect(moverAba(abas(), 'a1', 1).map((a) => a.id)).toEqual(['a2', 'a1', 'a3']);
    expect(moverAba(abas(), 'a1', -1).map((a) => a.id)).toEqual(['a1', 'a2', 'a3']);
    expect(moverAba(abas(), 'a3', 1).map((a) => a.id)).toEqual(['a1', 'a2', 'a3']);
    expect(moverAba(abas(), 'nao-existe', 1)).toHaveLength(3);
    const ids = todasAsAbas(cfg(moverAba(abas(), 'a3', -1))).filter((a) => a.tipo === 'personalizada').map((a) => a.rotulo);
    expect(ids).toEqual(['Padarias', 'Mercados', 'Quentes']);
    expect(todasAsAbas(cfg()).find((a) => a.rotulo === 'Quentes')?.cor).toBe('#c62828'); // a cor chega à barra
  });

  it('a configuração guardada mantém a cor (e descarta cor inválida)', () => {
    const d = sanearDados({ config: { abasPersonalizadas: [{ id: 'a', nome: 'X', etiquetas: [], fases: ['novo'], cor: '#112233' }, { id: 'b', nome: 'Y', etiquetas: [], fases: ['novo'], cor: 'azul' }] } });
    expect(d.config?.abasPersonalizadas?.map((a) => a.cor)).toEqual(['#112233', undefined]);
    expect(novaAba('z', { nome: 'Z', etiquetas: [], fases: ['novo'], cor: '#abcdef' }).cor).toBe('#abcdef');
  });
});

describe('painel "Nova aba" que também edita', () => {
  let config: ConfigCrm;
  const etiquetas: Etiqueta[] = [{ id: 'e1', nome: 'Padaria', cor: '#00a884' }, { id: 'e2', nome: 'Mercado', cor: '#0288d1' }];
  const chamadas: string[] = [];
  const ctx = (): ContextoAbas => ({
    config: () => config,
    etiquetas: () => etiquetas,
    criarAba: (a) => {
      const erro = validarAba(config, a);
      if (!erro) config = { ...config, abasPersonalizadas: [...(config.abasPersonalizadas ?? []), novaAba(`n${(config.abasPersonalizadas ?? []).length}`, a)] };
      chamadas.push(`criar:${a.nome}`);
      return erro;
    },
    editarAba: (id, a) => {
      const erro = validarAba(config, a, id);
      if (!erro) config = { ...config, abasPersonalizadas: editarAba(config.abasPersonalizadas ?? [], id, a) };
      chamadas.push(`editar:${id}`);
      return erro;
    },
    moverAba: (id, d) => {
      config = { ...config, abasPersonalizadas: moverAba(config.abasPersonalizadas ?? [], id, d) };
      chamadas.push(`mover:${id}:${d}`);
    },
    excluirAba: (id) => {
      config = { ...config, abasPersonalizadas: (config.abasPersonalizadas ?? []).filter((a) => a.id !== id) };
    },
    escolherDias: () => undefined,
    alternarGrupos: () => undefined,
    alternarAbaVisivel: () => undefined,
    contagens: () => ({}),
  });
  const overlay = (): ShadowRoot => document.getElementById('vita-zap-overlay')!.shadowRoot!;
  const botao = (t: string): HTMLButtonElement => [...overlay().querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === t) as HTMLButtonElement;
  const linha = (nome: string) => overlay().querySelector(`[data-aba-propria="${nome}"]`) as HTMLElement;
  const nomes = () => [...overlay().querySelectorAll('[data-aba-propria]')].map((e) => e.getAttribute('data-aba-propria'));

  beforeEach(() => {
    config = cfg();
    chamadas.length = 0;
    document.body.innerHTML = '<button id="ancora">+</button>';
    abrirNovaAba(document.getElementById('ancora')!, ctx());
  });
  afterEach(() => fecharPopover());

  it('Editar carrega nome, etiquetas, fases e cor; Salvar troca tudo na MESMA aba (sem criar outra)', () => {
    (linha('Quentes').querySelector('[data-editar-aba]') as HTMLButtonElement).click();
    const campo = overlay().querySelector('input[aria-label="Nome da aba"]') as HTMLInputElement;
    expect(campo.value).toBe('Quentes');
    expect(overlay().textContent).toContain('Editando a aba');
    expect([...overlay().querySelectorAll('.chip.ativo')].map((c) => c.textContent)).toEqual(['Negociando']);
    expect(overlay().querySelector('[data-cor-aba="#c62828"]')?.className).toContain('sel');
    campo.value = 'Quentes de Natal';
    botao('Padaria').click();
    (overlay().querySelector('[data-cor-aba="#0288d1"]') as HTMLButtonElement).click();
    (overlay().querySelector('input[aria-label="Nome da aba"]') as HTMLInputElement).value = 'Quentes de Natal';
    botao('Salvar alterações').click();
    expect(config.abasPersonalizadas).toHaveLength(3);
    expect(config.abasPersonalizadas?.find((a) => a.id === 'a2')).toEqual({ id: 'a2', nome: 'Quentes de Natal', etiquetas: ['e1'], fases: ['negociando'], cor: '#0288d1' });
    expect(overlay().textContent).toContain('Aba salva.');
    expect(botao('Criar aba')).toBeDefined(); // voltou ao modo "criar"
  });

  it('Editar com erro (nome de outra aba) mostra o motivo e não grava; Cancelar edição limpa o formulário', () => {
    (linha('Quentes').querySelector('[data-editar-aba]') as HTMLButtonElement).click();
    (overlay().querySelector('input[aria-label="Nome da aba"]') as HTMLInputElement).value = 'Padarias';
    botao('Salvar alterações').click();
    expect(overlay().textContent).toContain('Já existe uma aba com esse nome.');
    expect(config.abasPersonalizadas?.find((a) => a.id === 'a2')?.nome).toBe('Quentes');
    botao('Cancelar edição').click();
    expect((overlay().querySelector('input[aria-label="Nome da aba"]') as HTMLInputElement).value).toBe('');
    expect(overlay().textContent).not.toContain('Editando a aba');
  });

  it('Subir e Descer mudam a ordem; os botões das pontas ficam desligados', () => {
    expect((linha('Padarias').querySelector('[data-subir-aba]') as HTMLButtonElement).disabled).toBe(true);
    expect((linha('Mercados').querySelector('[data-descer-aba]') as HTMLButtonElement).disabled).toBe(true);
    (linha('Mercados').querySelector('[data-subir-aba]') as HTMLButtonElement).click();
    expect(nomes()).toEqual(['Padarias', 'Mercados', 'Quentes']);
    (linha('Padarias').querySelector('[data-descer-aba]') as HTMLButtonElement).click();
    expect(nomes()).toEqual(['Mercados', 'Padarias', 'Quentes']);
    expect(chamadas).toEqual(['mover:a3:-1', 'mover:a1:1']);
  });

  it('criar uma aba nova continua igual (com cor opcional) e a lista mostra a cor de cada aba', () => {
    expect(linha('Quentes').querySelector('.fase')?.getAttribute('style')).toContain('#c62828');
    expect(linha('Padarias').querySelector('.fase')).toBeNull();
    (overlay().querySelector('input[aria-label="Nome da aba"]') as HTMLInputElement).value = 'Atacado';
    botao('Mercado').click();
    (overlay().querySelector('[data-cor-aba="#8e24aa"]') as HTMLButtonElement).click();
    botao('Criar aba').click();
    expect(config.abasPersonalizadas?.at(-1)).toMatchObject({ nome: 'Atacado', etiquetas: ['e2'], cor: '#8e24aa' });
    expect(chamadas).toContain('criar:Atacado');
  });
});
