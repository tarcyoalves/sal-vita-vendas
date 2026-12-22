// Documento (CNPJ/CPF) digitado na tarefa. Vazio é permitido; preenchido tem que ser válido.
// Motivo: tasks.cnpj libera leitura de crédito para o atendente (server/lib/credito/carteira.ts),
// então não pode aceitar lixo nem número inventado.
import { validarDocumento } from './credito/documento';

export type DocumentoTarefa = { ok: true; documento: string | undefined } | { ok: false; erro: string };

export function validarDocumentoDaTarefa(valor?: string | null): DocumentoTarefa {
  const digitos = (valor ?? '').replace(/\D/g, '');
  if (!digitos) return { ok: true, documento: undefined };
  const v = validarDocumento(digitos);
  return v.ok ? { ok: true, documento: v.documento } : { ok: false, erro: v.erro };
}

/** Importação: documento inválido não vai para tasks.cnpj, mas não se perde (notas limitadas a 5000). */
export function anotarDocumentoInvalido(notes: string | null | undefined, valor: string): string {
  const linha = `CNPJ/CPF do arquivo (inválido): ${valor.trim().slice(0, 40)}`;
  return notes ? `${notes.slice(0, 5000 - linha.length - 1)}\n${linha}` : linha;
}
