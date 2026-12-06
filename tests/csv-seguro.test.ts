import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { neutralizarFormulaCsv } from '../shared/csvSeguro';

describe('neutralizarFormulaCsv', () => {
  it.each([
    ['=HYPERLINK("http://x","a")', `'=HYPERLINK("http://x","a")`],
    ['+cmd|calc', `'+cmd|calc`],
    ['-1+1', `'-1+1`],
    ['@SUM(A1)', `'@SUM(A1)`],
    ['\t=1+1', `'\t=1+1`],
    ['\r=1+1', `'\r=1+1`],
  ])('prefixa apóstrofo em %j', (entrada, esperado) => {
    expect(neutralizarFormulaCsv(entrada)).toBe(esperado);
  });

  it.each(['Maria', 'Sal Vita Ltda', '', '12,50', '-12,50', '+5584999990000', '0,00'])(
    'não mexe em texto comum nem em número: %j',
    (v) => { expect(neutralizarFormulaCsv(v)).toBe(v); },
  );

  it('aceita null/undefined/número', () => {
    expect(neutralizarFormulaCsv(null)).toBe('');
    expect(neutralizarFormulaCsv(undefined)).toBe('');
    expect(neutralizarFormulaCsv(42)).toBe('42');
  });
});

describe('exportações CSV do cliente usam a trava', () => {
  const raiz = resolve(__dirname, '../client/src');
  it.each([
    'pages/AdminDashboard.tsx',
    'pages/EmailMarketing.tsx',
    'components/faturamento/BillingReport.tsx',
  ])('%s importa e usa neutralizarFormulaCsv', (arquivo) => {
    const src = readFileSync(resolve(raiz, arquivo), 'utf8');
    expect(src).toContain('csvSeguro');
    expect((src.match(/neutralizarFormulaCsv\(/g) ?? []).length).toBeGreaterThan(0);
  });
});
