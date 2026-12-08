// 0.7.77, teste de CÓDIGO-FONTE: o backup no CRM é agendado por UM módulo (src/background/backup-crm.ts, o único com chrome.alarms
// para ele), o painel nunca envia nem faz polling, e só há chamadas ao CRM nos pontos previstos: alarme das duas janelas, nova tentativa,
// recuperação ao abrir, botão "agora", lista (clique), restauração (clique) e cartão de extensão vazia. Se falhar, NÃO libere a exceção.

import 'fake-indexeddb/auto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { abrirBanco, exportarTudo, salvarEstadoBackupCrm } from '../src/shared/banco';
import { ESTADO_BACKUP_CRM_PADRAO } from '../src/shared/backup-crm';
import { METODOS_LEADS } from '../src/shared/leads';

const RAIZ = join(__dirname, '..');
const SRC = join(RAIZ, 'src');

function listar(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? listar(p) : /\.(ts|tsx)$/.test(n) ? [p] : [];
  });
}
const sem = (codigo: string): string => codigo.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');
const arquivos = listar(SRC).map((p) => ({ caminho: relative(RAIZ, p).replace(/\\/g, '/'), codigo: sem(readFileSync(p, 'utf8')) }));
const usam = (re: RegExp) => arquivos.filter((a) => re.test(a.codigo)).map((a) => a.caminho).sort();
const ler = (rel: string): string => arquivos.find((a) => a.caminho === rel)?.codigo ?? '';

const MODULO_ALARMES = 'src/background/backup-crm.ts';
const DO_BACKUP = ['src/shared/backup-crm.ts', 'src/shared/backup-crm-binario.ts', 'src/shared/backup-crm-mensagens.ts', 'src/shared/servico-backup.ts', 'src/sidepanel/backup-crm.ts', 'src/sidepanel/restaurar-crm.ts', MODULO_ALARMES];

describe('alarmes: um único módulo adaptador', () => {
  it('encontrou os arquivos (sanidade)', () => {
    for (const f of DO_BACKUP) expect(ler(f), f).not.toBe('');
  });

  it('os nomes dos alarmes do backup (vzbackupcrm-) só existem em src/background/backup-crm.ts', () => {
    expect(usam(/vzbackupcrm/)).toEqual([MODULO_ALARMES]);
  });

  it('chrome.alarms.create do backup: só nesse módulo; nenhum outro arquivo do backup conhece chrome.alarms', () => {
    const outros = DO_BACKUP.filter((f) => f !== MODULO_ALARMES);
    for (const f of outros) expect(ler(f), f).not.toMatch(/chrome\.alarms|onAlarm|alarms\./);
    // O que já existia (lembretes, aviso do histórico, alarme antigo) segue nos seus módulos; nenhum arquivo novo fora do backup mexe em alarmes.
    expect(usam(/chrome\s*\.\s*alarms/)).toEqual(['src/background/backup-crm.ts', 'src/background/crm-sync.ts', 'src/background/historico.ts', 'src/background/lembretes.ts', 'src/background/service-worker.ts']);
  });

  it('o módulo cria exatamente: 2 alarmes diários (período de 24 h) e 1 alarme único de nova tentativa (delayInMinutes), e nada mais', () => {
    const c = ler(MODULO_ALARMES);
    expect((c.match(/alarms\.create\(/g) ?? []).length).toBe(2); // janela diária e nova tentativa
    expect(c).toMatch(/periodInMinutes: UM_DIA_MIN/);
    expect(c).toMatch(/delayInMinutes: minutos/);
    expect(c).not.toMatch(/setInterval|setTimeout/);
  });

  it('o service worker liga o backup: ligar, alarme, abertura do Chrome, instalação e acordada', () => {
    const sw = ler('src/background/service-worker.ts');
    expect(sw).toMatch(/ligarBackupCrm\(\{\s*servico: servicoCrm,\s*repo: repoPadrao,/); // 0.7.80: + aoJanela (Carteira na mesma acordada)
    expect(sw).toMatch(/repoPadrao = repositorioPadrao\(\)/);
    expect(sw).toMatch(/aoAlarmeBackupCrm\(alarme\.name\)/);
    expect((sw.match(/iniciarBackupCrm\(\)/g) ?? []).length).toBe(3); // onInstalled, onStartup e a acordada do service worker
    expect(sw).toMatch(/onStartup[\s\S]*iniciarBackupCrm/);
  });
});

describe('nada de polling ao CRM', () => {
  it('nenhum setInterval / requestAnimationFrame / MutationObserver nos arquivos do backup no CRM', () => {
    for (const f of DO_BACKUP) expect(ler(f), f).not.toMatch(/setInterval|requestAnimationFrame|MutationObserver|\.observe\(/);
  });

  it('o painel só usa UM setTimeout para o backup no CRM: a recuperação ao abrir (uma vez, sem repetir)', () => {
    const c = ler('src/sidepanel/backup-crm.ts');
    expect((c.match(/setTimeout\(/g) ?? []).length).toBe(1);
    expect(c).toMatch(/clearTimeout/);
    expect(c).toMatch(/\[ativo\]/); // depende só de "ativo": não reagenda a cada render
    expect(ler('src/sidepanel/Dados.tsx')).not.toMatch(/setInterval/);
  });

  it('o painel e o shared nunca ENVIAM o backup: só o módulo de alarmes do service worker (via ServicoCrm) chama backupCrmEnviarParte', () => {
    const quem = usam(/backupCrmEnviarParte\(|\.backupCrmEnviarParte\b/);
    expect(quem).toEqual(['src/background/backup-crm.ts', 'src/shared/leads.ts', 'src/shared/servico-crm.ts']); // leads.ts = só a declaração do contrato
    expect(usam(/zapBackup\.enviar/)).toEqual(['src/shared/servico-backup.ts']);
  });

  it('listar e baixar do CRM: só a aba Dados (clique) e o cartão de extensão vazia (App); nunca o service worker', () => {
    expect(usam(/\.backupCrmListar\(/)).toEqual(['src/sidepanel/App.tsx', 'src/sidepanel/Dados.tsx', 'src/sidepanel/RecuperarEtiquetas.tsx', 'src/sidepanel/autoteste-motor.ts']); // 0.7.81: o autoteste (clique na aba Dados) só lista, para conferir que o CRM responde; // 0.7.79: o botão "Procurar nos backups do CRM" (clique na aba Dados)
    expect(usam(/\.backupCrmBaixarParte\(|backupCrmBaixarParte: \(p\)/)).toEqual(['src/sidepanel/App.tsx', 'src/sidepanel/Dados.tsx', 'src/sidepanel/RecuperarEtiquetas.tsx']); // 0.7.79: o botão "Procurar nos backups do CRM" (clique na aba Dados)
    for (const f of arquivos.filter((a) => a.caminho.startsWith('src/background/'))) expect(f.codigo, f.caminho).not.toMatch(/backupCrmListar|backupCrmBaixarParte/);
  });

  it('em Dados a lista só é buscada dentro da função do clique; no App, só quando o cartão de vazio aparece e há login', () => {
    const dados = ler('src/sidepanel/Dados.tsx');
    expect(dados).toMatch(/async function verBackupsDoCrm\(\)[\s\S]*?backupCrmListar\(\)/);
    expect(dados).toMatch(/onClick=\{\(\) => void verBackupsDoCrm\(\)\}/);
    const app = ler('src/sidepanel/App.tsx');
    expect(app).toMatch(/if \(!cartaoVazioVisivel \|\| !logadoNoCrm\) return;[\s\S]*?backupCrmListar\(\)/);
    expect(app).toMatch(/restaurarCartaoDoCrm\(\)[\s\S]*?window\.confirm/);
  });

  it('nenhum ouvinte de mudança, alarme ou intervalo chama o backup no CRM (fora do módulo de alarmes, que é o único previsto)', () => {
    const chamadores = /backupCrmEnviarParte|backupCrmListar|backupCrmBaixarParte|pedirBackupCrm|rodarBackupCrm|fazerBackupCrm/;
    for (const a of arquivos) {
      if (a.caminho === MODULO_ALARMES || a.caminho.endsWith('servico-crm.ts') || a.caminho.endsWith('leads.ts') || a.caminho.endsWith('backup-crm.ts')) continue;
      for (const m of a.codigo.matchAll(/(setInterval|aoMudar|onChanged|onAlarm|MutationObserver)\s*\(([\s\S]{0,400})/g)) {
        expect(m[2]!.split(/\n\s*\n/)[0], `${a.caminho} perto de ${m[1]}`).not.toMatch(chamadores);
      }
    }
  });

  it('as 3 chamadas novas estão no contrato do serviço (para o painel falar com o service worker)', () => {
    for (const m of ['backupCrmEnviarParte', 'backupCrmListar', 'backupCrmBaixarParte']) expect(METODOS_LEADS).toContain(m);
  });
});

describe('o que não pode vazar', () => {
  it('o estado do backup no CRM fica FORA do backup (nunca entra no arquivo nem no CRM)', async () => {
    const db = await abrirBanco(`arq-backup-crm-${Date.now()}`);
    await salvarEstadoBackupCrm(db, { ...ESTADO_BACKUP_CRM_PADRAO, ultimoEm: new Date().toISOString(), pendenteDesde: new Date().toISOString(), ultimoErro: 'x' });
    const json = JSON.stringify(await exportarTudo(db, new Date(), '0.7.77'));
    expect(json).not.toMatch(/backupCrm|pendenteDesde|retryEm/);
  });

  it('a lógica compartilhada não conhece chrome nem DOM; só o módulo de alarmes e o painel falam com o chrome', () => {
    for (const f of ['src/shared/backup-crm.ts', 'src/shared/backup-crm-binario.ts', 'src/shared/servico-backup.ts']) expect(ler(f), f).not.toMatch(/\bchrome\b|\bdocument\b|\bwindow\b/);
    expect(ler('src/sidepanel/restaurar-crm.ts')).not.toMatch(/\bchrome\b|\bdocument\b|\bwindow\b/);
  });

  it('nenhum log com conteúdo do backup (console só no ServicoCrm, que registra caminho e motivo)', () => {
    for (const f of DO_BACKUP) expect(ler(f), f).not.toMatch(/console\.(log|info|warn|error)/);
  });

  it('o manifesto: versão 0.7.77, só as permissões de sempre (alarms e downloads já existiam) e nenhum host novo', () => {
    const m = JSON.parse(readFileSync(join(RAIZ, 'public/manifest.json'), 'utf8')) as { version: string; permissions: string[]; host_permissions: string[] };
    expect(m.version).toBe('0.7.87');
    expect([...m.permissions].sort()).toEqual(['alarms', 'downloads', 'notifications', 'scripting', 'sidePanel', 'storage']);
    expect(m.host_permissions).toEqual(['https://web.whatsapp.com/*', 'https://lembretes.salvitarn.com.br/*']);
    expect(JSON.stringify(m)).not.toContain('localhost');
  });
});
