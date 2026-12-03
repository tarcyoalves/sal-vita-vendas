// "Recuperar etiquetas perdidas" (0.7.79): lê um ou vários arquivos .json e/ou os backups do CRM, mostra o que voltaria e, depois da confirmação, devolve aos
// contatos as etiquetas que existiam lá e sumiram. Só ADICIONA; nunca tira etiqueta nem apaga contato.
import { useState } from 'react';
import { abrirBackup } from '../shared/backup-crm-binario';
import { quandoCurto } from '../shared/backup-crm';
import { lerArquivoDeRecuperacao, preverRecuperacao, unirAnotacoes, type ArquivoLido } from '../shared/recuperar-etiquetas';
import type { CrmPainel } from './crm';

const MAX_BACKUPS_DO_CRM = 8;

export function RecuperarEtiquetas({ crm }: { crm: CrmPainel }) {
  const [arquivos, setArquivos] = useState<ArquivoLido[]>([]);
  const [msg, setMsg] = useState<{ tipo: 'info' | 'aviso'; texto: string } | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const comEtiquetas = arquivos.filter((a) => a.anotacoes);
  const previsao = crm.dados && comEtiquetas.length > 0 ? preverRecuperacao(crm.dados, unirAnotacoes(comEtiquetas.map((a) => a.anotacoes!))) : null;

  async function escolher(lista: FileList | null) {
    setMsg(null);
    if (!lista || lista.length === 0) return;
    const lidos: ArquivoLido[] = [];
    for (const f of Array.from(lista)) lidos.push(lerArquivoDeRecuperacao(f.name, await f.text()));
    setArquivos((antes) => [...antes.filter((a) => !lidos.some((l) => l.nome === a.nome)), ...lidos]);
  }

  async function procurarNoCrm() {
    setMsg(null);
    setOcupado(true);
    try {
      const lista = await crm.repo.backupCrmListar();
      if (!lista.ok) {
        setMsg({ tipo: 'aviso', texto: `Não consegui listar os backups do CRM: ${lista.erro.mensagem}` });
        return;
      }
      const lidos: ArquivoLido[] = [];
      for (const b of lista.valor.slice(0, MAX_BACKUPS_DO_CRM)) {
        const primeira = await crm.repo.backupCrmBaixarParte({ id: b.id, parte: 1 });
        if (!primeira.ok) continue;
        const partes = [primeira.valor.dados];
        let falhou = false;
        for (let p = 2; p <= primeira.valor.totalPartes; p += 1) {
          const r = await crm.repo.backupCrmBaixarParte({ id: b.id, parte: p });
          if (!r.ok) {
            falhou = true;
            break;
          }
          partes.push(r.valor.dados);
        }
        if (falhou) continue;
        try {
          lidos.push(lerArquivoDeRecuperacao(`Backup do CRM de ${quandoCurto(b.criadoEm)}`, await abrirBackup(partes, primeira.valor.sha256)));
        } catch {
          // cópia estragada: pula
        }
      }
      setArquivos((antes) => [...antes.filter((a) => !lidos.some((l) => l.nome === a.nome)), ...lidos]);
      if (lidos.length === 0) setMsg({ tipo: 'aviso', texto: 'O CRM não devolveu nenhum backup que eu consiga ler.' });
    } finally {
      setOcupado(false);
    }
  }

  async function recuperar() {
    if (!previsao || previsao.etiquetas === 0) return;
    if (!window.confirm(`Devolver ${previsao.etiquetas} etiqueta${previsao.etiquetas === 1 ? '' : 's'} a ${previsao.contatos} contato${previsao.contatos === 1 ? '' : 's'}? Só adiciona: nenhuma etiqueta nem contato é removido.`)) return;
    setOcupado(true);
    try {
      const r = await crm.fazer((repo) => repo.recuperarEtiquetas(unirAnotacoes(comEtiquetas.map((a) => a.anotacoes!))));
      setMsg({ tipo: 'info', texto: `Recuperado: ${r.etiquetas} etiqueta${r.etiquetas === 1 ? '' : 's'} em ${r.contatos} contato${r.contatos === 1 ? '' : 's'}.` });
      setArquivos([]);
    } finally {
      setOcupado(false);
    }
  }

  return (
    <div className="cartao" aria-label="Recuperar etiquetas perdidas">
      <h3>Recuperar etiquetas perdidas</h3>
      <p className="ajuda">
        Escolha um ou vários arquivos .json (de preferência o "Exportar dados do CRM" e os backups completos feitos a partir da 0.7.79) e/ou procure nos backups do CRM.
        As etiquetas que existiam neles e sumiram voltam para os contatos. Só adiciona: nada é removido. Backups completos mais antigos que a 0.7.79 não guardavam as etiquetas dos contatos.
      </p>
      <label>
        Arquivos de backup (.json, pode escolher vários)
        <input type="file" multiple accept="application/json,.json" aria-label="Arquivos para recuperar etiquetas" onChange={(e) => void escolher(e.target.files)} />
      </label>
      <div className="botoes">
        <button type="button" disabled={ocupado} onClick={() => void procurarNoCrm()}>
          {ocupado ? 'Procurando…' : 'Procurar nos backups do CRM'}
        </button>
      </div>
      {arquivos.length > 0 && (
        <ul className="lista" aria-label="Arquivos lidos">
          {arquivos.map((a) => {
            const p = a.anotacoes && crm.dados ? preverRecuperacao(crm.dados, a.anotacoes) : null;
            return (
              <li key={a.nome}>
                <b>{a.nome}</b>
                {a.data ? <small> — {quandoCurto(Date.parse(a.data))}</small> : null}
                <br />
                <small>{p ? `${p.etiquetas} etiqueta(s) em ${p.contatos} contato(s) a recuperar` : 'Sem contatos com etiquetas neste arquivo (backup anterior à 0.7.79 ou arquivo de outro tipo).'}</small>
              </li>
            );
          })}
        </ul>
      )}
      {previsao && (
        <>
          <p className="info" role="status" data-testid="previa-recuperacao">
            {previsao.etiquetas === 0 ? 'Nada a recuperar: os contatos já têm todas as etiquetas dos arquivos.' : `${previsao.contatos} contato${previsao.contatos === 1 ? '' : 's'}, ${previsao.etiquetas} etiqueta${previsao.etiquetas === 1 ? '' : 's'} a recuperar${previsao.recriadas > 0 ? ` (${previsao.recriadas} etiqueta${previsao.recriadas === 1 ? '' : 's'} será recriada, com o nome e a cor do backup)` : ''}.`}
          </p>
          {previsao.itens.length > 0 && (
            <ul className="lista" aria-label="Etiquetas a recuperar por contato">
              {previsao.itens.slice(0, 100).map((i, n) => (
                <li key={`${i.contatoId}-${n}`}>
                  <b>{i.nome}</b> <small>— {i.etiquetas.join(', ')}</small>
                </li>
              ))}
            </ul>
          )}
          <div className="botoes">
            <button type="button" className="primario" disabled={ocupado || previsao.etiquetas === 0} onClick={() => void recuperar()}>
              Recuperar etiquetas
            </button>
          </div>
        </>
      )}
      {msg && <p className={msg.tipo === 'aviso' ? 'aviso' : 'info'} role="status">{msg.texto}</p>}
    </div>
  );
}
