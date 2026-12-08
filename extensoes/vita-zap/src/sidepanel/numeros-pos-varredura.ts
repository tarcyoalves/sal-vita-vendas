// 0.7.87: a rodada de números que roda no fim da varredura. Reaproveita o motor do "Buscar telefones dos clientes sem número" (buscar-telefones-motor.ts: um
// contato por vez, abertura estrita, só leitura, pausa de 3 a 7 s, Parar). Aqui só se acrescenta: o teto de 25 conversas, a gravação conforme a origem
// (contato da Carteira ou transportadora/motorista da base de Transportes) e o resumo. Este arquivo NUNCA digita, cola ou envia nada.

import { ehAlvoDeTransporte, nomeHashDoAlvo, TETO_NUMEROS_POS_VARREDURA, type AlvoNumero, type ResultadoNumerosPosVarredura } from '../shared/numeros-pos-varredura';
import { telefoneCanonico } from '../shared/equipe';
import type { EstadoTransporte } from '../shared/transporte-base';
import { buscarTelefones, type DependenciasBuscaTelefones } from './buscar-telefones-motor';
import type { DesfechoTelefone } from './memoria-crm';

export interface DependenciasNumerosPosVarredura {
  pedir: DependenciasBuscaTelefones['pedir'];
  aleatorio: () => number;
  esperar: (ms: number) => Promise<void>;
  /** Contato da Carteira (guardarTelefoneDoContato). */
  guardarDoContato: (contatoId: string, telefone: string) => Promise<DesfechoTelefone>;
  /** Transportadora/motorista da base de Transportes: quem chama acrescenta o telefone ao registro (absorverNomesNoRepo). */
  guardarDoTransporte: (nome: string, telefone: string) => Promise<void>;
  /** Estado atual da base de Transportes (para conferir que o número lido não é de outro transportador). */
  lerTransporte: () => Promise<EstadoTransporte | null>;
}

export interface OpcoesNumerosPosVarredura {
  limite?: number;
  parar?: () => boolean;
  aoProgredir?: (feitos: number, total: number, nome: string) => void;
}

export async function buscarNumerosPosVarredura(d: DependenciasNumerosPosVarredura, alvos: ReadonlyArray<AlvoNumero>, opcoes: OpcoesNumerosPosVarredura = {}): Promise<ResultadoNumerosPosVarredura> {
  const limite = opcoes.limite ?? TETO_NUMEROS_POS_VARREDURA;
  const porId = new Map(alvos.map((a) => [a.contatoId, a]));
  let ultimo = 0;
  const r = await buscarTelefones(
    {
      pedir: d.pedir,
      aleatorio: d.aleatorio,
      esperar: d.esperar,
      guardar: async (id, telefone) => {
        if (!ehAlvoDeTransporte(id)) return d.guardarDoContato(id, telefone);
        const alvo = porId.get(id);
        const canon = telefoneCanonico(telefone);
        if (!alvo || !canon) return 'invalido';
        const base = await d.lerTransporte();
        const hash = nomeHashDoAlvo(id);
        if (base && Object.values(base.itens).some((t) => t.nomeHash !== hash && telefoneCanonico(t.telefone) === canon)) return 'de-outro-contato';
        await d.guardarDoTransporte(alvo.nome, canon);
        return 'guardado';
      },
    },
    alvos,
    {
      limite,
      ...(opcoes.parar ? { parar: opcoes.parar } : {}),
      aoProgredir: (feitos, total, nome) => {
        ultimo = feitos;
        opcoes.aoProgredir?.(feitos, total, nome);
      },
    },
  );
  const tentados = r.parou ? ultimo : Math.min(alvos.length, limite);
  return {
    achados: r.achados,
    tentados,
    ficaram: Math.max(0, alvos.length - tentados),
    parou: r.parou,
    aviso: r.aviso,
    naoAchados: r.semConversa.length + r.naoEncontrados.length + r.falhas.length,
  };
}
