import { useState } from 'react';
import { toast } from 'sonner';
import { trpc } from '../lib/trpc';
import { Button } from './ui/button';
import { Skeleton } from './ui/skeleton';
import { QueryError } from './QueryError';
import { Panel, PanelHeader } from './layout/Page';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from './ui/table';

// Seção "Backups do Vita Zap" (página Atendentes, só admin). A extensão envia sozinha 2x/dia; aqui o admin confere quem está
// em dia e baixa o arquivo .json de um atendente para restaurar no PC dele (aba Dados da extensão, "Importar").

const fmtMB = (b: number) => (b / 1024 / 1024).toLocaleString('pt-BR', { maximumFractionDigits: 2 });
const fmtKB = (b: number) => (b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${fmtMB(b)} MB`);
const fmtQuando = (d: Date | string | null) =>
  d ? new Date(d).toLocaleString('pt-BR', { timeZone: 'America/Fortaleza', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : 'nunca';

function base64ParaBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as BufferSource));
  return Array.from(h, (x) => x.toString(16).padStart(2, '0')).join('');
}

function salvarArquivo(blob: Blob, nome: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nome;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

const slug = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase() || 'atendente';

export function ZapBackupsPanel() {
  const resumo = trpc.zapBackup.resumoEquipe.useQuery(undefined, { staleTime: 60_000, refetchOnWindowFocus: false });
  const utils = trpc.useUtils();
  const [baixando, setBaixando] = useState<number | null>(null);

  async function baixar(userId: number, id: number, nome: string) {
    setBaixando(userId);
    try {
      const partes: Uint8Array[] = [];
      let total = 1;
      let meta: { sha256: string; criadoEm: Date } | null = null;
      for (let p = 1; p <= total; p++) {
        const r = await utils.zapBackup.baixar.fetch({ id, parte: p }, { staleTime: 0 });
        total = r.totalPartes;
        meta = { sha256: r.sha256, criadoEm: new Date(r.criadoEm) };
        partes.push(base64ParaBytes(r.dados));
      }
      const gz = new Uint8Array(partes.reduce((n, x) => n + x.length, 0));
      let off = 0;
      for (const x of partes) { gz.set(x, off); off += x.length; }
      if (meta && (await sha256Hex(gz)) !== meta.sha256) throw new Error('A cópia baixada não confere (SHA-256). Tente de novo.');
      const dia = (meta?.criadoEm ?? new Date()).toISOString().slice(0, 10);
      if (typeof DecompressionStream === 'function') {
        const json = await new Response(new Blob([gz as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip'))).blob();
        salvarArquivo(new Blob([json], { type: 'application/json' }), `vita-zap-backup-${slug(nome)}-${dia}.json`);
      } else {
        salvarArquivo(new Blob([gz as BlobPart], { type: 'application/gzip' }), `vita-zap-backup-${slug(nome)}-${dia}.json.gz`);
        toast.info('Este navegador não abre o arquivo compactado: foi baixado em .gz.');
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Não foi possível baixar o backup.');
    } finally {
      setBaixando(null);
    }
  }

  return (
    <Panel>
      <PanelHeader
        title="Backups do Vita Zap"
        description="A extensão envia uma cópia dos dados do atendente 2 vezes por dia (cerca de 11h45 e 17h45), sozinha. São guardadas as 4 últimas. Para restaurar, baixe o arquivo e use Importar na aba Dados da extensão, no computador do atendente."
      />
      {resumo.isError ? (
        <div className="p-4"><QueryError onRetry={() => void resumo.refetch()} retrying={resumo.isFetching} message="Não foi possível carregar os backups." /></div>
      ) : resumo.isLoading || !resumo.data ? (
        <div className="space-y-2 p-4"><Skeleton className="h-8 w-full" /><Skeleton className="h-8 w-full" /></div>
      ) : (
        <>
          <p className="border-b border-slate-200 px-4 py-2 text-xs text-slate-500">
            Espaço usado: {fmtMB(resumo.data.usadoBytes)} MB de {fmtMB(resumo.data.tetoBytes)} MB.
          </p>
          {resumo.data.itens.length === 0 ? (
            <p className="px-4 py-6 text-sm text-slate-500">Nenhum atendente cadastrado.</p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Atendente</TableHead>
                    <TableHead>Último backup</TableHead>
                    <TableHead>Tamanho</TableHead>
                    <TableHead>Cópias</TableHead>
                    <TableHead>Situação</TableHead>
                    <TableHead className="text-right">Ação</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {resumo.data.itens.map((l) => (
                    <TableRow key={l.userId}>
                      <TableCell className="font-medium text-slate-900">{l.nome}</TableCell>
                      <TableCell>{fmtQuando(l.ultimoEm)}</TableCell>
                      <TableCell>{l.tamanhoBytes ? fmtKB(l.tamanhoBytes) : '-'}</TableCell>
                      <TableCell>{l.copias}</TableCell>
                      <TableCell>
                        {l.situacao === 'ok' && <span className="text-green-700">Em dia</span>}
                        {l.situacao === 'atrasado' && <span className="font-medium text-amber-700">Sem backup há mais de 2 dias</span>}
                        {l.situacao === 'nunca' && <span className="font-medium text-amber-700">Nunca enviou</span>}
                      </TableCell>
                      <TableCell className="text-right">
                        {l.ultimoId !== null ? (
                          <Button size="sm" variant="outline" disabled={baixando === l.userId} onClick={() => void baixar(l.userId, l.ultimoId as number, l.nome)}>
                            {baixando === l.userId ? 'Baixando...' : 'Baixar'}
                          </Button>
                        ) : null}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </>
      )}
    </Panel>
  );
}
