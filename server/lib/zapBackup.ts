// Backup automático da extensão Vita Zap no CRM (03/12/2026).
// Esta camada não toca no banco: recebe um `ArmazemBackup` (SQL real em zapBackupStore.ts, memória nos testes).
// Regras (decisão do dono): 2 envios/dia por atendente; retenção dos últimos 4 por usuário; teto global de 50 MB
// comprimidos; no máximo 6 envios/dia por usuário (proteção contra laço); cada requisição ≤ 3 MB em base64
// (limite de 4,5 MB do corpo na Vercel Hobby). Nunca se registra conteúdo do backup em log.
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { TRPCError } from '@trpc/server';
import { spDateStr } from './tz';

export const FORMATO_BACKUP = 'gzip-json-v2';
export const PARTE_MAX_BASE64 = 3 * 1024 * 1024;
/** Fatia de leitura no download: 2 MiB brutos viram ~2,8 MB em base64, abaixo do limite de resposta da Vercel. */
export const PARTE_DOWNLOAD_BYTES = 2 * 1024 * 1024;
export const MAX_PARTES = 8;
export const MAX_COMPRIMIDO_BYTES = 8 * 1024 * 1024;
export const MAX_ORIGINAL_BYTES = 64 * 1024 * 1024;
export const RETENCAO_POR_USUARIO = 4;
export const TETO_GLOBAL_BYTES = 50 * 1024 * 1024;
export const ENVIOS_POR_DIA = 6;
export const PARTES_ORFAS_HORAS = 1;
export const ALERTA_SEM_BACKUP_DIAS = 2;

export const MSG_LIMITE_DIA = `Limite de ${ENVIOS_POR_DIA} backups por dia atingido. Tente de novo amanhã.`;
export const MSG_GRANDE_DEMAIS = `Backup grande demais: o máximo é ${MAX_COMPRIMIDO_BYTES / 1024 / 1024} MB comprimidos. Exporte os dados em arquivo e fale com o administrador.`;
export const MSG_SHA = 'A cópia chegou corrompida (verificação SHA-256 não confere). Tente enviar de novo.';

const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

export const enviarInput = z.object({
  uploadId: z.string().regex(/^[A-Za-z0-9_-]{16,64}$/),
  parte: z.number().int().min(1).max(MAX_PARTES),
  totalPartes: z.number().int().min(1).max(MAX_PARTES),
  dados: z.string().min(4).max(PARTE_MAX_BASE64).refine((s) => s.length % 4 === 0 && BASE64.test(s), 'base64 inválido'),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  tamanhoBytes: z.number().int().min(20).max(MAX_COMPRIMIDO_BYTES * 4), // declarado; > teto é recusado com mensagem clara
  tamanhoOriginal: z.number().int().min(1).max(MAX_ORIGINAL_BYTES),
  versaoExtensao: z.string().regex(/^[0-9A-Za-z.+-]{1,32}$/),
  origem: z.enum(['automatico', 'manual']),
}).strict().refine((v) => v.parte <= v.totalPartes, { message: 'parte maior que totalPartes', path: ['parte'] });
export type EnviarInput = z.infer<typeof enviarInput>;

export const baixarInput = z.object({
  id: z.number().int().positive(),
  parte: z.number().int().min(1).max(64).default(1),
}).strict();

// ── Armazém (contrato com o banco) ────────────────────────────────────────────────────────────
export interface MetaBackup {
  id: number;
  userId: number;
  criadoEm: Date;
  tamanhoBytes: number;
  tamanhoOriginal: number;
  versaoExtensao: string;
  formato: string;
  sha256: string;
  origem: string;
}
export interface UsuarioResumo { userId: number; nome: string; email: string }

export interface ArmazemBackup {
  /** Apaga partes de envios abandonados (mais velhas que `horas`). Só toca em zap_backup_partes. */
  limparPartesOrfas(horas: number): Promise<void>;
  /** Dia (AAAA-MM-DD) → conta mais um envio se ainda houver cota; false = cota esgotada. Atômico. */
  registrarEnvio(userId: number, dia: string, max: number): Promise<boolean>;
  acharPorSha(userId: number, sha256: string): Promise<number | null>;
  /** Marca a cópia existente como recém-feita (conteúdo idêntico ao de agora). */
  tocar(id: number, agora: Date): Promise<void>;
  guardarParte(p: { uploadId: string; userId: number; parte: number; totalPartes: number; base64: string }): Promise<void>;
  /** Números das partes já guardadas do envio. */
  partesRecebidas(uploadId: string, userId: number): Promise<number[]>;
  lerPartes(uploadId: string, userId: number): Promise<Array<{ parte: number; base64: string }>>;
  apagarPartes(uploadId: string, userId: number): Promise<void>;
  inserirBackup(m: Omit<MetaBackup, 'id' | 'criadoEm'> & { base64: string }, agora: Date): Promise<number>;
  listarMetas(): Promise<MetaBackup[]>;
  lerMeta(id: number): Promise<MetaBackup | null>;
  /** Só zap_backups; o armazém real ainda protege o mais recente de cada usuário. */
  apagarBackups(ids: number[]): Promise<void>;
  lerFatia(id: number, offsetBytes: number, bytes: number): Promise<{ base64: string } | null>;
  usuariosParaResumo(): Promise<UsuarioResumo[]>;
}

// ── Retenção ───────────────────────────────────────────────────────────────────────────────────
/**
 * Decide o que apagar. 1) mantém os `porUsuario` mais recentes de cada um; 2) se a soma passar do teto, apaga a cópia
 * mais antiga de quem tem mais cópias (empate: a cópia mais antiga de todas) até caber. A mais recente de cada usuário
 * NUNCA entra na lista, mesmo que o teto não seja atingido.
 */
export function planejarRetencao(
  metas: Array<Pick<MetaBackup, 'id' | 'userId' | 'criadoEm' | 'tamanhoBytes'>>,
  porUsuario = RETENCAO_POR_USUARIO,
  teto = TETO_GLOBAL_BYTES,
): number[] {
  const ordem = (a: { criadoEm: Date; id: number }, b: { criadoEm: Date; id: number }) =>
    b.criadoEm.getTime() - a.criadoEm.getTime() || b.id - a.id; // mais recente primeiro
  const grupos = new Map<number, typeof metas>();
  for (const m of metas) grupos.set(m.userId, [...(grupos.get(m.userId) ?? []), m]);
  const apagar: number[] = [];
  for (const [u, lista] of grupos) {
    const ord = [...lista].sort(ordem);
    apagar.push(...ord.slice(Math.max(1, porUsuario)).map((m) => m.id));
    grupos.set(u, ord.slice(0, Math.max(1, porUsuario)));
  }
  let total = 0;
  for (const lista of grupos.values()) for (const m of lista) total += m.tamanhoBytes;
  while (total > teto) {
    let alvoUser: number | null = null;
    for (const [u, lista] of grupos) {
      if (lista.length < 2) continue;
      if (alvoUser === null) { alvoUser = u; continue; }
      const atual = grupos.get(alvoUser)!;
      const maisCopias = lista.length > atual.length;
      const empateMaisAntiga = lista.length === atual.length &&
        lista[lista.length - 1].criadoEm.getTime() < atual[atual.length - 1].criadoEm.getTime();
      if (maisCopias || empateMaisAntiga) alvoUser = u;
    }
    if (alvoUser === null) break; // só restam as mais recentes: não se apaga mais nada
    const lista = grupos.get(alvoUser)!;
    const velha = lista.pop()!;
    apagar.push(velha.id);
    total -= velha.tamanhoBytes;
  }
  return apagar;
}

// ── Montagem e validação ─────────────────────────────────────────────────────────────────────────
export function sha256Hex(b: Buffer): string {
  return createHash('sha256').update(b).digest('hex');
}

function erro(code: ConstructorParameters<typeof TRPCError>[0]['code'], message: string): never {
  throw new TRPCError({ code, message });
}

export type ResultadoEnvio =
  | { concluido: false; recebidas: number; totalPartes: number }
  | { concluido: true; id: number; duplicado: boolean; tamanhoBytes: number; apagados: number };

/** Valida o conjunto montado: tamanho declarado, SHA-256, cabeçalho gzip e tamanho original (rodapé ISIZE do gzip). */
export function validarMontagem(bytes: Buffer, v: Pick<EnviarInput, 'sha256' | 'tamanhoBytes' | 'tamanhoOriginal'>): void {
  if (bytes.length > MAX_COMPRIMIDO_BYTES) erro('PAYLOAD_TOO_LARGE', MSG_GRANDE_DEMAIS);
  if (bytes.length !== v.tamanhoBytes) erro('BAD_REQUEST', 'O tamanho recebido não confere com o declarado. Tente enviar de novo.');
  if (sha256Hex(bytes) !== v.sha256) erro('BAD_REQUEST', MSG_SHA);
  if (bytes.length < 20 || bytes[0] !== 0x1f || bytes[1] !== 0x8b) erro('BAD_REQUEST', 'O arquivo enviado não é um backup compactado (gzip).');
  if (bytes.readUInt32LE(bytes.length - 4) !== v.tamanhoOriginal % 2 ** 32) erro('BAD_REQUEST', 'O tamanho original informado não confere com o conteúdo.');
}

export async function receberParte(
  arm: ArmazemBackup,
  userId: number,
  entrada: EnviarInput,
  agora: Date = new Date(),
): Promise<ResultadoEnvio> {
  if (entrada.tamanhoBytes > MAX_COMPRIMIDO_BYTES) erro('PAYLOAD_TOO_LARGE', MSG_GRANDE_DEMAIS);
  if (entrada.parte === 1) await arm.limparPartesOrfas(PARTES_ORFAS_HORAS); // sem cron: a faxina pega carona no início de cada envio

  const jaTem = await arm.partesRecebidas(entrada.uploadId, userId);
  if (entrada.parte === 1 && jaTem.length === 0) {
    // Mesmo conteúdo já guardado: só renova a data, não conta no limite diário nem regrava dados.
    const igual = await arm.acharPorSha(userId, entrada.sha256);
    if (igual !== null) {
      await arm.tocar(igual, agora);
      return { concluido: true, id: igual, duplicado: true, tamanhoBytes: entrada.tamanhoBytes, apagados: 0 };
    }
    if (!(await arm.registrarEnvio(userId, spDateStr(agora), ENVIOS_POR_DIA))) erro('TOO_MANY_REQUESTS', MSG_LIMITE_DIA);
  } else if (jaTem.length === 0 || !jaTem.includes(1)) {
    erro('BAD_REQUEST', 'Envio fora de ordem: comece pela parte 1.');
  }

  await arm.guardarParte({ uploadId: entrada.uploadId, userId, parte: entrada.parte, totalPartes: entrada.totalPartes, base64: entrada.dados });
  const recebidas = new Set([...jaTem, entrada.parte]);
  if (recebidas.size < entrada.totalPartes) return { concluido: false, recebidas: recebidas.size, totalPartes: entrada.totalPartes };

  const partes = (await arm.lerPartes(entrada.uploadId, userId)).sort((a, b) => a.parte - b.parte);
  const completo = partes.length === entrada.totalPartes && partes.every((p, i) => p.parte === i + 1);
  if (!completo) erro('BAD_REQUEST', 'Faltam partes do envio. Tente enviar de novo.');
  const bytes = Buffer.concat(partes.map((p) => Buffer.from(p.base64, 'base64')));
  try {
    validarMontagem(bytes, entrada);
  } catch (e) {
    await arm.apagarPartes(entrada.uploadId, userId); // envio inútil: não deixa lixo
    throw e;
  }

  const id = await arm.inserirBackup({
    userId, tamanhoBytes: bytes.length, tamanhoOriginal: entrada.tamanhoOriginal, versaoExtensao: entrada.versaoExtensao,
    formato: FORMATO_BACKUP, sha256: entrada.sha256, origem: entrada.origem, base64: bytes.toString('base64'),
  }, agora);
  await arm.apagarPartes(entrada.uploadId, userId);
  // Ordem segura: a cópia nova já está gravada; só depois se apaga o que passou da retenção.
  const apagar = planejarRetencao(await arm.listarMetas());
  if (apagar.length > 0) await arm.apagarBackups(apagar);
  return { concluido: true, id, duplicado: false, tamanhoBytes: bytes.length, apagados: apagar.length };
}

// ── Permissões, download e resumo ────────────────────────────────────────────────────────────────
export function podeBaixar(papel: string, solicitante: number, dono: number): boolean {
  return papel === 'admin' || papel === 'manager' || solicitante === dono;
}

export async function baixarParte(
  arm: ArmazemBackup,
  usuario: { id: number; role: string },
  entrada: z.infer<typeof baixarInput>,
) {
  const meta = await arm.lerMeta(entrada.id);
  // Não existe e não é seu: mesma resposta, para não revelar ids alheios.
  if (!meta || !podeBaixar(usuario.role, usuario.id, meta.userId)) erro('NOT_FOUND', 'Backup não encontrado.');
  const totalPartes = Math.max(1, Math.ceil(meta.tamanhoBytes / PARTE_DOWNLOAD_BYTES));
  if (entrada.parte > totalPartes) erro('BAD_REQUEST', 'Parte inexistente.');
  const fatia = await arm.lerFatia(meta.id, (entrada.parte - 1) * PARTE_DOWNLOAD_BYTES, PARTE_DOWNLOAD_BYTES);
  if (!fatia) erro('NOT_FOUND', 'Backup não encontrado.');
  return {
    id: meta.id, parte: entrada.parte, totalPartes, dados: fatia.base64, sha256: meta.sha256,
    tamanhoBytes: meta.tamanhoBytes, tamanhoOriginal: meta.tamanhoOriginal, versaoExtensao: meta.versaoExtensao,
    formato: meta.formato, criadoEm: meta.criadoEm, userId: meta.userId,
  };
}

export type SituacaoBackup = 'ok' | 'atrasado' | 'nunca';
export interface LinhaResumo {
  userId: number; nome: string; email: string;
  ultimoEm: Date | null; ultimoId: number | null; tamanhoBytes: number | null; copias: number; situacao: SituacaoBackup;
}

export function montarResumo(usuarios: UsuarioResumo[], metas: MetaBackup[], agora: Date = new Date()) {
  const limite = agora.getTime() - ALERTA_SEM_BACKUP_DIAS * 24 * 3600 * 1000;
  const itens: LinhaResumo[] = usuarios.map((u) => {
    const minhas = metas.filter((m) => m.userId === u.userId).sort((a, b) => b.criadoEm.getTime() - a.criadoEm.getTime() || b.id - a.id);
    const ultimo = minhas[0] ?? null;
    const situacao: SituacaoBackup = !ultimo ? 'nunca' : ultimo.criadoEm.getTime() < limite ? 'atrasado' : 'ok';
    return { userId: u.userId, nome: u.nome, email: u.email, ultimoEm: ultimo?.criadoEm ?? null, ultimoId: ultimo?.id ?? null, tamanhoBytes: ultimo?.tamanhoBytes ?? null, copias: minhas.length, situacao };
  });
  // Quem está sem backup ou atrasado aparece primeiro.
  const peso = { nunca: 0, atrasado: 1, ok: 2 } as const;
  itens.sort((a, b) => peso[a.situacao] - peso[b.situacao] || a.nome.localeCompare(b.nome, 'pt-BR'));
  return { itens, usadoBytes: metas.reduce((s, m) => s + m.tamanhoBytes, 0), tetoBytes: TETO_GLOBAL_BYTES };
}
