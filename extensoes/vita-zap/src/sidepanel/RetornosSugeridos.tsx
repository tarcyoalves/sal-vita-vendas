// "Lembretes sugeridos" (0.7.82), na Triagem (aba Hoje): o cliente escreveu um pedido de retorno com prazo ("me procura em dois meses") numa conversa que a
// extensão JÁ leu. A regra é local (shared/retorno-sugerido.ts), sem IA e sem rede. Aqui só se mostra: NADA é criado nem enviado sem o clique em "Criar lembrete".

import { useCallback, useEffect, useState } from 'react';
import { lerEstadoRetornos, mudarEstadoRetornos, type Banco } from '../shared/banco';
import { acharContato } from '../shared/crm-contatos';
import { formatarDataBr, hojeNoFuso, somarDias, type DataIso } from '../shared/datas';
import { mudarEstadoDaSugestao, podarSugestoes, sugestoesAbertas, type SugestaoRetorno } from '../shared/retorno-sugerido';
import { criarLembreteDaTriagem, instanteDaData } from '../shared/triagem-acoes';
import type { CrmPainel } from './crm';

interface Props {
  db: Banco;
  crm: CrmPainel;
  ativa?: boolean;
}

export function RetornosSugeridos({ db, crm, ativa }: Props) {
  const [lista, setLista] = useState<SugestaoRetorno[]>([]);
  const [datas, setDatas] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  const recarregar = useCallback(async () => {
    try {
      const e = podarSugestoes(await lerEstadoRetornos(db), Date.now());
      setLista(sugestoesAbertas(e));
    } catch {
      setLista([]);
    }
  }, [db]);
  useEffect(() => {
    void recarregar();
  }, [recarregar, ativa, crm.dados]);

  // Quem já tem um lembrete em andamento aqui não precisa de sugestão.
  const visiveis = lista.filter((s) => {
    const c = crm.dados ? acharContato(crm.dados, { nome: s.nome }) : undefined;
    return !(c && crm.dados?.lembretes.some((l) => l.contatoId === c.id && l.status !== 'concluido'));
  });
  if (visiveis.length === 0) return msg ? <p className="info" role="status" data-retornos-aviso>{msg}</p> : null;

  const hoje = hojeNoFuso(crm.agora);
  const amanha = somarDias(hoje, 1);

  async function criar(s: SugestaoRetorno) {
    setErro(null);
    setMsg(null);
    const data = (datas[s.chave] ?? s.data) as DataIso;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data) || data < amanha) {
      setErro('Escolha uma data a partir de amanhã.');
      return;
    }
    const c = crm.dados ? acharContato(crm.dados, { nome: s.nome }) : undefined;
    const r = await criarLembreteDaTriagem(crm.repo, { nome: s.nome, ...(c?.telefone ? { telefone: c.telefone } : {}) }, instanteDaData(data), new Date());
    if (!r.ok) {
      setErro(r.erro);
      return;
    }
    await mudarEstadoRetornos(db, (e) => mudarEstadoDaSugestao(e, s.chave, 'criada'));
    setMsg(`Lembrete criado para ${formatarDataBr(data)}: ${s.nome}.`);
    await crm.recarregar();
    await recarregar();
  }

  async function descartar(s: SugestaoRetorno) {
    setErro(null);
    setMsg(null);
    await mudarEstadoRetornos(db, (e) => mudarEstadoDaSugestao(e, s.chave, 'descartada'));
    await recarregar();
  }

  return (
    <div className="cartao" aria-label="Lembretes sugeridos" data-retornos-sugeridos>
      <h3>Lembretes sugeridos ({visiveis.length})</h3>
      <p className="ajuda">
        O cliente pediu para você voltar a falar mais tarde. Confira a data e toque em Criar lembrete. Nada é criado nem enviado sozinho.
      </p>
      {msg && <p className="info" role="status">{msg}</p>}
      {erro && <p className="erro" role="alert">{erro}</p>}
      <ul className="lista" style={{ maxHeight: 'none' }}>
        {visiveis.slice(0, 20).map((s) => (
          <li key={s.chave} className="cliente-item" data-retorno-item={s.chave}>
            <div className="cliente-topo">
              <b title={s.nome}>{s.nome}</b>
            </div>
            <div className="suave cliente-meta">
              <span>O cliente escreveu: &ldquo;{s.trecho}&rdquo;</span>
            </div>
            <div className="botoes">
              <input
                type="date"
                aria-label={`Data do lembrete para ${s.nome}`}
                min={amanha}
                value={datas[s.chave] ?? s.data}
                onChange={(e) => setDatas((d) => ({ ...d, [s.chave]: e.target.value }))}
              />
              <button type="button" className="pequeno primario" onClick={() => void criar(s)}>
                Criar lembrete
              </button>
              <button type="button" className="pequeno" onClick={() => void descartar(s)}>
                Descartar
              </button>
            </div>
          </li>
        ))}
      </ul>
      {visiveis.length > 20 && <p className="ajuda">Mostrando as 20 mais próximas.</p>}
    </div>
  );
}
