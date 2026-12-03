import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Link } from 'wouter';
import { Download, ExternalLink, MessageCircle, Search, Trash2, X } from 'lucide-react';
import { trpc } from '../lib/trpc';
import { useAuth } from '../_core/hooks/useAuth';
import { Page, PageHeader, Panel, EmptyState } from '../components/layout/Page';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Skeleton } from '../components/ui/skeleton';
import { Badge } from '../components/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../components/ui/table';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '../components/ui/sheet';
import { QueryError } from '../components/QueryError';
import { ConfirmDialog } from '../components/ConfirmDialog';

// "Carteira do Vita Zap": o que o atendente marca na extensão (fase, etiquetas de cliente, notas, lead vinculado) fica gravado
// no CRM. Admin e gerente veem e administram a carteira toda; o atendente vê só a dele. Servidor: server/routers/zapCarteira.ts.

const FASES = [
  { id: 'novo', nome: 'Novo' },
  { id: 'orcamento', nome: 'Orçamento' },
  { id: 'negociando', nome: 'Negociando' },
  { id: 'fechado', nome: 'Fechado' },
  { id: 'perdido', nome: 'Perdido' },
] as const;
const nomeFase = (f: string | null | undefined) => FASES.find((x) => x.id === f)?.nome ?? 'Sem fase';
const CAMPO = 'h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm';

const fmtData = (d: Date | string | null | undefined) =>
  d ? new Date(d).toLocaleDateString('pt-BR', { timeZone: 'America/Fortaleza', day: '2-digit', month: '2-digit', year: '2-digit' }) : '-';
const fmtDataHora = (d: Date | string | null | undefined) =>
  d ? new Date(d).toLocaleString('pt-BR', { timeZone: 'America/Fortaleza', day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : '-';
const fmtTel = (t: string | null) => {
  const d = (t ?? '').replace(/\D/g, '');
  const m = /^55(\d{2})(\d{4,5})(\d{4})$/.exec(d);
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : t ?? '-';
};
const NOME_CAMPANHA: Record<string, string> = { campanha: 'Campanha', cobranca: 'Cobrança', reativacao: 'Reativação', pedido: 'Pedido' };

type Etiqueta = { id: number; nome: string; cor: string };
function Chip({ e, ativa, onClick }: { e: Etiqueta; ativa?: boolean; onClick?: () => void }) {
  const estilo = ativa === false ? undefined : { backgroundColor: `${e.cor}22`, color: e.cor, borderColor: `${e.cor}66` };
  const Tag = onClick ? 'button' : 'span';
  return (
    <Tag
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      style={estilo}
      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium ${ativa === false ? 'border-slate-300 bg-white text-slate-500' : ''} ${onClick ? 'cursor-pointer' : ''}`}
    >
      {e.nome}
    </Tag>
  );
}

function useDebounced<T>(valor: T, ms = 350): T {
  const [v, setV] = useState(valor);
  useEffect(() => { const t = setTimeout(() => setV(valor), ms); return () => clearTimeout(t); }, [valor, ms]);
  return v;
}

function baixarCsv(csv: string) {
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `carteira-vita-zap-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export default function CarteiraVitaZap() {
  const { user } = useAuth();
  const staff = user?.role === 'admin' || user?.role === 'manager';
  const utils = trpc.useUtils();

  const [busca, setBusca] = useState('');
  const buscaFinal = useDebounced(busca);
  const [responsavel, setResponsavel] = useState('');
  const [fase, setFase] = useState('');
  const [etiquetaIds, setEtiquetaIds] = useState<number[]>([]);
  const [modo, setModo] = useState<'qualquer' | 'todas'>('qualquer');
  const [semCompra, setSemCompra] = useState('');
  const [lead, setLead] = useState('');
  const [ordenar, setOrdenar] = useState<'ultimaConversa' | 'ultimaCompra' | 'nome'>('ultimaConversa');
  const [direcao, setDirecao] = useState<'asc' | 'desc'>('desc');
  const [pagina, setPagina] = useState(1);
  const [aberto, setAberto] = useState<number | null>(null);
  const [exportando, setExportando] = useState(false);

  const filtros = useMemo(
    () => ({
      busca: buscaFinal.trim() || undefined,
      responsavelUserId: staff && responsavel ? Number(responsavel) : undefined,
      fase: (fase || undefined) as 'novo' | 'orcamento' | 'negociando' | 'fechado' | 'perdido' | 'sem_fase' | undefined,
      etiquetaIds: etiquetaIds.length > 0 ? etiquetaIds : undefined,
      etiquetaModo: etiquetaIds.length > 1 ? modo : undefined,
      semCompraHaDias: semCompra ? Number(semCompra) : undefined,
      comLead: lead === 'com' ? true : lead === 'sem' ? false : undefined,
      ordenar,
      direcao,
    }),
    [buscaFinal, responsavel, fase, etiquetaIds, modo, semCompra, lead, ordenar, direcao, staff],
  );
  useEffect(() => { setPagina(1); }, [filtros]);

  const lista = trpc.zapCarteira.listarTudo.useQuery({ ...filtros, pagina }, { staleTime: 30_000, refetchOnWindowFocus: false, placeholderData: (prev) => prev });
  const catalogo = trpc.tags.list.useQuery(undefined, { staleTime: 5 * 60_000, refetchOnWindowFocus: false });
  const atendentes = trpc.zapFunil.atendentes.useQuery(undefined, { enabled: staff, staleTime: 5 * 60_000, refetchOnWindowFocus: false });
  const temFiltro = Object.entries(filtros).some(([k, v]) => v !== undefined && k !== 'ordenar' && k !== 'direcao');

  function alternarEtiqueta(id: number) {
    setEtiquetaIds((atual) => (atual.includes(id) ? atual.filter((x) => x !== id) : [...atual, id]));
  }
  function limpar() {
    setBusca(''); setResponsavel(''); setFase(''); setEtiquetaIds([]); setSemCompra(''); setLead('');
  }
  async function exportar() {
    setExportando(true);
    try {
      const r = await utils.zapCarteira.exportarCsv.fetch(filtros, { staleTime: 0 });
      baixarCsv(r.csv);
      toast.success(`${r.total} contatos exportados.${r.truncado ? ' A lista passou do limite e foi cortada.' : ''}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Não foi possível exportar.');
    } finally {
      setExportando(false);
    }
  }

  const itens = lista.data?.itens ?? [];

  return (
    <Page wide>
      <PageHeader
        title="Carteira Vita Zap"
        description={staff
          ? 'Tudo o que os atendentes marcam na extensão Vita Zap (fase do funil, etiquetas de cliente, notas e lead vinculado). Clique num contato para ver os detalhes e administrar.'
          : 'Os seus contatos marcados no Vita Zap: fase do funil, etiquetas de cliente, notas e lead vinculado.'}
        actions={staff ? (
          <Button variant="outline" onClick={() => void exportar()} disabled={exportando || !lista.data}>
            <Download size={16} /> {exportando ? 'Exportando...' : 'Exportar CSV'}
          </Button>
        ) : undefined}
      />

      <Panel className="p-3 space-y-3">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
          <div className="relative sm:col-span-2">
            <Search size={16} className="pointer-events-none absolute left-3 top-3 text-slate-400" />
            <Input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar por nome, telefone ou cidade" className="pl-9" aria-label="Buscar contato" />
          </div>
          {staff && (
            <select className={CAMPO} value={responsavel} onChange={(e) => setResponsavel(e.target.value)} aria-label="Responsável">
              <option value="">Todos os responsáveis</option>
              {(atendentes.data?.itens ?? []).map((a) => <option key={a.id} value={a.id}>{a.nome}</option>)}
            </select>
          )}
          <select className={CAMPO} value={fase} onChange={(e) => setFase(e.target.value)} aria-label="Fase do funil">
            <option value="">Todas as fases</option>
            <option value="sem_fase">Sem fase</option>
            {FASES.map((f) => <option key={f.id} value={f.id}>{f.nome}</option>)}
          </select>
          <select className={CAMPO} value={semCompra} onChange={(e) => setSemCompra(e.target.value)} aria-label="Sem comprar há">
            <option value="">Qualquer última compra</option>
            <option value="30">Sem comprar há 30 dias</option>
            <option value="60">Sem comprar há 60 dias</option>
            <option value="90">Sem comprar há 90 dias</option>
            <option value="180">Sem comprar há 180 dias</option>
            <option value="365">Sem comprar há 1 ano</option>
          </select>
          <select className={CAMPO} value={lead} onChange={(e) => setLead(e.target.value)} aria-label="Lead vinculado">
            <option value="">Com ou sem lead</option>
            <option value="com">Com lead vinculado</option>
            <option value="sem">Sem lead vinculado</option>
          </select>
          <select className={CAMPO} value={`${ordenar}:${direcao}`} onChange={(e) => { const [o, d] = e.target.value.split(':'); setOrdenar(o as typeof ordenar); setDirecao(d as typeof direcao); }} aria-label="Ordenar">
            <option value="ultimaConversa:desc">Última conversa (mais recente)</option>
            <option value="ultimaConversa:asc">Última conversa (mais antiga)</option>
            <option value="ultimaCompra:desc">Última compra (mais recente)</option>
            <option value="ultimaCompra:asc">Última compra (mais antiga)</option>
            <option value="nome:asc">Nome (A a Z)</option>
            <option value="nome:desc">Nome (Z a A)</option>
          </select>
        </div>
        {(catalogo.data?.length ?? 0) > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-xs text-slate-500">Etiquetas:</span>
            {catalogo.data?.map((t) => <Chip key={t.id} e={{ id: t.id, nome: t.name, cor: t.color }} ativa={etiquetaIds.includes(t.id)} onClick={() => alternarEtiqueta(t.id)} />)}
            {etiquetaIds.length > 1 && (
              <select className="ml-2 h-8 rounded-md border border-slate-300 bg-white px-2 text-xs" value={modo} onChange={(e) => setModo(e.target.value as 'qualquer' | 'todas')} aria-label="Modo das etiquetas">
                <option value="qualquer">Qualquer uma</option>
                <option value="todas">Todas</option>
              </select>
            )}
          </div>
        )}
        {temFiltro && (
          <div><Button variant="ghost" size="sm" onClick={limpar}><X size={14} /> Limpar filtros</Button></div>
        )}
      </Panel>

      {lista.isError ? (
        <QueryError onRetry={() => void lista.refetch()} retrying={lista.isFetching} message="Não foi possível carregar a carteira." />
      ) : lista.isLoading ? (
        <Panel className="space-y-2 p-4"><Skeleton className="h-8 w-full" /><Skeleton className="h-8 w-full" /><Skeleton className="h-8 w-full" /></Panel>
      ) : itens.length === 0 ? (
        <Panel>
          {temFiltro ? (
            <EmptyState title="Nenhum contato com estes filtros" description="Tire algum filtro para ver mais contatos." action={<Button variant="outline" onClick={limpar}>Limpar filtros</Button>} />
          ) : (
            <EmptyState
              icon={<MessageCircle />}
              title="A carteira está vazia"
              description="Os contatos aparecem aqui quando o atendente marca fase, etiqueta de cliente ou vincula a um lead no Vita Zap."
            />
          )}
        </Panel>
      ) : (
        <>
          <p className="text-sm text-slate-500" aria-live="polite">
            {lista.data?.total.toLocaleString('pt-BR')} contato{lista.data?.total === 1 ? '' : 's'}
            {lista.data?.comprasParciais ? ' (a última compra pode estar incompleta: há pedidos demais para ler de uma vez)' : ''}
          </p>

          {/* Celular: cartões */}
          <div className="space-y-2 md:hidden">
            {itens.map((c) => (
              <button key={c.id} type="button" onClick={() => setAberto(c.id)} className="w-full rounded-lg border border-slate-200 bg-white p-3 text-left">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate font-medium text-slate-900">{c.nome ?? 'Sem nome'}</p>
                    <p className="text-xs text-slate-500">{fmtTel(c.telefone)}{c.cidade ? ` · ${c.cidade}${c.uf ? `/${c.uf}` : ''}` : ''}</p>
                  </div>
                  <Badge variant={c.fase ? 'info' : 'neutral'}>{nomeFase(c.fase)}</Badge>
                </div>
                <div className="mt-2 flex flex-wrap gap-1">{c.etiquetas.map((e) => <Chip key={e.id} e={e} />)}</div>
                <p className="mt-2 text-xs text-slate-500">
                  {staff ? `${c.responsavelNome ?? 'Sem responsável'} · ` : ''}conversa {fmtData(c.ultimaConversaEm)} · compra {fmtData(c.ultimaCompraEm)}
                </p>
              </button>
            ))}
          </div>

          {/* Computador: tabela */}
          <Panel className="hidden overflow-x-auto md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Nome</TableHead>
                  <TableHead>Telefone</TableHead>
                  <TableHead>Cidade/UF</TableHead>
                  {staff && <TableHead>Responsável</TableHead>}
                  <TableHead>Fase</TableHead>
                  <TableHead>Etiquetas</TableHead>
                  <TableHead>Última conversa</TableHead>
                  <TableHead>Última compra</TableHead>
                  <TableHead>Lead</TableHead>
                  <TableHead className="text-right">Notas</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {itens.map((c) => (
                  <TableRow key={c.id} className="cursor-pointer" onClick={() => setAberto(c.id)}>
                    <TableCell className="max-w-[220px] truncate font-medium text-slate-900">{c.nome ?? 'Sem nome'}</TableCell>
                    <TableCell className="whitespace-nowrap">{fmtTel(c.telefone)}</TableCell>
                    <TableCell className="whitespace-nowrap">{c.cidade ? `${c.cidade}${c.uf ? `/${c.uf}` : ''}` : '-'}</TableCell>
                    {staff && <TableCell>{c.responsavelNome ?? '-'}</TableCell>}
                    <TableCell><Badge variant={c.fase ? 'info' : 'neutral'}>{nomeFase(c.fase)}</Badge></TableCell>
                    <TableCell><div className="flex max-w-[280px] flex-wrap gap-1">{c.etiquetas.map((e) => <Chip key={e.id} e={e} />)}</div></TableCell>
                    <TableCell className="whitespace-nowrap">{fmtData(c.ultimaConversaEm)}</TableCell>
                    <TableCell className="whitespace-nowrap">{fmtData(c.ultimaCompraEm)}</TableCell>
                    <TableCell onClick={(e) => e.stopPropagation()}>
                      {c.taskId ? <Link href={`/tasks?tarefa=${c.taskId}`} className="text-brand-700 underline" title={c.leadTitulo ?? undefined}>#{c.taskId}</Link> : '-'}
                    </TableCell>
                    <TableCell className="text-right">{c.notasTotal}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Panel>

          {(lista.data?.paginas ?? 1) > 1 && (
            <div className="flex items-center justify-between gap-2">
              <Button variant="outline" size="sm" disabled={pagina <= 1} onClick={() => setPagina((p) => p - 1)}>Anterior</Button>
              <span className="text-sm text-slate-600">Página {pagina} de {lista.data?.paginas}</span>
              <Button variant="outline" size="sm" disabled={pagina >= (lista.data?.paginas ?? 1)} onClick={() => setPagina((p) => p + 1)}>Próxima</Button>
            </div>
          )}
        </>
      )}

      <Sheet open={aberto !== null} onOpenChange={(o) => { if (!o) setAberto(null); }}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-xl">
          {aberto !== null && <Detalhe id={aberto} staff={staff} catalogo={catalogo.data ?? []} onFechar={() => setAberto(null)} />}
        </SheetContent>
      </Sheet>
    </Page>
  );
}

function Detalhe({ id, staff, catalogo, onFechar }: { id: number; staff: boolean; catalogo: Array<{ id: number; name: string; color: string }>; onFechar: () => void }) {
  const utils = trpc.useUtils();
  const q = trpc.zapCarteira.detalhe.useQuery({ id }, { staleTime: 15_000, refetchOnWindowFocus: false });
  const atendentes = trpc.zapFunil.atendentes.useQuery(undefined, { staleTime: 5 * 60_000, refetchOnWindowFocus: false });
  const [nota, setNota] = useState('');
  const [buscaLead, setBuscaLead] = useState('');
  const buscaLeadFinal = useDebounced(buscaLead);
  const [confirmarRemocao, setConfirmarRemocao] = useState(false);
  const leads = trpc.zapCarteira.buscarLeads.useQuery({ q: buscaLeadFinal.trim() }, { enabled: buscaLeadFinal.trim().length >= 2, staleTime: 30_000, refetchOnWindowFocus: false });

  const editar = trpc.zapCarteira.editar.useMutation({
    onSuccess: () => {
      void utils.zapCarteira.detalhe.invalidate({ id });
      void utils.zapCarteira.listarTudo.invalidate();
    },
    onError: (e) => toast.error(e.message),
  });
  const remover = trpc.zapCarteira.remover.useMutation({
    onSuccess: () => {
      toast.success('Contato removido da carteira. O lead e a tarefa continuam como estavam.');
      void utils.zapCarteira.listarTudo.invalidate();
      onFechar();
    },
    onError: (e) => toast.error(e.message),
  });

  const d = q.data;
  const ativas = new Set(d?.contato.etiquetas.map((e) => e.id) ?? []);

  function salvar(campos: Parameters<typeof editar.mutate>[0], ok?: string) {
    editar.mutate(campos, { onSuccess: () => { if (ok) toast.success(ok); } });
  }

  return (
    <>
      <SheetHeader>
        <SheetTitle>{d?.contato.nome ?? 'Contato'}</SheetTitle>
        <SheetDescription>{d ? `${fmtTel(d.contato.telefone)}${d.contato.cidade ? ` · ${d.contato.cidade}${d.contato.uf ? `/${d.contato.uf}` : ''}` : ''}` : 'Carregando...'}</SheetDescription>
      </SheetHeader>
      {q.isError ? (
        <div className="px-4"><QueryError onRetry={() => void q.refetch()} retrying={q.isFetching} message="Não foi possível carregar o contato." /></div>
      ) : !d ? (
        <div className="space-y-2 px-4"><Skeleton className="h-8 w-full" /><Skeleton className="h-24 w-full" /></div>
      ) : (
        <div className="space-y-5 px-4 pb-6 text-sm">
          <div className="flex flex-wrap gap-2">
            {d.contato.telefoneWhatsapp && (
              <Button asChild variant="outline" size="sm">
                <a href={`https://wa.me/${d.contato.telefoneWhatsapp}`} target="_blank" rel="noopener noreferrer"><MessageCircle size={14} /> Abrir no WhatsApp</a>
              </Button>
            )}
            <Button variant="outline" size="sm" onClick={() => setConfirmarRemocao(true)}><Trash2 size={14} /> Remover da carteira</Button>
          </div>

          {d.optOut && (
            <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-amber-900">
              Marcado como "não enviar mais" ({d.optOut.origem}) por {d.optOut.porNome ?? 'alguém'} em {fmtData(d.optOut.desde)}.
            </div>
          )}

          <section className="grid grid-cols-2 gap-3">
            <div>
              <p className="text-xs text-slate-500">Responsável</p>
              {staff || atendentes.data ? (
                <select className={CAMPO} value={d.contato.responsavelUserId ?? ''} disabled={editar.isPending}
                  onChange={(e) => { if (e.target.value) salvar({ id, responsavelUserId: Number(e.target.value) }, 'Responsável alterado.'); }} aria-label="Responsável">
                  {d.contato.responsavelUserId == null && <option value="">Sem responsável</option>}
                  {(atendentes.data?.itens ?? []).map((a) => <option key={a.id} value={a.id}>{a.nome}</option>)}
                  {d.contato.responsavelUserId != null && !(atendentes.data?.itens ?? []).some((a) => a.id === d.contato.responsavelUserId) && (
                    <option value={d.contato.responsavelUserId}>{d.contato.responsavelNome ?? `#${d.contato.responsavelUserId}`}</option>
                  )}
                </select>
              ) : <p>{d.contato.responsavelNome ?? '-'}</p>}
            </div>
            <div>
              <p className="text-xs text-slate-500">Fase do funil{d.contato.fase ? ` (desde ${fmtData(d.contato.faseDesde)})` : ''}</p>
              <select className={CAMPO} value={d.contato.fase ?? ''} disabled={editar.isPending}
                onChange={(e) => salvar({ id, fase: (e.target.value || null) as 'novo' | null }, 'Fase alterada.')} aria-label="Fase do funil">
                <option value="">Sem fase</option>
                {FASES.map((f) => <option key={f.id} value={f.id}>{f.nome}</option>)}
              </select>
            </div>
          </section>

          <section>
            <p className="mb-1 text-xs text-slate-500">Etiquetas de cliente (as internas da extensão não sobem para o CRM)</p>
            <div className="flex flex-wrap gap-1.5">
              {catalogo.map((t) => (
                <Chip key={t.id} e={{ id: t.id, nome: t.name, cor: t.color }} ativa={ativas.has(t.id)}
                  onClick={() => {
                    const novas = ativas.has(t.id) ? [...ativas].filter((x) => x !== t.id) : [...ativas, t.id];
                    salvar({ id, etiquetas: novas });
                  }} />
              ))}
              {catalogo.length === 0 && <span className="text-slate-500">Nenhuma etiqueta no catálogo.</span>}
            </div>
          </section>

          <section>
            <p className="mb-1 text-xs text-slate-500">Lead / tarefa vinculada</p>
            {d.lead ? (
              <div className="rounded-md border border-slate-200 p-3">
                <div className="flex items-start justify-between gap-2">
                  <Link href={`/tasks?tarefa=${d.lead.id}`} className="font-medium text-brand-700 underline">{d.lead.titulo} <ExternalLink size={12} className="inline" /></Link>
                  <Button variant="ghost" size="sm" onClick={() => salvar({ id, vincularTaskId: null }, 'Vínculo desfeito (o lead não foi apagado).')}>Desvincular</Button>
                </div>
                <p className="mt-1 text-slate-600">
                  {d.lead.status === 'pending' ? 'Pendente' : d.lead.status === 'completed' ? 'Concluído' : 'Cancelado'}
                  {d.lead.lembrete ? ` · lembrete ${fmtDataHora(d.lead.lembrete)}${d.lead.lembreteAtivo ? '' : ' (desligado)'}` : ' · sem lembrete'}
                  {d.lead.convertidoEm ? ' · cliente ativo' : ''}
                </p>
                <p className="text-slate-500">Responsável: {d.lead.responsavel ?? '-'} · {d.lead.contatos} contato(s) · último {fmtData(d.lead.ultimoContatoEm)}</p>
              </div>
            ) : (
              <div className="space-y-2">
                <Input value={buscaLead} onChange={(e) => setBuscaLead(e.target.value)} placeholder="Buscar lead por nome, telefone ou CNPJ" aria-label="Buscar lead para vincular" />
                {(leads.data?.itens ?? []).map((l) => (
                  <button key={l.id} type="button" className="flex w-full items-center justify-between gap-2 rounded-md border border-slate-200 px-3 py-2 text-left hover:bg-slate-50"
                    onClick={() => { salvar({ id, vincularTaskId: l.id }, 'Lead vinculado.'); setBuscaLead(''); }}>
                    <span className="min-w-0 truncate">{l.titulo}</span>
                    <span className="shrink-0 text-xs text-slate-500">{l.responsavel ?? ''}</span>
                  </button>
                ))}
                {buscaLeadFinal.trim().length >= 2 && !leads.isLoading && (leads.data?.itens.length ?? 0) === 0 && <p className="text-slate-500">Nenhum lead encontrado.</p>}
              </div>
            )}
          </section>

          <section className="grid grid-cols-3 gap-3 rounded-md bg-slate-50 p-3">
            <div><p className="text-xs text-slate-500">Última conversa</p><p>{fmtDataHora(d.contato.ultimaConversaEm)}</p></div>
            <div><p className="text-xs text-slate-500">Última compra</p><p>{fmtData(d.compras.ultimaCompraEm)}</p></div>
            <div><p className="text-xs text-slate-500">Pedidos faturados</p><p>{d.compras.totalPedidos}{d.compras.pedidosEmAberto ? ` (+${d.compras.pedidosEmAberto} em aberto)` : ''}</p></div>
          </section>

          <section>
            <p className="mb-1 text-xs text-slate-500">Notas ({d.contato.notas.length}/50)</p>
            <div className="space-y-2">
              {d.contato.notas.map((n) => (
                <div key={n.id} className="rounded-md border border-slate-200 p-2">
                  <p className="whitespace-pre-wrap break-words">{n.texto}</p>
                  <div className="mt-1 flex items-center justify-between text-xs text-slate-500">
                    <span>{n.autorNome} · {fmtDataHora(n.criadoEm)}</span>
                    <button type="button" className="text-red-700 hover:underline" onClick={() => salvar({ id, notaRemover: n.id }, 'Nota removida.')}>Remover</button>
                  </div>
                </div>
              ))}
              {d.contato.notas.length === 0 && <p className="text-slate-500">Nenhuma nota.</p>}
              <textarea value={nota} onChange={(e) => setNota(e.target.value)} maxLength={2000} rows={2} placeholder="Escrever uma nota (até 2000 caracteres)"
                className="w-full rounded-md border border-slate-300 bg-white p-2 text-sm" aria-label="Nova nota" />
              <Button size="sm" disabled={!nota.trim() || editar.isPending} onClick={() => { salvar({ id, notaAdicionar: nota.trim() }, 'Nota salva.'); setNota(''); }}>Adicionar nota</Button>
            </div>
          </section>

          <section>
            <p className="mb-1 text-xs text-slate-500">Campanhas e cobranças recebidas</p>
            {d.campanhas.length === 0 ? <p className="text-slate-500">Nenhuma registrada.</p> : (
              <ul className="space-y-1">
                {d.campanhas.map((c, i) => <li key={`${c.tipo}-${i}`}>{NOME_CAMPANHA[c.tipo] ?? c.tipo} em {fmtDataHora(c.enviadoEm)} por {c.porNome ?? '-'}</li>)}
              </ul>
            )}
          </section>

          <section>
            <p className="mb-1 text-xs text-slate-500">Histórico do funil</p>
            {d.historico.length === 0 ? <p className="text-slate-500">Sem movimentações.</p> : (
              <ul className="space-y-1">
                {d.historico.map((h, i) => (
                  <li key={i}>
                    {fmtDataHora(h.quando)}: {h.tipo === 'fase' ? `${nomeFase(h.faseDe)} → ${nomeFase(h.fasePara)}` : `transferido de ${h.deNome ?? '-'} para ${h.paraNome ?? '-'}`}
                    {h.autorNome ? ` (por ${h.autorNome})` : ''}{h.obs ? ` · ${h.obs}` : ''}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <p className="text-xs text-slate-500">
            Último backup do Vita Zap de {d.ultimoBackup?.responsavelNome ?? d.contato.responsavelNome ?? 'responsável'}:{' '}
            {d.ultimoBackup ? `${fmtDataHora(d.ultimoBackup.criadoEm)} (extensão ${d.ultimoBackup.versaoExtensao})` : 'nunca enviou'}.
          </p>
        </div>
      )}
      <ConfirmDialog
        open={confirmarRemocao}
        onOpenChange={setConfirmarRemocao}
        title="Remover da carteira?"
        description={'O contato sai da carteira (fase, etiquetas e vínculo são limpos). O lead e a tarefa NÃO são apagados.'}
        confirmLabel="Remover"
        onConfirm={() => { if (d) remover.mutate({ telefone: d.contato.telefone ?? undefined, nomeHash: d.contato.nomeHash }); }}
      />
    </>
  );
}
