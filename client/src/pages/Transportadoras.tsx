import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Download, MessageCircle, Pencil, Search, Trash2, Truck, X } from 'lucide-react';
import { trpc } from '../lib/trpc';
import { useAuth } from '../_core/hooks/useAuth';
import { Page, PageHeader, Panel, EmptyState } from '../components/layout/Page';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Textarea } from '../components/ui/textarea';
import { Skeleton } from '../components/ui/skeleton';
import { Badge } from '../components/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../components/ui/table';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '../components/ui/sheet';
import { QueryError } from '../components/QueryError';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { waMeLink } from '../../../shared/radar';
import { NOMES_REGIAO, REGIOES, TODAS_UFS, ufsDaRegiao, type Regiao } from '../../../server/lib/zapTransporte';

// "Transportadoras e motoristas": base única da empresa, alimentada pela extensão Vita Zap (nome do contato) e pelos atendentes.
// Todo usuário logado vê; edita o admin, o gerente ou quem cadastrou; só admin/gerente remove e exporta. Servidor: server/routers/zapTransporte.ts.

const POR_PAGINA = 50;
const CAMPO = 'h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm';
const NOME_TIPO: Record<string, string> = { motorista: 'Motorista', transportadora: 'Transportadora' };

const fmtData = (d: Date | string | null | undefined) =>
  d ? new Date(d).toLocaleDateString('pt-BR', { timeZone: 'America/Fortaleza', day: '2-digit', month: '2-digit', year: '2-digit' }) : '-';
const fmtTel = (t: string | null) => {
  const d = (t ?? '').replace(/\D/g, '');
  const m = /^55(\d{2})(\d{4,5})(\d{4})$/.exec(d);
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : t ?? '-';
};

function useDebounced<T>(valor: T, ms = 350): T {
  const [v, setV] = useState(valor);
  useEffect(() => { const t = setTimeout(() => setV(valor), ms); return () => clearTimeout(t); }, [valor, ms]);
  return v;
}

function baixarCsv(csv: string) {
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `transportadoras-motoristas-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

type Item = {
  id: number; nome: string; nomeLimpo: string | null; telefone: string | null; telefoneWhatsapp: string | null; tipo: string; cidade: string | null;
  uf: string | null; regioes: string[]; notas: string | null; origem: string; criadoPorNome: string | null; atualizadoEm: Date | string; podeEditar: boolean;
};

function Regioes({ lista }: { lista: string[] }) {
  if (lista.length === 0) return <span className="text-slate-400">Não definido</span>;
  return <span className="flex max-w-[260px] flex-wrap gap-1">{lista.map((u) => <Badge key={u} variant="neutral">{u}</Badge>)}</span>;
}

function LinkZap({ item }: { item: Item }) {
  if (!item.telefoneWhatsapp) return <span>-</span>;
  return (
    <a
      href={waMeLink(item.telefoneWhatsapp, '')}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1 whitespace-nowrap text-brand-700 underline"
      aria-label={`Abrir WhatsApp de ${item.nomeLimpo ?? item.nome}`}
    >
      <MessageCircle size={14} /> {fmtTel(item.telefone)}
    </a>
  );
}

export default function Transportadoras() {
  const { user } = useAuth();
  const staff = user?.role === 'admin' || user?.role === 'manager';
  const utils = trpc.useUtils();

  const [tipo, setTipo] = useState('');
  const [uf, setUf] = useState('');
  const [regiao, setRegiao] = useState('');
  const [interesse, setInteresse] = useState('');
  const [busca, setBusca] = useState('');
  const buscaFinal = useDebounced(busca);
  const [cursor, setCursor] = useState(0);
  const [editando, setEditando] = useState<Item | null>(null);
  const [removendo, setRemovendo] = useState<Item | null>(null);
  const [exportando, setExportando] = useState(false);

  const filtros = useMemo(
    () => ({
      tipo: (tipo || undefined) as 'motorista' | 'transportadora' | undefined,
      uf: uf || undefined,
      regiao: (regiao || undefined) as Regiao | undefined,
      interesse: interesse || undefined,
      busca: buscaFinal.trim() || undefined,
    }),
    [tipo, uf, regiao, interesse, buscaFinal],
  );
  useEffect(() => { setCursor(0); }, [filtros]);

  const lista = trpc.zapTransporte.listar.useQuery({ ...filtros, cursor, limite: POR_PAGINA }, { staleTime: 30_000, refetchOnWindowFocus: false, placeholderData: (prev) => prev });
  const itens = (lista.data?.itens ?? []) as Item[];
  const temFiltro = Object.values(filtros).some((v) => v !== undefined);
  const ufsComContagem = Object.entries(lista.data?.contagemPorUf ?? {}).sort(([a], [b]) => a.localeCompare(b));

  const remover = trpc.zapTransporte.remover.useMutation({
    onSuccess: () => { toast.success('Registro removido.'); void utils.zapTransporte.listar.invalidate(); setRemovendo(null); },
    onError: (e) => toast.error(e.message),
  });

  function limpar() { setTipo(''); setUf(''); setRegiao(''); setInteresse(''); setBusca(''); }
  async function exportar() {
    setExportando(true);
    try {
      const r = await utils.zapTransporte.exportarCsv.fetch(filtros, { staleTime: 0 });
      baixarCsv(r.csv);
      toast.success(`${r.total} registros exportados.${r.truncado ? ' A lista passou do limite e foi cortada.' : ''}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Não foi possível exportar.');
    } finally {
      setExportando(false);
    }
  }

  return (
    <Page wide>
      <PageHeader
        title="Transportadoras e motoristas"
        description="Base única da empresa: quem entrega, de onde é e para quais estados atende. Os nomes vêm do Vita Zap (contatos com a palavra motorista, transportadora, frete...) e podem ser corrigidos aqui."
        actions={staff ? (
          <Button variant="outline" onClick={() => void exportar()} disabled={exportando || !lista.data}>
            <Download size={16} /> {exportando ? 'Exportando...' : 'Exportar CSV'}
          </Button>
        ) : undefined}
      />

      <Panel className="space-y-3 p-3">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-5">
          <div className="relative sm:col-span-2">
            <Search size={16} className="pointer-events-none absolute left-3 top-3 text-slate-400" />
            <Input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar por nome, cidade ou telefone" className="pl-9" aria-label="Buscar" />
          </div>
          <select className={CAMPO} value={tipo} onChange={(e) => setTipo(e.target.value)} aria-label="Tipo">
            <option value="">Motoristas e transportadoras</option>
            <option value="motorista">Só motoristas</option>
            <option value="transportadora">Só transportadoras</option>
          </select>
          <select className={CAMPO} value={regiao} onChange={(e) => { setRegiao(e.target.value); setUf(''); }} aria-label="Região do contato">
            <option value="">Todas as regiões do país</option>
            {REGIOES.map((r) => <option key={r} value={r}>{NOMES_REGIAO[r]} ({r})</option>)}
          </select>
          <select className={CAMPO} value={interesse} onChange={(e) => setInteresse(e.target.value)} aria-label="Atende o estado">
            <option value="">Atende qualquer estado</option>
            {TODAS_UFS.map((u) => <option key={u} value={u}>Atende {u}</option>)}
          </select>
        </div>
        {ufsComContagem.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-xs text-slate-500">Estado do contato:</span>
            {ufsComContagem.map(([u, n]) => (
              <button
                key={u}
                type="button"
                onClick={() => { setUf(uf === u ? '' : u); setRegiao(''); }}
                aria-pressed={uf === u}
                className={`inline-flex min-h-8 items-center gap-1 rounded-full border px-2.5 text-xs font-medium ${uf === u ? 'border-brand-700 bg-brand-700 text-white' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'}`}
              >
                {u} <span className={uf === u ? 'text-white/80' : 'text-slate-500'}>{n}</span>
              </button>
            ))}
          </div>
        )}
        {temFiltro && <div><Button variant="ghost" size="sm" onClick={limpar}><X size={14} /> Limpar filtros</Button></div>}
      </Panel>

      {lista.isError ? (
        <QueryError onRetry={() => void lista.refetch()} retrying={lista.isFetching} message="Não foi possível carregar a lista." />
      ) : lista.isLoading ? (
        <Panel className="space-y-2 p-4"><Skeleton className="h-8 w-full" /><Skeleton className="h-8 w-full" /><Skeleton className="h-8 w-full" /></Panel>
      ) : itens.length === 0 ? (
        <Panel>
          {temFiltro ? (
            <EmptyState title="Nenhum registro com estes filtros" description="Tire algum filtro para ver mais." action={<Button variant="outline" onClick={limpar}>Limpar filtros</Button>} />
          ) : (
            <EmptyState icon={<Truck />} title="Ainda não há ninguém na base" description="Os nomes aparecem aqui quando a extensão Vita Zap encontra contatos com a palavra motorista, transportadora ou frete no nome." />
          )}
        </Panel>
      ) : (
        <>
          <p className="text-sm text-slate-500" aria-live="polite">{lista.data?.total.toLocaleString('pt-BR')} registro{lista.data?.total === 1 ? '' : 's'}</p>

          {/* Celular: cartões */}
          <div className="space-y-2 md:hidden">
            {itens.map((c) => (
              <div key={c.id} className="rounded-lg border border-slate-200 bg-white p-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate font-medium text-slate-900">{c.nomeLimpo ?? c.nome}</p>
                    <p className="text-xs text-slate-500">{c.cidade ? `${c.cidade}${c.uf ? `/${c.uf}` : ''}` : c.uf ?? 'Local não informado'}</p>
                  </div>
                  <Badge variant={c.tipo === 'motorista' ? 'info' : 'secondary'}>{NOME_TIPO[c.tipo] ?? c.tipo}</Badge>
                </div>
                <div className="mt-2 text-sm"><LinkZap item={c} /></div>
                <div className="mt-2 text-xs text-slate-500">Atende: <Regioes lista={c.regioes} /></div>
                <div className="mt-2 flex items-center justify-between gap-2">
                  <span className="text-xs text-slate-500">{c.criadoPorNome ?? '-'} · {fmtData(c.atualizadoEm)}</span>
                  <div className="flex gap-1">
                    {c.podeEditar && <Button size="sm" variant="outline" onClick={() => setEditando(c)} aria-label={`Editar ${c.nomeLimpo ?? c.nome}`}><Pencil size={14} /></Button>}
                    {staff && <Button size="sm" variant="outline" onClick={() => setRemovendo(c)} aria-label={`Remover ${c.nomeLimpo ?? c.nome}`}><Trash2 size={14} /></Button>}
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Computador: tabela */}
          <Panel className="hidden overflow-x-auto md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Nome</TableHead>
                  <TableHead>Tipo</TableHead>
                  <TableHead>Telefone</TableHead>
                  <TableHead>Cidade/UF</TableHead>
                  <TableHead>Regiões de interesse</TableHead>
                  <TableHead>Cadastrado por</TableHead>
                  <TableHead>Atualizado</TableHead>
                  <TableHead className="text-right">Ações</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {itens.map((c) => (
                  <TableRow key={c.id}>
                    <TableCell className="max-w-[240px]">
                      <p className="truncate font-medium text-slate-900">{c.nomeLimpo ?? c.nome}</p>
                      {c.nomeLimpo && c.nomeLimpo !== c.nome && <p className="truncate text-xs text-slate-500" title="Como está no WhatsApp">{c.nome}</p>}
                    </TableCell>
                    <TableCell><Badge variant={c.tipo === 'motorista' ? 'info' : 'secondary'}>{NOME_TIPO[c.tipo] ?? c.tipo}</Badge></TableCell>
                    <TableCell><LinkZap item={c} /></TableCell>
                    <TableCell className="whitespace-nowrap">{c.cidade ? `${c.cidade}${c.uf ? `/${c.uf}` : ''}` : c.uf ?? '-'}</TableCell>
                    <TableCell><Regioes lista={c.regioes} /></TableCell>
                    <TableCell>{c.criadoPorNome ?? '-'}</TableCell>
                    <TableCell className="whitespace-nowrap">{fmtData(c.atualizadoEm)}</TableCell>
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-1">
                        {c.podeEditar && <Button size="sm" variant="outline" onClick={() => setEditando(c)} aria-label={`Editar ${c.nomeLimpo ?? c.nome}`}><Pencil size={14} /></Button>}
                        {staff && <Button size="sm" variant="outline" onClick={() => setRemovendo(c)} aria-label={`Remover ${c.nomeLimpo ?? c.nome}`}><Trash2 size={14} /></Button>}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Panel>

          {(cursor > 0 || lista.data?.proximo != null) && (
            <div className="flex items-center justify-between gap-2">
              <Button variant="outline" size="sm" disabled={cursor <= 0} onClick={() => setCursor((c) => Math.max(0, c - POR_PAGINA))}>Anterior</Button>
              <span className="text-sm text-slate-600">{cursor + 1} a {cursor + itens.length}</span>
              <Button variant="outline" size="sm" disabled={lista.data?.proximo == null} onClick={() => setCursor(lista.data?.proximo ?? cursor)}>Próxima</Button>
            </div>
          )}
        </>
      )}

      <Sheet open={editando !== null} onOpenChange={(o) => { if (!o) setEditando(null); }}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-xl">
          {editando && <Edicao item={editando} onFechar={() => setEditando(null)} />}
        </SheetContent>
      </Sheet>

      <ConfirmDialog
        open={removendo !== null}
        onOpenChange={(o) => { if (!o) setRemovendo(null); }}
        title="Remover da base?"
        description={`${removendo?.nomeLimpo ?? removendo?.nome ?? ''} sai da lista de todos. Se a extensão encontrar o contato de novo, ele volta como novo.`}
        confirmLabel="Remover"
        onConfirm={() => { if (removendo) remover.mutate({ id: removendo.id }); }}
      />
    </Page>
  );
}

function Edicao({ item, onFechar }: { item: Item; onFechar: () => void }) {
  const utils = trpc.useUtils();
  const [tipo, setTipo] = useState(item.tipo);
  const [nomeLimpo, setNomeLimpo] = useState(item.nomeLimpo ?? '');
  const [cidade, setCidade] = useState(item.cidade ?? '');
  const [uf, setUf] = useState(item.uf ?? '');
  const [regioes, setRegioes] = useState<string[]>(item.regioes);
  const [notas, setNotas] = useState(item.notas ?? '');

  const editar = trpc.zapTransporte.editar.useMutation({
    onSuccess: () => { toast.success('Salvo.'); void utils.zapTransporte.listar.invalidate(); onFechar(); },
    onError: (e) => toast.error(e.message),
  });

  const alternar = (u: string) => setRegioes((a) => (a.includes(u) ? a.filter((x) => x !== u) : [...a, u]));
  const alternarRegiao = (r: Regiao) => {
    const ufs = ufsDaRegiao(r);
    setRegioes((a) => (ufs.every((u) => a.includes(u)) ? a.filter((u) => !ufs.includes(u)) : [...new Set([...a, ...ufs])]));
  };

  function salvar() {
    editar.mutate({
      id: item.id,
      tipo: tipo as 'motorista' | 'transportadora',
      nomeLimpo: nomeLimpo.trim() || null,
      cidade: cidade.trim() || null,
      uf: uf || null,
      regioes,
      notas: notas.trim() || null,
    });
  }

  return (
    <>
      <SheetHeader>
        <SheetTitle>Editar cadastro</SheetTitle>
        <SheetDescription>No WhatsApp: {item.nome}. O que for salvo aqui não é sobrescrito pela extensão (regiões e notas).</SheetDescription>
      </SheetHeader>
      <div className="space-y-4 px-4 pb-6">
        <label className="block text-sm font-medium text-slate-700">Tipo
          <select className={`${CAMPO} mt-1`} value={tipo} onChange={(e) => setTipo(e.target.value)}>
            <option value="motorista">Motorista</option>
            <option value="transportadora">Transportadora</option>
          </select>
        </label>
        <label className="block text-sm font-medium text-slate-700">Nome (limpo)
          <Input className="mt-1" value={nomeLimpo} maxLength={120} onChange={(e) => setNomeLimpo(e.target.value)} placeholder="Ex.: Juliano" />
        </label>
        <div className="grid grid-cols-3 gap-2">
          <label className="col-span-2 block text-sm font-medium text-slate-700">Cidade
            <Input className="mt-1" value={cidade} maxLength={80} onChange={(e) => setCidade(e.target.value)} />
          </label>
          <label className="block text-sm font-medium text-slate-700">UF
            <select className={`${CAMPO} mt-1`} value={uf} onChange={(e) => setUf(e.target.value)}>
              <option value="">-</option>
              {TODAS_UFS.map((u) => <option key={u} value={u}>{u}</option>)}
            </select>
          </label>
        </div>
        <fieldset>
          <legend className="text-sm font-medium text-slate-700">Para quais estados atende</legend>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {REGIOES.map((r) => (
              <Button key={r} type="button" size="sm" variant="outline" onClick={() => alternarRegiao(r)}>{NOMES_REGIAO[r]}</Button>
            ))}
            <Button type="button" size="sm" variant="ghost" onClick={() => setRegioes([])}>Limpar</Button>
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {TODAS_UFS.map((u) => (
              <button
                key={u}
                type="button"
                aria-pressed={regioes.includes(u)}
                onClick={() => alternar(u)}
                className={`min-h-9 min-w-11 rounded-md border px-2 text-xs font-medium ${regioes.includes(u) ? 'border-brand-700 bg-brand-700 text-white' : 'border-slate-300 bg-white text-slate-700'}`}
              >
                {u}
              </button>
            ))}
          </div>
        </fieldset>
        <label className="block text-sm font-medium text-slate-700">Notas
          <Textarea className="mt-1" rows={4} maxLength={2000} value={notas} onChange={(e) => setNotas(e.target.value)} placeholder="Tipo de caminhão, preço combinado, observações..." />
        </label>
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onFechar}>Cancelar</Button>
          <Button onClick={salvar} disabled={editar.isPending}>{editar.isPending ? 'Salvando...' : 'Salvar'}</Button>
        </div>
      </div>
    </>
  );
}
