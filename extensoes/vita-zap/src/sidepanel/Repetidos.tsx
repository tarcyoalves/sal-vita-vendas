// Contatos repetidos (0.7.83): "mesma pessoa, nome mudou". Mostra os pares candidatos (todos, ou só os de alguns contatos) com [Juntar] e [Não são a mesma pessoa].
// NADA é juntado sem o clique. Juntar leva do registro antigo para o atual: etiquetas, notas, lembretes, telefone, fase (a mais avançada), vínculo de lead e o histórico.

import { useCallback, useEffect, useState } from 'react';
import { abrirBanco } from '../shared/banco';
import { candidatosRepetidos, fraseCarteiraDaFusao, textoDoAviso, type CandidatoRepetido, type ResumoFusao } from '../shared/duplicados';
import { aplicarFusoesPendentes } from '../shared/fusao-banco';
import { CHAVES_CRM } from '../shared/crm-remoto';
import type { CrmPainel } from './crm';

export const textoDoResumoFusao = (r: ResumoFusao): string => {
  const partes = [`Juntei "${r.nomeAntigo}" em "${r.nomeAtual}".`];
  if (r.etiquetas > 0) partes.push(`${r.etiquetas} etiqueta${r.etiquetas === 1 ? '' : 's'} a mais.`);
  if (r.notas > 0) partes.push(`${r.notas} nota${r.notas === 1 ? '' : 's'} a mais.`);
  if (r.lembretes > 0) partes.push(`${r.lembretes} lembrete${r.lembretes === 1 ? '' : 's'} passou para este contato.`);
  if (r.telefone === 'herdado') partes.push('O telefone veio do registro antigo.');
  partes.push(`Fase: ${r.fase}.`);
  const carteira = fraseCarteiraDaFusao(r.carteira);
  if (carteira) partes.push(carteira);
  return partes.join(' ');
};

/** Faz a fusão (CRM da extensão + histórico no IndexedDB do painel). */
export async function juntarContatosRepetidos(repo: CrmPainel['repo'], c: Pick<CandidatoRepetido, 'atualId' | 'antigoId'>): Promise<{ erro: string } | ResumoFusao> {
  const r = await repo.juntarRepetidos(c.atualId, c.antigoId);
  if ('erro' in r) return r;
  try {
    await aplicarFusoesPendentes(repo, await abrirBanco());
  } catch {
    /* o aviso fica guardado e é aplicado na próxima vez que o painel abrir */
  }
  return r;
}

interface Props {
  crm: CrmPainel;
  /** Só os pares que envolvem estes contatos (ex.: quem está no cartão "Em negociação"). Sem isto, todos. */
  escopo?: ReadonlyArray<string>;
  /** Mostra o botão "Procurar contatos repetidos" em vez de já listar (aba Clientes). */
  comBotao?: boolean;
}

export function Repetidos({ crm, escopo, comBotao = false }: Props) {
  const [procurou, setProcurou] = useState(!comBotao);
  const [pares, setPares] = useState<CandidatoRepetido[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const dados = crm.dados;
  const chaveEscopo = escopo?.join(',') ?? null;

  const calcular = useCallback(async () => {
    if (!dados) return;
    const vinculos = await crm.repo.lerChave<Record<string, number>>(CHAVES_CRM.vinculos).catch(() => undefined);
    const todos = candidatosRepetidos(dados, vinculos);
    const ids = chaveEscopo == null ? null : chaveEscopo.split(',');
    setPares(ids ? todos.filter((c) => ids.includes(c.atualId) || ids.includes(c.antigoId)) : todos);
  }, [dados, crm.repo, chaveEscopo]);

  useEffect(() => {
    if (procurou) void calcular();
  }, [procurou, calcular]);

  if (!dados) return null;

  async function juntar(c: CandidatoRepetido) {
    setMsg(null);
    const r = await juntarContatosRepetidos(crm.repo, c);
    setMsg('erro' in r ? r.erro : textoDoResumoFusao(r));
    await crm.recarregar();
  }
  async function recusar(c: CandidatoRepetido) {
    await crm.repo.recusarRepetido(c.atualId, c.antigoId);
    await crm.recarregar();
  }

  return (
    <div data-repetidos>
      {comBotao && (
        <button type="button" className="pequeno" data-testid="procurar-repetidos" onClick={() => { setMsg(null); setProcurou(true); void calcular(); }}>
          Procurar contatos repetidos
        </button>
      )}
      {procurou && pares.length === 0 && comBotao && <p className="ajuda">Não achei contatos repetidos.</p>}
      {pares.length > 0 && (
        <ul className="lista-simples" data-lista-repetidos>
          {pares.map((c) => (
            <li key={c.par} data-repetido={c.par} data-forca={c.forte ? 'forte' : 'sugestao'}>
              <span>{textoDoAviso(c, dados)}</span>
              {!c.forte && <span className="ajuda"> (é só uma sugestão: confira antes)</span>}
              <div className="botoes">
                <button type="button" className="pequeno primario" data-juntar onClick={() => void juntar(c)}>
                  Juntar
                </button>
                <button type="button" className="pequeno" data-nao-sao-iguais onClick={() => void recusar(c)}>
                  Não são a mesma pessoa
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {msg && <p className="info" data-msg-fusao>{msg}</p>}
    </div>
  );
}
