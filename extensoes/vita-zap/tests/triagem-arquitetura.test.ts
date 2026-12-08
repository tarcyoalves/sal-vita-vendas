// Teste de CÓDIGO-FONTE da Triagem (0.7.75): a camada 1 não abre conversa nem fala com a IA; a camada 2 só LÊ conversa e fala com a IA
// pelo contrato LeadsCRM, sob clique; uma única consulta ao CRM por varredura/Atualizar; sem timer novo; nada de caminho de envio.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { METODOS_LEADS } from '../src/shared/leads';
import { ROTULO_DONO } from '../src/sidepanel/trava-whatsapp';

const RAIZ = join(__dirname, '..');
const ler = (rel: string) => readFileSync(join(RAIZ, rel), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');

const NOVOS = ['src/shared/triagem.ts', 'src/shared/triagem-estado.ts', 'src/shared/triagem-acoes.ts', 'src/shared/servico-triagem.ts', 'src/sidepanel/triagem-motor.ts', 'src/sidepanel/Triagem.tsx'];

describe('a Triagem não tem caminho de envio nem de clique', () => {
  it('nenhum arquivo novo pede abrirEColar nem toca em clique, teclado, DOM do WhatsApp ou rede', () => {
    for (const f of NOVOS) {
      const c = ler(f);
      expect(c, f).not.toMatch(/abrirEColar|envioAutomatico|\.click\(|dispatchEvent|KeyboardEvent|MouseEvent|document\.|fetch\(|XMLHttpRequest|api\/trpc/);
    }
  });

  it('o único pedido ao WhatsApp é lerConversa (só leitura)', () => {
    const PEDIDOS = ['verificar', 'varrer', 'abrirEColar', 'abrirPorTelefone', 'limparCaixa', 'pararObservacao', 'pararVarredura', 'batimento', 'consultarEnvio', 'lerConversa', 'diagnosticarRodape', 'colarAnexo'];
    const usados = NOVOS.flatMap((f) => [...ler(f).matchAll(/tipo: '(\w+)'/g)].map((m) => m[1])).filter((t) => PEDIDOS.includes(t));
    expect([...new Set(usados)]).toEqual(['lerConversa']);
    expect(ler('src/sidepanel/triagem-motor.ts')).toMatch(/tipo: 'lerConversa'/);
  });

  it('"Abrir conversa" usa o abrir que não cola nada (sem rascunho)', () => {
    const c = ler('src/sidepanel/Triagem.tsx');
    expect(c).toMatch(/abrirConversaNoWhatsApp\(crm\.repo, \{ nome: i\.nome/);
    expect(c).not.toMatch(/rascunho/);
  });
});

describe('a camada 1 é local; a IA só entra sob pedido', () => {
  it('as regras puras não importam rede, IA, chrome nem banco', () => {
    for (const f of ['src/shared/triagem.ts', 'src/shared/triagem-estado.ts']) {
      const c = ler(f);
      expect(c, f).not.toMatch(/chrome\.|indexedDB|\bawait\b|\bfetch\b|setTimeout|setInterval|Math\.random|Date\.now\(\)|new Date\(\)/);
      expect(c, f).not.toMatch(/from '\.\/(banco|servico-crm|leads|crm-rede|servico-triagem)'/);
    }
  });

  it('a IA só é chamada pelo motor da camada 2 (triarConversa), nunca por montarTriagem nem pela varredura', () => {
    const motor = ler('src/sidepanel/triagem-motor.ts');
    expect((motor.match(/triarConversa\(/g) ?? []).length).toBe(1);
    expect(motor).toMatch(/ia: Pick<LeadsCRM, 'triarConversa'>/);
    const montar = motor.slice(motor.indexOf('export async function montarTriagem'), motor.indexOf('export interface DependenciasAnalise'));
    expect(montar).not.toMatch(/triarConversa|situacaoLembretes|pedir\(/);
    for (const f of ['src/sidepanel/Varredura.tsx', 'src/sidepanel/Hoje.tsx']) expect(ler(f), f).not.toMatch(/triarConversa|MotorTriagemIa/);
  });

  it('o botão da IA só existe nos grupos "Cliente esperando" e "Negociação parada"', () => {
    expect(ler('src/shared/triagem-estado.ts')).toMatch(/GRUPOS_COM_IA = \['esperando', 'parada'\] as const/);
    expect(ler('src/sidepanel/Triagem.tsx')).toMatch(/\(GRUPOS_COM_IA as readonly string\[\]\)\.includes\(g\)/);
  });

  it('o WhatsApp é uma coisa de cada vez: o painel pega a trava "triagem" e a solta no fim (try/finally)', () => {
    const c = ler('src/sidepanel/Triagem.tsx');
    expect(c).toMatch(/tentarTravar\('triagem'\)/);
    expect(c).toMatch(/finally \{[^}]*liberar\('triagem'\)/);
    expect(ROTULO_DONO.triagem).toMatch(/triagem/);
  });
});

describe('uma única consulta ao CRM por varredura completa ou por Atualizar', () => {
  it('só `atualizarCrmDaTriagem` chama situacaoLembretes, uma vez', () => {
    const motor = ler('src/sidepanel/triagem-motor.ts');
    expect((motor.match(/situacaoLembretes\(/g) ?? []).length).toBe(1);
    for (const f of ['src/sidepanel/Triagem.tsx', 'src/sidepanel/Varredura.tsx', 'src/sidepanel/Hoje.tsx', 'src/shared/triagem.ts', 'src/shared/triagem-acoes.ts']) expect(ler(f), f).not.toMatch(/situacaoLembretes\(/);
  });

  it('quem chama atualizarCrmDaTriagem: o clique em "Atualizar" e o fim da varredura COMPLETA, e mais ninguém', () => {
    const usos = ['src/sidepanel/Triagem.tsx', 'src/sidepanel/Varredura.tsx', 'src/sidepanel/Hoje.tsx', 'src/sidepanel/App.tsx', 'src/background/crm-sync.ts', 'src/sidepanel/automaticos-motor.ts']
      .filter((f) => /atualizarCrmDaTriagem\(/.test(ler(f)))
      .sort();
    expect(usos).toEqual(['src/sidepanel/Triagem.tsx', 'src/sidepanel/Varredura.tsx']);
    const v = ler('src/sidepanel/Varredura.tsx');
    expect(v).toMatch(/if \(completa\) await atualizarCrmDaTriagem/);
    expect(v).toMatch(/prepararTriagem\(crm, varreduraCompleta\(r\.avisos \?\? \[\]\)\)/);
    const t = ler('src/sidepanel/Triagem.tsx');
    const dentro = t.slice(t.indexOf('async function atualizar()'), t.indexOf('const bloqueadoPor'));
    expect(dentro).toMatch(/atualizarCrmDaTriagem\(db, crm\.repo/);
    expect(t).toMatch(/onClick=\{\(\) => void atualizar\(\)\}/);
    expect((t.match(/atualizarCrmDaTriagem\(/g) ?? []).length).toBe(1);
  });

  it('o contrato com o servidor: nomes dos procedimentos e os métodos do LeadsCRM', () => {
    const s = ler('src/shared/servico-triagem.ts');
    expect(s).toMatch(/consultar<unknown>\('zapCrm\.situacaoLembretes'\)/);
    expect(s).toMatch(/alterar<unknown>\('zapIa\.triarConversa', entrada\)/);
    expect(METODOS_LEADS).toContain('situacaoLembretes');
    expect(METODOS_LEADS).toContain('triarConversa');
  });
});

describe('sem timer novo', () => {
  it('nenhum setInterval; setTimeout só na espera humana entre conversas (injetável), nunca em polling', () => {
    for (const f of NOVOS) expect(ler(f), f).not.toMatch(/setInterval|requestAnimationFrame|chrome\.alarms/);
    const comTimeout = NOVOS.filter((f) => /setTimeout/.test(ler(f)));
    expect(comTimeout).toEqual(['src/sidepanel/Triagem.tsx']);
    expect((ler('src/sidepanel/Triagem.tsx').match(/setTimeout/g) ?? []).length).toBe(1);
    expect(ler('src/sidepanel/Triagem.tsx')).toMatch(/esperar \?\? \(\(ms\) => new Promise\(\(r\) => setTimeout\(r, ms\)\)\)/);
    // o service worker não ganhou nada: nenhuma referência à triagem lá
    expect(ler('src/background/crm-sync.ts')).not.toMatch(/triagem/i);
  });

  it('o painel não recalcula a triagem por relógio: só ao abrir a aba, quando o CRM local muda ou os ajustes mudam', () => {
    const t = ler('src/sidepanel/Triagem.tsx');
    expect(t).toMatch(/\}, \[recarregar, ativa, crm\.dados\]\)/);
  });
});

describe('versão e manifesto', () => {
  it('0.7.75, com as mesmas permissões e os mesmos domínios de antes (a triagem não pede nada novo)', () => {
    const m = JSON.parse(readFileSync(join(RAIZ, 'public/manifest.json'), 'utf8')) as { version: string; host_permissions: string[]; permissions: string[] };
    expect(m.version).toBe('0.7.89');
    expect(m.host_permissions).toEqual(['https://web.whatsapp.com/*', 'https://lembretes.salvitarn.com.br/*']);
    expect(JSON.parse(readFileSync(join(RAIZ, 'package.json'), 'utf8')).version).toBe('0.7.89');
  });
});

describe('a tela', () => {
  it('na aba Hoje, antes dos blocos de fase e dos cartões; a Varredura mostra "Triagem pronta" com atalho para a aba Hoje', () => {
    const h = ler('src/sidepanel/Hoje.tsx');
    expect(h.indexOf('<Triagem ')).toBeGreaterThan(h.indexOf('hoje-alertas'));
    expect(h.indexOf('<Triagem ')).toBeLessThan(h.indexOf('<NaFase'));
    expect(h.indexOf('<Triagem ')).toBeLessThan(h.indexOf('resumo.cartoes.map'));
    const v = readFileSync(join(RAIZ, 'src/sidepanel/Varredura.tsx'), 'utf8');
    expect(v).toMatch(/Triagem pronta: \{triagemPronta\}/);
    expect(v).toMatch(/Ver na aba Hoje/);
    expect(ler('src/sidepanel/App.tsx')).toMatch(/irParaHoje=\{\(\) => setAba\('hoje'\)\}/);
  });

  it('sem emoji nos textos novos', () => {
    for (const f of ['src/sidepanel/Triagem.tsx', 'src/shared/triagem.ts', 'src/shared/triagem-estado.ts', 'src/shared/triagem-acoes.ts', 'src/shared/servico-triagem.ts']) {
      expect(readFileSync(join(RAIZ, f), 'utf8'), f).not.toMatch(/\p{Extended_Pictographic}/u);
    }
  });
});
