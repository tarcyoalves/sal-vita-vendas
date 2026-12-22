// Aba "Transportes" (0.7.86): a base de transportadoras e motoristas. Duas visões: "Neste computador" (o que a extensão achou pelo nome e o que você marcou) e
// "Base da empresa" (o que o CRM guarda, de todos os atendentes; só vai ao CRM quando você clica). Filtros por tipo, estado, região e "atende em", contagem por
// estado, busca. "Abrir conversa" usa o caminho de sempre (confere o cabeçalho); "Nova campanha" leva a lista filtrada para a Prévia, onde valem todas as travas
// e o envio continua manual. Nada aqui envia mensagem.

import { CampoBusca } from './CampoBusca';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { MODO_ETIQUETA_VAZIO, type ModoEtiqueta } from '../shared/campanha-etiqueta';
import { abrirConversaNoWhatsApp, abrirConversaPorTelefone } from '../shared/crm-acoes';
import { REGIOES_UF, ROTULO_REGIAO, SIGLAS_REGIAO, regiaoDaUf, type SiglaRegiao, DDDS_POR_UF } from '../shared/regiao';
import type { PaginaTransporte, TransportadorDoCrm } from '../shared/servico-transporte';
import { ROTULO_TIPO, TIPOS_TRANSPORTE, type TipoTransporte } from '../shared/transporte';
import { contagemPorUf, filtrarTransportadores, regioesDasUfs, type EstadoTransporte, type Transportador } from '../shared/transporte-base';
import { contarPendentesTransporte } from '../shared/transporte-base';
import { hashDoNome, telefoneCanonico } from '../shared/equipe';
import { ehGestorCrm } from '../shared/funil-sync';
import { desfazerNaoTransporteNoRepo, editarTransporteNoRepo, enviarExtras, naoEhTransporteNoRepo, lerTransporte, repoDosExtras, versaoDaExtensao } from '../shared/zap-extras';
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
  /** O nome como está no WhatsApp. */
  nomeCompleto: string;
  /** A palavra da lista que fez a detecção (só na visão deste computador). */
  palavra?: string;
  /** Id na base da empresa (visão "Base da empresa"). */
  idCrm?: number;
}

const doLocal = (t: Transportador): Linha => ({ nomeCompleto: t.nome, ...(t.detectadoPor ? { palavra: t.detectadoPor } : {}), chave: t.nomeHash, nomeHash: t.nomeHash, nome: t.nomeLimpo ?? t.nome, tipo: t.tipo, ...(t.cidade ? { cidade: t.cidade } : {}), ...(t.uf ? { uf: t.uf } : {}), regioes: t.regioes, ...(t.telefone ? { telefone: t.telefone } : {}), origem: t.origem });
const doCrm = (t: TransportadorDoCrm): Linha => ({ nomeCompleto: t.nome, idCrm: t.id, chave: `crm:${t.id}`, nome: t.nomeLimpo ?? t.nome, tipo: t.tipo, ...(t.cidade ? { cidade: t.cidade } : {}), ...(t.uf ? { uf: t.uf } : {}), regioes: t.regioes, ...((t.telefoneWhatsapp ?? t.telefone) ? { telefone: (t.telefoneWhatsapp ?? t.telefone)! } : {}), origem: t.origem, ...(t.criadoPorNome ? { quem: t.criadoPorNome } : {}) });

export function Transportes({ crm, aoCampanha }: { crm: CrmPainel; aoCampanha: (modo: ModoEtiqueta) => void }) {
  const [fonte, setFonte] = useState<'local' | 'empresa' | 'retirados'>('local');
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
  const [staff, setStaff] = useState(false);
  useEffect(() => {
    let vivo = true;
    // Uma leitura do que já está guardado (sem rede): só staff vê "Retirar" na base da empresa.
    void crm.repo.conta().then((c) => { if (vivo) setStaff(ehGestorCrm(c.usuario?.role)); }).catch(() => undefined);
    return () => { vivo = false; };
  }, [crm.repo]);

  const recarregar = useCallback(async () => setEstado(await lerTransporte(crm.repo)), [crm.repo]);
  useEffect(() => {
    void recarregar().catch(() => undefined);
  }, [recarregar, crm.dados]);

  const locais = useMemo(() => Object.values(estado?.itens ?? {}), [estado]);
  const retirados = useMemo(() => Object.values(estado?.retirados ?? {}).sort((a, b) => (a.nomeLimpo ?? a.nome).localeCompare(b.nomeLimpo ?? b.nome, 'pt-BR')), [estado]);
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

  const linhas: Linha[] = fonte === 'local' ? filtrados.map(doLocal) : fonte === 'empresa' ? extra.map(doCrm) : [];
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

  const AVISO_SO_ADMIN = 'Saiu deste computador; na base da empresa no CRM só o admin pode retirar (página Transportadoras).';

  /** Acha o registro na base da empresa (uma consulta, só no clique) pelo telefone ou pelo nome. */
  async function acharNoCrm(nomeCompleto: string, telefone?: string): Promise<{ id: number } | { erro: string } | null> {
    const r = await crm.repo.transporteListar({ busca: nomeCompleto.slice(0, 80), limite: 50 }, 'retirar da base da empresa');
    if (!r.ok) return { erro: r.motivo };
    const tel = telefoneCanonico(telefone ?? null);
    const hash = hashDoNome(nomeCompleto);
    const achado = r.pagina.itens.find((i) => (tel != null && [i.telefone, i.telefoneWhatsapp].some((t) => telefoneCanonico(t) === tel)) || hashDoNome(i.nome) === hash);
    return achado ? { id: achado.id } : null;
  }

  async function removerDoCrm(id: number): Promise<string | null> {
    const r = await crm.repo.transporteRemover(id, 'botão Retirar (Transportes)');
    return r.ok ? null : r.tipo === 'proibido' ? AVISO_SO_ADMIN : r.motivo;
  }

  /** "Retirar (não é transporte)": mesma exclusão do popover; staff também tira da base da empresa. */
  async function retirar(l: Linha) {
    if (!window.confirm(`Retirar "${l.nomeCompleto}"? Sai da lista e não volta na próxima varredura (você pode desfazer em "Retirados").`)) return;
    setMsg(null);
    const eraDoCrm = fonte === 'empresa' || (l.nomeHash != null && estado?.fotos[l.nomeHash] != null);
    if (fonte === 'local' || fonte === 'empresa') await naoEhTransporteNoRepo(crm.repo, { nome: l.nomeCompleto, telefone: l.telefone ?? null });
    let texto = 'Retirado: não volta na próxima varredura.';
    let tipoMsg: 'info' | 'aviso' = 'info';
    if (eraDoCrm) {
      if (!staff) {
        texto = AVISO_SO_ADMIN;
        tipoMsg = 'aviso';
      } else {
        try {
          const alvo = l.idCrm != null ? { id: l.idCrm } : await acharNoCrm(l.nomeCompleto, l.telefone);
          if (alvo == null) texto = 'Retirado deste computador. Não achei na base da empresa (já tinha saído).';
          else if ('erro' in alvo) {
            texto = `Saiu deste computador; não consegui retirar da base da empresa (${alvo.erro}). Retire na página Transportadoras do CRM.`;
            tipoMsg = 'aviso';
          } else {
            const erro = await removerDoCrm(alvo.id);
            if (erro) {
              texto = erro === AVISO_SO_ADMIN ? erro : `Saiu deste computador; não consegui retirar da base da empresa (${erro}). Retire na página Transportadoras do CRM.`;
              tipoMsg = 'aviso';
            } else {
              texto = 'Retirado deste computador e da base da empresa.';
              if (fonte === 'empresa') setExtra((antes) => antes.filter((x) => x.id !== alvo.id));
            }
          }
        } catch (e) {
          texto = `Saiu deste computador; não consegui falar com o CRM (${e instanceof Error ? e.message : String(e)}).`;
          tipoMsg = 'aviso';
        }
      }
    }
    await recarregar();
    setMsg({ tipo: tipoMsg, texto });
  }

  async function desfazer(hash: string) {
    await desfazerNaoTransporteNoRepo(crm.repo, hash);
    await recarregar();
    setMsg({ tipo: 'info', texto: 'Voltou para a lista deste computador.' });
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
          <button type="button" className={fonte === 'retirados' ? 'primario' : ''} aria-pressed={fonte === 'retirados'} onClick={() => setFonte('retirados')} data-testid="transportes-retirados">Retirados ({retirados.length})</button>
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
        <CampoBusca id="transportes-busca" value={busca} onChange={setBusca} placeholder="Buscar por nome, cidade ou telefone" aria-label="Buscar transportadora ou motorista" data-testid="filtro-busca" />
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
        {fonte === 'retirados' && (
          <>
            <p className="ajuda">Contatos que você retirou ("não é transporte"). Não voltam na varredura. "Desfazer" devolve para a lista deste computador.</p>
            {retirados.length === 0 && <p className="ajuda">Ninguém retirado.</p>}
            <ul className="lista">
              {retirados.map((t) => (
                <li key={t.nomeHash} data-retirado={t.nome}>
                  <strong>{t.nomeLimpo ?? t.nome}</strong> <span className="selo">{ROTULO_TIPO[t.tipo]}</span>
                  <div className="ajuda">No WhatsApp: {t.nome}{t.detectadoPor ? ` · detectado por: ${t.detectadoPor}` : t.origem === 'manual' ? ' · marcado à mão' : ''}</div>
                  <div className="botoes"><button type="button" className="pequeno" onClick={() => void desfazer(t.nomeHash)}>Desfazer</button></div>
                </li>
              ))}
            </ul>
          </>
        )}
        {fonte !== 'retirados' && <p className="ajuda" data-testid="transportes-total">{total} {total === 1 ? 'contato' : 'contatos'}{fonte === 'local' && pendentes > 0 ? ` · ${pendentes} ainda não ${pendentes === 1 ? 'foi' : 'foram'} para o CRM` : ''}</p>}
        {fonte !== 'retirados' && linhas.length === 0 && <p className="ajuda">{fonte === 'local' ? 'Nenhum contato por aqui ainda. Faça uma varredura (aba 1) ou abra conversas: os nomes com "motorista", "transportes" e parecidos entram sozinhos.' : 'Nada encontrado na base da empresa com estes filtros.'}</p>}
        {fonte !== 'retirados' && <ul className="lista">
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
              <div className="ajuda" style={{ fontSize: 11 }} data-testid="origem-nome">
                No WhatsApp: {l.nomeCompleto}
                {fonte === 'local' ? (l.palavra ? ` · detectado por: ${l.palavra}` : l.origem === 'manual' ? ' · marcado à mão' : '') : ''}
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
                  {(fonte === 'local' || (fonte === 'empresa' && staff)) && <button type="button" className="pequeno perigo" onClick={() => void retirar(l)}>Retirar (não é transporte)</button>}
                </div>
              )}
            </li>
          ))}
        </ul>}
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
