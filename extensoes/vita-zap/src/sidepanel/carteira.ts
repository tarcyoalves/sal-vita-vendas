// Carteira do CRM no painel lateral (0.7.80): (1) ao abrir o painel envia o que ficou pendente e puxa o que o admin mudou (no máximo 1 puxada a cada 10 min);
// (2) avisa o WhatsApp Web, pela chave `travaPainel`, quando o painel está usando o WhatsApp (o que é "só para ajudar" no WhatsApp espera). Nada periódico.

import { useEffect } from 'react';
import { CHAVES_CRM } from '../shared/crm-remoto';
import { enviarCarteira, repoDaCarteira, sincronizarCarteira } from '../shared/carteira-sync';
import type { ArmazemChaves } from '../shared/leads';
import { assinarTrava, donoDaTrava, livreAteDoIntervalo } from './trava-whatsapp';

/** Ao abrir o painel (depois de conectar ao CRM): pendentes + puxar. Sem login ou sem a Carteira no servidor: nenhuma chamada. */
export function useCarteiraAoAbrir(repo: unknown, pronto: boolean): void {
  useEffect(() => {
    if (!pronto) return;
    const r = repoDaCarteira(repo);
    if (!r) return;
    void sincronizarCarteira({ repo: r, agora: () => Date.now() }, { motivo: 'painel' }).catch(() => undefined);
  }, [repo, pronto]);
}

/** 0.7.87: sobe à Carteira o que a busca de números do fim da varredura achou (o mesmo envio de pendentes de sempre). Sem Carteira ou sem login: nenhuma chamada. */
export async function subirCarteiraDepoisDosNumeros(repo: unknown): Promise<void> {
  const r = repoDaCarteira(repo);
  if (r) await enviarCarteira({ repo: r, agora: () => Date.now() }, 'busca de números depois da varredura').catch(() => undefined);
}

/** Espelha a trava do WhatsApp (campanha, follow-up, conferência, triagem...) numa chave que o content script lê. */
export function useTravaDoPainelParaOWhatsapp(repo: Pick<ArmazemChaves, 'gravarChave'>): void {
  useEffect(() => {
    const espelhar = (): void => {
      const dono = donoDaTrava();
      const livreAte = livreAteDoIntervalo();
      void repo.gravarChave(CHAVES_CRM.travaPainel, dono ? { dono, em: Date.now(), ...(livreAte != null ? { livreAte } : {}) } : null).catch(() => undefined);
    };
    const parar = assinarTrava(espelhar);
    const aoFechar = (): void => void repo.gravarChave(CHAVES_CRM.travaPainel, null).catch(() => undefined);
    window.addEventListener('pagehide', aoFechar);
    return () => {
      parar();
      window.removeEventListener('pagehide', aoFechar);
    };
  }, [repo]);
}
