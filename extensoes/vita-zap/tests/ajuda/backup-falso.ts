// Backup fictício (formato 2) para os testes do backup no CRM. `ruido` deixa o conteúdo pouco compressível (força várias partes).

import { randomBytes } from 'node:crypto';
import type { BackupArquivo } from '../../src/shared/exportar';

export const T0_BACKUP = new Date('2026-12-03T14:45:00.000Z'); // 11:45 em Fortaleza

export const backupDeTeste = (linhas: number, ruido = false): BackupArquivo => ({
  formato: 'vita-zap-backup',
  versao: 2,
  geradoEm: T0_BACKUP.toISOString(),
  versaoExtensao: '0.7.77',
  lojas: {
    contatos: Array.from({ length: linhas }, (_, i) => ({ chave: `c${i}`, nome: `Cliente ${i}${ruido ? randomBytes(40).toString('base64') : ''}`, rotuloData: null, ultimaConversa: null, revisarData: null, soNumero: false, pareceGrupo: false, temConversa: true, duplicado: false, varridoEm: '2026-12-03T10:00:00.000Z' })),
    campanhas: [], envios: [], naoEnviar: [], config: null, followups: [], followupConfig: null, reativacaoConfig: null, pedidos: null,
    reativacoes: [], julgamentos: [], acoesIa: [], resultadosTexto: [], conversasMinhas: [], funilSync: { sincronizadoEm: null, listouEm: null, pendentes: [] },
  },
});

