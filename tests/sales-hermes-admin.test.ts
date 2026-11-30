// Tarefas do executor de vendas para o hermes-admin (scripts/sales/hermes-admin/): formato exigido pelo
// hermes-admin e as travas de segurança (nunca sair da simulação, nunca imprimir segredo).
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const DIR = 'scripts/sales/hermes-admin';
const TAREFAS = ['sales-executor-instalar', 'sales-executor-ativar', 'sales-executor-status'];
const ler = (f: string) => readFileSync(`${DIR}/${f}`, 'utf8');

describe('formato do hermes-admin', () => {
  for (const t of TAREFAS) {
    it(t, () => {
      expect(t).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
      expect(t.length).toBeLessThanOrEqual(40);
      const src = ler(`${t}.sh`);
      const linhas = src.split('\n');
      expect(linhas[0]).toBe('#!/bin/bash');
      expect(linhas[1]).toMatch(/^# DESC: .+/);
      expect(linhas[2]).toBe('# ARG: none');
      const timeout = Number(/^# TIMEOUT: (\d+)$/.exec(linhas[3])?.[1]);
      expect(timeout).toBeGreaterThanOrEqual(5);
      expect(timeout).toBeLessThanOrEqual(7200);
      expect(linhas[4]).toBe('set -u');
      expect(src).toContain('. "$HA_BASE/lib.sh"');
      expect(src).toContain('. "$HA_BASE/lib-sales.sh"');
      // Nada interativo: o hermes-admin roda sem stdin.
      expect(src).not.toMatch(/\bread\b/);
    });
  }
});

describe('travas', () => {
  const todas = [...TAREFAS.map((t) => ler(`${t}.sh`)), ler('comum-sales.sh'), ler('instalar-tarefas.sh')].join('\n');
  it('nenhuma tarefa sai da simulação', () => {
    expect(todas).not.toMatch(/SALES_DRY_RUN=0/);
    expect(ler('sales-executor-instalar.sh')).toMatch(/^SALES_DRY_RUN=1$/m);
    expect(ler('sales-executor-ativar.sh')).toMatch(/\[ "\$\(sx_valor SALES_DRY_RUN\)" = 1 \] \|\| recusa/);
  });
  it('o arquivo de ambiente só é criado se não existir, com 600 root:root', () => {
    const src = ler('sales-executor-instalar.sh');
    expect(src).toMatch(/if \[ -e "\$SX_ENV" \]; then\s+info "\$SX_ENV ja existe: nao foi alterado"/);
    expect(src).toMatch(/chmod 600 "\$SX_ENV"/);
  });
  it('instalar não liga o serviço; git só fast-forward', () => {
    const src = ler('sales-executor-instalar.sh');
    expect(src).not.toMatch(/systemctl (enable|start)/);
    expect(src).toMatch(/merge --quiet --ff-only origin\/main/);
    expect(src).not.toMatch(/--force|reset --hard/);
  });
  it('ativar exige os 3 segredos e roda o ciclo avulso antes de ligar (diário travado)', () => {
    const src = ler('sales-executor-ativar.sh');
    expect(ler('comum-sales.sh')).toMatch(/SX_CHAVES_SECRETAS="SALES_HERMES_SECRET_READ SALES_HERMES_SECRET_PROPOSE SALES_HERMES_SECRET_DISPATCH"/);
    expect(src.indexOf('sx_worker --once')).toBeLessThan(src.indexOf('systemctl enable --now'));
  });
  it('o worker roda como salesexec pelo EnvironmentFile (segredo fora da linha de comando) e com saída redigida', () => {
    const comum = ler('comum-sales.sh');
    expect(comum).toMatch(/--property=User=\$SX_USER/);
    expect(comum).toMatch(/--property=EnvironmentFile=\$SX_ENV/);
    expect(comum).toMatch(/worker\.py "\$@" <\/dev\/null 2>&1 \| sx_redigir/);
    expect(ler('sales-executor-status.sh')).toMatch(/journalctl[^\n]*\| sx_redigir/);
  });
  it('o comando de segredos do README não mostra valor e faz backup', () => {
    const readme = ler('README.md');
    expect(readme).toMatch(/read -rsp/);
    expect(readme).toMatch(/\.bak-\$\(date \+%Y%m%d-%H%M%S\)/);
    expect(readme).toMatch(/"caracteres"/);
  });
});
