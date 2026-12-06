import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// DOMPurify <= 3.4.18 tem duas falhas (GHSA-qm7q-q8h9-jg8q e GHSA-hrxw-jjj6-2g2j: contorno de SAFE_FOR_TEMPLATES).
// O CRM sanitiza HTML de assinatura e de e-mail com ele; a versão instalada não pode voltar atrás da corrigida.
const MINIMA = [3, 5, 0];

function maiorOuIgual(v: string, min: number[]): boolean {
  const p = v.split('.').map((n) => parseInt(n, 10));
  for (let i = 0; i < min.length; i++) {
    if ((p[i] ?? 0) !== min[i]) return (p[i] ?? 0) > min[i];
  }
  return true;
}

describe('dompurify', () => {
  it('a versão instalada tem as correções (>= 3.5.0)', () => {
    const pkg = JSON.parse(readFileSync(resolve(__dirname, '../node_modules/dompurify/package.json'), 'utf8')) as { version: string };
    expect(maiorOuIgual(pkg.version, MINIMA)).toBe(true);
  });

  it('o package.json exige pelo menos a versão corrigida', () => {
    const pkg = JSON.parse(readFileSync(resolve(__dirname, '../package.json'), 'utf8')) as { dependencies: Record<string, string> };
    const faixa = pkg.dependencies.dompurify.replace(/^[\^~]/, '');
    expect(maiorOuIgual(faixa, MINIMA)).toBe(true);
  });
});
