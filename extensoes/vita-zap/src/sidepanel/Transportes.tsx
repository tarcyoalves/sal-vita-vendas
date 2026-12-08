// Aba "Transportes" (0.7.86): a base de transportadoras e motoristas. Duas visões: "Neste computador" (o que a extensão achou pelo nome e o que você marcou) e
// "Base da empresa" (o que o CRM guarda, de todos os atendentes; só vai ao CRM quando você clica). Filtros por tipo, estado, região e "atende em", contagem por
// estado, busca. "Abrir conversa" usa o caminho de sempre (confere o cabeçalho); "Nova campanha" leva a lista filtrada para a Prévia, onde valem todas as travas
// e o envio continua manual. Nada aqui envia mensagem.

import { useCallback, useEffect, useMemo, useState } from 'react';
import { MODO_ETIQUETA_VAZIO, type ModoEtiqueta } from '../shared/campanha-etiqueta';
import { abrirConversaNoWhatsApp, abrirConversaPorTelefone } from '../shared/crm-acoes';
import { REGIOES_UF, ROTULO_REGIAO, SIGLAS_REGIAO, regiaoDaUf, type SiglaRegiao, DDDS_POR_UF } from '../shared/regiao';
import type { PaginaTransporte, TransportadorDoCrm } from '../shared/servico-transporte';
import { ROTULO_TIPO, TIPOS_TRANSPORTE, type TipoTransporte } from '../shared/transporte';
import { contagemPorUf, filtrarTransportadores, regioesDasUfs, type EstadoTransporte, type Transportador } from '../shared/transporte-base';
import { contarPendentesTransporte } from '../shared/transporte-base';
import { editarTransporteNoRepo, enviarExtras, lerTransporte, repoDosExtras, versaoDaExtensao } from '../shared/zap-extras';
import type { CrmPainel } from './crm';

const TODAS_UFS = Object.keys(DDDS_POR_UF).sort();

interface Linha {
  chave: string;
  nomeHash?: string;
  nome: string;
  tipo: TipoTransporte;
  cidade?: string;
  uf?: string;
  regioes: string[];
  telefone?: string;
  origem: 'nome' | 'manual';
  quem?: string;
}

const doLocal = (t: Transportador): Linha => ({ chave: t.nomeHash, nomeHash: t.nomeHash, nome: t.nomeLimpo ?? t.nome, tipo: t.tipo, ...(t.cidade ? { cidade: t.cidade } : {}), ...(t.uf ? { uf: t.uf } : {}), regioes: t.regioes, ...(t.telefone ? { telefone: t.telefone } : {}), origem: t.origem });
const doCrm = (t: TransportadorDoCrm): Linha => ({ chave: `crm:${t.id}`, nome: t.nomeLimpo ?? t.nome, tipo: t.tipo, ...(t.cidade ? { cidade: t.cidade } : {}), ...(t.uf ? { uf: t.uf } : {}), regioes: t.regioes, ...((t.telefoneWhatsapp ?? t.telefone) ? { telefone: (t.telefoneWhatsapp ?? t.telefone)! } : {}), origem: t.origem, ...(t.criadoPorNome ? { quem: t.criadoPorNome } : {}) });

export function Transportes({ crm, aoCampanha }: { crm: CrmPainel; aoCampanha: (modo: ModoEtiqueta) => void }) {
  const [fonte, setFonte] = useState<'local' | 'empresa'>('local');
  const [estado, setEstado] = useState<EstadoTransporte | null>(null);
  const [tipo, setTipo] = useState<TipoTransporte | ''>('');
  const [uf, setUf] = useState('');
  const [regiao, setRegiao] = useState<SiglaRegiao | ''>('');
  const [interesse, setInteresse] = useState('');
  const [busca, setBusca] = useState('');
  const [msg, setMsg] = useState<{ tipo: 'info' | 'aviso'; texto: string } | null>(null);
  const [pagina, setPagina] = useState<PaginaTransporte | null>(null);
  const [extra, setExtra] = useState<TransportadorDoCrm[]>([]);
  const [carregando, setCarregando] = useState(false);
  const [editando, setEditando] = useState<string | null>(null);
  const [ufsEdicao, setUfsEdicao] = useState<string[]>([]);
  const [cidadeEdicao, setCidadeEdicao] = useState('');
  const [ufEdicao, setUfEdicao] = useState('');

  const recarregar = useCallback(async () => setEstado(await lerTransporte(crm.repo)), [crm.repo]);
  useEffect(() => {
    void recarregar().catch(() => undefined);
  }, [recarregar, crm.dados]);

  const locais = useMemo(() => Object.values(estado?.itens ?? {}), [estado]);
  const filtrados = useMemo(
    () => filtrarTransportadores(locais, { tipo: tipo || null, uf: uf || null, regiao: regiao || null, interesse: interesse || null, busca }),
    [locais, tipo, uf, regiao, interesse, busca],
  );
  const contagemLocal = useMemo(() => contagemPorUf(locais), [locais]);

  const pedidoDaEmpresa = useCallback(
    async (cursor?: number) => {
      setCarregando(true);
      try {
        const r = await crm.repo.transporteListar({ ...(tipo ? { tipo } : {}), ...(uf ? { uf } : {}), ...(regiao ? { regiao } : {}), ...(interesse ? { interesse } : {}), ...(busca.trim() ? { busca: busca.trim() } : {}), ...(cursor != null ? { cursor } : {}), limite: 50 }, 'aba Transportes');
        if (!r.ok) {
          setMsg({ tipo: 'aviso', texto: r.motivo });
          return;
        }
        setMsg(null);
        setPagina(r.pagina);
        setExtra((antes) => (cursor != null ? [...antes, ...r.pagina.itens] : r.pagina.itens));
      } catch (e) {
        setMsg({ tipo: 'aviso', texto: e instanceof Error ? e.message : String(e) });
      } finally {
        setCarregando(false);
      }
    },
    [crm.repo, tipo, uf, regiao, interesse, busca],
  );

  const linhas: Linha[] = fonte === 'local' ? filtrados.map(doLocal) : extra.map(doCrm);
  const contagem = fonte === 'local' ? contagemLocal : (pagina?.contagemPorUf ?? {});
  const total = fonte === 'local' ? filtrados.length : (pagina?.total ?? extra.length);

  async function abrir(l: Linha) {
    setMsg(null);
    try {
      if (l.telefone) {
        const r = await abrirConversaPorTelefone(l.telefone, l.nome, false);
        if (r) return;
      }
      await abrirConversaNoWhatsApp(crm.repo, { nome: l.nome, ...(l.telefone ? { telefone: l.telefone } : {}) });
    } catch {
      setMsg({ tipo: 'aviso', texto: 'Não consegui falar com a aba do WhatsApp Web. Abra web.whatsapp.com e recarregue a aba (F5).' });
    }
  }

  function comecarEdicao(l: Linha) {
    if (!l.nomeHash) return;
    setEditando(l.nomeHash);
    setUfsEdicao(l.regioes);
    setCidadeEdicao(l.cidade ?? '');
    setUfEdicao(l.uf ?? '');
  }

  async function salvarEdicao() {
    if (!editando) return;
    await editarTransporteNoRepo(crm.repo, editando, { regioes: ufsEdicao, cidade: cidadeEdicao, uf: ufEdicao });
    setEditando(null);
    await recarregar();
    setMsg({ tipo: 'info', texto: 'Salvo aqui. Sobe ao CRM no próximo envio (ou em "Enviar agora").' });
  }

  async function enviarAgora() {
    const extras = repoDosExtras(crm.repo);
    if (!extras) return;
    setMsg(null);
    const r = await enviarExtras({ repo: extras, versao: versaoDaExtensao() }, 'botão Enviar agora (Transportes)');
    await recarregar();
    setMsg(r.ok ? { tipo: 'info', texto: r.transportadores > 0 ? `${r.transportadores} ${r.transportadores === 1 ? 'contato enviado' : 'contatos enviados'} à base da empresa.` : 'Nada novo para enviar.' } : { tipo: 'aviso', texto: r.motivo ?? 'Não consegui falar com o CRM.' });
  }

  function novaCampanha() {
    const nomes = filtrados.map((t) => t.nome);
    if (nomes.length === 0) return;
    const partes = [tipo ? `${ROTULO_TIPO[tipo]}s` : 'Transportes', uf ? `em ${uf}` : '', regiao ? `no ${ROTULO_REGIAO[regiao]}` : '', interesse ? `que atendem ${interesse}` : ''].filter(Boolean);
    aoCampanha({ ...MODO_ETIQUETA_VAZIO, listaNomes: nomes, rotuloLista: partes.join(' ') });
  }

  const pendentes = estado ? contarPendentesTransporte(estado) : 0;
  const ufsComContato = Object.entries(contagem).sort((a, b) => a[0].localeCompare(b[0]));

  return (
    <section aria-label="Transportes" data-testid="aba-transportes">
      <div className="cartao">
        <h3>Transportadoras e motoristas</h3>
        <p className="ajuda">Contatos cujo nome tem "motorista", "transportes", "log" e palavras parecidas (a lista fica na aba Dados). A extensão só olha o nome; nenhuma conversa é lida. Para marcar um contato à mão, abra a conversa e use o botão Cliente do cabeçalho.</p>
        <div className="botoes">
          <button type="button" className={fonte === 'local' ? 'primario' : ''} aria-pressed={fonte === 'local'} onClick={() => setFonte('local')} data-testid="transportes-local">Neste computador ({locais.length})</button>
          <button type="button" className={fonte === 'empresa' ? 'primario' : ''} aria-pressed={fonte === 'empresa'} onClick={() => { setFonte('empresa'); void pedidoDaEmpresa(); }} data-testid="transportes-empresa">Base da empresa</button>
        </div>
        <div className="filtros-transporte">
          <label>Tipo
            <select value={tipo} onChange={(e) => setTipo(e.target.value as TipoTransporte | '')} data-testid="filtro-tipo">
              <option value="">Todos</option>
              {TIPOS_TRANSPORTE.map((t) => <option key={t} value={t}>{ROTULO_TIPO[t]}</option>)}
            </select>
          </label>
          <label>Estado
            <select value={uf} onChange={(e) => setUf(e.target.value)} data-testid="filtro-uf">
              <option value="">Todos</option>
              {TODAS_UFS.map((u) => <option key={u} value={u}>{u}</option>)}
            </select>
          </label>
          <label>Região
            <select value={regiao} onChange={(e) => setRegiao(e.target.value as SiglaRegiao | '')} data-testid="filtro-regiao">
              <option value="">Todas</option>
              {SIGLAS_REGIAO.map((r) => <option key={r} value={r}>{r} · {ROTULO_REGIAO[r]}</option>)}
            </select>
          </label>
          <label>Atende em
            <select value={interesse} onChange={(e) => setInteresse(e.target.value)} data-testid="filtro-interesse">
              <option value="">Qualquer lugar</option>
              {TODAS_UFS.map((u) => <option key={u} value={u}>{u}</option>)}
            </select>
          </label>
        </div>
        <input type="search" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar por nome, cidade ou telefone" aria-label="Buscar transportadora ou motorista" data-testid="filtro-busca" />
        {fonte === 'empresa' && <div className="botoes"><button type="button" onClick={() => void pedidoDaEmpresa()} disabled={carregando}>{carregando ? 'Buscando...' : 'Buscar com estes filtros'}</button></div>}
        {ufsComContato.length > 0 && (
          <div className="chips-uf" aria-label="Quantos há em cada estado">
            {ufsComContato.map(([u, n]) => (
              <button key={u} type="button" className={`pequeno${uf === u ? ' primario' : ''}`} aria-pressed={uf === u} onClick={() => setUf(uf === u ? '' : u)} data-chip-uf={u}>{u} {n}</button>
            ))}
          </div>
        )}
        {msg && <p className={msg.tipo === 'aviso' ? 'aviso' : 'info'} role="status">{msg.texto}</p>}
      </div>

      <div className="cartao">
        <p className="ajuda" data-testid="transportes-total">{total} {total === 1 ? 'contato' : 'contatos'}{fonte === 'local' && pendentes > 0 ? ` · ${pendentes} ainda não ${pendentes === 1 ? 'foi' : 'foram'} para o CRM` : ''}</p>
        {linhas.length === 0 && <p className="ajuda">{fonte === 'local' ? 'Nenhum contato por aqui ainda. Faça uma varredura (aba 1) ou abra conversas: os nomes com "motorista", "transportes" e parecidos entram sozinhos.' : 'Nada encontrado na base da empresa com estes filtros.'}</p>}
        <ul className="lista">
          {linhas.map((l) => (
            <li key={l.chave} data-transporte={l.nome}>
              <strong>{l.nome}</strong> <span className="selo">{ROTULO_TIPO[l.tipo]}</span>
              <div className="ajuda">
                {[l.cidade, l.uf].filter(Boolean).join(' / ') || 'sem cidade'}
                {l.uf && regiaoDaUf(l.uf) ? ` · ${regiaoDaUf(l.uf)}` : ''}
                {l.regioes.length > 0 ? ` · atende: ${l.regioes.join(', ')} (${regioesDasUfs(l.regioes).join(', ')})` : ' · atende: ainda não definido'}
                {l.telefone ? ` · ${l.telefone}` : ''}
                {l.origem === 'manual' ? ' · marcado à mão' : ''}
                {l.quem ? ` · por ${l.quem}` : ''}
              </div>
              {editando === l.nomeHash ? (
                <div data-testid="edicao-transporte">
                  <label>Cidade <input value={cidadeEdicao} onChange={(e) => setCidadeEdicao(e.target.value)} /></label>
                  <label>Estado
                    <select value={ufEdicao} onChange={(e) => setUfEdicao(e.target.value)}>
                      <option value="">Sem estado</option>
                      {TODAS_UFS.map((u) => <option key={u} value={u}>{u}</option>)}
                    </select>
                  </label>
                  <p className="ajuda">Atende em:</p>
                  {SIGLAS_REGIAO.map((r) => (
                    <div key={r}>
                      <strong>{ROTULO_REGIAO[r]}</strong>{' '}
                      {REGIOES_UF[r].map((u) => (
                        <label key={u} style={{ marginRight: 6 }}>
                          <input type="checkbox" checked={ufsEdicao.includes(u)} onChange={() => setUfsEdicao(ufsEdicao.includes(u) ? ufsEdicao.filter((x) => x !== u) : [...ufsEdicao, u])} data-uf-edicao={u} /> {u}
                        </label>
                      ))}
                    </div>
                  ))}
                  <div className="botoes">
                    <button type="button" className="pequeno primario" onClick={() => void salvarEdicao()}>Salvar</button>
                    <button type="button" className="pequeno" onClick={() => setEditando(null)}>Cancelar</button>
                  </div>
                </div>
              ) : (
                <div className="botoes">
                  <button type="button" className="pequeno" onClick={() => void abrir(l)}>Abrir conversa</button>
                  {l.nomeHash && <button type="button" className="pequeno" onClick={() => comecarEdicao(l)}>Editar regiões</button>}
                </div>
              )}
            </li>
          ))}
        </ul>
        {fonte === 'empresa' && pagina?.proximo != null && <div className="botoes"><button type="button" onClick={() => void pedidoDaEmpresa(pagina.proximo ?? undefined)} disabled={carregando}>Mostrar mais</button></div>}
      </div>

      {fonte === 'local' && (
        <div className="cartao">
          <div className="botoes">
            <button type="button" className="primario" onClick={novaCampanha} disabled={filtrados.length === 0} data-testid="transportes-campanha">Nova campanha para este filtro ({filtrados.length})</button>
            <button type="button" onClick={() => void enviarAgora()} data-testid="transportes-enviar">Enviar agora ao CRM</button>
          </div>
          <p className="ajuda">A campanha abre a Prévia com esta lista. Todas as travas de proteção valem e quem aperta o Enter é você.</p>
        </div>
      )}
    </section>
  );
}
