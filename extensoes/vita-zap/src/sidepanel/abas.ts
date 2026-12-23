// As abas do painel e as ÁREAS da navegação (0.8.0): sete áreas numa linha só, com ícone; as abas da área aparecem embaixo só quando há mais de uma.
// Antes eram 14 abas à vista em três linhas. Nenhuma saiu: cada uma mora em exatamente uma área.
import type { AbaDoPainel } from '../shared/hoje';

export type Aba = AbaDoPainel;

export const ABAS: Array<{ id: Aba; rotulo: string }> = [
  { id: 'hoje', rotulo: 'Hoje' },
  { id: 'funil', rotulo: 'Funil' },
  { id: 'lembretes', rotulo: 'Lembretes' },
  { id: 'clientes', rotulo: 'Clientes' },
  { id: 'acompanhar', rotulo: 'Acompanhar' },
  { id: 'transportes', rotulo: 'Transportes' },
  { id: 'varredura', rotulo: '1. Varredura' },
  { id: 'previa', rotulo: '2. Prévia' },
  { id: 'execucao', rotulo: '3. Envio' },
  { id: 'pedir', rotulo: 'Pedir à IA' },
  { id: 'followup', rotulo: 'Follow-up' },
  { id: 'reativacao', rotulo: 'Reativação' },
  { id: 'automaticos', rotulo: 'Automáticos' },
  { id: 'dados', rotulo: 'Dados' },
];

export type AreaId = 'hoje' | 'lembretes' | 'clientes' | 'funil' | 'campanha' | 'automatico' | 'dados';

export const AREAS: ReadonlyArray<{ id: AreaId; rotulo: string; abas: readonly Aba[] }> = [
  { id: 'hoje', rotulo: 'Hoje', abas: ['hoje'] },
  { id: 'funil', rotulo: 'Funil', abas: ['funil'] },
  { id: 'lembretes', rotulo: 'Lembretes', abas: ['lembretes'] },
  { id: 'clientes', rotulo: 'Clientes', abas: ['clientes', 'acompanhar', 'transportes'] },
  { id: 'campanha', rotulo: 'Campanha', abas: ['varredura', 'previa', 'execucao', 'pedir'] },
  { id: 'automatico', rotulo: 'Automação', abas: ['followup', 'reativacao', 'automaticos'] },
  { id: 'dados', rotulo: 'Dados', abas: ['dados'] },
];

export const areaDaAba = (aba: Aba): AreaId => AREAS.find((a) => a.abas.includes(aba))!.id;

/** A aba em que o painel abre. */
export const ABA_INICIAL: Aba = 'hoje';
