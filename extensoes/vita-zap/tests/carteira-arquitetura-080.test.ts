// 0.7.80: arquitetura da Carteira do CRM, por varredura do código. Uma porta só para o `zapCarteira.`; nenhum timer, intervalo ou alarme novo falando com o CRM
// (só o disparo único de 3 s depois de uma marcação do usuário, que se rearma a cada marcação); a janela do backup (que já existia) é o único gatilho de fundo;
// o service worker não chama o CRM por conta própria; a leitura da lista do WhatsApp nunca envia; etiqueta interna nunca sobe.

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';
import { METODOS_LEADS } from '../src/shared/leads';
import { ACOES_QUE_ENVIAM_CARTEIRA } from '../src/shared/repositorio-crm';

const SRC = join(__dirname, '../src');
const sem = (codigo: string): string => codigo.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/ .*$/gm, '');
const ler = (rel: string): string => sem(readFileSync(join(SRC, rel), 'utf8'));
function todos(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? todos(p) : /\.(ts|tsx)$/.test(n) ? [p] : [];
  });
}

describe('uma porta só para o zapCarteira', () => {
  it('o texto "zapCarteira." só aparece em servico-carteira.ts', () => {
    const achados = todos(SRC).filter((a) => /zapCarteira\./.test(sem(readFileSync(a, 'utf8')))).map((a) => a.replace(SRC, ''));
    expect(achados).toEqual([join('/shared', 'servico-carteira.ts')]);
  });

  it('os métodos da Carteira passam pelo service worker e cada um roda dentro de `exclusivo` com o motivo (ação do usuário)', () => {
    for (const m of ['carteiraCriarEtiqueta', 'carteiraSincronizar', 'carteiraListar', 'carteiraDisponivel', 'leadsPorTelefone']) expect(METODOS_LEADS).toContain(m);
    const c = ler('shared/servico-crm.ts');
    expect(c).toMatch(/carteiraCriarEtiqueta\([\s\S]{0,120}?return this\.exclusivo\('carteira: /);
    expect(c).toMatch(/carteiraSincronizar\([\s\S]{0,120}?return this\.exclusivo\(`carteira: /);
    expect(c).toMatch(/carteiraListar\([\s\S]{0,120}?return this\.exclusivo\(`carteira: /);
  });

  it('só o service worker, o painel e o WhatsApp chamam a Carteira, e só os arquivos da Carteira conhecem os métodos', () => {
    const chamadores = /carteiraSincronizar|carteiraListar|carteiraCriarEtiqueta|sincronizarCarteira|enviarCarteira|puxarCarteira/;
    const permitidos = ['shared/carteira-sync.ts', 'shared/servico-carteira.ts', 'shared/servico-crm.ts', 'shared/leads.ts', 'shared/etiqueta-cliente.ts', 'sidepanel/CarteiraCrm.tsx', 'sidepanel/carteira.ts', 'sidepanel/autoteste-motor.ts', 'background/service-worker.ts'];
    for (const a of todos(SRC)) {
      const rel = relative(SRC, a).split(sep).join('/'); // funciona no Windows (\\) e no Linux (/)
      if (chamadores.test(sem(readFileSync(a, 'utf8')))) expect(permitidos, rel).toContain(rel);
    }
  });
});

describe('nada periódico', () => {
  it('os módulos da Carteira não têm intervalo, alarme nem escuta de armazenamento; o único setTimeout é o disparo de 3 s da marcação do usuário', () => {
    for (const rel of ['shared/carteira-remoto.ts', 'shared/carteira-contatos.ts', 'shared/servico-carteira.ts', 'shared/etiqueta-cliente.ts', 'sidepanel/carteira.ts', 'sidepanel/CarteiraCrm.tsx']) {
      expect(ler(rel), rel).not.toMatch(/setInterval|setTimeout|requestAnimationFrame|chrome\.alarms|alarms\.|onChanged|MutationObserver/);
    }
    const sync = ler('shared/carteira-sync.ts');
    expect(sync.match(/setTimeout\(/g)).toHaveLength(1);
    expect(sync).toMatch(/if \(temporizador\) clearTimeout\(temporizador\);\s*temporizador = setTimeout\(/);
    expect(sync).not.toMatch(/setInterval|chrome\.alarms|onChanged|MutationObserver/);
  });

  it('nenhum alarme novo: a janela do backup (11:45 e 17:45) é quem acorda o service worker, e só repassa ao gancho', () => {
    const bg = ler('background/backup-crm.ts');
    expect(bg.match(/alarms\.create\(/g)).toHaveLength(2); // as 2 janelas (num laço) e a nova tentativa: como antes, nenhum alarme novo
    expect(bg).toMatch(/if \(nome !== ALARME_RETRY\) await ligacoes\?\.aoJanela\?\.\(\)/);
    const sw = ler('background/service-worker.ts');
    expect(sw).toMatch(/motivo: 'janela'/);
    expect(sw).not.toMatch(/motivo: 'painel'|motivo: 'botao'/);
    for (const a of todos(join(SRC, 'background'))) expect(sem(readFileSync(a, 'utf8')), a).not.toMatch(/carteiraSincronizar|carteiraListar|puxarCarteira|zapCarteira/);
  });

  it('ninguém chama a Carteira de dentro de um intervalo, de um alarme ou de um ouvinte de mudança do armazenamento', () => {
    const chamadores = /sincronizarCarteira|enviarCarteira|puxarCarteira|carteiraSincronizar|carteiraListar|agendarEnvioCarteira/;
    for (const a of todos(SRC)) {
      const c = sem(readFileSync(a, 'utf8'));
      if (/carteira-sync\.ts$|servico-crm\.ts$|leads\.ts$|repositorio-crm\.ts$/.test(a)) continue;
      for (const m of c.matchAll(/(setInterval|aoMudar|onChanged|onAlarm|MutationObserver)\s*\(([\s\S]{0,400})/g)) {
        expect(m[2]!.split(/\n\s*\n/)[0], `${a} perto de ${m[1]}`).not.toMatch(chamadores);
      }
    }
  });

  it('o envio de 3 s só é armado por AÇÃO do usuário (etiqueta, nota, fase, telefone digitado, lead); leitura da lista e salvar conversas não armam', () => {
    for (const nome of ['alternarEtiqueta', 'adicionarNota', 'editarNota', 'excluirNota', 'definirFase', 'restaurarFase', 'vincular', 'vincularLead']) expect(ACOES_QUE_ENVIAM_CARTEIRA.has(nome), nome).toBe(true);
    for (const nome of ['registrarVistos', 'registrarUltimoContato', 'salvarConversas', 'aplicarEnvioCarteira', 'aplicarPuxadaCarteira', 'aplicarFunil', 'salvarConfig', 'exportarJson']) expect(ACOES_QUE_ENVIAM_CARTEIRA.has(nome), nome).toBe(false);
  });
});

describe('o que sobe e o que não sobe', () => {
  it('nada de texto de mensagem, rascunho nem envio de WhatsApp nos módulos da Carteira', () => {
    for (const rel of ['shared/carteira-remoto.ts', 'shared/carteira-contatos.ts', 'shared/carteira-sync.ts', 'shared/servico-carteira.ts', 'shared/etiqueta-cliente.ts', 'content/crm/telefone-automatico.ts', 'shared/telefone-auto.ts']) {
      expect(ler(rel), rel).not.toMatch(/enviarMensagem|colarRascunho|rascunho|enviarAutomatico|textoMensagem|previa:/);
    }
  });

  it('só etiqueta de cliente (com crmId) entra no envio: o item só leva ids do CRM', () => {
    const c = ler('shared/carteira-remoto.ts');
    expect(c).toMatch(/const crm = e \? idDoCrm\(e\.crmId\) : null;\s*if \(crm != null\) ids\.add\(crm\);/);
  });

  it('o telefone automático não usa teclado: só leitura e o clique já centralizado em abrir-conversa.ts', () => {
    expect(ler('content/crm/telefone-automatico.ts')).not.toMatch(/keydown|keyup|keypress|beforeinput|KeyboardEvent|InputEvent|\.click\(/);
    expect(ler('content/crm/dados-do-contato.ts')).not.toMatch(/\.click\(/);
  });
});
