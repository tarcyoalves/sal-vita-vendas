// Espelho em memória do router `zapBackup` do CRM (server/routers/zapBackup.ts + server/lib/zapBackup.ts, publicados em main no commit
// dcc9c17). Mesmas regras que importam para a extensão: partes de até 3 MB em base64, SHA-256 e tamanho conferidos na montagem, máximo
// 8 MB comprimido, retenção das 4 últimas por usuário, 6 envios por dia, mesmo conteúdo só renova a data. Dados fictícios.

import { createHash } from 'node:crypto';

export const MAX_COMPRIMIDO = 8 * 1024 * 1024;
export const PARTE_MAX_BASE64 = 3 * 1024 * 1024;
export const PARTE_DOWNLOAD_BYTES = 2 * 1024 * 1024;
export const ENVIOS_POR_DIA = 6;
export const RETENCAO = 4;

export interface CopiaFalsa {
  id: number;
  userId: number;
  criadoEm: Date;
  tamanhoBytes: number;
  tamanhoOriginal: number;
  versaoExtensao: string;
  formato: string;
  sha256: string;
  origem: string;
  bytes: Buffer;
}

export interface ServidorBackupFalso {
  copias: CopiaFalsa[];
  partes: Map<string, Buffer[]>;
  envios: Map<string, number>;
  proximoId: number;
  /** zapBackup.* não existe (servidor anterior). */
  ausente: boolean;
  /** A N-ésima chamada a `enviar` (contando desde que foi definido) devolve erro 500; null = nunca. */
  falhaNaChamada: number | null;
  chamadasEnviar: number;
  /** Se definido, toda chamada a `enviar` falha com este status/código (ex.: 429). */
  forcarErro: { status: number; code: string; message: string } | null;
}

export function criarServidorBackup(): ServidorBackupFalso {
  return { copias: [], partes: new Map(), envios: new Map(), proximoId: 1, ausente: false, falhaNaChamada: null, chamadasEnviar: 0, forcarErro: null };
}

export type RespostaServidor = { ok: true; dados: unknown } | { ok: false; status: number; code: string; message: string };
const falha = (status: number, code: string, message: string): RespostaServidor => ({ ok: false, status, code, message });
const sha = (b: Buffer): string => createHash('sha256').update(b).digest('hex');

export function tratarBackup(s: ServidorBackupFalso, caminho: string, dados: Record<string, unknown> | undefined, usuario: { id: number; papel: string }, agora: Date): RespostaServidor {
  if (caminho === 'zapBackup.enviar') {
    s.chamadasEnviar += 1;
    if (s.forcarErro) return falha(s.forcarErro.status, s.forcarErro.code, s.forcarErro.message);
    if (s.falhaNaChamada === s.chamadasEnviar) return falha(500, 'INTERNAL_SERVER_ERROR', 'falha ao gravar');
    const d = dados as { uploadId: string; parte: number; totalPartes: number; dados: string; sha256: string; tamanhoBytes: number; tamanhoOriginal: number; versaoExtensao: string; origem: string };
    if (d.dados.length > PARTE_MAX_BASE64) return falha(400, 'BAD_REQUEST', 'parte grande demais');
    if (d.tamanhoBytes > MAX_COMPRIMIDO) return falha(413, 'PAYLOAD_TOO_LARGE', 'Backup grande demais: o máximo é 8 MB comprimidos.');
    const dia = agora.toISOString().slice(0, 10);
    const chave = `${usuario.id}|${d.uploadId}`;
    const igual = s.copias.find((c) => c.userId === usuario.id && c.sha256 === d.sha256);
    if (d.parte === 1 && !s.partes.has(chave)) {
      if (igual) {
        igual.criadoEm = agora;
        return { ok: true, dados: { concluido: true, id: igual.id, duplicado: true, tamanhoBytes: d.tamanhoBytes, apagados: 0 } };
      }
      const k = `${usuario.id}|${dia}`;
      const n = s.envios.get(k) ?? 0;
      if (n >= ENVIOS_POR_DIA) return falha(429, 'TOO_MANY_REQUESTS', `Limite de ${ENVIOS_POR_DIA} backups por dia atingido. Tente de novo amanhã.`);
      s.envios.set(k, n + 1);
      s.partes.set(chave, []);
    } else if (!s.partes.has(chave)) return falha(400, 'BAD_REQUEST', 'Envio fora de ordem: comece pela parte 1.');
    const lista = s.partes.get(chave)!;
    lista[d.parte - 1] = Buffer.from(d.dados, 'base64');
    if (lista.filter(Boolean).length < d.totalPartes) return { ok: true, dados: { concluido: false, recebidas: lista.filter(Boolean).length, totalPartes: d.totalPartes } };
    const bytes = Buffer.concat(lista);
    s.partes.delete(chave);
    if (bytes.length > MAX_COMPRIMIDO) return falha(413, 'PAYLOAD_TOO_LARGE', 'Backup grande demais: o máximo é 8 MB comprimidos.');
    if (bytes.length !== d.tamanhoBytes || sha(bytes) !== d.sha256) return falha(400, 'BAD_REQUEST', 'A cópia chegou corrompida (verificação SHA-256 não confere). Tente enviar de novo.');
    if (bytes[0] !== 0x1f || bytes[1] !== 0x8b || bytes.readUInt32LE(bytes.length - 4) !== d.tamanhoOriginal % 2 ** 32) return falha(400, 'BAD_REQUEST', 'O arquivo enviado não é um backup compactado (gzip).');
    const id = s.proximoId++;
    s.copias.push({ id, userId: usuario.id, criadoEm: agora, tamanhoBytes: bytes.length, tamanhoOriginal: d.tamanhoOriginal, versaoExtensao: d.versaoExtensao, formato: 'gzip-json-v2', sha256: d.sha256, origem: d.origem, bytes });
    const minhas = s.copias.filter((c) => c.userId === usuario.id).sort((a, b) => b.criadoEm.getTime() - a.criadoEm.getTime() || b.id - a.id);
    const apagar = new Set(minhas.slice(RETENCAO).map((c) => c.id));
    s.copias = s.copias.filter((c) => !apagar.has(c.id));
    return { ok: true, dados: { concluido: true, id, duplicado: false, tamanhoBytes: bytes.length, apagados: apagar.size } };
  }
  if (caminho === 'zapBackup.listarMeus') {
    return { ok: true, dados: s.copias.filter((c) => c.userId === usuario.id).sort((a, b) => b.criadoEm.getTime() - a.criadoEm.getTime()).map(({ bytes: _b, ...meta }) => meta) };
  }
  if (caminho === 'zapBackup.baixar') {
    const d = dados as { id: number; parte?: number };
    const c = s.copias.find((x) => x.id === d.id);
    if (!c || (c.userId !== usuario.id && usuario.papel !== 'admin' && usuario.papel !== 'manager')) return falha(404, 'NOT_FOUND', 'Backup não encontrado.');
    const parte = d.parte ?? 1;
    const totalPartes = Math.max(1, Math.ceil(c.tamanhoBytes / PARTE_DOWNLOAD_BYTES));
    if (parte > totalPartes) return falha(400, 'BAD_REQUEST', 'Parte inexistente.');
    return { ok: true, dados: { id: c.id, parte, totalPartes, dados: c.bytes.subarray((parte - 1) * PARTE_DOWNLOAD_BYTES, parte * PARTE_DOWNLOAD_BYTES).toString('base64'), sha256: c.sha256, tamanhoBytes: c.tamanhoBytes, tamanhoOriginal: c.tamanhoOriginal, versaoExtensao: c.versaoExtensao, formato: c.formato, criadoEm: c.criadoEm, userId: c.userId } };
  }
  return falha(404, 'NOT_FOUND', 'procedure inexistente');
}
