// Configuração das sugestões com um clique (0.7.73), dentro da aba Dados. As regras e o estado ficam na configuração local do CRM
// (mesmo armazenamento das respostas rápidas) e vão no backup. Nada aqui envia mensagem nem fala com o CRM.

import { useState } from 'react';
import type { Banco } from '../shared/banco';
import { FASES, type Fase } from '../shared/crm-tipos';
import { espelharSugestoes } from '../shared/sugestoes-backup';
import {
  descreverAcao,
  descreverGatilho,
  EXPEDIENTE_PADRAO,
  MAX_REGRAS,
  normalizarExpediente,
  sugestoesDaConfig,
  type AcaoSugerida,
  type ConfigSugestoes,
  type Gatilho,
  type RegraSugestao,
} from '../shared/sugestoes';
import type { CrmPainel } from './crm';

type TipoGatilho = Gatilho['tipo'];
type TipoAcao = AcaoSugerida['tipo'];

interface Rascunho {
  id: string | null;
  nome: string;
  gatilho: TipoGatilho;
  palavras: string;
  horas: string;
  acao: TipoAcao;
  etiqueta: string;
  fase: Fase;
  quantidade: string;
  unidade: 'horas' | 'dias';
  respostaId: string;
  procurar: string;
}

const NOVO: Rascunho = { id: null, nome: '', gatilho: 'palavras', palavras: '', horas: '4', acao: 'etapa', etiqueta: '', fase: 'orcamento', quantidade: '1', unidade: 'horas', respostaId: '', procurar: '' };

function rascunhoDe(r: RegraSugestao): Rascunho {
  const base: Rascunho = { ...NOVO, id: r.id, nome: r.nome, gatilho: r.gatilho.tipo, acao: r.acao.tipo };
  if (r.gatilho.tipo === 'palavras') base.palavras = r.gatilho.palavras.join(', ');
  if (r.gatilho.tipo === 'sem_resposta_nossa') base.horas = String(r.gatilho.horas);
  if (r.acao.tipo === 'etiqueta') base.etiqueta = r.acao.etiqueta;
  if (r.acao.tipo === 'etapa') base.fase = r.acao.fase;
  if (r.acao.tipo === 'lembrete') {
    base.quantidade = String(r.acao.quantidade);
    base.unidade = r.acao.unidade;
  }
  if (r.acao.tipo === 'resposta') {
    base.respostaId = r.acao.respostaId ?? '';
    base.procurar = r.acao.procurar;
  }
  return base;
}

/** Rascunho → regra válida, ou a frase do erro (em português simples). */
function regraDoRascunho(r: Rascunho, ligada: boolean, exemplo: boolean): RegraSugestao | { erro: string } {
  const nome = r.nome.trim();
  if (nome === '') return { erro: 'Dê um nome para a regra.' };
  let gatilho: Gatilho;
  if (r.gatilho === 'palavras') {
    const palavras = [...new Set(r.palavras.split(/[,\n;]/).map((p) => p.trim()).filter((p) => p !== ''))];
    if (palavras.length === 0) return { erro: 'Escreva pelo menos uma palavra (separe por vírgula).' };
    gatilho = { tipo: 'palavras', palavras };
  } else if (r.gatilho === 'sem_resposta_nossa') {
    const horas = Number(r.horas);
    if (!Number.isInteger(horas) || horas < 1 || horas > 720) return { erro: 'Em "esperando há", use um número inteiro de horas, de 1 a 720.' };
    gatilho = { tipo: 'sem_resposta_nossa', horas };
  } else gatilho = { tipo: r.gatilho };
  let acao: AcaoSugerida;
  if (r.acao === 'etiqueta') {
    if (r.etiqueta.trim() === '') return { erro: 'Escreva o nome da etiqueta.' };
    acao = { tipo: 'etiqueta', etiqueta: r.etiqueta.trim() };
  } else if (r.acao === 'etapa') acao = { tipo: 'etapa', fase: r.fase };
  else if (r.acao === 'lembrete') {
    const quantidade = Number(r.quantidade);
    if (!Number.isInteger(quantidade) || quantidade < 1 || quantidade > 90) return { erro: 'No lembrete, use um número inteiro de 1 a 90.' };
    acao = { tipo: 'lembrete', quantidade, unidade: r.unidade };
  } else {
    if (r.respostaId === '' && r.procurar.trim() === '') return { erro: 'Escolha uma resposta rápida ou escreva uma parte do título dela.' };
    acao = { tipo: 'resposta', respostaId: r.respostaId || null, procurar: r.procurar.trim() };
  }
  return { id: r.id ?? `r${Date.now().toString(36)}${Math.floor(Math.random() * 1e5).toString(36)}`, nome, ligada, gatilho, acao, ...(exemplo ? { exemplo: true } : {}) };
}

export function Sugestoes({ db, crm }: { db: Banco; crm: CrmPainel }) {
  const cfg = sugestoesDaConfig(crm.dados?.config);
  const respostas = crm.dados?.respostas ?? [];
  const etiquetas = crm.dados?.etiquetas ?? [];
  const [editando, setEditando] = useState<Rascunho | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  async function gravar(f: (c: ConfigSugestoes) => ConfigSugestoes) {
    // Lê de novo antes de gravar: o WhatsApp também grava aqui (silenciadas, contadores).
    await crm.fazer(async (r) => {
      const atual = (await r.carregar(['config'])).config;
      const novo = f(sugestoesDaConfig(atual));
      await r.salvarConfig({ ...atual, sugestoes: novo });
      await espelharSugestoes(db, r).catch(() => undefined);
    });
  }

  function salvarRegra() {
    if (!editando) return;
    const antiga = editando.id ? cfg.regras.find((x) => x.id === editando.id) : undefined;
    if (!antiga && cfg.regras.length >= MAX_REGRAS) {
      setErro(`O máximo é ${MAX_REGRAS} regras. Exclua alguma antes de criar outra.`);
      return;
    }
    const r = regraDoRascunho(editando, antiga?.ligada ?? false, antiga?.exemplo === true);
    if ('erro' in r) {
      setErro(r.erro);
      return;
    }
    setErro(null);
    setEditando(null);
    void gravar((c) => ({ ...c, regras: antiga ? c.regras.map((x) => (x.id === r.id ? r : x)) : [...c.regras, r] }));
  }

  const campo = <K extends keyof Rascunho>(k: K, v: Rascunho[K]) => setEditando((e) => (e ? { ...e, [k]: v } : e));

  return (
    <div className="cartao" aria-label="Sugestões com um clique" data-sugestoes>
      <h3>Sugestões com um clique</h3>
      <label className="check">
        <input type="checkbox" checked={cfg.ligadas} disabled={!crm.dados} onChange={(e) => { const v = e.target.checked; void gravar((c) => ({ ...c, ligadas: v })); }} />
        Sugestões ligadas
      </label>
      <p className="ajuda">
        Ligadas, ao abrir a conversa de um cliente a extensão pode mostrar até 2 sugestões (etapa, etiqueta, lembrete ou resposta rápida). Nada acontece sozinho: só com o seu clique, e nenhuma mensagem é enviada.
        {' '}Desligadas (padrão), nenhuma sugestão aparece.
      </p>

      <h4>Expediente</h4>
      <p className="ajuda">Usado pela regra "fora do expediente" (horário de Fortaleza). Domingo é sempre fora.</p>
      <div className="linha2">
        <label>
          Início
          <input type="time" value={cfg.expediente.inicio} onChange={(e) => { const v = e.target.value; void gravar((c) => ({ ...c, expediente: normalizarExpediente({ ...c.expediente, inicio: v }) })); }} />
        </label>
        <label>
          Fim
          <input type="time" value={cfg.expediente.fim} onChange={(e) => { const v = e.target.value; void gravar((c) => ({ ...c, expediente: normalizarExpediente({ ...c.expediente, fim: v }) })); }} />
        </label>
      </div>
      <label className="check">
        <input type="checkbox" checked={cfg.expediente.sabado} onChange={(e) => { const v = e.target.checked; void gravar((c) => ({ ...c, expediente: normalizarExpediente({ ...c.expediente, sabado: v }) })); }} />
        Sábado tem expediente, até
        <input type="time" aria-label="Fim do expediente de sábado" value={cfg.expediente.sabadoFim} disabled={!cfg.expediente.sabado} onChange={(e) => { const v = e.target.value; void gravar((c) => ({ ...c, expediente: normalizarExpediente({ ...c.expediente, sabadoFim: v }) })); }} />
      </label>
      <p className="ajuda">Padrão: {EXPEDIENTE_PADRAO.inicio} às {EXPEDIENTE_PADRAO.fim}, sábado até {EXPEDIENTE_PADRAO.sabadoFim}.</p>

      <h4>Regras ({cfg.regras.length})</h4>
      {cfg.regras.length === 0 && <p className="ajuda">Nenhuma regra. Crie uma abaixo.</p>}
      <ul className="lista">
        {cfg.regras.map((r) => {
          const n = cfg.contadores[r.id];
          return (
            <li key={r.id} data-regra={r.id}>
              <div className="lista-topo">
                <span>
                  <label className="check">
                    <input type="checkbox" checked={r.ligada} aria-label={`Ligar a regra ${r.nome}`} onChange={(e) => { const v = e.target.checked; void gravar((c) => ({ ...c, regras: c.regras.map((x) => (x.id === r.id ? { ...x, ligada: v } : x)) })); }} />
                    <b>{r.nome}</b>
                  </label>
                  <small>Quando {descreverGatilho(r.gatilho)}, sugerir {descreverAcao(r.acao, respostas)}.</small>
                  <br />
                  <small>
                    {r.exemplo ? 'Exemplo · ' : ''}
                    {r.ligada ? 'Ligada' : 'Desligada'}
                    {n ? ` · aplicada ${n.aplicadas} vez(es) · "Agora não" ${n.agoraNao} vez(es)` : ''}
                  </small>
                </span>
                <button type="button" className="pequeno" onClick={() => { setErro(null); setEditando(rascunhoDe(r)); }}>Editar</button>
                <button
                  type="button"
                  className="pequeno"
                  onClick={() => {
                    if (!window.confirm(`Excluir a regra "${r.nome}"?`)) return;
                    void gravar((c) => ({ ...c, regras: c.regras.filter((x) => x.id !== r.id) }));
                  }}
                >
                  Excluir
                </button>
              </div>
            </li>
          );
        })}
      </ul>
      {!editando && (
        <div className="botoes">
          <button type="button" onClick={() => { setErro(null); setEditando({ ...NOVO }); }}>Nova regra</button>
        </div>
      )}

      {editando && (
        <div className="cartao" data-form-regra>
          <h4>{editando.id ? 'Editar regra' : 'Nova regra'}</h4>
          <label>
            Nome da regra
            <input type="text" value={editando.nome} maxLength={60} onChange={(e) => campo('nome', e.target.value)} />
          </label>
          <label>
            Quando
            <select value={editando.gatilho} onChange={(e) => campo('gatilho', e.target.value as TipoGatilho)}>
              <option value="palavras">a última mensagem do cliente tiver certas palavras</option>
              <option value="contato_novo">o contato for novo</option>
              <option value="sem_resposta_nossa">o cliente estiver esperando resposta nossa</option>
              <option value="fora_expediente">for fora do expediente</option>
            </select>
          </label>
          {editando.gatilho === 'palavras' && (
            <label>
              Palavras (separe por vírgula)
              <input type="text" value={editando.palavras} placeholder="preço, valor, quanto custa" onChange={(e) => campo('palavras', e.target.value)} />
              <small>Palavra inteira, sem diferenciar acento nem maiúscula.</small>
            </label>
          )}
          {editando.gatilho === 'sem_resposta_nossa' && (
            <label>
              Esperando há (horas)
              <input type="number" min={1} max={720} value={editando.horas} onChange={(e) => campo('horas', e.target.value)} />
            </label>
          )}
          {editando.gatilho === 'contato_novo' && <p className="ajuda">Contato sem etapa, sem nota e sem etiqueta, visto pela primeira vez há menos de 2 dias.</p>}
          {editando.gatilho === 'fora_expediente' && <p className="ajuda">Só quando a última mensagem da conversa é do cliente.</p>}
          <label>
            Sugerir
            <select value={editando.acao} onChange={(e) => campo('acao', e.target.value as TipoAcao)}>
              <option value="etapa">mover para uma etapa do funil</option>
              <option value="etiqueta">aplicar uma etiqueta</option>
              <option value="lembrete">criar um lembrete</option>
              <option value="resposta">usar uma resposta rápida (só coloca o texto na caixa)</option>
            </select>
          </label>
          {editando.acao === 'etapa' && (
            <label>
              Etapa
              <select value={editando.fase} onChange={(e) => campo('fase', e.target.value as Fase)}>
                {FASES.map((f) => (
                  <option key={f.id} value={f.id}>{f.rotulo}</option>
                ))}
              </select>
            </label>
          )}
          {editando.acao === 'etiqueta' && (
            <label>
              Nome da etiqueta
              <input type="text" list="etiquetas-sugestoes" value={editando.etiqueta} maxLength={40} onChange={(e) => campo('etiqueta', e.target.value)} />
              <datalist id="etiquetas-sugestoes">
                {etiquetas.map((e) => (
                  <option key={e.id} value={e.nome} />
                ))}
              </datalist>
            </label>
          )}
          {editando.acao === 'lembrete' && (
            <div className="linha2">
              <label>
                Daqui a
                <input type="number" min={1} max={90} value={editando.quantidade} onChange={(e) => campo('quantidade', e.target.value)} />
              </label>
              <label>
                &nbsp;
                <select value={editando.unidade} aria-label="Unidade do lembrete" onChange={(e) => campo('unidade', e.target.value === 'dias' ? 'dias' : 'horas')}>
                  <option value="horas">hora(s)</option>
                  <option value="dias">dia(s)</option>
                </select>
              </label>
            </div>
          )}
          {editando.acao === 'resposta' && (
            <>
              <label>
                Resposta rápida
                <select value={editando.respostaId} onChange={(e) => campo('respostaId', e.target.value)}>
                  <option value="">procurar pelo título (abaixo)</option>
                  {respostas.map((r) => (
                    <option key={r.id} value={r.id}>{r.titulo}</option>
                  ))}
                </select>
              </label>
              <label>
                Ou procurar pelo título/atalho que tenha
                <input type="text" value={editando.procurar} placeholder="ausen" onChange={(e) => campo('procurar', e.target.value)} />
              </label>
              <p className="ajuda">Só usa respostas que você já cadastrou. A extensão não escreve texto novo. Se não achar nenhuma, a sugestão não aparece.</p>
            </>
          )}
          {erro && <p className="aviso" role="alert">{erro}</p>}
          <div className="botoes">
            <button type="button" className="primario" onClick={salvarRegra}>Salvar regra</button>
            <button type="button" onClick={() => { setEditando(null); setErro(null); }}>Cancelar</button>
          </div>
        </div>
      )}
      <p className="ajuda">As regras e as contagens entram no backup. "Agora não" esconde a sugestão daquele contato por 24 horas.</p>
    </div>
  );
}
