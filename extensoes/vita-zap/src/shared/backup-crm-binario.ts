// Conversões do backup no CRM (0.7.77): JSON → gzip → SHA-256 → partes em base64 (e o caminho de volta).
// Só APIs padrão da web que existem no service worker, no painel e no Node 18+ (CompressionStream, crypto.subtle, btoa/atob):
// nada de chrome, DOM nem pacote novo. O gzip é o mesmo formato que o servidor confere (cabeçalho 1f 8b e tamanho original no rodapé).

import type { BackupArquivo } from './exportar';

/**
 * Tamanho de cada parte, em bytes ANTES do base64. Múltiplo de 3 (o base64 de cada parte não leva "=" no meio) e ~2,8 MB depois de
 * codificado: abaixo dos 3 MB que o servidor aceita por requisição (a Vercel grátis corta o corpo em 4,5 MB).
 */
export const PARTE_BYTES = 2_097_150;
/** Teto de um backup comprimido (igual ao do servidor): acima disso nem se tenta enviar. */
export const MAX_COMPRIMIDO_BYTES = 8 * 1024 * 1024;

export async function lerStream(stream: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  const pedacos: Uint8Array[] = [];
  let total = 0;
  const leitor = stream.getReader();
  for (;;) {
    const { done, value } = await leitor.read();
    if (done) break;
    pedacos.push(value);
    total += value.length;
  }
  const saida = new Uint8Array(total);
  let pos = 0;
  for (const p of pedacos) {
    saida.set(p, pos);
    pos += p.length;
  }
  return saida;
}

async function passar(bytes: Uint8Array, transformador: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const escritor = transformador.writable.getWriter();
  const lendo = lerStream(transformador.readable as ReadableStream<Uint8Array>);
  await escritor.write(bytes as BufferSource);
  await escritor.close();
  return lendo;
}

export const comprimirGzip = (bytes: Uint8Array): Promise<Uint8Array> => passar(bytes, new CompressionStream('gzip'));
export const descomprimirGzip = (bytes: Uint8Array): Promise<Uint8Array> => passar(bytes, new DecompressionStream('gzip'));

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as BufferSource));
  return Array.from(h, (x) => x.toString(16).padStart(2, '0')).join('');
}

export function paraBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCodePoint(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

export function deBase64(b64: string): Uint8Array {
  const bin = atob(b64);
  const saida = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) saida[i] = bin.codePointAt(i) ?? 0;
  return saida;
}

export function juntar(partes: Uint8Array[]): Uint8Array {
  const saida = new Uint8Array(partes.reduce((n, p) => n + p.length, 0));
  let pos = 0;
  for (const p of partes) {
    saida.set(p, pos);
    pos += p.length;
  }
  return saida;
}

export interface BackupPreparado {
  /** Partes em base64, na ordem. */
  partes: string[];
  sha256: string;
  /** Tamanho do gzip. */
  tamanhoBytes: number;
  /** Tamanho do JSON antes de comprimir (bytes UTF-8). */
  tamanhoOriginal: number;
}

/** JSON compacto (sem recuo) → gzip → SHA-256 do gzip → partes em base64. Não grava nada. */
export async function prepararBackup(backup: BackupArquivo): Promise<BackupPreparado> {
  const original = new TextEncoder().encode(JSON.stringify(backup));
  const gz = await comprimirGzip(original);
  const partes: string[] = [];
  for (let i = 0; i < gz.length; i += PARTE_BYTES) partes.push(paraBase64(gz.subarray(i, i + PARTE_BYTES)));
  return { partes, sha256: await sha256Hex(gz), tamanhoBytes: gz.length, tamanhoOriginal: original.length };
}

/**
 * 0.7.87: hash do CONTEÚDO do backup, sem a data de geração nem a versão da extensão (só mudam por si). Serve para não reenviar o que o CRM já tem.
 */
export async function hashDoConteudo(backup: BackupArquivo): Promise<string> {
  return sha256Hex(new TextEncoder().encode(JSON.stringify({ ...backup, geradoEm: '', versaoExtensao: '' })));
}

/** Monta o texto do backup a partir das partes baixadas. Confere o SHA-256 antes de descomprimir: cópia corrompida nunca é restaurada. */
export async function abrirBackup(partesBase64: string[], sha256Esperado: string): Promise<string> {
  const gz = juntar(partesBase64.map(deBase64));
  if ((await sha256Hex(gz)) !== sha256Esperado) throw new Error('A cópia baixada do CRM não confere (SHA-256). Nada foi restaurado; tente de novo.');
  return new TextDecoder().decode(await descomprimirGzip(gz));
}
