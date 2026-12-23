// Abre uma aba do painel pelo id (um lugar só para os roteiros E2E acompanharem a navegação por áreas da 0.8.0).
export const AREA_DA_ABA = { hoje: 'hoje', lembretes: 'lembretes', clientes: 'clientes', acompanhar: 'clientes', transportes: 'clientes', funil: 'funil', varredura: 'campanha', previa: 'campanha', execucao: 'campanha', pedir: 'campanha', followup: 'automatico', reativacao: 'automatico', automaticos: 'automatico', dados: 'dados' };
export const ABAS = Object.keys(AREA_DA_ABA);
export async function irPara(p, aba) {
  await p.locator(`nav.abas [data-area="${AREA_DA_ABA[aba]}"]`).click();
  const sub = p.locator(`nav.abas [data-aba="${aba}"]`);
  if (await sub.count()) await sub.click();
}
