// 0.7.77: orquestrador do backup no CRM de ponta a ponta: ServicoCrm real + CRM falso (que espelha o servidor zapBackup) + dependências
// falsas só para o relógio, o alarme de nova tentativa e o estado. Dados fictícios.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ESPERA_RETRY_MIN,
  ESTADO_BACKUP_CRM_PADRAO,
  MSG_BACKUP_CRM_GRANDE,
  fazerBackupCrm,
  type DepsBackupCrm,
  type EstadoBackupCrm,
  type MotivoBackupCrm,
} from '../src/shared/backup-crm';
import { abrirBackup, prepararBackup } from '../src/shared/backup-crm-binario';
import type { BackupArquivo } from '../src/shared/exportar';
import { lerBackup } from '../src/shared/exportar';
import { RepositorioLocal } from '../src/shared/repositorio-local';
import { ServicoCrm } from '../src/shared/servico-crm';
import { nomeDaCopiaDeProtecao, restaurarBackupDoCrm } from '../src/sidepanel/restaurar-crm';
import { backupDeTeste, T0_BACKUP } from './ajuda/backup-falso';
import { instalarChromeFalso } from './ajuda/chrome-falso';
import { BASE, criarCrmFalso, EMAIL, SENHA, type CrmFalso } from './ajuda/crm-falso';

const T0 = T0_BACKUP; // 11:45 em Fortaleza
let agoraMs = T0.getTime();
const agora = (): number => agoraMs;

let crm: CrmFalso;
let servico: ServicoCrm;
let estado: EstadoBackupCrm;
let retries: number[];
let cancelados: number;
let gerado: () => BackupArquivo;
let n = 0;

function deps(extra: Partial<DepsBackupCrm> = {}): DepsBackupCrm {
  return {
    lerEstado: async () => estado,
    salvarEstado: async (e) => void (estado = e),
    gerar: async () => gerado(),
    temLogin: async () => (await servico.conta()).usuario != null,
    enviarParte: (e) => servico.backupCrmEnviarParte(e),
    agendarRetry: async (min) => void retries.push(min),
    cancelarRetry: async () => void (cancelados += 1),
    versaoExtensao: () => '0.7.77',
    novoUploadId: () => `upload-de-teste-${(n += 1)}-abcdefgh`,
    ...extra,
  };
}
const rodar = (motivo: MotivoBackupCrm, d: DepsBackupCrm = deps(), em: Date = new Date(agoraMs)) => fazerBackupCrm(d, em, motivo);
const envios = () => crm.chamadas('zapBackup.enviar');

async function entrar() {
  await servico.definirUrl(BASE);
  expect((await servico.entrar(EMAIL, SENHA)).ok).toBe(true);
}

beforeEach(async () => {
  agoraMs = T0.getTime();
  instalarChromeFalso();
  crm = criarCrmFalso([], agora);
  vi.stubGlobal('fetch', crm.fetch);
  vi.spyOn(console, 'debug').mockImplementation(() => undefined);
  servico = new ServicoCrm(new RepositorioLocal(agora), crm.transporte, agora);
  estado = { ...ESTADO_BACKUP_CRM_PADRAO };
  retries = [];
  cancelados = 0;
  gerado = () => backupDeTeste(50);
});

describe('envio ao CRM', () => {
  it('sucesso: envia o backup compactado, o CRM guarda a cópia idêntica e o estado anota quando, tamanho e id', async () => {
    await entrar();
    const r = await rodar('janela');
    expect(r).toMatchObject({ status: 'feito', duplicado: false });
    expect(crm.backup.copias).toHaveLength(1);
    const copia = crm.backup.copias[0]!;
    expect(copia).toMatchObject({ userId: 7, origem: 'automatico', versaoExtensao: '0.7.77', formato: 'gzip-json-v2' });
    expect(estado).toMatchObject({ ultimoEm: T0.toISOString(), ultimoId: copia.id, ultimoTamanho: copia.tamanhoBytes, ultimoOriginal: copia.tamanhoOriginal, pendenteDesde: null, ultimoErro: null, retryEm: null });
    expect(JSON.parse(String(await abrirBackup([copia.bytes.toString('base64')], copia.sha256)))).toMatchObject({ formato: 'vita-zap-backup', versao: 2 });
    expect(cancelados).toBeGreaterThanOrEqual(1); // nova tentativa pendente é cancelada
  });

  it('o botão "agora" marca a origem como manual; recuperação e janela, como automático', async () => {
    await entrar();
    await rodar('manual');
    expect(crm.backup.copias[0]!.origem).toBe('manual');
    agoraMs += 7 * 3_600_000;
    gerado = () => ({ ...backupDeTeste(51), geradoEm: new Date(agoraMs).toISOString() });
    await rodar('recuperacao');
    expect(crm.backup.copias[1]!.origem).toBe('automatico');
  });

  it('backup grande: várias partes na ordem, mesmo uploadId, SHA e tamanhos iguais em todas; cada requisição ≤ 3 MB de corpo', async () => {
    await entrar();
    gerado = () => backupDeTeste(60_000, true);
    const r = await rodar('manual');
    expect(r.status).toBe('feito');
    const chamadas = envios();
    expect(chamadas.length).toBeGreaterThanOrEqual(2);
    const ent = chamadas.map((c) => c.entrada as { uploadId: string; parte: number; totalPartes: number; sha256: string; tamanhoBytes: number; dados: string });
    expect(ent.map((e) => e.parte)).toEqual(ent.map((_, i) => i + 1));
    expect(new Set(ent.map((e) => e.uploadId)).size).toBe(1);
    expect(new Set(ent.map((e) => e.sha256)).size).toBe(1);
    expect(ent.every((e) => e.totalPartes === ent.length && e.dados.length <= 3 * 1024 * 1024)).toBe(true);
    expect(crm.backup.copias[0]!.tamanhoBytes).toBe(ent[0]!.tamanhoBytes);
    expect(chamadas.every((c) => c.credentials === 'include' && c.metodo === 'POST')).toBe(true);
  }, 30_000);

  it('conteúdo igual ao que o CRM já tem: o CRM só renova a data e as partes restantes nem sobem', async () => {
    await entrar();
    gerado = () => backupDeTeste(60_000, true);
    const fixo = gerado();
    gerado = () => fixo;
    await rodar('manual');
    const antes = envios().length;
    agoraMs += 3_600_000;
    const r = await rodar('manual', deps(), new Date(agoraMs));
    expect(r).toMatchObject({ status: 'feito', duplicado: true });
    expect(envios().length).toBe(antes + 1); // só a parte 1
    expect(crm.backup.copias).toHaveLength(1);
  }, 30_000);

  it('nunca envia extensão vazia: nenhuma chamada ao CRM e o estado (e a cópia boa) ficam como estavam', async () => {
    await entrar();
    await rodar('manual');
    const bom = { ...estado };
    gerado = () => backupDeTeste(0);
    agoraMs += 7 * 3_600_000;
    expect(await rodar('manual')).toEqual({ status: 'pulado', motivo: 'vazio' });
    expect(await rodar('recuperacao')).toEqual({ status: 'pulado', motivo: 'vazio' });
    expect(envios()).toHaveLength(1);
    expect(estado).toEqual(bom);
    expect(crm.backup.copias).toHaveLength(1);
  });

  it('sem login: não envia nada (zero chamadas), guarda "pendente" e cancela nova tentativa; depois do login a recuperação envia e limpa o pendente', async () => {
    const r = await rodar('janela');
    expect(r).toEqual({ status: 'pulado', motivo: 'sem-login' });
    expect(crm.requisicoes.filter((q) => q.url.pathname.includes('zapBackup'))).toHaveLength(0);
    expect(estado.pendenteDesde).toBe(T0.toISOString());
    await entrar();
    agoraMs += 7 * 3_600_000;
    const r2 = await rodar('recuperacao');
    expect(r2.status).toBe('feito');
    expect(estado.pendenteDesde).toBeNull();
  });

  it('a sessão cai no meio do envio (401): vira pendente, sem nova tentativa', async () => {
    await entrar();
    crm.sessaoInvisivel = true;
    const r = await rodar('janela');
    expect(r).toEqual({ status: 'pulado', motivo: 'sem-login' });
    expect(retries).toEqual([]);
    expect(estado.pendenteDesde).not.toBeNull();
    expect(estado.ultimoErro).toBeNull();
  });
});

describe('falha de rede: UMA nova tentativa depois de 10 min, depois desiste até a próxima janela', () => {
  it('rede cai → agenda a nova tentativa em 10 min e anota o erro sem lançar', async () => {
    await entrar();
    crm.semRede = true;
    const r = await rodar('janela');
    expect(r.status).toBe('erro');
    expect(retries).toEqual([ESPERA_RETRY_MIN]);
    expect(ESPERA_RETRY_MIN).toBe(10);
    expect(estado.retryEm).toBe(new Date(T0.getTime() + 10 * 60_000).toISOString());
    expect(estado.ultimoErro).toContain('Sem conexão');
    expect(estado.ultimoEm).toBeNull();
  });

  it('a nova tentativa funciona: envia, limpa o erro e a marca da nova tentativa', async () => {
    await entrar();
    crm.semRede = true;
    await rodar('janela');
    crm.semRede = false;
    agoraMs += 10 * 60_000;
    expect((await rodar('retry')).status).toBe('feito');
    expect(estado).toMatchObject({ retryEm: null, ultimoErro: null });
    expect(retries).toEqual([10]); // só a primeira falha agendou
  });

  it('a nova tentativa também falha: DESISTE (nenhum segundo agendamento) até a próxima janela', async () => {
    await entrar();
    crm.semRede = true;
    await rodar('janela');
    agoraMs += 10 * 60_000;
    const r = await rodar('retry');
    expect(r).toMatchObject({ status: 'erro', novaTentativaEm: null });
    expect(retries).toEqual([10]);
    expect(estado.retryEm).toBeNull();
    // e a recuperação do painel não insiste logo depois da falha
    expect(await rodar('recuperacao', deps(), new Date(agoraMs + 5 * 60_000))).toEqual({ status: 'pulado', motivo: 'em-dia' });
  });

  it('erro 500 do CRM conta como falha passageira; 429 (limite), 413 (grande) e 400 não repetem', async () => {
    await entrar();
    crm.backup.falhaNaChamada = 1;
    await rodar('janela');
    expect(retries).toEqual([10]);
    retries = [];
    crm.backup.forcarErro = { status: 429, code: 'TOO_MANY_REQUESTS', message: 'Limite de 6 backups por dia atingido. Tente de novo amanhã.' };
    const l = await rodar('manual');
    expect(l).toMatchObject({ status: 'erro', novaTentativaEm: null });
    expect(l.status === 'erro' && l.erro).toContain('Limite de 6 backups');
    crm.backup.forcarErro = { status: 413, code: 'PAYLOAD_TOO_LARGE', message: 'Backup grande demais' };
    expect(await rodar('manual')).toMatchObject({ status: 'erro', novaTentativaEm: null });
    crm.backup.forcarErro = { status: 400, code: 'BAD_REQUEST', message: 'SHA-256 não confere' };
    expect(await rodar('manual')).toMatchObject({ status: 'erro', novaTentativaEm: null });
    expect(retries).toEqual([]);
  });

  it('servidor sem o router zapBackup (CRM desatualizado): erro claro, sem nova tentativa', async () => {
    await entrar();
    crm.backup.ausente = true;
    const r = await rodar('janela');
    expect(r).toMatchObject({ status: 'erro', novaTentativaEm: null });
    expect(retries).toEqual([]);
  });

  it('não consegue agendar o alarme: o backup não quebra (só fica sem nova tentativa)', async () => {
    await entrar();
    crm.semRede = true;
    const r = await rodar('janela', deps({ agendarRetry: async () => Promise.reject(new Error('sem alarmes')) }));
    expect(r).toMatchObject({ status: 'erro', novaTentativaEm: null });
    expect(estado.retryEm).toBeNull();
  });
});

describe('regras de quando rodar e de concorrência', () => {
  it('nova tentativa sem nova tentativa marcada é ignorada; alarme da janela logo depois de um backup recente é pulado', async () => {
    await entrar();
    expect(await rodar('retry')).toEqual({ status: 'pulado', motivo: 'sem-retry' });
    await rodar('manual');
    expect(await rodar('janela', deps(), new Date(agoraMs + 20 * 60_000))).toEqual({ status: 'pulado', motivo: 'recente' });
    expect(envios()).toHaveLength(1);
  });

  it('janela da tarde roda mesmo com o backup da manhã de 6 h antes', async () => {
    await entrar();
    await rodar('janela');
    agoraMs += 6 * 3_600_000 - 30_000;
    expect((await rodar('janela', deps(), new Date(agoraMs))).status).toBe('feito');
  });

  it('dois pedidos ao mesmo tempo (alarme + painel) viram um envio só', async () => {
    await entrar();
    const [a, b] = await Promise.all([rodar('janela'), rodar('recuperacao')]);
    expect(a).toEqual(b);
    expect(envios()).toHaveLength(1);
  });

  it('falha em qualquer etapa nunca vira exceção', async () => {
    expect((await rodar('manual', deps({ lerEstado: async () => Promise.reject(new Error('banco fechado')) }))).status).toBe('erro');
    await entrar();
    expect(await rodar('manual', deps({ gerar: async () => Promise.reject(new Error('sem memória')) }))).toMatchObject({ status: 'erro', erro: 'sem memória' });
    expect((await rodar('manual', deps({ salvarEstado: async () => Promise.reject(new Error('disco cheio')) }))).status).toBe('feito');
  });

  it('backup acima de 8 MB comprimidos nem é tentado: mensagem clara e nenhuma chamada', async () => {
    await entrar();
    const grande = backupDeTeste(190_000, true);
    const p = await prepararBackup(grande);
    expect(p.tamanhoBytes).toBeGreaterThan(8 * 1024 * 1024);
    gerado = () => grande;
    const r = await rodar('manual');
    expect(r).toEqual({ status: 'erro', erro: MSG_BACKUP_CRM_GRANDE, novaTentativaEm: null });
    expect(envios()).toHaveLength(0);
  }, 60_000);
});

describe('restauração a partir do CRM', () => {
  async function guardarCopia(b: BackupArquivo = backupDeTeste(30)): Promise<number> {
    await entrar();
    gerado = () => b;
    const r = await rodar('manual');
    if (r.status !== 'feito') throw new Error('preparo falhou');
    return r.id;
  }
  function depsRestauracao(extra: Partial<Parameters<typeof restaurarBackupDoCrm>[0]> = {}) {
    const ordem: string[] = [];
    const aplicados: unknown[] = [];
    const arquivos: Array<{ nome: string; json: string }> = [];
    const d = {
      baixarParte: (p: { id: number; parte: number }) => servico.backupCrmBaixarParte(p),
      gerarCopiaLocal: async () => backupDeTeste(5),
      baixarArquivo: async (nome: string, json: string) => void (ordem.push('copia'), arquivos.push({ nome, json })),
      aplicar: async (b: unknown) => void (ordem.push('aplicar'), aplicados.push(b)),
      agora: () => new Date('2026-12-03T20:05:00.000Z'),
      ...extra,
    };
    return { d, ordem, aplicados, arquivos };
  }

  it('baixa as partes, confere o SHA, guarda ANTES a cópia dos dados de agora e só então aplica', async () => {
    const id = await guardarCopia(backupDeTeste(30));
    const t = depsRestauracao();
    const r = await restaurarBackupDoCrm(t.d, id, 'mesclar');
    expect(r.ok).toBe(true);
    expect(t.ordem).toEqual(['copia', 'aplicar']);
    expect(t.arquivos[0]!.nome).toBe('VitaZap-backups/antes-de-restaurar-2026-12-03-1705.json');
    expect(nomeDaCopiaDeProtecao(new Date('2026-12-03T20:05:00.000Z'))).toBe(t.arquivos[0]!.nome);
    expect(lerBackup(t.arquivos[0]!.json).ok).toBe(true);
    expect((t.aplicados[0] as { contatos: unknown[] }).contatos).toHaveLength(30);
    expect(r.ok && r.copiaLocal).toBe(t.arquivos[0]!.nome);
  });

  it('o modo escolhido (mesclar ou substituir) chega ao importador', async () => {
    const id = await guardarCopia();
    const modos: string[] = [];
    await restaurarBackupDoCrm(depsRestauracao({ aplicar: async (_b, modo) => void modos.push(modo) }).d, id, 'substituir');
    expect(modos).toEqual(['substituir']);
  });

  it('cópia de proteção não gravada (download falhou): NADA é restaurado', async () => {
    const id = await guardarCopia();
    const t = depsRestauracao({ baixarArquivo: async () => Promise.reject(new Error('o Chrome interrompeu o download')) });
    const r = await restaurarBackupDoCrm(t.d, id, 'mesclar');
    expect(r.ok).toBe(false);
    expect(!r.ok && r.erro).toContain('nada foi restaurado');
    expect(t.aplicados).toHaveLength(0);
  });

  it('extensão vazia: não há o que proteger, então só restaura (sem arquivo de proteção)', async () => {
    const id = await guardarCopia();
    const t = depsRestauracao({ gerarCopiaLocal: async () => backupDeTeste(0) });
    const r = await restaurarBackupDoCrm(t.d, id, 'mesclar');
    expect(r).toMatchObject({ ok: true, copiaLocal: null });
    expect(t.arquivos).toHaveLength(0);
    expect(t.aplicados).toHaveLength(1);
  });

  it('cópia corrompida no CRM (SHA não confere): nada é tocado, nem a cópia de proteção', async () => {
    const id = await guardarCopia();
    crm.backup.copias[0]!.bytes[30] ^= 0xff;
    const t = depsRestauracao();
    const r = await restaurarBackupDoCrm(t.d, id, 'mesclar');
    expect(r.ok).toBe(false);
    expect(!r.ok && r.erro).toContain('SHA-256');
    expect(t.ordem).toEqual([]);
  });

  it('backup de outra pessoa não é baixado (atendente só o próprio) e id inexistente dá mensagem clara', async () => {
    await guardarCopia();
    crm.backup.copias[0]!.userId = 99;
    const r = await restaurarBackupDoCrm(depsRestauracao().d, crm.backup.copias[0]!.id, 'mesclar');
    expect(r).toMatchObject({ ok: false });
    expect(!r.ok && r.erro).toContain('não encontrado');
  });

  it('restaurar um backup grande de várias partes devolve exatamente o que foi enviado', async () => {
    const original = backupDeTeste(60_000, true);
    const id = await guardarCopia(original);
    expect(crm.backup.copias[0]!.tamanhoBytes).toBeGreaterThan(2 * 1024 * 1024); // precisa de mais de uma parte no download
    const t = depsRestauracao({ gerarCopiaLocal: async () => backupDeTeste(0) });
    const r = await restaurarBackupDoCrm(t.d, id, 'mesclar');
    expect(r.ok).toBe(true);
    expect((t.aplicados[0] as { contatos: unknown[] }).contatos).toHaveLength(60_000);
    expect(crm.chamadas('zapBackup.baixar').length).toBeGreaterThanOrEqual(2);
  }, 60_000);

  it('lista dos meus backups: só os meus, do mais novo ao mais antigo, e só 4 ficam guardados', async () => {
    await entrar();
    for (let i = 0; i < 6; i++) {
      agoraMs += 3_600_000;
      gerado = () => ({ ...backupDeTeste(10 + i), geradoEm: new Date(agoraMs).toISOString() });
      await rodar('manual', deps(), new Date(agoraMs));
    }
    const l = await servico.backupCrmListar();
    expect(l.ok).toBe(true);
    if (!l.ok) return;
    expect(l.valor).toHaveLength(4);
    expect(l.valor.map((x) => x.criadoEm)).toEqual([...l.valor.map((x) => x.criadoEm)].sort((a, b) => b - a));
    expect(l.valor[0]).toMatchObject({ origem: 'manual', versaoExtensao: '0.7.77' });
    expect(Object.keys(l.valor[0]!)).not.toContain('bytes');
  });

  it('sem login: listar e baixar não fazem nenhuma chamada', async () => {
    const l = await servico.backupCrmListar();
    const b = await servico.backupCrmBaixarParte({ id: 1, parte: 1 });
    expect(l.ok || b.ok).toBe(false);
    expect(crm.requisicoes).toHaveLength(0);
  });
});
