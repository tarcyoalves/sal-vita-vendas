// Opção local "Sugestão de resposta com IA" (0.7.74), na aba Dados, junto de "Sugestões com um clique". Padrão: DESLIGADA.
// A opção e o registro de usos ficam na configuração local do CRM (mesmo armazenamento das sugestões) e vão no backup.
// Nada aqui fala com a IA nem com o CRM: o pedido só acontece no clique do botão, na conversa aberta do WhatsApp.

import type { Banco } from '../shared/banco';
import { AJUDA_DADOS, normalizarConfigSugestaoIa, resumirUsos } from '../shared/sugestao-resposta';
import { espelharSugestoes } from '../shared/sugestoes-backup';
import { sugestoesDaConfig, type ConfigSugestoes } from '../shared/sugestoes';
import type { CrmPainel } from './crm';

export function SugestaoRespostaIa({ db, crm }: { db: Banco; crm: CrmPainel }) {
  const cfg = sugestoesDaConfig(crm.dados?.config);
  const ia = normalizarConfigSugestaoIa(cfg.sugestaoIa);
  const resumo = resumirUsos(ia, Date.now());

  async function gravar(f: (c: ConfigSugestoes) => ConfigSugestoes) {
    // Lê de novo antes de gravar: o WhatsApp também grava aqui (registro de usos, silenciadas, contadores).
    await crm.fazer(async (r) => {
      const atual = (await r.carregar(['config'])).config;
      await r.salvarConfig({ ...atual, sugestoes: f(sugestoesDaConfig(atual)) });
      await espelharSugestoes(db, r).catch(() => undefined);
    });
  }

  return (
    <div className="cartao" aria-label="Sugestão de resposta com IA" data-sugestao-resposta-ia>
      <h3>Sugestão de resposta com IA</h3>
      <label className="check">
        <input
          type="checkbox"
          checked={ia.ligada}
          disabled={!crm.dados}
          onChange={(e) => {
            const v = e.target.checked;
            void gravar((c) => ({ ...c, sugestaoIa: { ...normalizarConfigSugestaoIa(c.sugestaoIa), ligada: v } }));
          }}
        />
        Sugestão de resposta com IA
      </label>
      {AJUDA_DADOS.map((linha) => (
        <p className="ajuda" key={linha}>
          {linha}
        </p>
      ))}
      <p className="ajuda" data-contador-sugestao-ia>
        Últimos 30 dias: {resumo.usadas} {resumo.usadas === 1 ? 'sugestão usada' : 'sugestões usadas'} e {resumo.descartadas} {resumo.descartadas === 1 ? 'descartada' : 'descartadas'}.
      </p>
    </div>
  );
}
