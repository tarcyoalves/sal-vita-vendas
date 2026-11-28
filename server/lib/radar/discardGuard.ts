// Regras de quem pode descartar e restaurar uma empresa no Radar (puras, testáveis sem banco).

/** Mensagem de recusa, ou null se o descarte pode seguir. */
export function discardRefusal(opts: {
  reason: string;
  isStaff: boolean;
  /** Existe tarefa de OUTRO atendente com o mesmo CNPJ? */
  hasOtherSellersTask: boolean;
}): string | null {
  // "Pediu para não ser contatado" (LGPD, direito de oposição) PODE ser registrado por qualquer atendente
  // (decisão do dono, 28/11/2026): quem ouve o pedido precisa conseguir registrá-lo. O que é restrito é
  // DESFAZER esse descarte (restoreRefusal).
  if (!opts.isStaff && opts.hasOtherSellersTask) {
    return 'Esta empresa já é cliente/tarefa de outro atendente. Peça ao admin ou gerente para descartar.';
  }
  return null;
}

/**
 * Mensagem de recusa do restore, ou null. Descarte "pediu para não ser contatado" só o admin desfaz,
 * e só com confirmação explícita (a tela mostra o motivo antes). O restore não desfaz a supressão do
 * e-mail, de propósito.
 */
export function restoreRefusal(opts: {
  discardReason: string | null | undefined;
  role: string | null | undefined;
  confirmedNaoContatar: boolean | undefined;
}): string | null {
  if (opts.discardReason !== 'nao_contatar') return null;
  if (opts.role !== 'admin') {
    return 'Esta empresa pediu para não ser contatada. Só o admin pode desfazer esse descarte.';
  }
  if (!opts.confirmedNaoContatar) {
    return 'Esta empresa pediu para não ser contatada. Confirme explicitamente para restaurar.';
  }
  return null;
}
