// "Lembrar de novo?" (0.7.97): aparece depois que o atendente muda a fase para Orçamento ou Fechado. Só cria um lembrete local, e só no clique.

import { useState } from 'react';
import { formatarVencimento, PRAZOS_DE_NOVO, prazoRapido } from '../shared/crm-lembretes';
import type { RefContato } from '../shared/crm-tipos';
import type { CrmPainel } from './crm';

export function LembrarDeNovo({ crm, contato, aoFechar }: { crm: CrmPainel; contato: RefContato; aoFechar: () => void }) {
  const [feito, setFeito] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  async function lembrar(id: (typeof PRAZOS_DE_NOVO)[number]['id']) {
    const agora = new Date();
    const r = await crm.fazer((repo) => repo.criarLembrete({ ref: contato, venceEm: prazoRapido(id, agora) }, agora));
    if (r.ok) setFeito(`Lembrete criado: ${contato.nome}, ${formatarVencimento(r.lembrete.venceEm, agora)}.`);
    else setErro(r.erro);
  }

  return (
    <div className="cartao lembrar-de-novo" role="group" aria-label="Lembrar de novo?">
      {feito ? (
        <p className="info" role="status">{feito}</p>
      ) : (
        <>
          <p>
            <b>Lembrar de novo?</b> {contato.nome}
          </p>
          <div className="botoes">
            {PRAZOS_DE_NOVO.map((p) => (
              <button key={p.id} type="button" className="pequeno" onClick={() => void lembrar(p.id)}>
                {p.rotulo}
              </button>
            ))}
          </div>
        </>
      )}
      {erro && <p className="erro">{erro}</p>}
      <div className="botoes">
        <button type="button" className="pequeno" onClick={aoFechar}>
          {feito ? 'Fechar' : 'Agora não'}
        </button>
      </div>
    </div>
  );
}
