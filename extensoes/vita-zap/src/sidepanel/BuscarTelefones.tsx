// "Buscar telefones dos clientes sem número" (0.7.83), dentro da Carteira do CRM (aba Dados): os clientes que entram na Carteira (etiqueta de cliente, fase ou lead
// vinculado) mas ainda não têm telefone. Abre as conversas uma a uma, SÓ PARA LER o número (nada é digitado nem enviado), e no fim sobe o que achou à Carteira.

import { useCallback, useEffect, useRef, useState } from 'react';
import { alvosSemTelefone, textoResumoBuscaTelefones, type AlvoTelefone, type ResumoBuscaTelefones } from '../shared/buscar-telefones';
import { CHAVES_CRM } from '../shared/crm-remoto';
import type { CrmPainel } from './crm';
import { buscarTelefones } from './buscar-telefones-motor';
import { guardarTelefoneDoContato } from './memoria-crm';
import { assinarTrava, donoDaTrava, liberar, ROTULO_DONO, tentarTravar } from './trava-whatsapp';
import { pedir } from './whatsapp';

const esperar = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

export function BuscarTelefones({ crm, aoAcharTelefones }: { crm: CrmPainel; /** Sobe o que foi achado à Carteira (o envio que já existe; quem chama conhece a Carteira). */ aoAcharTelefones: () => Promise<void> }) {
  const [alvos, setAlvos] = useState<AlvoTelefone[]>([]);
  const [rodando, setRodando] = useState(false);
  const [progresso, setProgresso] = useState<{ feitos: number; total: number; nome: string } | null>(null);
  const [resumo, setResumo] = useState<ResumoBuscaTelefones | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [dono, setDono] = useState(donoDaTrava());
  const parar = useRef(false);

  useEffect(() => assinarTrava(() => setDono(donoDaTrava())), []);

  const atualizarAlvos = useCallback(async () => {
    if (!crm.dados) return;
    const vinculos = await crm.repo.lerChave<Record<string, number>>(CHAVES_CRM.vinculos).catch(() => undefined);
    setAlvos(alvosSemTelefone(crm.dados, vinculos));
  }, [crm.dados, crm.repo]);

  useEffect(() => {
    void atualizarAlvos();
  }, [atualizarAlvos]);

  const bloqueadoPor = dono && dono !== 'telefones' ? ROTULO_DONO[dono] : null;

  async function iniciar() {
    setAviso(null);
    setResumo(null);
    const outro = donoDaTrava();
    if (outro && outro !== 'telefones') {
      setAviso(`Agora não: ${ROTULO_DONO[outro]}.`);
      return;
    }
    if (!tentarTravar('telefones')) return;
    parar.current = false;
    setRodando(true);
    try {
      const vinculos = await crm.repo.lerChave<Record<string, number>>(CHAVES_CRM.vinculos).catch(() => undefined);
      const lista = alvosSemTelefone(await crm.repo.carregar(['contatos', 'etiquetas']), vinculos);
      if (lista.length === 0) {
        setAviso('Nenhum cliente da Carteira está sem telefone.');
        return;
      }
      setProgresso({ feitos: 0, total: Math.min(lista.length, 60), nome: '' });
      const r = await buscarTelefones(
        { pedir, guardar: (id, tel) => guardarTelefoneDoContato(crm.repo, id, tel), aleatorio: Math.random, esperar },
        lista,
        { parar: () => parar.current, aoProgredir: (feitos, total, nome) => setProgresso({ feitos, total, nome }) },
      );
      setResumo(r);
      // Os telefones achados sobem à Carteira pela mesma porta de sempre (envio de pendentes), uma vez no fim.
      if (r.achados > 0) await aoAcharTelefones().catch(() => undefined);
    } catch (e) {
      setAviso(e instanceof Error ? e.message : String(e));
    } finally {
      setProgresso(null);
      setRodando(false);
      liberar('telefones');
      await crm.recarregar();
    }
  }

  if (alvos.length === 0 && !rodando && !resumo && !aviso) return null;

  return (
    <div data-buscar-telefones>
      <h4>Telefones dos clientes</h4>
      <p className="ajuda">
        {alvos.length > 0
          ? `${alvos.length} ${alvos.length === 1 ? 'cliente da Carteira está sem telefone' : 'clientes da Carteira estão sem telefone'}. O botão abre a conversa de cada um (uma por vez, com pausa) só para ler o número. Nada é digitado nem enviado.`
          : 'Todos os clientes da Carteira já têm telefone.'}
      </p>
      <div className="botoes">
        <button type="button" onClick={() => void iniciar()} disabled={rodando || alvos.length === 0 || bloqueadoPor != null} title={bloqueadoPor ? `Agora não: ${bloqueadoPor}.` : undefined} data-testid="buscar-telefones">
          Buscar telefones dos clientes sem número
        </button>
        {rodando && (
          <button type="button" onClick={() => (parar.current = true)} data-testid="buscar-telefones-parar">
            Parar
          </button>
        )}
      </div>
      {rodando && progresso && (
        <p role="status" className="info" data-testid="buscar-telefones-progresso">
          {progresso.feitos} de {progresso.total}
          {progresso.nome ? `: ${progresso.nome}` : ''}
        </p>
      )}
      {aviso && <p className="aviso">{aviso}</p>}
      {resumo && (
        <div data-testid="buscar-telefones-resumo">
          <p className="info">{textoResumoBuscaTelefones(resumo)}</p>
          {resumo.semConversa.length > 0 && (
            <p className="ajuda">Sem conversa no WhatsApp Web: {resumo.semConversa.map((x) => x.nome).join(', ')}.</p>
          )}
          {resumo.naoEncontrados.length > 0 && (
            <ul className="lista-simples">
              {resumo.naoEncontrados.map((x) => (
                <li key={x.nome}>
                  <strong>{x.nome}</strong>: {x.motivo}
                </li>
              ))}
            </ul>
          )}
          {resumo.falhas.length > 0 && (
            <ul className="lista-simples">
              {resumo.falhas.map((x) => (
                <li key={x.nome}>
                  <strong>{x.nome}</strong>: {x.motivo}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
