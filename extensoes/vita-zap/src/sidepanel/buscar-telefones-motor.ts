// Motor do "Buscar telefones dos clientes sem número" (0.7.83), sem React. Um contato por vez: pede ao WhatsApp Web `lerTelefone` (SÓ LEITURA: abre a conversa
// pelo caminho estrito, lê o número e fecha o painel que abriu), guarda o número no contato (origem 'automatico', sem sobrescrever e sem juntar contatos) e
// espera uns segundos antes do próximo. Este arquivo NUNCA digita, cola, limpa a caixa de mensagem, anexa ou envia: só conhece o pedido `lerTelefone`
// (tests/buscar-telefones-083.test.ts trava isso).

import { LIMITE_BUSCA_TELEFONES, pausaEntreTelefones, resumoVazioDeBuscaTelefones, textoMotivoLeitura, type AlvoTelefone, type ResumoBuscaTelefones } from '../shared/buscar-telefones';
import type { CodigoErro, PedidoConteudo, RespostaConteudo } from '../shared/mensagens';
import type { DesfechoTelefone } from './memoria-crm';

/** Erros que indicam problema GERAL (não do contato): a rodada para. */
const ERROS_GERAIS: ReadonlySet<CodigoErro> = new Set<CodigoErro>(['seletor', 'nao_pronto', 'ocupado', 'interno']);

export interface DependenciasBuscaTelefones {
  pedir: (pedido: PedidoConteudo, trazerParaFrente?: boolean) => Promise<RespostaConteudo>;
  /** Guarda o número no contato (ver `guardarTelefoneDoContato`). */
  guardar: (contatoId: string, telefone: string) => Promise<DesfechoTelefone>;
  aleatorio: () => number;
  esperar: (ms: number) => Promise<void>;
}

export interface OpcoesBuscaTelefones {
  limite?: number;
  /** O atendente pediu para parar (olhado antes de cada conversa). */
  parar?: () => boolean;
  /** "3 de 11" + nome. */
  aoProgredir?: (feitos: number, total: number, nome: string) => void;
}

export async function buscarTelefones(d: DependenciasBuscaTelefones, alvos: ReadonlyArray<AlvoTelefone>, opcoes: OpcoesBuscaTelefones = {}): Promise<ResumoBuscaTelefones> {
  const lote = alvos.slice(0, opcoes.limite ?? LIMITE_BUSCA_TELEFONES);
  const resumo = { ...resumoVazioDeBuscaTelefones(), restantes: Math.max(0, alvos.length - lote.length) };
  for (const [i, a] of lote.entries()) {
    if (opcoes.parar?.()) {
      resumo.parou = true;
      break;
    }
    opcoes.aoProgredir?.(i + 1, lote.length, a.nome);
    let r: RespostaConteudo;
    try {
      r = await d.pedir({ tipo: 'lerTelefone', nome: a.nome }, true);
    } catch (e) {
      r = { ok: false, codigo: 'interno', erro: e instanceof Error ? e.message : String(e) };
    }
    if (!r.ok) {
      if (ERROS_GERAIS.has(r.codigo)) {
        resumo.aviso = r.erro;
        resumo.parou = true;
        resumo.falhas.push({ nome: a.nome, motivo: r.erro });
        break;
      }
      if (r.codigo === 'nao_encontrado') resumo.semConversa.push({ nome: a.nome });
      else resumo.naoEncontrados.push({ nome: a.nome, motivo: r.erro });
    } else if (!r.telefone) {
      resumo.naoEncontrados.push({ nome: a.nome, motivo: textoMotivoLeitura(r.motivoTelefone) });
    } else {
      let desfecho: DesfechoTelefone;
      try {
        desfecho = await d.guardar(a.contatoId, r.telefone);
      } catch (e) {
        resumo.falhas.push({ nome: a.nome, motivo: e instanceof Error ? e.message : String(e) });
        continue;
      }
      if (desfecho === 'guardado') resumo.achados += 1;
      else if (desfecho === 'ja-tinha') resumo.jaTinham += 1;
      else if (desfecho === 'de-outro-contato') resumo.naoEncontrados.push({ nome: a.nome, motivo: 'o número lido já é de outro contato seu (não juntei os dois sozinho)' });
      else resumo.naoEncontrados.push({ nome: a.nome, motivo: 'não consegui guardar o número lido' });
    }
    if (i < lote.length - 1) await d.esperar(pausaEntreTelefones(d.aleatorio));
  }
  return resumo;
}
