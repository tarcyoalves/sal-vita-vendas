// 0.7.72: arquitetura do funil sincronizado, por varredura do código. Nenhuma consulta periódica ao CRM (sem polling, sem alarme, sem timer novo falando com o
// CRM); as chamadas ao zapFunil existem num só lugar e só são alcançadas por ação do usuário; a barra superior e o service worker não ganham chamada nenhuma.

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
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

const ARQUIVOS_DO_FUNIL = ['shared/funil-remoto.ts', 'shared/funil-sync.ts', 'shared/servico-funil.ts', 'shared/funil.ts'];

describe('nenhuma consulta periódica ao CRM', () => {
  it('os módulos do funil não têm timer, intervalo, alarme nem escuta de armazenamento que chame o CRM', () => {
    for (const rel of ARQUIVOS_DO_FUNIL) {
      const c = ler(rel);
      expect(c, rel).not.toMatch(/setInterval|setTimeout|requestAnimationFrame|chrome\.alarms|alarms\./);
    }
  });

  it('a tela do Funil só tem UM timer (os 8 segundos do "Desfazer"), que não fala com o CRM', () => {
    const c = ler('sidepanel/Funil.tsx');
    expect(c.match(/setTimeout\(/g)).toHaveLength(1);
    expect(c).toMatch(/setTimeout\(\(\) => setDesfazer\(null\), MS_DESFAZER\)/);
    expect(c).not.toMatch(/setInterval|chrome\.alarms/);
  });

  it('o service worker e a barra superior do WhatsApp não conhecem o funil (nenhuma chamada nova; contadores locais)', () => {
    for (const arq of todos(join(SRC, 'background'))) expect(sem(readFileSync(arq, 'utf8')), arq).not.toMatch(/zapFunil|funilListar|funilSalvar|funil-sync|servico-funil|subirPendentes|sincronizarFunil/);
    const barra = ler('content/crm/barra-superior.ts');
    expect(barra).not.toMatch(/zapFunil|funil-sync|servico-funil|funil-remoto|funilListar|funilSalvar|subirPendentes|sincronizarFunil/);
  });

  it('ninguém chama o funil do CRM de dentro de um intervalo, de um alarme ou de um ouvinte de mudança do armazenamento', () => {
    const chamadores = /sincronizarFunil|subirPendentes|funilListar|funilSalvar|funilTransferir|funilAtendentes|funilHistorico|listarAtendentes|historicoDoContato|transferirContato|moverContatoRemoto/;
    for (const arq of todos(SRC)) {
      const c = sem(readFileSync(arq, 'utf8'));
      if (arq.endsWith('funil-sync.ts') || arq.endsWith('servico-funil.ts') || arq.endsWith('servico-crm.ts') || arq.endsWith('leads.ts')) continue;
      for (const m of c.matchAll(/(setInterval|aoMudar|onChanged|onAlarm|MutationObserver)\s*\(([\s\S]{0,400})/g)) {
        expect(m[2].split(/\n\s*\n/)[0], `${arq} perto de ${m[1]}`).not.toMatch(chamadores);
      }
    }
  });
});

describe('as chamadas ao zapFunil existem num lugar só e passam pelo serviço (uma de cada vez, com o motivo no log)', () => {
  it('o texto "zapFunil." só aparece em servico-funil.ts', () => {
    const achados = todos(SRC).filter((a) => /zapFunil\./.test(sem(readFileSync(a, 'utf8')))).map((a) => a.replace(SRC, ''));
    expect(achados).toEqual([join('/shared', 'servico-funil.ts')]);
  });

  it('os cinco métodos passam pelo service worker e cada um roda dentro de `exclusivo` com o motivo (ação do usuário)', () => {
    for (const m of ['funilListar', 'funilSalvar', 'funilTransferir', 'funilAtendentes', 'funilHistorico']) expect(METODOS_LEADS).toContain(m);
    const c = ler('shared/servico-crm.ts');
    for (const m of ['funilListar', 'funilSalvar', 'funilTransferir', 'funilAtendentes', 'funilHistorico']) {
      expect(c, m).toMatch(new RegExp(`  ${m}\\([\\s\\S]{0,220}?\\{\\s*return this\\.exclusivo\\('funil: `));
    }
  });

  it('a única listagem completa é chamada em sincronizarFunil, e só se for o botão, uma corrida, a primeira vez ou passados 10 minutos', () => {
    const c = ler('shared/funil-sync.ts');
    expect(c.match(/funilListar\(/g)).toHaveLength(1);
    expect(c).toMatch(/const listar = op\.motivo === 'botao' \|\| envio\.precisaListar \|\| !recente;/);
    expect(c).toMatch(/VALIDADE_LISTAGEM_MS/);
  });

  it('nada do funil envia mensagem de WhatsApp nem manda texto de mensagem', () => {
    for (const rel of [...ARQUIVOS_DO_FUNIL, 'sidepanel/Funil.tsx']) {
      expect(ler(rel), rel).not.toMatch(/enviarMensagem|colarRascunho|rascunho|enviarAutomatico|textoMensagem/);
    }
  });
});
