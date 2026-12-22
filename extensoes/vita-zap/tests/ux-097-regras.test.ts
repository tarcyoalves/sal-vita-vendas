// 0.7.97: regras puras das melhorias de visual e uso: aviso de CRM sem repetição, emojis fora da interface, ícones de rotina salvos como emoji,
// texto da cotação de frete (só frete, cenários separados), nomes das abas de resposta e margem dos cartões.

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { fraseDeCrmFora, motivoDoCrm } from '../src/shared/aviso-crm';
import { calcularFrete, textoDaCotacao, type TabelaFrete } from '../src/shared/frete';
import { idDoIcone } from '../src/shared/rotinas';
import { ABAS_FIXAS } from '../src/shared/crm-abas';

const RAIZ = join(__dirname, '..');
const listar = (d: string): string[] => readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? listar(join(d, n)) : [join(d, n)]));

describe('aviso de CRM fora: uma frase só', () => {
  it('tira o embrulho repetido e o ponto duplo', () => {
    const cru = 'CRM indisponível (CRM indisponível (Sem conexão com o CRM. Confira a internet e o endereço do CRM na aba Dados.))';
    expect(motivoDoCrm(cru)).toBe('sem conexão');
    expect(fraseDeCrmFora(cru)).toBe('Sem conexão com o CRM.');
    expect(fraseDeCrmFora('CRM indisponível (erro 503.)')).toBe('CRM indisponível: erro 503.');
    expect(motivoDoCrm('a sessão do CRM caiu: entre de novo na aba Dados.')).toBe('a sessão do CRM caiu: entre de novo na aba Dados');
  });
});

describe('emojis fora da interface', () => {
  it('nenhum emoji no código da interface (só no texto de mensagem ao cliente, que não é interface)', () => {
    const achados: string[] = [];
    for (const f of listar(join(RAIZ, 'src'))) {
      const rel = relative(RAIZ, f).replace(/\\/g, '/');
      // followup-estilo.ts: exemplo de MENSAGEM que o dono manda ao cliente (conteúdo, não interface).
      if (!/\.(tsx?|css)$/.test(rel) || rel === 'src/shared/followup-estilo.ts') continue;
      const codigo = readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');
      const m = codigo.match(/\p{Extended_Pictographic}/gu);
      if (m) achados.push(`${rel}: ${m.join(' ')}`);
    }
    expect(achados).toEqual([]);
  });

  it('rotina salva com emoji por versão antiga vira o ícone desenhado; vazio continua sem ícone', () => {
    expect(idDoIcone('\u{26A1}')).toBe('raio');
    expect(idDoIcone('\u{1F504}')).toBe('ciclo');
    expect(idDoIcone('\u{1F4B0}')).toBe('dinheiro');
    expect(idDoIcone('\u{2B50}\u{FE0F}')).toBe('estrela');
    expect(idDoIcone('caixa')).toBe('caixa');
    expect(idDoIcone('x')).toBe('raio');
    expect(idDoIcone('')).toBeNull();
  });
});

const TABELA: TabelaFrete = {
  prazos: [{ id: 'p2', rotulo: 'Prazo B', fator: 0.9 }],
  prazoPadrao: 'p2',
  adicionais: [
    { id: 'batida', rotulo: 'Carga batida', valorPorTonelada: 0 },
    { id: 'paletizada', rotulo: 'Paletizada', valorPorTonelada: 10 },
  ],
  embalagens: [
    { id: 'e1', rotulo: 'Saco 10 kg', pesoKg: 10 },
    { id: 'e2', rotulo: 'Fardo 40 kg', pesoKg: 40 },
  ],
  atualizadoEm: null,
  atualizadoPor: null,
};

describe('texto da cotação de frete', () => {
  const r = calcularFrete(TABELA, 90, 'p2')!;

  it('cada cenário em um bloco, com prazo; nunca o frete do motorista nem preço de produto', () => {
    const t = textoDaCotacao(r);
    expect(t).toBe(
      'Cotação de frete (prazo: Prazo B)\n\nCarga batida\nFrete por tonelada: R$ 100,00\nFrete por Saco 10 kg: R$ 1,00\nFrete por Fardo 40 kg: R$ 4,00\n\nPaletizada\nFrete por tonelada: R$ 111,11\nFrete por Saco 10 kg: R$ 1,11\nFrete por Fardo 40 kg: R$ 4,44',
    );
    expect(t).not.toContain('90,00');
    expect(t.toLowerCase()).not.toContain('motorista');
  });

  it('dá para escolher um cenário e uma embalagem', () => {
    expect(textoDaCotacao(r, 'paletizada', 'e2')).toBe('Cotação de frete (prazo: Prazo B)\n\nPaletizada\nFrete por tonelada: R$ 111,11\nFrete por Fardo 40 kg: R$ 4,44');
  });
});

describe('nomes e margem', () => {
  it('as abas de resposta dizem quem espera quem', () => {
    expect(ABAS_FIXAS.map((a) => a.rotulo)).toEqual(['Todas', 'Não lidas', 'Esperando o cliente', 'Cliente esperando você']);
  });

  it('cartões dentro de ".lista" recuperam a margem lateral', () => {
    const css = readFileSync(join(RAIZ, 'src', 'sidepanel', 'estilo.css'), 'utf8');
    expect(css).toMatch(/\.lista li\.cliente-item \{ padding: 10px 12px/);
    expect(css).toMatch(/\.lista li\.funil-cartao,[\s\S]{0,80}padding: 9px 10px/);
  });
});
