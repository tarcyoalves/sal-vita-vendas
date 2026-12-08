import { useMemo, useState } from 'react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from 'recharts';
import { AlertTriangle } from 'lucide-react';
import { trpc } from '../lib/trpc';
import { useAuth } from '../_core/hooks/useAuth';
import { Page, PageHeader, Panel, PanelHeader, EmptyState, AccessDenied } from '../components/layout/Page';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Skeleton } from '../components/ui/skeleton';
import { Badge } from '../components/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../components/ui/table';
import { QueryError } from '../components/QueryError';
import { diaDeFortaleza, somarDias, diferencaDias, dataValida, MAX_DIAS_PAINEL } from '../../../server/lib/zapAtividade';

// "Produtividade no WhatsApp": o que cada atendente fez no Vita Zap por dia (contatos, agendamentos, leads, fases, mensagens).
// A extensão manda o total do dia ao CRM; aqui o admin/gerente soma por período. Servidor: server/routers/zapAtividade.ts.

type Periodo = 'hoje' | '7' | '30' | 'custom';
const CAMPO = 'h-10 rounded-md border border-slate-300 bg-white px-3 text-sm';

const COLUNAS = [
  { campo: 'contatosFeitos', titulo: 'Contatos feitos', ajuda: 'Conversas diferentes em que o atendente mandou mensagem no dia.' },
  { campo: 'contatosClientes', titulo: 'Contatos de clientes', ajuda: 'Desses contatos, quantos são clientes (etiqueta de cliente, fase do funil ou lead vinculado).' },
  { campo: 'agendamentos', titulo: 'Agendamentos', ajuda: 'Lembretes e retornos agendados no dia (lembrete do Vita Zap e "Reagendar lembrete" do lead).' },
  { campo: 'leadsCriados', titulo: 'Leads criados', ajuda: 'Leads novos criados a partir de conversas.' },
  { campo: 'fasesMovidas', titulo: 'Fases movidas', ajuda: 'Vezes em que o atendente mudou um contato de fase no funil (novo, orçamento, negociando...).' },
  { campo: 'mensagensEnviadas', titulo: 'Mensagens enviadas', ajuda: 'Total de mensagens enviadas pelo atendente (inclui várias na mesma conversa).' },
] as const;
type Campo = (typeof COLUNAS)[number]['campo'];

const fmtN = (n: number) => n.toLocaleString('pt-BR');
const fmtDiaCurto = (s: string) => `${s.slice(8, 10)}/${s.slice(5, 7)}`;
const fmtDataHora = (d: Date | string | null) =>
  d ? new Date(d).toLocaleString('pt-BR', { timeZone: 'America/Fortaleza', day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : 'Nunca enviou';

export default function ProdutividadeVitaZap() {
  const { user } = useAuth();
  const staff = user?.role === 'admin' || user?.role === 'manager';
  const hoje = diaDeFortaleza(new Date());

  const [periodo, setPeriodo] = useState<Periodo>('7');
  const [deCustom, setDeCustom] = useState(somarDias(hoje, -6));
  const [ateCustom, setAteCustom] = useState(hoje);
  const [quem, setQuem] = useState('');

  const intervalo = useMemo(() => {
    if (periodo === 'hoje') return { de: hoje, ate: hoje };
    if (periodo === '7') return { de: somarDias(hoje, -6), ate: hoje };
    if (periodo === '30') return { de: somarDias(hoje, -29), ate: hoje };
    return { de: deCustom, ate: ateCustom };
  }, [periodo, hoje, deCustom, ateCustom]);

  const erroPeriodo = useMemo(() => {
    if (!dataValida(intervalo.de) || !dataValida(intervalo.ate)) return 'Escolha as duas datas.';
    const n = diferencaDias(intervalo.de, intervalo.ate);
    if (n < 0) return 'A data inicial está depois da final.';
    if (n + 1 > MAX_DIAS_PAINEL) return `O período pode ter no máximo ${MAX_DIAS_PAINEL} dias.`;
    return null;
  }, [intervalo]);

  const q = trpc.zapAtividade.painel.useQuery(intervalo, { enabled: staff && !erroPeriodo, staleTime: 60_000, refetchOnWindowFocus: false });
  const atendentes = q.data?.porAtendente ?? [];

  const grafico = useMemo(() => {
    const dias = new Map<string, Record<Campo, number>>();
    const n = erroPeriodo ? 0 : diferencaDias(intervalo.de, intervalo.ate) + 1;
    for (let i = 0; i < n; i++) dias.set(somarDias(intervalo.de, i), { contatosFeitos: 0, contatosClientes: 0, agendamentos: 0, leadsCriados: 0, fasesMovidas: 0, mensagensEnviadas: 0 });
    for (const a of atendentes) {
      if (quem && String(a.userId) !== quem) continue;
      for (const d of a.porDia) {
        const alvo = dias.get(d.data);
        if (!alvo) continue;
        for (const c of COLUNAS) alvo[c.campo] += d[c.campo];
      }
    }
    return [...dias.entries()].map(([data, v]) => ({ dia: fmtDiaCurto(data), data, ...v }));
  }, [atendentes, intervalo, erroPeriodo, quem]);

  if (!staff) return <AccessDenied area="Produtividade no WhatsApp" />;

  const semAtividade = atendentes.filter((a) => a.diasAtivos === 0);
  const rotuloPeriodo = intervalo.de === intervalo.ate ? fmtDiaCurto(intervalo.de) : `${fmtDiaCurto(intervalo.de)} a ${fmtDiaCurto(intervalo.ate)}`;

  return (
    <Page wide>
      <PageHeader
        title="Produtividade no WhatsApp"
        description="O que cada atendente fez no Vita Zap: quantas pessoas contatou, quantos retornos agendou e quantas mensagens mandou. Os números chegam da extensão (ao abrir o painel e nos backups das 11:45 e 17:45)."
      />

      <Panel className="space-y-3 p-3">
        <div className="flex flex-wrap items-center gap-2">
          {([['hoje', 'Hoje'], ['7', 'Últimos 7 dias'], ['30', 'Últimos 30 dias'], ['custom', 'Personalizado']] as const).map(([id, nome]) => (
            <Button key={id} size="sm" variant={periodo === id ? 'default' : 'outline'} onClick={() => setPeriodo(id)}>{nome}</Button>
          ))}
        </div>
        {periodo === 'custom' && (
          <div className="flex flex-wrap items-end gap-3">
            <label className="text-sm text-slate-600">De
              <Input type="date" value={deCustom} max={ateCustom} onChange={(e) => setDeCustom(e.target.value)} className="mt-1 w-44" />
            </label>
            <label className="text-sm text-slate-600">Até
              <Input type="date" value={ateCustom} min={deCustom} max={hoje} onChange={(e) => setAteCustom(e.target.value)} className="mt-1 w-44" />
            </label>
            <span className="text-xs text-slate-500">Até {MAX_DIAS_PAINEL} dias.</span>
          </div>
        )}
        {erroPeriodo && <p role="alert" className="text-sm text-red-700">{erroPeriodo}</p>}
      </Panel>

      <Panel className="p-3">
        <p className="mb-2 text-sm font-medium text-slate-800">O que cada número quer dizer</p>
        <dl className="grid grid-cols-1 gap-x-6 gap-y-1 text-sm text-slate-600 md:grid-cols-2">
          {COLUNAS.map((c) => (
            <div key={c.campo}><dt className="inline font-medium text-slate-800">{c.titulo}: </dt><dd className="inline">{c.ajuda}</dd></div>
          ))}
          <div><dt className="inline font-medium text-slate-800">Dias ativos: </dt><dd className="inline">dias do período em que o atendente usou o Vita Zap.</dd></div>
          <div><dt className="inline font-medium text-slate-800">Último envio da extensão: </dt><dd className="inline">quando o computador dele mandou números pela última vez. Se estiver antigo, a extensão não está aberta ou atualizada lá.</dd></div>
        </dl>
      </Panel>

      {q.isError ? (
        <QueryError onRetry={() => void q.refetch()} retrying={q.isFetching} message="Não foi possível carregar a produtividade." />
      ) : q.isLoading ? (
        <Panel className="space-y-2 p-4"><Skeleton className="h-8 w-full" /><Skeleton className="h-8 w-full" /><Skeleton className="h-8 w-full" /></Panel>
      ) : atendentes.length === 0 ? (
        <Panel><EmptyState title="Nenhum atendente para mostrar" description="Quando os atendentes usarem o Vita Zap, os números aparecem aqui." /></Panel>
      ) : (
        <>
          {semAtividade.length > 0 && (
            <div role="status" className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-900">
              <AlertTriangle size={16} className="mt-0.5 shrink-0 text-amber-600" />
              <span>Sem nenhuma atividade em {rotuloPeriodo}: <strong>{semAtividade.map((a) => a.nome).join(', ')}</strong>.</span>
            </div>
          )}

          <Panel className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Atendente</TableHead>
                  {COLUNAS.map((c) => <TableHead key={c.campo} className="text-right" title={c.ajuda}>{c.titulo}</TableHead>)}
                  <TableHead className="text-right">Dias ativos</TableHead>
                  <TableHead>Último envio da extensão</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {atendentes.map((a) => (
                  <TableRow key={a.userId} className={a.diasAtivos === 0 ? 'bg-amber-50/60' : undefined}>
                    <TableCell className="font-medium text-slate-900">
                      {a.nome} {a.diasAtivos === 0 && <Badge variant="warning" className="ml-1">Sem atividade</Badge>}
                    </TableCell>
                    {COLUNAS.map((c) => <TableCell key={c.campo} className="text-right tabular-nums">{fmtN(a.totais[c.campo])}</TableCell>)}
                    <TableCell className="text-right tabular-nums">{a.diasAtivos}</TableCell>
                    <TableCell className="whitespace-nowrap text-slate-600">{fmtDataHora(a.ultimoEnvio)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Panel>

          <Panel>
            <PanelHeader
              title="Dia a dia"
              actions={
                <select className={CAMPO} value={quem} onChange={(e) => setQuem(e.target.value)} aria-label="Atendente do gráfico">
                  <option value="">Todos os atendentes juntos</option>
                  {atendentes.map((a) => <option key={a.userId} value={a.userId}>{a.nome}</option>)}
                </select>
              }
            />
            <div className="h-72 px-2 pb-3" role="img" aria-label="Gráfico de contatos feitos e agendamentos por dia">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={grafico} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="dia" tick={{ fontSize: 12 }} interval="preserveStartEnd" />
                  <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                  <Tooltip />
                  <Legend />
                  <Bar dataKey="contatosFeitos" name="Contatos feitos" fill="#0C3680" radius={[3, 3, 0, 0]} />
                  <Bar dataKey="agendamentos" name="Agendamentos" fill="#f59e0b" radius={[3, 3, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </Panel>
        </>
      )}
    </Page>
  );
}
