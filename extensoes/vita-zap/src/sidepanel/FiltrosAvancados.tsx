// Filtros novos da Prévia (0.7.78): interface. Toda a decisão fica em shared/filtros-avancados.ts; aqui só se escolhe e se mostra.
// Nada aqui fala com o CRM: o botão "Consultar compras" chama `aoConsultarCompras`, que é do pai (e só o clique dispara).

import { useEffect, useState } from 'react';
import {
  CAMPANHA_ULTIMA,
  DIAS_COMPRA_SUGERIDOS,
  GRUPOS_FILTRAVEIS,
  MAX_DIAS_FILTRO,
  ROTULO_GRUPO_FILTRO,
  ROTULO_RESULTADO_CAMPANHA,
  lerExtras,
  type FiltrosExtras,
  type GrupoFiltravel,
  type ModoTags,
  type ResultadoCampanha,
  type TipoUltimaCompra,
} from '../shared/filtros-avancados';
import { formatarDataHoraBr } from '../shared/relatorio-campanha';
import { Dica } from './previa/SecaoFiltro';

/** O estado dos controles. `compraTipo` '' = filtro desligado; `campanhaId` '' = desligado, 'ultima' = a última campanha com envios. */
export interface EstadoExtras {
  tagsModo: ModoTags;
  tagsExcluir: string[];
  compraTipo: '' | TipoUltimaCompra;
  compraDias: number;
  /** "Outro prazo" escolhido (campo numérico em vez da lista 30/45/60/90). */
  compraOutro: boolean;
  compraSemTelefone: boolean;
  grupos: GrupoFiltravel[];
  campanhaId: string;
  campanhaResultado: ResultadoCampanha;
  diasDe: string;
  diasAte: string;
  /** 0.7.82: '' = todos (padrão); 'so' = só quem saiu do WhatsApp Web; 'esconder' = tira quem saiu. */
  saiu: '' | 'so' | 'esconder';
}

export const ESTADO_EXTRAS_VAZIO: EstadoExtras = {
  tagsModo: 'qualquer',
  tagsExcluir: [],
  compraTipo: '',
  compraDias: 45,
  compraOutro: false,
  compraSemTelefone: false,
  grupos: [],
  campanhaId: '',
  campanhaResultado: 'nao-respondeu',
  diasDe: '',
  diasAte: '',
  saiu: '',
};

const inteiro = (t: string): number | undefined => {
  const n = Number(t);
  return t.trim() !== '' && Number.isFinite(n) && n >= 0 ? Math.min(MAX_DIAS_FILTRO, Math.floor(n)) : undefined;
};

/** Estado dos controles → filtros. `campanhaReal` resolve "a última campanha" para o id dela (null = não há campanha: o filtro fica desligado). */
export function paraFiltrosExtras(e: EstadoExtras, opcoes: { comLogin: boolean; temTags: boolean; campanhaReal: string | null }): FiltrosExtras {
  const r: FiltrosExtras = {};
  if (e.tagsModo === 'todas' && opcoes.temTags) r.tagsModo = 'todas';
  if (e.tagsExcluir.length > 0) r.tagsExcluir = [...e.tagsExcluir];
  if (e.compraTipo !== '' && opcoes.comLogin) {
    r.ultimaCompra = { tipo: e.compraTipo, ...(e.compraTipo !== 'nunca' ? { dias: Math.max(1, Math.min(MAX_DIAS_FILTRO, Math.floor(e.compraDias) || 1)) } : {}), ...(e.compraSemTelefone ? { mostrarSemTelefone: true } : {}) };
  }
  if (e.grupos.length > 0) r.gruposTriagem = GRUPOS_FILTRAVEIS.filter((g) => e.grupos.includes(g));
  if (e.campanhaId !== '' && opcoes.campanhaReal) r.campanhaAnterior = { campanhaId: opcoes.campanhaReal, resultado: e.campanhaResultado };
  const de = inteiro(e.diasDe);
  const ate = inteiro(e.diasAte);
  if (de != null) r.diasSemConversaDe = de;
  if (ate != null) r.diasSemConversaAte = ate;
  if (e.saiu !== '') r.saiuDoWhatsapp = e.saiu;
  return r;
}

/** Filtros salvos (rotina, backup) → estado dos controles. A campanha da rotina pode ser 'ultima' ou um id. */
export function estadoDeExtras(bruto: unknown): EstadoExtras {
  const x = lerExtras(bruto);
  return {
    tagsModo: x.tagsModo ?? 'qualquer',
    tagsExcluir: x.tagsExcluir ?? [],
    compraTipo: x.ultimaCompra?.tipo ?? '',
    compraDias: x.ultimaCompra?.dias ?? ESTADO_EXTRAS_VAZIO.compraDias,
    compraOutro: x.ultimaCompra?.dias != null && !(DIAS_COMPRA_SUGERIDOS as readonly number[]).includes(x.ultimaCompra.dias),
    compraSemTelefone: x.ultimaCompra?.mostrarSemTelefone === true,
    grupos: x.gruposTriagem ?? [],
    campanhaId: x.campanhaAnterior?.campanhaId ?? '',
    campanhaResultado: x.campanhaAnterior?.resultado ?? 'nao-respondeu',
    diasDe: x.diasSemConversaDe != null ? String(x.diasSemConversaDe) : '',
    diasAte: x.diasSemConversaAte != null ? String(x.diasSemConversaAte) : '',
    saiu: x.saiuDoWhatsapp ?? '',
  };
}

// ── Contador ao vivo ─────────────────────────────────────────────────────────

export const ATRASO_CONTADOR_MS = 300;

/** "Com estes filtros: N entram · M para revisar". Atualiza 300 ms depois da última mudança; só mostra o que já foi calculado (nenhuma chamada). */
export function ContadorAoVivo({ entram, revisar, aviso }: { entram: number; revisar: number; aviso?: string | null }) {
  const [mostrado, setMostrado] = useState({ entram, revisar });
  useEffect(() => {
    if (mostrado.entram === entram && mostrado.revisar === revisar) return;
    const t = setTimeout(() => setMostrado({ entram, revisar }), ATRASO_CONTADOR_MS);
    return () => clearTimeout(t);
  }, [entram, revisar, mostrado.entram, mostrado.revisar]);
  return (
    <div data-contador-ao-vivo role="status" aria-live="polite" style={{ margin: '0 0 8px', padding: '6px 10px', background: '#f0f9ff', border: '1px solid #bae6fd', borderRadius: 6, fontSize: 13, color: '#075985' }}>
      <strong>Com estes filtros: {mostrado.entram} entram · {mostrado.revisar} para revisar</strong>
      {aviso && <div style={{ fontSize: 11.5, marginTop: 2, fontWeight: 400 }}>{aviso}</div>}
    </div>
  );
}

// ── Tags: modo e exclusão ─────────────────────────────────────────────────────

interface PropsTags {
  catalogo: Array<{ id: string | number; nome: string; cor: string; contagem: number }>;
  tagsSelecionadas: string[];
  valor: EstadoExtras;
  aoMudar: (v: EstadoExtras) => void;
}

export function TagsExtras({ catalogo, tagsSelecionadas, valor, aoMudar }: PropsTags) {
  if (catalogo.length === 0) return null;
  return (
    <div data-tags-extras style={{ marginTop: 8 }}>
      <div role="radiogroup" aria-label="Como combinar as tags escolhidas" style={{ display: 'flex', gap: 12, flexWrap: 'wrap', fontSize: 12.5, marginBottom: 6 }}>
        <label style={{ display: 'flex', gap: 5, alignItems: 'center', cursor: 'pointer' }}>
          <input type="radio" name="tags-modo" checked={valor.tagsModo === 'qualquer'} onChange={() => aoMudar({ ...valor, tagsModo: 'qualquer' })} />
          <span>Tem qualquer uma</span>
        </label>
        <label style={{ display: 'flex', gap: 5, alignItems: 'center', cursor: 'pointer' }}>
          <input type="radio" name="tags-modo" checked={valor.tagsModo === 'todas'} onChange={() => aoMudar({ ...valor, tagsModo: 'todas' })} />
          <span>Tem todas</span>
        </label>
      </div>
      {valor.tagsModo === 'todas' && tagsSelecionadas.length === 0 && <p className="ajuda" style={{ margin: '0 0 6px' }}>Escolha as tags acima: o contato precisa ter todas elas.</p>}
      <div style={{ fontWeight: 600, fontSize: 12.5, marginBottom: 4 }}>Não tem nenhuma destas (opcional)</div>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }} data-tags-excluir>
        {catalogo.map((t) => {
          const ativa = valor.tagsExcluir.includes(t.nome);
          return (
            <button
              key={t.id}
              type="button"
              aria-pressed={ativa}
              title={ativa ? `Quem tem "${t.nome}" fica de fora` : `Deixar de fora quem tem "${t.nome}"`}
              onClick={() => aoMudar({ ...valor, tagsExcluir: ativa ? valor.tagsExcluir.filter((x) => x !== t.nome) : [...valor.tagsExcluir, t.nome] })}
              style={{
                background: ativa ? '#7f1d1d' : '#f1f5f9',
                color: ativa ? '#fff' : '#334155',
                border: `1px solid ${ativa ? '#7f1d1d' : '#cbd5e1'}`,
                borderRadius: 14,
                padding: '2px 9px',
                fontSize: 11.5,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Sem {t.nome}
            </button>
          );
        })}
        {valor.tagsExcluir.length > 0 && (
          <button type="button" onClick={() => aoMudar({ ...valor, tagsExcluir: [] })} style={{ background: 'none', border: 'none', color: '#dc2626', fontSize: 11, cursor: 'pointer', textDecoration: 'underline' }}>
            Limpar
          </button>
        )}
      </div>
    </div>
  );
}

// ── Mais filtros ─────────────────────────────────────────────────────────────

export interface CampanhaParaEscolher {
  id: string;
  nome: string;
  criadaEm: string;
}

export type SituacaoDasCompras =
  | { tipo: 'sem-login' }
  | { tipo: 'nao-consultadas' }
  | { tipo: 'consultando' }
  | { tipo: 'consultadas'; em: number; total: number; truncado: boolean }
  | { tipo: 'falhou'; motivo: string };

/** Os controles do "Última compra (CRM)". Cada filtro avançado é uma peça: a Prévia os distribui nas seções recolhíveis (previa/). */
interface PropsCompra {
  valor: EstadoExtras;
  aoMudar: (v: EstadoExtras) => void;
  comLogin: boolean;
  compras: SituacaoDasCompras;
  aoConsultarCompras: () => void;
}

const rotuloCompra: Record<TipoUltimaCompra, string> = { 'mais-de': 'Comprou há mais de', 'nos-ultimos': 'Comprou nos últimos', nunca: 'Nunca comprou' };
const caixa: React.CSSProperties = { border: '1px solid var(--borda)', borderRadius: 6, margin: '0 0 8px', padding: '6px 10px' };
const legenda: React.CSSProperties = { fontSize: 12.5, fontWeight: 600, padding: '0 4px' };

export function FiltroCompra({ valor, aoMudar, comLogin, compras, aoConsultarCompras }: PropsCompra) {
  const prazoSugerido = !valor.compraOutro && (DIAS_COMPRA_SUGERIDOS as readonly number[]).includes(valor.compraDias);
  const set = (p: Partial<EstadoExtras>) => aoMudar({ ...valor, ...p });
  return (
    <fieldset data-filtro-compra style={caixa}>
      <legend style={legenda}>Última compra (CRM)</legend>
      {!comLogin && (
        <p className="aviso" data-compra-sem-login style={{ margin: '2px 0 6px', fontSize: 12 }}>
          Este filtro usa as compras do CRM. Entre no CRM (aba Dados) para usá-lo.
        </p>
      )}
      <label style={{ display: 'block', fontSize: 12.5 }}>
        Quando comprou
        <select aria-label="Última compra" disabled={!comLogin} value={comLogin ? valor.compraTipo : ''} onChange={(e) => set({ compraTipo: e.target.value as EstadoExtras['compraTipo'] })}>
          <option value="">Sem filtro</option>
          {(Object.keys(rotuloCompra) as TipoUltimaCompra[]).map((t) => (
            <option key={t} value={t}>
              {rotuloCompra[t]}
              {t === 'nunca' ? '' : '...'}
            </option>
          ))}
        </select>
      </label>
      {comLogin && (valor.compraTipo === 'mais-de' || valor.compraTipo === 'nos-ultimos') && (
        <div className="linha2" style={{ marginTop: 4 }}>
          <label>
            Prazo
            <select aria-label="Prazo da compra" value={prazoSugerido ? String(valor.compraDias) : 'outro'} onChange={(e) => set(e.target.value === 'outro' ? { compraOutro: true } : { compraOutro: false, compraDias: Number(e.target.value) })}>
              {DIAS_COMPRA_SUGERIDOS.map((d) => (
                <option key={d} value={d}>
                  {d} dias
                </option>
              ))}
              <option value="outro">Outro prazo</option>
            </select>
          </label>
          {!prazoSugerido && (
            <label>
              Dias
              <input aria-label="Dias da compra" type="number" min={1} max={MAX_DIAS_FILTRO} value={valor.compraDias} onChange={(e) => set({ compraDias: Math.max(1, Math.min(MAX_DIAS_FILTRO, Number(e.target.value) || 1)) })} />
            </label>
          )}
        </div>
      )}
      {comLogin && valor.compraTipo !== '' && (
        <>
          <label className="check" style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 12, margin: '6px 0 2px', cursor: 'pointer' }}>
            <input type="checkbox" aria-label="Mostrar para revisar quem não tem telefone conhecido" checked={valor.compraSemTelefone} onChange={(e) => set({ compraSemTelefone: e.target.checked })} />
            <span>Mostrar para revisar quem não tem telefone conhecido</span>
          </label>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', margin: '4px 0' }}>
            <button type="button" className="pequeno" disabled={compras.tipo === 'consultando'} onClick={aoConsultarCompras}>
              {compras.tipo === 'consultadas' ? 'Atualizar compras' : 'Consultar compras'}
            </button>
            <span data-situacao-compras className="ajuda" style={{ margin: 0 }}>
              {compras.tipo === 'consultando' && 'Consultando o CRM...'}
              {compras.tipo === 'nao-consultadas' && 'Ainda não consultei. Também consulto ao gerar a prévia (uma vez; vale por 30 minutos).'}
              {compras.tipo === 'consultadas' && `Compras do CRM consultadas às ${formatarDataHoraBr(new Date(compras.em).toISOString()).slice(11)} (${compras.total} telefone${compras.total === 1 ? '' : 's'}${compras.truncado ? ', lista cortada pelo CRM: pode faltar gente' : ''}). Vale por 30 minutos.`}
              {compras.tipo === 'falhou' && `Não consegui consultar as compras (${compras.motivo}). Quem depende delas fica em "revisar".`}
            </span>
          </div>
          <Dica curta="Só os seus clientes, casados pelo telefone." longa="O CRM só informa as compras dos seus clientes e casa só pelo telefone. Contato sem telefone conhecido não dá para conferir." />
        </>
      )}
    </fieldset>
  );
}

export function FiltroGrupoTriagem({ valor, aoMudar }: { valor: EstadoExtras; aoMudar: (v: EstadoExtras) => void }) {
  const set = (p: Partial<EstadoExtras>) => aoMudar({ ...valor, ...p });
  return (
    <fieldset data-filtro-triagem style={caixa}>
      <legend style={legenda}>Grupo da Triagem</legend>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
        {GRUPOS_FILTRAVEIS.map((g) => (
          <label key={g} className="check" style={{ display: 'flex', gap: 5, alignItems: 'center', fontSize: 12.5, cursor: 'pointer' }}>
            <input type="checkbox" checked={valor.grupos.includes(g)} onChange={(e) => set({ grupos: e.target.checked ? [...valor.grupos, g] : valor.grupos.filter((x) => x !== g) })} />
            <span>{ROTULO_GRUPO_FILTRO[g]}</span>
          </label>
        ))}
      </div>
      <Dica curta="Os mesmos grupos da aba Hoje." longa="Os mesmos grupos da aba Hoje. Marque mais de um para ver quem está em qualquer deles." />
    </fieldset>
  );
}

export interface CampanhaParaEscolherLista {
  campanhas: CampanhaParaEscolher[];
  nomeDaUltima: string | null;
}

export function FiltroCampanhaAnterior({ valor, aoMudar, campanhas, nomeDaUltima }: { valor: EstadoExtras; aoMudar: (v: EstadoExtras) => void } & CampanhaParaEscolherLista) {
  const set = (p: Partial<EstadoExtras>) => aoMudar({ ...valor, ...p });
  return (
    <fieldset data-filtro-campanha style={caixa}>
      <legend style={legenda}>Resultado de campanha anterior</legend>
      <div className="linha2">
        <label>
          Campanha
          <select aria-label="Campanha anterior" value={valor.campanhaId} onChange={(e) => set({ campanhaId: e.target.value })}>
            <option value="">Sem filtro</option>
            <option value={CAMPANHA_ULTIMA}>A última campanha com envios{nomeDaUltima ? ` (${nomeDaUltima})` : ''}</option>
            {campanhas.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nome}
              </option>
            ))}
          </select>
        </label>
        <label>
          Quem
          <select aria-label="Resultado da campanha" disabled={valor.campanhaId === ''} value={valor.campanhaResultado} onChange={(e) => set({ campanhaResultado: e.target.value as ResultadoCampanha })}>
            {(Object.keys(ROTULO_RESULTADO_CAMPANHA) as ResultadoCampanha[]).map((r) => (
              <option key={r} value={r}>
                {ROTULO_RESULTADO_CAMPANHA[r]}
              </option>
            ))}
          </select>
        </label>
      </div>
      <Dica
        curta={'"Não respondeu" só vale quando a extensão observou a conversa.'}
        longa={'"Não respondeu" só vale quando a extensão observou: ela olhou a conversa e não viu resposta. Isso não garante que o cliente não respondeu por outro meio. Quem recebeu mas ainda não foi observado vai para "revisar".'}
      />
    </fieldset>
  );
}

export function FiltroSaiuDoWhatsapp({ valor, aoMudar }: { valor: EstadoExtras; aoMudar: (v: EstadoExtras) => void }) {
  const set = (p: Partial<EstadoExtras>) => aoMudar({ ...valor, ...p });
  return (
    <fieldset data-filtro-saiu style={caixa}>
      <legend style={legenda}>Conversa que saiu do WhatsApp Web</legend>
      <label style={{ display: 'block', fontSize: 12.5 }}>
        Quem entra
        <select aria-label="Conversa que saiu do WhatsApp Web" value={valor.saiu} onChange={(e) => set({ saiu: e.target.value as EstadoExtras['saiu'] })}>
          <option value="">Todos (os que saíram também entram)</option>
          <option value="so">Só quem teve conversa e ela saiu do WhatsApp Web</option>
          <option value="esconder">Esconder quem saiu do WhatsApp Web</option>
        </select>
      </label>
      <Dica
        curta="Quem saiu só entra se o telefone estiver guardado."
        longa={'Quem saiu conta como contato com conversa, na data do último contato guardada. Só entra na campanha se o telefone estiver guardado (sem ele não dá para abrir a conversa certa com segurança). Combine com "Tempo sem conversa" abaixo, por exemplo entre 45 e 90 dias.'}
      />
    </fieldset>
  );
}

export function FiltroTempoSemConversa({ valor, aoMudar }: { valor: EstadoExtras; aoMudar: (v: EstadoExtras) => void }) {
  const set = (p: Partial<EstadoExtras>) => aoMudar({ ...valor, ...p });
  return (
    <fieldset data-filtro-dias style={{ ...caixa, margin: 0 }}>
      <legend style={legenda}>Tempo sem conversa</legend>
      <div className="linha2">
        <label>
          Entre (dias)
          <input aria-label="Sem conversa há pelo menos (dias)" type="number" min={0} max={MAX_DIAS_FILTRO} placeholder="ex.: 30" value={valor.diasDe} onChange={(e) => set({ diasDe: e.target.value })} />
        </label>
        <label>
          e (dias)
          <input aria-label="Sem conversa há no máximo (dias)" type="number" min={0} max={MAX_DIAS_FILTRO} placeholder="ex.: 90" value={valor.diasAte} onChange={(e) => set({ diasAte: e.target.value })} />
        </label>
      </div>
      <Dica curta="Vale junto com as datas de última conversa." longa={'Vale junto com as datas de "Última conversa" do topo: se as duas forem usadas, o contato precisa atender às duas.'} />
    </fieldset>
  );
}
