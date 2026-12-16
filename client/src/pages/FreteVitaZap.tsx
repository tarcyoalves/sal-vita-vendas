import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Plus, Trash2 } from 'lucide-react';
import { trpc } from '../lib/trpc';
import { useAuth } from '../_core/hooks/useAuth';
import { Page, PageHeader, Panel } from '../components/layout/Page';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Skeleton } from '../components/ui/skeleton';
import { QueryError } from '../components/QueryError';
import { arredondar2, calcularFrete, tabelaFreteInput, LIMITE_ADICIONAIS, LIMITE_EMBALAGENS, LIMITE_PRAZOS } from '../../../shared/zapFrete';

// "Tabela de frete do Vita Zap": o admin digita aqui os prazos, cenários e embalagens; o Vita Zap consulta (zapFrete.obter).
// Os números ficam só no banco: nada de valor real no código. Servidor: server/routers/zapFrete.ts. Conta: shared/zapFrete.ts.

type LinhaPrazo = { id: string; rotulo: string; fator: string };
type LinhaAdicional = { id: string; rotulo: string; valor: string };
type LinhaEmbalagem = { id: string; rotulo: string; peso: string };

const CAMPO = 'h-10';
const novoId = (prefixo: string) => `${prefixo}${Math.random().toString(36).slice(2, 8)}`;
const num = (s: string) => (s.trim() === '' ? NaN : Number(s.trim().replace(',', '.')));
const brl = (n: number) => arredondar2(n).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const txt = (n: number) => String(n).replace('.', ',');

export default function FreteVitaZap() {
  const { user } = useAuth();
  const staff = user?.role === 'admin' || user?.role === 'manager';
  const q = trpc.zapFrete.obter.useQuery(undefined, { enabled: staff, staleTime: 60_000, refetchOnWindowFocus: false });
  const utils = trpc.useUtils();
  const salvar = trpc.zapFrete.salvar.useMutation({
    onSuccess: () => { toast.success('Tabela de frete salva.'); void utils.zapFrete.obter.invalidate(); },
    onError: (e) => toast.error(e.message || 'Não foi possível salvar.'),
  });

  const [prazos, setPrazos] = useState<LinhaPrazo[]>([]);
  const [padrao, setPadrao] = useState('');
  const [adicionais, setAdicionais] = useState<LinhaAdicional[]>([]);
  const [embalagens, setEmbalagens] = useState<LinhaEmbalagem[]>([]);
  const [motorista, setMotorista] = useState('');
  const [prazoSim, setPrazoSim] = useState('');
  const [pronto, setPronto] = useState(false);

  useEffect(() => {
    if (!q.isSuccess || pronto) return;
    const t = q.data;
    if (t) {
      setPrazos(t.prazos.map((p) => ({ id: p.id, rotulo: p.rotulo, fator: txt(p.fator) })));
      setPadrao(t.prazoPadrao);
      setAdicionais(t.adicionais.map((a) => ({ id: a.id, rotulo: a.rotulo, valor: txt(a.valorPorTonelada) })));
      setEmbalagens(t.embalagens.map((e) => ({ id: e.id, rotulo: e.rotulo, peso: txt(e.pesoKg) })));
    } else {
      const id = novoId('p');
      setPrazos([{ id, rotulo: '', fator: '' }]);
      setPadrao(id);
      setAdicionais([{ id: novoId('c'), rotulo: '', valor: '0' }]);
      setEmbalagens([{ id: novoId('e'), rotulo: '', peso: '' }]);
    }
    setPronto(true);
  }, [q.isSuccess, q.data, pronto]);

  const candidato = useMemo(() => ({
    prazos: prazos.map((p) => ({ id: p.id, rotulo: p.rotulo.trim(), fator: num(p.fator) })),
    prazoPadrao: padrao,
    adicionais: adicionais.map((a) => ({ id: a.id, rotulo: a.rotulo.trim(), valorPorTonelada: num(a.valor) })),
    embalagens: embalagens.map((e) => ({ id: e.id, rotulo: e.rotulo.trim(), pesoKg: num(e.peso) })),
  }), [prazos, padrao, adicionais, embalagens]);
  const validacao = useMemo(() => tabelaFreteInput.safeParse(candidato), [candidato]);

  const prazoEscolhido = prazos.some((p) => p.id === prazoSim) ? prazoSim : padrao;
  const simulacao = useMemo(() => {
    const v = num(motorista);
    if (!validacao.success || !Number.isFinite(v)) return null;
    return calcularFrete(v, validacao.data, prazoEscolhido);
  }, [validacao, motorista, prazoEscolhido]);

  if (!staff) return <Page><p className="text-sm text-slate-600">Só administradores e gerentes acessam esta tela.</p></Page>;
  if (q.isError) return <Page><QueryError onRetry={() => void q.refetch()} retrying={q.isFetching} message="Não foi possível carregar a tabela de frete." /></Page>;
  if (q.isLoading || !pronto) return <Page><Skeleton className="h-64 w-full" /></Page>;

  const remover = (id: string) => {
    const resto = prazos.filter((p) => p.id !== id);
    setPrazos(resto);
    if (padrao === id) setPadrao(resto[0]?.id ?? '');
  };
  const primeiroErro = validacao.success ? null : validacao.error.issues[0]?.message ?? 'Confira os campos.';

  return (
    <Page>
      <PageHeader
        title="Tabela de frete do Vita Zap"
        description="Cadastre aqui como o frete é calculado. Os atendentes digitam só o frete do motorista no Vita Zap e veem o valor por tonelada e por embalagem. Nada é calculado sem esta tabela."
        actions={<Button onClick={() => validacao.success && salvar.mutate(validacao.data)} disabled={!validacao.success || salvar.isPending}>{salvar.isPending ? 'Salvando...' : 'Salvar tabela'}</Button>}
      />
      {!q.data && <p className="mt-3 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">Ainda não há tabela cadastrada. Preencha os quatro blocos abaixo e clique em Salvar tabela.</p>}
      {primeiroErro && <p className="mt-3 text-sm text-slate-500">Para salvar: {primeiroErro}</p>}
      {q.data && <p className="mt-3 text-xs text-slate-500">Última alteração em {new Date(q.data.atualizadoEm).toLocaleString('pt-BR', { timeZone: 'America/Fortaleza' })}{q.data.atualizadoPor ? ` por ${q.data.atualizadoPor}` : ''}.</p>}

      <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="space-y-4">
          <Panel className="p-4">
            <h2 className="font-semibold text-slate-900">Prazos de pagamento</h2>
            <p className="mb-3 text-sm text-slate-500">Cada prazo tem um fator entre 0 e 1 (por exemplo, 0,9 quer dizer que o frete é dividido por 0,9). O prazo marcado como padrão já vem escolhido no Vita Zap.</p>
            {prazos.map((p, i) => (
              <div key={p.id} className="mb-2 flex flex-wrap items-center gap-2">
                <input type="radio" name="padrao" checked={padrao === p.id} onChange={() => setPadrao(p.id)} aria-label={`Prazo padrão: ${p.rotulo || i + 1}`} />
                <Input className={`${CAMPO} w-40`} placeholder="Nome (ex.: 21 dias)" maxLength={40} value={p.rotulo} onChange={(e) => setPrazos(prazos.map((x) => x.id === p.id ? { ...x, rotulo: e.target.value } : x))} />
                <Input className={`${CAMPO} w-28`} inputMode="decimal" placeholder="Fator" value={p.fator} onChange={(e) => setPrazos(prazos.map((x) => x.id === p.id ? { ...x, fator: e.target.value } : x))} />
                <Button variant="ghost" size="icon" aria-label="Remover prazo" disabled={prazos.length <= 1} onClick={() => remover(p.id)}><Trash2 size={16} /></Button>
              </div>
            ))}
            <Button variant="outline" size="sm" disabled={prazos.length >= LIMITE_PRAZOS} onClick={() => setPrazos([...prazos, { id: novoId('p'), rotulo: '', fator: '' }])}><Plus size={14} className="mr-1" />Adicionar prazo</Button>
          </Panel>

          <Panel className="p-4">
            <h2 className="font-semibold text-slate-900">Cenários de carga</h2>
            <p className="mb-3 text-sm text-slate-500">Cada cenário soma um valor por tonelada ao frete do motorista. O primeiro é a carga base (normalmente 0). Os cenários nunca são somados entre si: cada um aparece em uma linha separada.</p>
            {adicionais.map((a) => (
              <div key={a.id} className="mb-2 flex flex-wrap items-center gap-2">
                <Input className={`${CAMPO} w-52`} placeholder="Nome do cenário" maxLength={40} value={a.rotulo} onChange={(e) => setAdicionais(adicionais.map((x) => x.id === a.id ? { ...x, rotulo: e.target.value } : x))} />
                <Input className={`${CAMPO} w-28`} inputMode="decimal" placeholder="R$ por t" value={a.valor} onChange={(e) => setAdicionais(adicionais.map((x) => x.id === a.id ? { ...x, valor: e.target.value } : x))} />
                <span className="text-sm text-slate-500">R$ por tonelada</span>
                <Button variant="ghost" size="icon" aria-label="Remover cenário" disabled={adicionais.length <= 1} onClick={() => setAdicionais(adicionais.filter((x) => x.id !== a.id))}><Trash2 size={16} /></Button>
              </div>
            ))}
            <Button variant="outline" size="sm" disabled={adicionais.length >= LIMITE_ADICIONAIS} onClick={() => setAdicionais([...adicionais, { id: novoId('c'), rotulo: '', valor: '0' }])}><Plus size={14} className="mr-1" />Adicionar cenário</Button>
          </Panel>

          <Panel className="p-4">
            <h2 className="font-semibold text-slate-900">Embalagens</h2>
            <p className="mb-3 text-sm text-slate-500">O peso de cada embalagem em quilos. O frete por embalagem é o frete por tonelada vezes o peso, dividido por 1000.</p>
            {embalagens.map((e) => (
              <div key={e.id} className="mb-2 flex flex-wrap items-center gap-2">
                <Input className={`${CAMPO} w-52`} placeholder="Nome (ex.: Saco 25 kg)" maxLength={40} value={e.rotulo} onChange={(ev) => setEmbalagens(embalagens.map((x) => x.id === e.id ? { ...x, rotulo: ev.target.value } : x))} />
                <Input className={`${CAMPO} w-28`} inputMode="decimal" placeholder="Peso" value={e.peso} onChange={(ev) => setEmbalagens(embalagens.map((x) => x.id === e.id ? { ...x, peso: ev.target.value } : x))} />
                <span className="text-sm text-slate-500">kg</span>
                <Button variant="ghost" size="icon" aria-label="Remover embalagem" disabled={embalagens.length <= 1} onClick={() => setEmbalagens(embalagens.filter((x) => x.id !== e.id))}><Trash2 size={16} /></Button>
              </div>
            ))}
            <Button variant="outline" size="sm" disabled={embalagens.length >= LIMITE_EMBALAGENS} onClick={() => setEmbalagens([...embalagens, { id: novoId('e'), rotulo: '', peso: '' }])}><Plus size={14} className="mr-1" />Adicionar embalagem</Button>
          </Panel>
        </div>

        <Panel className="h-fit p-4">
          <h2 className="font-semibold text-slate-900">Simulador</h2>
          <p className="mb-3 text-sm text-slate-500">Confira o resultado com a tabela acima, mesmo antes de salvar. É a mesma conta do Vita Zap.</p>
          <label className="text-sm font-medium text-slate-700" htmlFor="frete-motorista">Frete do motorista (R$/t)</label>
          <Input id="frete-motorista" className={`${CAMPO} mt-1`} inputMode="decimal" value={motorista} onChange={(e) => setMotorista(e.target.value)} />
          <label className="mt-3 block text-sm font-medium text-slate-700" htmlFor="frete-prazo">Prazo</label>
          <select id="frete-prazo" className="mt-1 h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm" value={prazoEscolhido} onChange={(e) => setPrazoSim(e.target.value)}>
            {prazos.map((p) => <option key={p.id} value={p.id}>{p.rotulo || '(sem nome)'}</option>)}
          </select>
          {simulacao ? (
            <div className="mt-4 space-y-3">
              {simulacao.cenarios.map((c) => (
                <div key={c.id} className="rounded-md border border-slate-200 p-2 text-sm">
                  <div className="font-medium text-slate-900">{c.rotulo}</div>
                  <div className="text-slate-700">{brl(c.porTonelada)} por tonelada</div>
                  {c.porEmbalagem.map((e) => <div key={e.id} className="text-slate-600">{brl(e.valor)} por {e.rotulo}</div>)}
                </div>
              ))}
            </div>
          ) : (
            <p className="mt-4 text-sm text-slate-500">Digite o frete do motorista e preencha a tabela para ver o resultado.</p>
          )}
        </Panel>
      </div>
    </Page>
  );
}
