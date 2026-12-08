// Preferências de interface (último termo, rascunho de texto, rotinas). Só conveniência: se o
// localStorage falhar, o painel funciona igual. Dados de campanha ficam no IndexedDB.

import { mesclarComPadrao, type Rotina } from '../shared/rotinas';
import { CONFIG_TRIAGEM_PADRAO, normalizarConfigTriagem, type ConfigTriagem } from '../shared/triagem';

const PREFIXO = 'vitaZap:';

export function lerPreferencia(chave: string, padrao: string): string {
  try {
    return localStorage.getItem(PREFIXO + chave) ?? padrao;
  } catch {
    return padrao;
  }
}

export function salvarPreferencia(chave: string, valor: string): void {
  try {
    localStorage.setItem(PREFIXO + chave, valor);
  } catch {
    /* sem armazenamento: ignora */
  }
}

export function carregarRotinasSalvas(): Rotina[] {
  const raw = lerPreferencia('rotinas', '');
  if (!raw) return mesclarComPadrao([]);
  try {
    const parsed = JSON.parse(raw) as Rotina[];
    return mesclarComPadrao(parsed);
  } catch {
    return mesclarComPadrao([]);
  }
}

export function salvarRotinas(rotinas: Rotina[]): void {
  salvarPreferencia('rotinas', JSON.stringify(rotinas));
}

/** "Só contatos com conversa já feita por mim": ligado por padrão; só vira desligado se o usuário desmarcar. */
export function lerSoComConversaMinha(): boolean {
  return lerPreferencia('soComConversaMinha', '1') !== '0';
}

export function salvarSoComConversaMinha(ligado: boolean): void {
  salvarPreferencia('soComConversaMinha', ligado ? '1' : '0');
}

/** Ajustes da Triagem (0.7.75). "Parada depois de N dias" é a MESMA preferência do Funil (`funil.limiar`). Os dois filtros rápidos nascem desligados. */
export function lerConfigTriagem(): ConfigTriagem {
  return normalizarConfigTriagem({
    diasParada: Number(lerPreferencia('funil.limiar', String(CONFIG_TRIAGEM_PADRAO.diasParada))),
    diasSumido: Number(lerPreferencia('triagem.sumido', String(CONFIG_TRIAGEM_PADRAO.diasSumido))),
    nome: lerPreferencia('triagem.nome', ''),
    regiao: lerPreferencia('triagem.regiao', ''),
  });
}

export function salvarConfigTriagem(c: ConfigTriagem): void {
  salvarPreferencia('funil.limiar', String(c.diasParada));
  salvarPreferencia('triagem.sumido', String(c.diasSumido));
  salvarPreferencia('triagem.nome', c.nome);
  salvarPreferencia('triagem.regiao', c.regiao);
}

/** "Conferir automaticamente depois da varredura" (0.7.76): ligado por padrão; só vira desligado se o usuário desmarcar. */
export function lerConferirAutomaticamente(): boolean {
  return lerPreferencia('conferirAuto', '1') !== '0';
}

export function salvarConferirAutomaticamente(ligado: boolean): void {
  salvarPreferencia('conferirAuto', ligado ? '1' : '0');
}

/** "Depois da varredura, buscar os números que faltam (clientes e transportes)" (0.7.87): ligado por padrão; só vira desligado se o usuário desmarcar. */
export function lerBuscarNumerosDepois(): boolean {
  return lerPreferencia('numerosDepois', '1') !== '0';
}

export function salvarBuscarNumerosDepois(ligado: boolean): void {
  salvarPreferencia('numerosDepois', ligado ? '1' : '0');
}
