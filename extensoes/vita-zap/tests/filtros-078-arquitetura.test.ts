// @vitest-environment jsdom
// 0.7.78, teste de CÓDIGO-FONTE: o filtro de compra consulta o CRM só ao gerar a prévia ou no botão (nunca ao mexer nos filtros nem no contador);
// as regras novas são puras; nenhum timer novo além do atraso de 300 ms do contador; a versão e as permissões; rotinas salvas ida e volta.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { METODOS_LEADS } from '../src/shared/leads';
import { novaRotina, ROTINAS_EXEMPLO } from '../src/shared/rotinas';
import { carregarRotinasSalvas, salvarRotinas } from '../src/sidepanel/preferencias';

const RAIZ = join(__dirname, '..');
const ler = (rel: string) => readFileSync(join(RAIZ, rel), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');
const bruto = (rel: string) => readFileSync(join(RAIZ, rel), 'utf8');

const NOVOS_PUROS = ['src/shared/filtros-avancados.ts'];
const NOVOS = [...NOVOS_PUROS, 'src/shared/servico-compras.ts', 'src/sidepanel/compras-motor.ts', 'src/sidepanel/previa-fontes.ts', 'src/sidepanel/FiltrosAvancados.tsx', 'src/content/crm/faixa-selos.ts'];

describe('a consulta de compras', () => {
  it('só o motor chama ultimasCompras(), uma vez; só o ServicoCrm a expõe; o nome do procedimento é fixo', () => {
    expect((ler('src/sidepanel/compras-motor.ts').match(/ultimasCompras\(/g) ?? []).length).toBe(1);
    const chamadores = ['src/sidepanel/Previa.tsx', 'src/sidepanel/FiltrosAvancados.tsx', 'src/sidepanel/previa-fontes.ts', 'src/sidepanel/Hoje.tsx', 'src/sidepanel/Triagem.tsx', 'src/sidepanel/Varredura.tsx', 'src/sidepanel/App.tsx', 'src/background/crm-sync.ts', 'src/shared/filtros.ts'];
    for (const f of chamadores) expect(ler(f), f).not.toMatch(/\.ultimasCompras\(/);
    expect(ler('src/shared/servico-compras.ts')).toMatch(/consultar<unknown>\('zapCrm\.ultimasCompras'\)/);
    expect(METODOS_LEADS).toContain('ultimasCompras');
  });

  it('na Prévia: obterCompras só dentro de consultarCompras, e consultarCompras só em gerarPrevia e no botão Consultar/Atualizar', () => {
    const p = ler('src/sidepanel/Previa.tsx');
    expect((p.match(/obterCompras\(/g) ?? []).length).toBe(1);
    expect((p.match(/consultarCompras\(/g) ?? []).length).toBe(3); // a definição, o gerarPrevia e o botão
    const gerar = p.slice(p.indexOf('async function gerarPrevia'), p.indexOf('function aplicarRotina'));
    expect(gerar).toMatch(/if \(filtros\.ultimaCompra\) \{\s*const cache = await consultarCompras\(false\)/);
    expect(p).toMatch(/aoConsultarCompras=\{\(\) => void consultarCompras\(true\)\}/);
    // nenhum cálculo nem efeito consulta o CRM (só há as 3 ocorrências acima): o contador e os filtros só leem o cache
    const contagem = p.slice(p.indexOf('const contagemPorRotina'), p.indexOf('const motivoPorChave'));
    expect(contagem).not.toMatch(/consultarCompras|obterCompras/);
    const aplicar = p.slice(p.indexOf('function aplicarRotina'), p.indexOf('function desativarRotina'));
    expect(aplicar).not.toMatch(/consultarCompras|obterCompras|gerarPrevia/);
    // rotina com filtros novos só carrega: sai (return) ANTES de montar a lista da prévia
    expect(aplicar.indexOf('if (comExtras) {')).toBeGreaterThan(-1);
    expect(aplicar.indexOf('if (comExtras) {')).toBeLessThan(aplicar.indexOf('setItens([...itensInc'));
    expect(aplicar.slice(aplicar.indexOf('if (comExtras) {'), aplicar.indexOf('if (comExtras) {') + 400)).toMatch(/return;/);
  });

  it('o contador usa o cache e o atraso de 300 ms; é o único timer novo', () => {
    for (const f of NOVOS) expect(ler(f), f).not.toMatch(/setInterval|requestAnimationFrame|chrome\.alarms/);
    expect(NOVOS.filter((f) => /setTimeout/.test(ler(f)))).toEqual(['src/sidepanel/FiltrosAvancados.tsx']);
    expect(ler('src/sidepanel/FiltrosAvancados.tsx')).toMatch(/ATRASO_CONTADOR_MS = 300/);
    expect(ler('src/sidepanel/Previa.tsx')).not.toMatch(/setInterval/);
  });
});

describe('as regras novas são puras e os testes não importam o servidor', () => {
  it('filtros-avancados não importa rede, chrome, banco nem relógio', () => {
    for (const f of NOVOS_PUROS) {
      const c = ler(f);
      expect(c, f).not.toMatch(/chrome\.|indexedDB|\bawait\b|\bfetch\b|setTimeout|Math\.random|Date\.now\(\)|new Date\(\)\s*[;,)]/);
      expect(c, f).not.toMatch(/from '\.\/(banco|servico-crm|leads|crm-rede|servico-compras)'/);
    }
  });
  it('nada novo importa server/ (o servidor desta linhagem diverge de main: testes usam espelhos)', () => {
    for (const f of [...NOVOS, 'tests/filtros-avancados-078.test.ts', 'tests/compras-servico-078.test.ts', 'tests/previa-filtros-078.test.ts', 'tests/selos-faixa-078.test.ts', 'tests/filtros-backup-078.test.ts', 'tests/filtros-078-arquitetura.test.ts']) {
      expect(ler(f), f).not.toMatch(/from '(\.\.\/)+server\//);
    }
  });
  it('as faixas dos selos: só leitura de layout (nada escrito na linha do WhatsApp) e o seletor documentado', () => {
    const c = ler('src/content/crm/faixa-selos.ts');
    expect(c).not.toMatch(/\.style\.|setAttribute|appendChild|\.append\(|\.remove\(|click\(|dispatchEvent/);
    expect(bruto('src/content/crm/estilo.ts')).toMatch(/\[data-vita-zap-linha\] > shadow > \.linha\[data-faixa-selos\]/);
  });
});

describe('versão, manifesto e rotinas', () => {
  it('0.7.78, com as mesmas permissões e os mesmos domínios de antes (o filtro de compra não pede nada novo)', () => {
    const m = JSON.parse(bruto('public/manifest.json')) as { version: string; host_permissions: string[]; permissions: string[] };
    expect(m.version).toBe('0.7.82');
    expect(m.host_permissions).toEqual(['https://web.whatsapp.com/*', 'https://lembretes.salvitarn.com.br/*']);
    expect(JSON.stringify(m)).not.toMatch(/localhost/);
    expect(JSON.parse(bruto('package.json')).version).toBe('0.7.82');
    const lock = JSON.parse(bruto('package-lock.json')) as { version: string; packages: Record<string, { version: string }> };
    expect(lock.version).toBe('0.7.82');
    expect(lock.packages[''].version).toBe('0.7.82');
  });

  beforeEach(() => localStorage.clear());
  it('rotina salva com filtros novos volta igual do armazenamento; as de exemplo aparecem para quem já tinha rotinas', () => {
    const minha = novaRotina({ nome: 'Compra 60+', descricao: 'x', icone: '', textoBase: 'Oi {primeiro_nome}', variacoes: [], extras: { ultimaCompra: { tipo: 'mais-de', dias: 60 }, tagsExcluir: ['Cliente perdido'], tagsModo: 'todas', diasSemConversaDe: 20 } });
    salvarRotinas([minha]);
    const lidas = carregarRotinasSalvas();
    expect(lidas.find((r) => r.id === minha.id)?.extras).toEqual(minha.extras);
    for (const e of ROTINAS_EXEMPLO) expect(lidas.some((r) => r.id === e.id)).toBe(true);
  });
});
