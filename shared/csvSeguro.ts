// Planilha: célula de texto que começa com = + - @ (ou TAB/CR) é lida como FÓRMULA pelo Excel e pelo Google Sheets.
// Nome de empresa, de contato ou observação vêm de formulário público, de importação e de base externa; sem esta
// trava, "=HYPERLINK(...)" num nome vira link/exfiltração na máquina de quem abre o CSV exportado.
// Número com sinal ("-12,50", "+5584999990000") é preservado: não é fórmula.
const COMECA_COMO_FORMULA = /^[=+\-@\t\r]/;
const PARECE_NUMERO = /^[+-]?\d[\d.,\s()-]*$/;

/** Devolve o texto pronto para entrar numa célula CSV (ainda sem aspas/escape de separador). */
export function neutralizarFormulaCsv(valor: unknown): string {
  const s = valor == null ? '' : String(valor);
  if (COMECA_COMO_FORMULA.test(s) && !PARECE_NUMERO.test(s)) return `'${s}`;
  return s;
}
