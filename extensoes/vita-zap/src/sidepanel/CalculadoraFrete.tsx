// Calculadora de frete (0.7.95): bloco discreto logo abaixo do logo "Vita Zap", visível em qualquer aba. Recolhido por padrão (uma linha fina "Frete");
// o atendente digita o frete do motorista (R$ por tonelada) e vê na hora o frete para o cliente, por tonelada e por embalagem, em cada cenário (separados,
// nunca somados), conforme o prazo. Só frete: nenhum preço de produto. Os fatores, adicionais e embalagens vêm do CRM (zapFrete.obter, ver servico-frete.ts);
// aqui não há número de negócio. A tabela é buscada ao abrir o painel e ao abrir o bloco (no máximo 1 vez a cada 30 min, cache no serviço) e no botão
// "Atualizar tabela". Nenhum timer, nenhum polling.

import { motivoDoCrm } from '../shared/aviso-crm';
import { useCallback, useEffect, useRef, useState } from 'react';
import { calcularFrete, formatarBRL, lerValorBR, prazoEscolhido, textoDaCotacao, type ResultadoFreteCalculado, type TabelaFrete } from '../shared/frete';
import { pedir } from './whatsapp';
import type { LeadsCRM } from '../shared/leads';
import type { ResultadoFrete } from '../shared/servico-frete';
import { lerPreferencia, salvarPreferencia } from './preferencias';

const MSG_SEM_LOGIN = 'Entre no CRM para ver a tabela de frete';
const MSG_SEM_TABELA = 'O admin ainda não cadastrou a tabela de frete no CRM (menu Tabela de frete do Vita Zap)';
/** Até este número de embalagens a tabela cabe em ~360 px; com mais, cada cenário vira um cartão. */
const MAX_COLUNAS_TABELA = 3;

type Estado = { tipo: 'carregando' } | ResultadoFrete;

const quando = (iso: string | null): string => (iso ? new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'America/Fortaleza' }) : '');

function IconeCaminhao() {
  return (
    <svg className="frete-icone" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M1 6h13v10H1z" />
      <path d="M14 10h4l3 3v3h-7z" />
      <circle cx="6" cy="18" r="2" />
      <circle cx="17" cy="18" r="2" />
    </svg>
  );
}

function Seta({ aberto }: { aberto: boolean }) {
  return (
    <svg className="frete-seta" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ transform: aberto ? 'rotate(90deg)' : undefined }}>
      <path d="M9 6l6 6-6 6" />
    </svg>
  );
}

export function CalculadoraFrete({ servico }: { servico: Pick<LeadsCRM, 'freteObter'> }) {
  const [aberto, setAberto] = useState(() => lerPreferencia('frete.aberto', '0') === '1');
  const [estado, setEstado] = useState<Estado>({ tipo: 'carregando' });
  const [texto, setTexto] = useState('');
  const [prazoId, setPrazoId] = useState<string | null>(null);
  const vivo = useRef(true);

  const carregar = useCallback(
    async (forcar: boolean) => {
      try {
        const r = await servico.freteObter(forcar ? { forcar: true } : undefined);
        if (vivo.current) setEstado(r);
      } catch (e) {
        if (vivo.current) setEstado({ ok: false, situacao: 'falhou', motivo: e instanceof Error ? e.message : String(e) });
      }
    },
    [servico],
  );

  // Ao abrir o painel (e a cada abertura do bloco): o serviço só consulta o CRM se o cache tem mais de 30 min.
  useEffect(() => {
    vivo.current = true;
    void carregar(false);
    return () => {
      vivo.current = false;
    };
  }, [carregar]);

  function alternar() {
    const novo = !aberto;
    setAberto(novo);
    salvarPreferencia('frete.aberto', novo ? '1' : '0');
    if (novo) void carregar(false);
  }

  return (
    <section className="frete" aria-label="Calculadora de frete" data-testid="frete">
      <button type="button" className="frete-cabeca" aria-expanded={aberto} aria-controls="frete-corpo" onClick={alternar} data-testid="frete-alternar">
        <IconeCaminhao />
        <span>Frete</span>
        <Seta aberto={aberto} />
      </button>
      {aberto && (
        <div className="frete-corpo" id="frete-corpo" data-testid="frete-corpo">
          <Corpo estado={estado} texto={texto} aoDigitar={setTexto} prazoId={prazoId} aoEscolherPrazo={setPrazoId} aoAtualizar={() => void carregar(true)} />
        </div>
      )}
    </section>
  );
}

function Corpo(p: { estado: Estado; texto: string; aoDigitar: (t: string) => void; prazoId: string | null; aoEscolherPrazo: (id: string) => void; aoAtualizar: () => void }) {
  const { estado } = p;
  if ('tipo' in estado) return <p className="info" role="status">Carregando a tabela de frete…</p>;
  if (!estado.ok) {
    if (estado.situacao === 'sem-login') return <p className="info" data-testid="frete-sem-login">{MSG_SEM_LOGIN}</p>;
    return (
      <>
        <p className="info" role="alert" data-testid="frete-erro">Não consegui buscar a tabela de frete: {motivoDoCrm(estado.motivo)}.</p>
        <button type="button" className="frete-atualizar" onClick={p.aoAtualizar}>Atualizar tabela</button>
      </>
    );
  }
  if (estado.tabela === null) {
    return (
      <>
        <p className="info" data-testid="frete-sem-tabela">{MSG_SEM_TABELA}</p>
        <button type="button" className="frete-atualizar" onClick={p.aoAtualizar}>Atualizar tabela</button>
      </>
    );
  }
  return <Calculo tabela={estado.tabela} desatualizado={estado.desatualizado} texto={p.texto} aoDigitar={p.aoDigitar} prazoId={p.prazoId} aoEscolherPrazo={p.aoEscolherPrazo} aoAtualizar={p.aoAtualizar} />;
}

function Calculo({ tabela, desatualizado, texto, aoDigitar, prazoId, aoEscolherPrazo, aoAtualizar }: { tabela: TabelaFrete; desatualizado: boolean; texto: string; aoDigitar: (t: string) => void; prazoId: string | null; aoEscolherPrazo: (id: string) => void; aoAtualizar: () => void }) {
  const prazo = prazoEscolhido(tabela, prazoId);
  const valor = texto.trim() === '' ? null : lerValorBR(texto);
  const r = prazo && valor != null ? calcularFrete(tabela, valor, prazo.id) : null;
  const emTabela = tabela.embalagens.length <= MAX_COLUNAS_TABELA;
  return (
    <>
      <div className="frete-campos">
        <label className="frete-campo">
          <span>Frete do motorista (R$/t)</span>
          <input type="text" inputMode="decimal" autoComplete="off" placeholder="0,00" value={texto} onChange={(e) => aoDigitar(e.target.value)} data-testid="frete-valor" />
        </label>
        <label className="frete-campo">
          <span>Prazo</span>
          <select value={prazo?.id ?? ''} onChange={(e) => aoEscolherPrazo(e.target.value)} data-testid="frete-prazo">
            {tabela.prazos.map((z) => (
              <option key={z.id} value={z.id}>{z.rotulo}</option>
            ))}
          </select>
        </label>
      </div>
      {texto.trim() === '' && <p className="info frete-dica">Digite o frete do motorista para ver o frete para o cliente.</p>}
      {texto.trim() !== '' && valor == null && <p className="info frete-dica" role="alert" data-testid="frete-invalido">Digite só o número (exemplo: 400 ou 400,50).</p>}
      {r && emTabela && (
        <table className="frete-tabela" data-testid="frete-tabela">
          <caption>Frete para o cliente, em R$ (cada cenário separado)</caption>
          <thead>
            <tr>
              <th scope="col">Cenário</th>
              <th scope="col">por t</th>
              {tabela.embalagens.map((e) => (
                <th scope="col" key={e.id}>{e.rotulo}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {r.cenarios.map((c) => (
              <tr key={c.id} data-cenario={c.id}>
                <th scope="row">{c.rotulo}</th>
                <td data-col="tonelada">{formatarBRL(c.porTonelada, true)}</td>
                {c.embalagens.map((e) => (
                  <td key={e.id} data-col={e.id}>{formatarBRL(e.valor, true)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {r && !emTabela && (
        <div className="frete-cartoes" data-testid="frete-cartoes">
          {r.cenarios.map((c) => (
            <div className="frete-cartao" key={c.id} data-cenario={c.id}>
              <strong>{c.rotulo}</strong>
              <dl>
                <dt>por t</dt>
                <dd data-col="tonelada">{formatarBRL(c.porTonelada)}</dd>
                {c.embalagens.map((e) => (
                  <div key={e.id} className="frete-par">
                    <dt>{e.rotulo}</dt>
                    <dd data-col={e.id}>{formatarBRL(e.valor)}</dd>
                  </div>
                ))}
              </dl>
            </div>
          ))}
        </div>
      )}
      {r && <ColarCotacao resultado={r} tabela={tabela} />}
      <div className="frete-rodape">
        <small>
          {desatualizado ? 'Não consegui atualizar: mostrando a última tabela guardada. ' : ''}
          {tabela.atualizadoEm ? `Tabela de ${quando(tabela.atualizadoEm)}${tabela.atualizadoPor ? ` (${tabela.atualizadoPor})` : ''}.` : ''}
        </small>
        <button type="button" className="frete-atualizar" onClick={aoAtualizar}>Atualizar tabela</button>
      </div>
    </>
  );
}

/** 0.7.97: "Colar na conversa" preenche o campo da conversa aberta (quem envia é o atendente); "Copiar" leva o mesmo texto. */
function ColarCotacao({ resultado, tabela }: { resultado: ResultadoFreteCalculado; tabela: TabelaFrete }) {
  const [cenario, setCenario] = useState('');
  const [embalagem, setEmbalagem] = useState('');
  const [msg, setMsg] = useState<{ tipo: 'info' | 'aviso'; texto: string } | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const texto = textoDaCotacao(resultado, cenario, embalagem);

  async function colar() {
    setMsg(null);
    setOcupado(true);
    try {
      let r = await pedir({ tipo: 'colarNaConversa', texto }, true);
      if (!r.ok && r.codigo === 'rascunho_diferente') {
        const conversa = /^A conversa de "([\s\S]*)" já tem/.exec(r.erro)?.[1];
        if (!window.confirm(`${r.erro}\n\nApagar o rascunho e colocar a cotação no lugar?`)) {
          setMsg({ tipo: 'aviso', texto: 'O seu rascunho continua como estava.' });
          return;
        }
        r = await pedir({ tipo: 'colarNaConversa', texto, substituirRascunho: true, ...(conversa ? { conversa } : {}) }, true);
      }
      setMsg(r.ok ? { tipo: 'info', texto: `Colado na conversa de ${r.nome ?? 'o contato aberto'}. Confira e aperte Enter.` } : { tipo: 'aviso', texto: r.erro });
    } finally {
      setOcupado(false);
    }
  }

  async function copiar() {
    try {
      await navigator.clipboard.writeText(texto);
      setMsg({ tipo: 'info', texto: 'Cotação copiada.' });
    } catch {
      setMsg({ tipo: 'aviso', texto: 'Não consegui copiar. Use "Colar na conversa".' });
    }
  }

  return (
    <div className="frete-colar" data-testid="frete-colar">
      <div className="frete-campos">
        <label className="frete-campo">
          <span>Cenário na mensagem</span>
          <select value={cenario} onChange={(e) => setCenario(e.target.value)} data-testid="frete-colar-cenario">
            <option value="">todos, separados</option>
            {resultado.cenarios.map((c) => (
              <option key={c.id} value={c.id}>{c.rotulo}</option>
            ))}
          </select>
        </label>
        <label className="frete-campo">
          <span>Embalagem na mensagem</span>
          <select value={embalagem} onChange={(e) => setEmbalagem(e.target.value)} data-testid="frete-colar-embalagem">
            <option value="">todas</option>
            {tabela.embalagens.map((e) => (
              <option key={e.id} value={e.id}>{e.rotulo}</option>
            ))}
          </select>
        </label>
      </div>
      <div className="botoes">
        <button type="button" className="primario pequeno" disabled={ocupado} onClick={() => void colar()} data-testid="frete-colar-botao">
          {ocupado ? 'Colando…' : 'Colar na conversa'}
        </button>
        <button type="button" className="pequeno" onClick={() => void copiar()} data-testid="frete-copiar">
          Copiar
        </button>
      </div>
      {msg && <p className={msg.tipo === 'aviso' ? 'aviso' : 'info'} role="status" data-testid="frete-colar-msg">{msg.texto}</p>}
    </div>
  );
}
