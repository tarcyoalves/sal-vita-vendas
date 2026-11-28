// Garantias de fiação do router do Buscador (ele depende de banco e não roda aqui): lemos o código-fonte.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const router = readFileSync('server/routers/prospectingRadar.ts', 'utf8');
const radarPage = readFileSync('client/src/pages/RadarCargas.tsx', 'utf8');

describe('fiação do router e da tela do Buscador', () => {
  it('B3: ORDER BY da busca desempata por CNPJ', () => {
    expect(router).toMatch(/municipioIbge\}\)`, radarEstablishments\.cnpj\)\s*\.limit\(RADAR_DB_FETCH_CAP\)/);
  });
  it('B1: busca e convert casam telefone só pelos números próprios', () => {
    expect(router).toMatch(/ownPhonesByCnpj/);
    expect(router).toMatch(/telefonesPropriosPorContagem\(phonesBrutos, contagemTel/);
    expect(router).toMatch(/clientesAtivosDe\(withDistanceAll\.map\(\(w\) => w\.row\), contagemTel\)/);
  });
  it('B6: busca, convert e carteira ignoram tarefa cancelada', () => {
    expect(router.match(/ne\(tasks\.status, 'cancelled'\)/g)?.length).toBeGreaterThanOrEqual(3);
  });
  it('S6: convert recusa cliente ativo para quem não é staff', () => {
    expect(router).toMatch(/!isStaffUser && \(await clientesAtivosDe\(\[establishment\], contagemTel\)\)/);
  });
  it('B8: convert só herda contato do próprio atendente', () => {
    expect(router).toMatch(/contatoHerdavel\(action, ctx\.user\.id\)/);
    expect(router).toMatch(/contactCount: herdaContato \? contatosProprios : 0/);
  });
  it('B9: markContacted ignora clique repetido', () => {
    expect(router).toMatch(/if \(contatoRepetido\(atual, ctx\.user\.id, now\)\) return/);
  });
  it('S1: restore passa por restoreRefusal', () => {
    expect(router).toMatch(/restoreRefusal\(\{/);
  });
  it('carteira: ORDER BY determinístico, teto único e flag dbTruncated', () => {
    expect(router).not.toMatch(/limit\(20000\)/);
    expect(router.match(/\.limit\(CARTEIRA_DB_LIMIT\)/g)?.length).toBe(3);
    expect(router).toMatch(/dbTruncated,\n/);
  });
  it('B2: aviso de corte aparece quando truncated && !hasMore', () => {
    expect(radarPage).toMatch(/data\.truncated && !data\.hasMore/);
    expect(radarPage).not.toMatch(/hasMore === undefined/);
  });
});
