// "Carteira do CRM" (0.7.80), na aba Dados: o que o atendente marca nos clientes (fase, etiquetas de cliente, notas, lead) fica guardado no CRM e o admin enxerga.
// Mostra o estado (o que está pendente, última sincronização), os dois botões ("Enviar agora" e "Atualizar do CRM"), os contatos que o CRM não aceitou e a lista de
// etiquetas com o tipo de cada uma (de cliente ou interna) e "Tornar etiqueta de cliente" nas internas. Nada aqui envia mensagem de WhatsApp.

import { motivoDoCrm } from '../shared/aviso-crm';
import { useCallback, useEffect, useState } from 'react';
import { contarPendentesDaCarteira, enviarCarteira, lerEstadoCarteira, repoDaCarteira, sincronizarCarteira, type EstadoCarteira } from '../shared/carteira-sync';
import { DICA_ORIGEM, origemDaEtiqueta, ROTULO_ORIGEM, textoPendentesCarteira } from '../shared/carteira-remoto';
import { podeCriarEtiquetaDeCliente, repoEtiquetaCliente, tornarEtiquetaDeCliente } from '../shared/etiqueta-cliente';
import { quandoCurto } from '../shared/backup-crm';
import { BuscarTelefones } from './BuscarTelefones';
import type { CrmPainel } from './crm';

export function CarteiraCrm({ crm }: { crm: CrmPainel }) {
  const repoC = repoDaCarteira(crm.repo);
  const repoE = repoEtiquetaCliente(crm.repo);
  const [estado, setEstado] = useState<EstadoCarteira | null>(null);
  const [pendentes, setPendentes] = useState(0);
  const [ocupado, setOcupado] = useState(false);
  const [msg, setMsg] = useState<{ tipo: 'info' | 'aviso'; texto: string } | null>(null);

  const atualizar = useCallback(async () => {
    try {
      setEstado(await lerEstadoCarteira(crm.repo));
      setPendentes(await contarPendentesDaCarteira(crm.repo));
    } catch {
      /* painel segue sem o resumo */
    }
  }, [crm.repo]);

  useEffect(() => {
    void atualizar();
  }, [atualizar, crm.dados]);

  if (!repoC) return null;

  async function rodar(op: () => Promise<{ texto: string; ok: boolean }>) {
    setMsg(null);
    setOcupado(true);
    try {
      const r = await op();
      setMsg({ tipo: r.ok ? 'info' : 'aviso', texto: r.texto });
    } catch (e) {
      setMsg({ tipo: 'aviso', texto: e instanceof Error ? e.message : String(e) });
    } finally {
      setOcupado(false);
      await crm.recarregar();
      await atualizar();
    }
  }

  const atualizarDoCrm = () =>
    rodar(async () => {
      const r = await sincronizarCarteira({ repo: repoC, agora: () => Date.now() }, { motivo: 'botao' });
      return { ok: r.envio.ok && (r.puxada?.ok ?? true), texto: r.puxada && !r.puxada.ok ? (r.puxada.motivo ?? r.texto) : r.texto };
    });
  const enviarAgora = () =>
    rodar(async () => {
      const r = await enviarCarteira({ repo: repoC, agora: () => Date.now() }, 'botão Enviar agora');
      return { ok: r.ok, texto: r.ok ? (r.enviados > 0 ? `${r.enviados} ${r.enviados === 1 ? 'contato enviado' : 'contatos enviados'} à Carteira do CRM.` : 'Nada pendente para enviar.') : (r.motivo ?? 'Não consegui falar com o CRM.') };
    });

  async function tornarDeCliente(id: string) {
    const etiqueta = crm.dados?.etiquetas.find((e) => e.id === id);
    if (!etiqueta || !repoE) return;
    setMsg(null);
    const pode = await podeCriarEtiquetaDeCliente(repoE);
    if (!pode.pode) {
      setMsg({ tipo: 'aviso', texto: pode.motivo });
      return;
    }
    const r = await tornarEtiquetaDeCliente(repoE, etiqueta);
    setMsg(r.ok ? { tipo: 'info', texto: `A etiqueta "${etiqueta.nome}" agora é de cliente: vai para o CRM junto com os contatos.` } : { tipo: 'aviso', texto: r.motivo });
    await crm.recarregar();
    await atualizar();
  }

  const recusados = Object.values(crm.dados?.contatos ?? {}).filter((c) => c.carteira?.recusa);
  const etiquetas = crm.dados?.etiquetas ?? [];

  return (
    <div className="cartao" aria-label="Carteira do CRM">
      <h3>Carteira do CRM</h3>
      <p className="ajuda">
        O que você marca nos clientes (fase, etiquetas de cliente, notas e lead) fica guardado no CRM e o admin enxerga na tela Carteira Vita Zap. Etiquetas internas nunca saem deste computador. Sobe sozinho 3 segundos depois de você marcar, ao abrir o painel e nos backups das 11:45 e 17:45.
      </p>
      <p data-testid="carteira-estado">
        {textoPendentesCarteira(pendentes)}
        {estado?.sincronizadoEm ? ` Última conferência: ${quandoCurto(estado.sincronizadoEm)}.` : ''}
      </p>
      {estado?.ultimoResumo && <p className="ajuda">{estado.ultimoResumo.texto}</p>}
      {estado?.ultimoErro && <p className="aviso">Não consegui falar com o CRM: {motivoDoCrm(estado.ultimoErro.motivo)}. O que ficou pendente sobe na próxima vez.</p>}
      <div className="botoes">
        <button type="button" onClick={() => void atualizarDoCrm()} disabled={ocupado} data-testid="carteira-atualizar">
          Atualizar do CRM
        </button>
        <button type="button" onClick={() => void enviarAgora()} disabled={ocupado || pendentes === 0} data-testid="carteira-enviar">
          Enviar agora
        </button>
      </div>
      {msg && <p className={msg.tipo === 'aviso' ? 'aviso' : 'info'}>{msg.texto}</p>}
      <BuscarTelefones crm={crm} aoAcharTelefones={async () => void (await enviarCarteira({ repo: repoC, agora: () => Date.now() }, 'busca de telefones dos clientes'))} />
      {recusados.length > 0 && (
        <>
          <h4>O CRM não aceitou ({recusados.length})</h4>
          <ul className="lista-simples" data-testid="carteira-recusados">
            {recusados.map((c) => (
              <li key={c.id}>
                <strong>{c.nome}</strong>: {c.carteira?.recusa?.motivo}
              </li>
            ))}
          </ul>
        </>
      )}
      <h4>Suas etiquetas</h4>
      {etiquetas.length === 0 ? (
        <p className="ajuda">Nenhuma etiqueta criada ainda.</p>
      ) : (
        <ul className="lista-simples" data-testid="carteira-etiquetas">
          {etiquetas.map((e) => {
            const origem = origemDaEtiqueta(e);
            return (
              <li key={e.id} data-etiqueta-origem={origem}>
                <span className="amostra-cor" style={{ background: e.cor }} aria-hidden="true" /> <strong>{e.nome}</strong> <span title={DICA_ORIGEM[origem]}>({ROTULO_ORIGEM[origem].toLowerCase()})</span>{' '}
                {origem === 'interna' && repoE && (
                  <button type="button" className="mini" onClick={() => void tornarDeCliente(e.id)} data-tornar-cliente={e.nome}>
                    Tornar etiqueta de cliente (enviar ao CRM)
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
