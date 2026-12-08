// 0.7.86: arquitetura da atividade e das transportadoras, por varredura do código. Uma porta só para cada router; nenhum timer, intervalo, alarme ou ouvinte novo;
// o observador da conversa é só leitura; os envios só nascem dos gatilhos que já existiam.

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';
import { METODOS_LEADS } from '../src/shared/leads';

const SRC = join(__dirname, '../src');
const sem = (codigo: string): string => codigo.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/ .*$/gm, '');
const ler = (rel: string): string => sem(readFileSync(join(SRC, rel), 'utf8'));
function todos(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? todos(p) : /\.(ts|tsx)$/.test(n) ? [p] : [];
  });
}
const rel = (a: string): string => relative(SRC, a).split(sep).join('/');

describe('uma porta só por router', () => {
  it('"zapAtividade." só em servico-atividade.ts e "zapTransporte." só em servico-transporte.ts', () => {
    expect(todos(SRC).filter((a) => /zapAtividade\./.test(sem(readFileSync(a, 'utf8')))).map(rel)).toEqual(['shared/servico-atividade.ts']);
    expect(todos(SRC).filter((a) => /zapTransporte\./.test(sem(readFileSync(a, 'utf8')))).map(rel)).toEqual(['shared/servico-transporte.ts']);
  });

  it('os métodos passam pelo service worker e cada um roda dentro de `exclusivo` com o motivo', () => {
    for (const m of ['atividadeDisponivel', 'atividadeRegistrar', 'transporteDisponivel', 'transporteSincronizar', 'transporteListar']) expect(METODOS_LEADS).toContain(m);
    const c = ler('shared/servico-crm.ts');
    expect(c).toMatch(/atividadeRegistrar\([\s\S]{0,160}?return this\.exclusivo\(`atividade: /);
    expect(c).toMatch(/transporteSincronizar\([\s\S]{0,160}?return this\.exclusivo\(`transporte: /);
    expect(c).toMatch(/transporteListar\([\s\S]{0,160}?return this\.exclusivo\(`transporte: /);
  });
});

describe('nada periódico', () => {
  it('os módulos novos não têm timer, intervalo, alarme, ouvinte de armazenamento nem MutationObserver', () => {
    for (const r of ['shared/atividade.ts', 'shared/transporte.ts', 'shared/transporte-base.ts', 'shared/zap-extras.ts', 'shared/servico-atividade.ts', 'shared/servico-transporte.ts', 'content/crm/atividade-conversa.ts', 'content/crm/painel-transporte.ts', 'sidepanel/Transportes.tsx', 'sidepanel/PalavrasTransporte.tsx']) {
      expect(ler(r), r).not.toMatch(/setInterval|setTimeout|requestAnimationFrame|chrome\.alarms|alarms\.|onChanged|MutationObserver|aoMudar\(/);
    }
  });

  it('o envio vive só nos gatilhos que já existiam: a Carteira (enviarCarteira), o fim da varredura e os cliques; o service worker não chama o CRM por conta própria', () => {
    const permitidos = ['shared/zap-extras.ts', 'shared/carteira-sync.ts', 'sidepanel/Varredura.tsx', 'sidepanel/Transportes.tsx', 'content/crm/painel-transporte.ts'];
    for (const a of todos(SRC)) {
      if (/enviarExtras|subirExtras/.test(sem(readFileSync(a, 'utf8')))) expect(permitidos, rel(a)).toContain(rel(a));
    }
    for (const a of todos(join(SRC, 'background'))) expect(sem(readFileSync(a, 'utf8')), a).not.toMatch(/atividadeRegistrar|transporteSincronizar|enviarExtras|zapAtividade|zapTransporte/);
    expect(ler('background/backup-crm.ts').match(/alarms\.create\(/g)).toHaveLength(2);
  });
});

describe('o observador da conversa aberta é só leitura', () => {
  it('não clica, não rola, não dispara evento e não escreve na caixa', () => {
    expect(ler('content/crm/atividade-conversa.ts')).not.toMatch(/\.click\(|dispatchEvent|scrollTo|scrollTop|scrollBy|execCommand|insertText|\.value\s*=|innerHTML|\.focus\(/);
  });

  it('nada guarda texto de mensagem na atividade: o estado só tem contadores e hashes', () => {
    const a = ler('shared/atividade.ts');
    expect(a).not.toMatch(/\btexto\b\s*:|textContent|innerText/);
  });
});
