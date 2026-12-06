import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { apiSemCache, CACHE_CONTROL_API } from '../server/lib/apiSemCache';

describe('apiSemCache', () => {
  it('marca a resposta como não armazenável e segue a cadeia', () => {
    const headers: Record<string, string> = {};
    const res = { setHeader: (k: string, v: string) => { headers[k] = v; } };
    const next = vi.fn();
    apiSemCache({} as never, res as never, next);
    expect(headers['Cache-Control']).toBe(CACHE_CONTROL_API);
    expect(headers['Cache-Control']).toContain('no-store');
    expect(headers['Cache-Control']).toContain('private');
    expect(headers['Cache-Control']).not.toContain('public');
    expect(headers['Pragma']).toBe('no-cache');
    expect(next).toHaveBeenCalledOnce();
  });

  it('está ligado em /api antes de qualquer rota do api/index.ts', () => {
    const src = readFileSync(resolve(__dirname, '../api/index.ts'), 'utf8');
    const ligacao = src.indexOf("app.use('/api', apiSemCache)");
    expect(ligacao).toBeGreaterThan(-1);
    const primeiraRota = src.search(/app\.(get|post|all)\('\/api\//);
    expect(ligacao).toBeLessThan(primeiraRota);
  });
});
