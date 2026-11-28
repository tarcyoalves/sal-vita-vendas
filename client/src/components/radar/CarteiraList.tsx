import { useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { ExternalLink, MessageCircle, Phone } from 'lucide-react';
import { Link } from 'wouter';
import { Button } from '../ui/button';
import { Badge } from '../ui/badge';
import { EmptyState, Panel } from '../layout/Page';
import { useAuth } from '../../_core/hooks/useAuth';
import { trpc } from '../../lib/trpc';
import { anexarNotaContato } from '../../lib/tasks/registrarContato';
import {
  RECENCIA_OPCOES, agruparCarteira, fmtTel, podeRegistrarContato, tarefaDoContato,
  type OrdemCarteira, type Recencia,
} from './carteiraLogic';
import { defaultContactMessage } from './contactMessage';
import { useContactTemplate } from './useContactTemplate';
import { formatCnpj, waMeLink, type RadarCarteiraItem, type RadarCarteiraResult } from '../../../../shared/radar';

type Filtro = 'todos' | 'compraram' | 'sem_compra';

const brl = (n: number) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const dataBr = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('pt-BR') : '');

/**
 * "Minha carteira": clientes e leads que o CRM já conhece perto da cidade da carga. O contato é
 * sempre manual (link do WhatsApp para o atendente enviar); nada é disparado automaticamente.
 */
export function CarteiraList({
  result, originLabel, bags,
}: {
  result: RadarCarteiraResult;
  originLabel: string;
  bags: number;
}) {
  const { user } = useAuth();
  const [filtro, setFiltro] = useState<Filtro>('todos');
  const [recencia, setRecencia] = useState<Recencia>('todos');
  const [ordem, setOrdem] = useState<OrdemCarteira>('distancia');

  const counts = useMemo(() => ({
    todos: result.itens.length,
    compraram: result.itens.filter((i) => i.faturados > 0).length,
    sem_compra: result.itens.filter((i) => i.faturados === 0).length,
  }), [result.itens]);

  const filtrados = result.itens.filter((i) => (filtro === 'todos' ? true : filtro === 'compraram' ? i.faturados > 0 : i.faturados === 0));
  // Sem filtro de dias nem ordenação por compra, a lista segue como veio (por distância), sem grupos.
  const agrupar = recencia !== 'todos' || ordem === 'compra_antiga';
  const grupos = useMemo(() => agruparCarteira(filtrados, recencia, ordem, new Date()), [filtrados, recencia, ordem]);
  const lista = agrupar ? [...grupos.compradores, ...grupos.nuncaCompraram] : filtrados;
  const contactTemplate = useContactTemplate();
  const mensagem = defaultContactMessage({ attendantName: user?.name ?? 'nossa equipe', cityLabel: originLabel, bags, template: contactTemplate });

  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-700">
        {result.itens.length} {result.itens.length === 1 ? 'cliente/lead' : 'clientes/leads'} do CRM em {result.municipalitiesInRadius}{' '}
        {result.municipalitiesInRadius === 1 ? 'município' : 'municípios'} · distância em linha reta
      </p>
      {result.truncated && <p className="text-xs text-amber-700">Mostrando apenas os 300 mais próximos.</p>}
      {result.dbTruncated && (
        <p className="text-xs text-amber-700">
          A carteira passou do limite de leitura do CRM: alguns clientes antigos podem não aparecer. Reduza o raio.
        </p>
      )}
      {result.semLocalizacao > 0 && (
        <p className="text-xs text-slate-500">
          {result.semLocalizacao} registro(s) da região ficaram de fora porque o nome da cidade não bate com o mapa (ex.: erro de digitação).
        </p>
      )}

      <div className="flex flex-wrap gap-1.5 border-b border-slate-200 pb-3">
        {([
          ['todos', 'Todos'],
          ['compraram', 'Já compraram'],
          ['sem_compra', 'Ainda não compraram'],
        ] as [Filtro, string][]).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setFiltro(key)}
            aria-pressed={filtro === key}
            className={`h-8 max-md:h-10 rounded-md border px-3 text-xs font-medium transition-colors ${
              filtro === key ? 'border-brand-700 bg-brand-700 text-white' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            {label} ({counts[key]})
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-200 pb-3">
        {RECENCIA_OPCOES.map(({ id, rotulo }) => (
          <button
            key={String(id)}
            type="button"
            onClick={() => setRecencia(id)}
            aria-pressed={recencia === id}
            className={`h-8 max-md:h-10 rounded-md border px-3 text-xs font-medium transition-colors ${
              recencia === id ? 'border-brand-700 bg-brand-700 text-white' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            {rotulo}
          </button>
        ))}
        <label className="ml-auto flex items-center gap-1.5 text-xs text-slate-600">
          Ordenar por
          <select
            value={ordem}
            onChange={(e) => setOrdem(e.target.value as OrdemCarteira)}
            className="h-8 max-md:h-10 rounded-md border border-slate-300 bg-white px-2 text-xs text-slate-700"
          >
            <option value="distancia">Distância</option>
            <option value="compra_antiga">Comprou há mais tempo</option>
          </select>
        </label>
      </div>

      {agrupar && recencia !== 'todos' && grupos.compradores.length === 0 && (
        <p className="text-xs text-slate-500">Ninguém que já comprou está parado há {recencia}+ dias neste filtro.</p>
      )}

      {lista.length === 0 ? (
        <Panel>
          <EmptyState title="Ninguém do CRM neste filtro" description={'Aumente o raio ou use a aba "Empresas novas".'} />
        </Panel>
      ) : (
        agrupar ? (
          <div className="space-y-3">
            {grupos.compradores.length > 0 && (
              <Panel>
                <div className="divide-y divide-slate-200">
                  {grupos.compradores.map((i) => <CarteiraCard key={i.chave} item={i} mensagem={mensagem} />)}
                </div>
              </Panel>
            )}
            {grupos.nuncaCompraram.length > 0 && (
              <section aria-label="Nunca compraram">
                <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Nunca compraram ({grupos.nuncaCompraram.length}) · sem data de compra, por isso fora do filtro de dias
                </p>
                <Panel>
                  <div className="divide-y divide-slate-200">
                    {grupos.nuncaCompraram.map((i) => <CarteiraCard key={i.chave} item={i} mensagem={mensagem} />)}
                  </div>
                </Panel>
              </section>
            )}
          </div>
        ) : (
          <Panel>
            <div className="divide-y divide-slate-200">
              {lista.map((i) => <CarteiraCard key={i.chave} item={i} mensagem={mensagem} />)}
            </div>
          </Panel>
        )
      )}
    </div>
  );
}

// Último contato registrado por tarefa nesta sessão da página (janela de 10 min contra clique repetido).
const ultimoContatoPorTarefa = new Map<number, number>();

/** Registra o contato (WhatsApp/ligação) na tarefa vinculada, pelos mesmos endpoints do "Registrar contato". Sem tarefa, não faz nada. */
function useRegistrarContatoCarteira(item: RadarCarteiraItem) {
  const { user } = useAuth();
  const utils = trpc.useUtils();
  const update = trpc.tasks.update.useMutation();
  const emAndamento = useRef(false);
  return async (canal: 'WhatsApp' | 'Ligação') => {
    const taskId = tarefaDoContato(item);
    if (taskId === null || emAndamento.current) return;
    const agora = new Date();
    if (!podeRegistrarContato(ultimoContatoPorTarefa, taskId, agora.getTime())) return;
    emAndamento.current = true;
    ultimoContatoPorTarefa.set(taskId, agora.getTime());
    try {
      const completa = await utils.tasks.getById.fetch({ id: taskId }, { staleTime: 0 });
      const nota = anexarNotaContato(completa.notes, `${canal} pela carteira do Buscador.`, agora);
      if (!nota.ok) throw new Error('anotações cheias (limite de 5000 letras)');
      const r = await update.mutateAsync({ id: taskId, notes: nota.notes });
      void utils.tasks.getById.invalidate({ id: taskId });
      if (user?.role !== 'admin' && r.burstWarning) {
        toast.warning(`Atenção: ${r.burstCount} contatos registrados em menos de 10 minutos. Certifique-se de que cada contato é real.`, { duration: 12000 });
      }
    } catch (e) {
      ultimoContatoPorTarefa.delete(taskId);
      toast.error(`Não registrei o contato na tarefa #${taskId}: ${e instanceof Error ? e.message : 'erro ao salvar'}. O ${canal === 'WhatsApp' ? 'WhatsApp' : 'telefone'} abriu normalmente.`);
    } finally {
      emAndamento.current = false;
    }
  };
}

function CarteiraCard({ item, mensagem }: { item: RadarCarteiraItem; mensagem: string }) {
  const registrarContato = useRegistrarContatoCarteira(item);
  const compra =
    item.faturados > 0
      ? { variant: 'success' as const, text: `Já comprou ${item.faturados}× · última ${dataBr(item.ultimaCompraEm)} · ${brl(item.totalFaturado)}` }
      : item.pedidos > 0
        ? { variant: 'warning' as const, text: `${item.pedidos} pedido(s) ainda não faturado(s)` }
        : item.fontes.includes('cliente')
          ? { variant: 'info' as const, text: 'Cliente cadastrado' }
          : null;
  const meta = [
    `${item.cidade}/${item.uf} · ${item.distanceKm.toLocaleString('pt-BR')} km`,
    item.cnpj ? formatCnpj(item.cnpj) : null,
    item.atendentes.length > 0 ? `Atendente: ${item.atendentes.join(', ')}` : null,
    // O badge mostra o pedido pendente; o cadastro não pode sumir junto.
    item.pedidos > 0 && item.faturados === 0 && item.fontes.includes('cliente') ? 'Cliente cadastrado' : null,
  ].filter(Boolean);

  return (
    <div className="space-y-2 px-4 py-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-semibold leading-tight text-slate-900">{item.nome}</p>
          <p className="text-xs text-slate-500">{meta.join(' · ')}</p>
        </div>
        {compra && (
          <Badge variant={compra.variant} className="max-w-[55%] whitespace-normal text-right leading-tight">
            {compra.text}
          </Badge>
        )}
      </div>

      {item.tarefas.length > 0 && (
        <p className="text-xs text-slate-600">
          {item.tarefas.some((t) => t.convertida) ? 'Lead convertido' : 'Lead em andamento'} · tarefa #{item.tarefas[0].id}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {item.telefone ? (
          <>
            <Button asChild size="sm" className="bg-green-600 hover:bg-green-700 active:bg-green-800">
              <a href={waMeLink(item.telefone, mensagem)} target="_blank" rel="noopener noreferrer" onClick={() => void registrarContato('WhatsApp')}>
                <MessageCircle size={14} aria-hidden /> WhatsApp
              </a>
            </Button>
            <Button asChild size="sm" variant="outline">
              <a href={`tel:+55${item.telefone.replace(/^55(?=\d{10,11}$)/, '')}`} onClick={() => void registrarContato('Ligação')}><Phone size={14} aria-hidden /> {fmtTel(item.telefone)}</a>
            </Button>
          </>
        ) : (
          <p className="text-xs text-slate-500">Sem telefone cadastrado.</p>
        )}
        {item.tarefas.slice(0, 3).map((t) => (
          <Link
            key={t.id}
            href={`/tasks?tarefa=${t.id}`}
            className="inline-flex min-h-8 items-center gap-1.5 text-xs font-medium text-brand-700 hover:underline"
          >
            <ExternalLink size={13} aria-hidden /> Ir para a tarefa #{t.id}
          </Link>
        ))}
      </div>
    </div>
  );
}
