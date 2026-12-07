// "Falei e sumiu do WhatsApp" (0.7.82), na aba Hoje: quem já teve conversa com você e a conversa não aparece mais no WhatsApp Web (ele só guarda as
// conversas recentes). A extensão guarda a data do último contato e, quando sabe o telefone, abre a conversa pela busca do WhatsApp (o mesmo caminho do
// Acompanhar). Só leitura: nada é enviado e nada é apagado.

import { useCallback, useEffect, useMemo, useState } from 'react';
import { listarContatos, listarNaoEnviar, type Banco } from '../shared/banco';
import type { ContatoVarrido } from '../shared/contatos';
import { abrirConversaPorTelefone, textoDaAbertura } from '../shared/crm-acoes';
import { formatarDataBr } from '../shared/datas';
import { listarQuemSaiu, resumoSumiu, type LinhaSumiu, type OrdemSumiu } from '../shared/sumiu-whatsapp';
import type { CrmPainel } from './crm';

interface Props {
  db: Banco;
  crm: CrmPainel;
  ativa?: boolean;
  /** Abre a aba Prévia (onde o filtro "Conversa que saiu do WhatsApp Web" monta a campanha). */
  irParaPrevia?: () => void;
}

const POR_PAGINA = 40;

export function SumiuDoWhatsapp({ db, crm, ativa, irParaPrevia }: Props) {
  const [contatos, setContatos] = useState<ContatoVarrido[] | null>(null);
  const [naoEnviar, setNaoEnviar] = useState<ReadonlySet<string>>(new Set());
  const [ordem, setOrdem] = useState<OrdemSumiu>('antigo');
  const [aberto, setAberto] = useState(false);
  const [limite, setLimite] = useState(POR_PAGINA);
  const [msg, setMsg] = useState<string | null>(null);
  const [abrindo, setAbrindo] = useState<string | null>(null);

  const recarregar = useCallback(async () => {
    try {
      const [c, n] = await Promise.all([listarContatos(db), listarNaoEnviar(db)]);
      setContatos(c);
      setNaoEnviar(new Set(n.map((x) => x.chave)));
    } catch {
      setContatos([]);
    }
  }, [db]);
  useEffect(() => {
    void recarregar();
  }, [recarregar, ativa, crm.dados]);

  const linhas = useMemo(() => (contatos ? listarQuemSaiu(contatos, crm.dados, naoEnviar, crm.agora, ordem) : []), [contatos, crm.dados, naoEnviar, crm.agora, ordem]);
  if (contatos == null || linhas.length === 0) return null;

  async function abrir(l: LinhaSumiu) {
    if (!l.telefone) return;
    setAbrindo(l.chave);
    setMsg(null);
    try {
      const r = await abrirConversaPorTelefone(l.telefone, l.nome);
      setMsg(r ? textoDaAbertura(r, l.nome) : 'O telefone guardado não é válido.');
    } catch {
      setMsg('Não consegui abrir o WhatsApp Web. Confira se ele está aberto nesta janela do Chrome.');
    } finally {
      setAbrindo(null);
    }
  }

  return (
    <div className="cartao" aria-label="Falei e sumiu do WhatsApp" data-sumiu-whatsapp>
      <div className="hoje-topo">
        <button type="button" className="pequeno" aria-expanded={aberto} onClick={() => setAberto(!aberto)}>
          {aberto ? 'Fechar' : 'Ver'}
        </button>
        <h3 style={{ flex: 1, marginLeft: 8 }}>Falei e sumiu do WhatsApp</h3>
        <span className="hoje-numero" aria-label={`${linhas.length} contatos que saíram do WhatsApp Web`}>{linhas.length}</span>
      </div>
      <p className="ajuda">{resumoSumiu(linhas)} A data do último contato fica guardada aqui para você não perder o momento de voltar a procurar.</p>
      {aberto && (
        <>
          <div className="botoes">
            <label style={{ fontSize: 12 }}>
              Ordem
              <select value={ordem} onChange={(e) => setOrdem(e.target.value as OrdemSumiu)} aria-label="Ordem da lista">
                <option value="antigo">Último contato mais antigo primeiro</option>
                <option value="recente">Último contato mais recente primeiro</option>
                <option value="nome">Nome (A a Z)</option>
              </select>
            </label>
            {irParaPrevia && (
              <button type="button" className="pequeno" onClick={irParaPrevia} title="Na Prévia, em Mais filtros, escolha Conversa que saiu do WhatsApp Web">
                Montar campanha com este grupo
              </button>
            )}
          </div>
          {msg && <p className="info" role="status">{msg}</p>}
          <ul className="lista" style={{ maxHeight: 'none' }}>
            {linhas.slice(0, limite).map((l) => (
              <li key={l.chave} className="cliente-item" data-sumiu-item={l.chave}>
                <div className="cliente-topo">
                  <b title={l.nome}>{l.nome}</b>
                </div>
                <div className="suave cliente-meta">
                  <span data-sumiu-data>Último contato: {formatarDataBr(l.ultimaConversa)} ({l.dias} {l.dias === 1 ? 'dia' : 'dias'})</span>
                  {l.faseRotulo && <span> · Fase: {l.faseRotulo}</span>}
                  <span> · {l.telefone ? 'Telefone guardado' : 'Sem telefone'}</span>
                  {l.naoEnviar && <span> · Marcado Não enviar mais</span>}
                </div>
                {l.etiquetas.length > 0 && (
                  <div className="funil-selos">
                    {l.etiquetas.map((e) => (
                      <span key={e.nome} className="etq" style={{ background: e.cor }}>{e.nome}</span>
                    ))}
                    {l.maisEtiquetas > 0 && <span className="funil-mais">+{l.maisEtiquetas}</span>}
                  </div>
                )}
                {l.explicacao && <p className="ajuda" data-sumiu-sem-telefone>{l.explicacao}</p>}
                <div className="botoes">
                  <button type="button" className="pequeno primario" disabled={!l.podeAbrir || abrindo === l.chave} onClick={() => void abrir(l)} title={l.podeAbrir ? 'Abre a conversa pela busca do WhatsApp Web. Nada é enviado.' : 'Sem telefone guardado'}>
                    {abrindo === l.chave ? 'Abrindo...' : 'Abrir conversa pelo telefone'}
                  </button>
                </div>
              </li>
            ))}
          </ul>
          {linhas.length > limite && (
            <button type="button" className="pequeno" onClick={() => setLimite((n) => n + POR_PAGINA)}>
              Mostrar mais ({linhas.length - limite} restantes)
            </button>
          )}
        </>
      )}
    </div>
  );
}
