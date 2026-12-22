// Frase curta para os avisos de CRM (0.7.97). O motivo às vezes chega já embrulhado ("CRM indisponível (Sem conexão... aba Dados.)") e quem
// mostrava embrulhava de novo, com dois pontos no fim. Aqui sai o embrulho e o ponto final: quem chama põe a sua própria frase em volta.

/** Só o motivo: sem "CRM indisponível (...)" em volta (quantas vezes houver) e sem ponto no fim. Falta de rede vira "sem conexão". */
export function motivoDoCrm(motivo: string): string {
  let m = motivo.trim();
  for (let r = /^CRM indisponível \(([\s\S]*)\)\.?$/i.exec(m); r; r = /^CRM indisponível \(([\s\S]*)\)\.?$/i.exec(m)) m = r[1].trim();
  if (/^sem conexão com o CRM/i.test(m)) return 'sem conexão';
  return m.replace(/[.\s]+$/, '');
}

/** O começo do aviso da aba Hoje: "Sem conexão com o CRM." ou "CRM indisponível: <motivo>." */
export function fraseDeCrmFora(motivo: string): string {
  const m = motivoDoCrm(motivo);
  return m === 'sem conexão' ? 'Sem conexão com o CRM.' : `CRM indisponível: ${m}.`;
}
