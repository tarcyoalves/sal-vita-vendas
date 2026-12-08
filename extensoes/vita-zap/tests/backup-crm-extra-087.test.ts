// 0.7.87: backup extra no CRM (carona na ida da Carteira e depois de atualizar a extensão), teto de 4 por dia e hash do conteúdo.
// Mesmo estilo do orquestrador: ServicoCrm real + CRM falso. Dados fictícios.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ESTADO_BACKUP_CRM_PADRAO,
  TETO_ENVIOS_DIA,
  TETO_ENVIOS_DIA_JANELA,
  devidoNaAtualizacao,
  devidoNoExtra,
  enviosDeHoje,
  fazerBackupCrm,
  normalizarEstadoBackupCrm,
  type DepsBackupCrm,
  type EstadoBackupCrm,
  type MotivoBackupCrm,
} from '../src/shared/backup-crm';
import { ehPedidoBackupCrm } from '../src/shared/backup-crm-mensagens';
import { hashDoConteudo } from '../src/shared/backup-crm-binario';
import type { BackupArquivo } from '../src/shared/exportar';
import { RepositorioLocal } from '../src/shared/repositorio-local';
import { ServicoCrm } from '../src/shared/servico-crm';
import { backupDeTeste, T0_BACKUP } from './ajuda/backup-falso';
import { instalarChromeFalso } from './ajuda/chrome-falso';
import { BASE, criarCrmFalso, EMAIL, SENHA, type CrmFalso } from './ajuda/crm-falso';

const HORA = 3_600_000;
let agoraMs = T0_BACKUP.getTime(); // 03/12 11:45 em Fortaleza
const agora = (): number => agoraMs;

let crm: CrmFalso;
let servico: ServicoCrm;
let estado: EstadoBackupCrm;
let gerado: () => BackupArquivo;
let n = 0;

const deps = (): DepsBackupCrm => ({
  lerEstado: async () => estado,
  salvarEstado: async (e) => void (estado = e),
  gerar: async () => gerado(),
  temLogin: async () => (await servico.conta()).usuario != null,
  enviarParte: (e) => servico.backupCrmEnviarParte(e),
  agendarRetry: async () => undefined,
  cancelarRetry: async () => undefined,
  versaoExtensao: () => '0.7.87',
  novoUploadId: () => `upload-extra-${(n += 1)}-abcdefgh`,
});
const rodar = (motivo: MotivoBackupCrm) => fazerBackupCrm(deps(), new Date(agoraMs), motivo);
const envios = () => crm.chamadas('zapBackup.enviar');
/** Os dados mudaram: o conteúdo (não a data de geração) é outro. */
const mudarDados = (linhas: number) => void (gerado = () => ({ ...backupDeTeste(linhas), geradoEm: new Date(agoraMs).toISOString() }));

beforeEach(async () => {
  agoraMs = T0_BACKUP.getTime();
  instalarChromeFalso();
  crm = criarCrmFalso([], agora);
  vi.stubGlobal('fetch', crm.fetch);
  vi.spyOn(console, 'debug').mockImplementation(() => undefined);
  servico = new ServicoCrm(new RepositorioLocal(agora), crm.transporte, agora);
  estado = { ...ESTADO_BACKUP_CRM_PADRAO };
  gerado = () => backupDeTeste(50);
  await servico.definirUrl(BASE);
  expect((await servico.entrar(EMAIL, SENHA)).ok).toBe(true);
});

describe('regras puras', () => {
  it('extra: sem backup anterior vale; com menos de 3 h é "recente"; passou de 3 h vale; teto de 4 por dia bloqueia', () => {
    const t = new Date(agoraMs);
    expect(devidoNoExtra(ESTADO_BACKUP_CRM_PADRAO, t)).toBe('ok');
    expect(devidoNoExtra({ ...ESTADO_BACKUP_CRM_PADRAO, ultimoEm: new Date(agoraMs - 2 * HORA).toISOString() }, t)).toBe('recente');
    expect(devidoNoExtra({ ...ESTADO_BACKUP_CRM_PADRAO, ultimoEm: new Date(agoraMs - 3 * HORA).toISOString() }, t)).toBe('recente'); // exatamente 3 h ainda não
    expect(devidoNoExtra({ ...ESTADO_BACKUP_CRM_PADRAO, ultimoEm: new Date(agoraMs - 3 * HORA - 60_000).toISOString() }, t)).toBe('ok');
    const cheio = { ...ESTADO_BACKUP_CRM_PADRAO, ultimoEm: new Date(agoraMs - 5 * HORA).toISOString(), enviosDia: '2026-12-03', enviosHoje: TETO_ENVIOS_DIA };
    expect(devidoNoExtra(cheio, t)).toBe('teto');
    expect(TETO_ENVIOS_DIA).toBe(4); // o servidor aceita 6 por dia: ficam 2 de folga
  });

  it('o contador é do dia de Fortaleza: ontem não conta hoje', () => {
    const ontem = { ...ESTADO_BACKUP_CRM_PADRAO, enviosDia: '2026-12-02', enviosHoje: 4 };
    expect(enviosDeHoje(ontem, new Date(agoraMs))).toBe(0);
    expect(devidoNaAtualizacao(ontem, new Date(agoraMs))).toBe('ok');
    expect(devidoNaAtualizacao({ ...ontem, enviosDia: '2026-12-03' }, new Date(agoraMs))).toBe('teto');
  });

  it('o estado antigo (sem os campos novos) é lido sem erro', () => {
    expect(normalizarEstadoBackupCrm({ ultimoEm: '2026-12-03T14:45:00.000Z' })).toMatchObject({ ultimoHash: null, enviosDia: null, enviosHoje: 0 });
  });

  it('o hash é do CONTEÚDO: a data de geração e a versão da extensão não mudam o hash; um dado novo muda', async () => {
    const a = backupDeTeste(10);
    expect(await hashDoConteudo({ ...a, geradoEm: '2030-01-01T00:00:00.000Z', versaoExtensao: '9.9.9' })).toBe(await hashDoConteudo(a));
    expect(await hashDoConteudo(backupDeTeste(11))).not.toBe(await hashDoConteudo(a));
  });

  it('o painel pode pedir "extra" ao service worker', () => {
    expect(ehPedidoBackupCrm({ vz: 'backup-crm', acao: 'extra' })).toBe(true);
    expect(ehPedidoBackupCrm({ vz: 'backup-crm', acao: 'outra' })).toBe(false);
  });
});

describe('backup extra na ida da Carteira', () => {
  it('menos de 3 h do último backup: não envia nada (nem gera conteúdo para comparar)', async () => {
    estado = { ...ESTADO_BACKUP_CRM_PADRAO, ultimoEm: new Date(agoraMs - 2 * HORA).toISOString() };
    const gerar = vi.fn(async () => backupDeTeste(50));
    const r = await fazerBackupCrm({ ...deps(), gerar }, new Date(agoraMs), 'extra');
    expect(r).toEqual({ status: 'pulado', motivo: 'recente' });
    expect(gerar).not.toHaveBeenCalled();
    expect(envios()).toHaveLength(0);
  });

  it('mais de 3 h e dados mudaram: envia como automático e guarda hash e contagem do dia', async () => {
    await rodar('janela'); // 11:45: primeiro backup (50 contatos)
    agoraMs += 4 * HORA;
    mudarDados(55);
    const r = await rodar('extra');
    expect(r.status).toBe('feito');
    expect(crm.backup.copias).toHaveLength(2);
    expect(crm.backup.copias[1]!.origem).toBe('automatico');
    expect(estado).toMatchObject({ ultimoEm: new Date(agoraMs).toISOString(), enviosDia: '2026-12-03', enviosHoje: 2 });
    expect(estado.ultimoHash).toBe(await hashDoConteudo(gerado()));
  });

  it('mais de 3 h mas os dados são os mesmos (só a data de geração mudou): NÃO envia nada', async () => {
    await rodar('janela');
    const requisicoes = envios().length;
    agoraMs += 5 * HORA;
    gerado = () => ({ ...backupDeTeste(50), geradoEm: new Date(agoraMs).toISOString() }); // mesmo conteúdo
    const r = await rodar('extra');
    expect(r).toEqual({ status: 'pulado', motivo: 'sem-mudanca' });
    expect(envios()).toHaveLength(requisicoes);
    expect(crm.backup.copias).toHaveLength(1);
  });

  it('teto de 4 por dia, contando as janelas: o 5º pedido extra do dia não envia', async () => {
    estado = { ...ESTADO_BACKUP_CRM_PADRAO, ultimoEm: new Date(agoraMs - 4 * HORA).toISOString(), enviosDia: '2026-12-03', enviosHoje: 3 };
    mudarDados(60);
    expect((await rodar('extra')).status).toBe('feito'); // o 4º
    expect(estado.enviosHoje).toBe(4);
    agoraMs += 4 * HORA;
    mudarDados(61);
    expect(await rodar('extra')).toEqual({ status: 'pulado', motivo: 'teto-dia' });
    expect(crm.backup.copias).toHaveLength(1);
  });

  it('a janela de horário ainda sai com 4 envios no dia (o teto dela é 5), mas não passa disso; o botão manual sempre sai', async () => {
    estado = { ...ESTADO_BACKUP_CRM_PADRAO, enviosDia: '2026-12-03', enviosHoje: TETO_ENVIOS_DIA };
    expect((await rodar('janela')).status).toBe('feito');
    expect(estado.enviosHoje).toBe(TETO_ENVIOS_DIA_JANELA);
    agoraMs += 2 * HORA;
    mudarDados(70);
    expect(await rodar('janela')).toEqual({ status: 'pulado', motivo: 'teto-dia' });
    expect((await rodar('manual')).status).toBe('feito');
  });

  it('no dia seguinte a contagem recomeça', async () => {
    estado = { ...ESTADO_BACKUP_CRM_PADRAO, ultimoEm: new Date(agoraMs - 1 * HORA).toISOString(), enviosDia: '2026-12-03', enviosHoje: 4 };
    agoraMs += 24 * HORA;
    mudarDados(80);
    expect((await rodar('extra')).status).toBe('feito');
    expect(estado).toMatchObject({ enviosDia: '2026-12-04', enviosHoje: 1 });
  });

  it('sem login: nada é enviado; extensão vazia: nada é enviado', async () => {
    const semLogin = { ...deps(), temLogin: async () => false };
    expect(await fazerBackupCrm(semLogin, new Date(agoraMs), 'extra')).toEqual({ status: 'pulado', motivo: 'sem-login' });
    gerado = () => backupDeTeste(0);
    expect(await rodar('extra')).toEqual({ status: 'pulado', motivo: 'vazio' });
    expect(envios()).toHaveLength(0);
  });

  it('nunca em laço: pedidos extras repetidos viram no máximo um envio por mudança real', async () => {
    mudarDados(90);
    const rs = await Promise.all([rodar('extra'), rodar('extra'), rodar('extra')]);
    expect(rs.filter((r) => r.status === 'feito')).toHaveLength(1);
    expect(crm.backup.copias).toHaveLength(1);
    for (let i = 0; i < 5; i++) await rodar('extra');
    expect(crm.backup.copias).toHaveLength(1);
  });
});

describe('depois de atualizar a extensão', () => {
  it('envia mesmo com backup de há 20 minutos (sem a regra das 3 h) se os dados mudaram', async () => {
    await rodar('janela');
    agoraMs += 20 * 60_000;
    mudarDados(52);
    expect((await rodar('atualizacao')).status).toBe('feito');
    expect(crm.backup.copias).toHaveLength(2);
  });

  it('dados iguais ao último backup: nada é enviado', async () => {
    await rodar('janela');
    agoraMs += 20 * 60_000;
    expect(await rodar('atualizacao')).toEqual({ status: 'pulado', motivo: 'sem-mudanca' });
    expect(crm.backup.copias).toHaveLength(1);
  });

  it('respeita o teto de 4 por dia', async () => {
    estado = { ...ESTADO_BACKUP_CRM_PADRAO, enviosDia: '2026-12-03', enviosHoje: 4 };
    expect(await rodar('atualizacao')).toEqual({ status: 'pulado', motivo: 'teto-dia' });
    expect(envios()).toHaveLength(0);
  });

  it('o primeiro backup depois de atualizar de uma versão sem hash guardado envia (e passa a guardar o hash)', async () => {
    const r = await rodar('atualizacao');
    expect(r.status).toBe('feito');
    expect(estado.ultimoHash).not.toBeNull();
  });
});
