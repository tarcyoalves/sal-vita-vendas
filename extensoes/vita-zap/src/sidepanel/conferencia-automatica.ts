// Conferência AUTOMÁTICA depois da varredura completa (0.7.76), sem React.
//
// Com "Só contatos com conversa já feita por mim" ligado, ao fim de uma varredura COMPLETA a extensão abre, uma a uma e SÓ PARA LER,
// as conversas dos contatos "a conferir" (a lista não mostra mensagem sua e nenhum outro sinal prova) e grava se existe mensagem nossa.
// É o MESMO motor do botão "Conferir nas conversas" (conferir-conversas-motor.ts): nunca digita, cola, limpa nem envia. Até 60 por rodada;
// se houver mais, a tela oferece "Conferir os próximos N". Usa a trava do WhatsApp (dono `conferencia`): não roda durante campanha,
// follow-up, reativação, Pedir à IA nem triagem com IA. Sem timer próprio: só dispara no fim da varredura ou no clique do usuário.
// O estado (progresso, resumo, Parar) mora aqui para a Varredura e a Prévia mostrarem a mesma coisa.

import { useSyncExternalStore } from 'react';
import { listarContatos, type Banco } from '../shared/banco';
import { LIMITE_CONFERENCIA_AUTOMATICA } from '../shared/conversa-minha';
import type { ContatoVarrido } from '../shared/contatos';
import type { DadosCrm } from '../shared/crm-tipos';
import { aplicarFiltros, ehMotivoAConferir, FILTROS_PADRAO, type Filtros } from '../shared/filtros';
import type { ArmazemChaves } from '../shared/leads';
import type { PedidoConteudo, RespostaConteudo } from '../shared/mensagens';
import { separarTermos } from '../shared/nomes';
import { naoDaParaLer } from '../shared/memoria-contato';
import { lerRegiao } from '../shared/regiao';
import { conferirConversas, resumoDaConferencia, type ResumoConferencia } from './conferir-conversas-motor';
import { lerConferirAutomaticamente, lerPreferencia, lerSoComConversaMinha } from './preferencias';
import { contextoDeSinais } from './sinais-da-conversa';
import { donoDaTrava, liberar, ROTULO_DONO, tentarTravar } from './trava-whatsapp';

export interface EstadoConferenciaAuto {
  rodando: boolean;
  feitos: number;
  total: number;
  nome: string;
  /** Uma linha com o resultado da última rodada ("Conferidas 39 conversas: ..."). */
  resumo: string | null;
  /** Por que não rodou ou parou (WhatsApp ocupado, seletor...). */
  aviso: string | null;
  /** Quantos contatos "a conferir" ainda sobram (para "Conferir os próximos N"). */
  restantes: number;
}

const VAZIO: EstadoConferenciaAuto = { rodando: false, feitos: 0, total: 0, nome: '', resumo: null, aviso: null, restantes: 0 };
let estado: EstadoConferenciaAuto = VAZIO;
let pedidoDeParar = false;
/** Contatos que não deu para ler nesta sessão do painel: não entram sozinhos de novo ("Conferir os próximos" não fica repetindo o mesmo). */
const falhouNaSessao = new Set<string>();
const ouvintes = new Set<() => void>();

function mudar(parcial: Partial<EstadoConferenciaAuto>): void {
  estado = { ...estado, ...parcial };
  for (const f of ouvintes) f();
}

export const estadoConferenciaAuto = (): EstadoConferenciaAuto => estado;
export function assinarConferenciaAuto(fn: () => void): () => void {
  ouvintes.add(fn);
  return () => ouvintes.delete(fn);
}
export const pararConferenciaAuto = (): void => {
  pedidoDeParar = true;
};
export const useConferenciaAuto = (): EstadoConferenciaAuto => useSyncExternalStore(assinarConferenciaAuto, estadoConferenciaAuto, estadoConferenciaAuto);
/** Só para testes. */
export function reiniciarConferenciaAuto(): void {
  estado = VAZIO;
  pedidoDeParar = false;
  falhouNaSessao.clear();
  for (const f of ouvintes) f();
}

/** Os mesmos filtros que a Prévia abre de novo (preferências guardadas), com "só conversa minha" ligado. Datas, tags e fases não se aplicam. */
export function filtrosDaConferencia(): Filtros {
  const regiao = lerRegiao(lerPreferencia('regiao', ''));
  const itens = [...regiao.ufs, ...regiao.ddds];
  return {
    ...FILTROS_PADRAO,
    contem: separarTermos(lerPreferencia('termo', 'CLIENTE')),
    palavraInteira: lerPreferencia('palavraInteira', '1') !== '0',
    soComMensagemMinha: true,
    ...(itens.length > 0 ? { regiao: itens } : {}),
    ...(lerPreferencia('regiaoMostrarIncertos', '0') === '1' && itens.length > 0 ? { regiaoMostrarIncertos: true } : {}),
  };
}

export interface DependenciasAuto {
  db: Banco;
  /** Leitura das chaves guardadas (lead no CRM por telefone). Sem ela esse sinal não vale. */
  repo?: Pick<ArmazemChaves, 'lerChave'> | null;
  dadosCrm: DadosCrm | null;
  pedir: (pedido: PedidoConteudo, trazerParaFrente?: boolean) => Promise<RespostaConteudo>;
  agora: () => Date;
  aleatorio: () => number;
  esperar: (ms: number) => Promise<void>;
  /** Depois da rodada: a Prévia e a Triagem são reavaliadas (quem chama recarrega os dados e remonta a triagem). */
  aoTerminar?: (r: ResumoConferencia) => Promise<void> | void;
}

/** Quem está "a conferir" agora (revisar com o motivo de a lista não mostrar mensagem sua), do mais recente ao mais antigo. */
export async function alvosDaConferencia(d: Pick<DependenciasAuto, 'db' | 'repo' | 'dadosCrm' | 'agora'>, contatos?: ReadonlyArray<ContatoVarrido>): Promise<Array<{ chave: string; nome: string }>> {
  const lista = contatos ?? (await listarContatos(d.db));
  const ctx = await contextoDeSinais({ db: d.db, repo: d.repo, dadosCrm: d.dadosCrm, agora: d.agora() }, lista);
  return aplicarFiltros([...lista], filtrosDaConferencia(), ctx)
    .filter((a) => a.decisao.situacao === 'revisar' && ehMotivoAConferir(a.decisao.motivo) && !a.contato.duplicado && !naoDaParaLer(a.contato) && !falhouNaSessao.has(a.contato.chave))
    .map((a) => ({ chave: a.contato.chave, nome: a.contato.nome }));
}

export type DesfechoAuto = 'rodou' | 'desligada' | 'ocupada' | 'nada' | 'ja-rodando';

/**
 * `varredura`: o fim de uma varredura COMPLETA (só roda com "Só conversa minha" e a opção automática ligados).
 * `proximos`: o clique em "Conferir os próximos N" (não olha a opção automática).
 */
export async function conferirAutomaticamente(d: DependenciasAuto, origem: 'varredura' | 'proximos'): Promise<DesfechoAuto> {
  if (estado.rodando) return 'ja-rodando';
  if (!lerSoComConversaMinha() || (origem === 'varredura' && !lerConferirAutomaticamente())) return 'desligada';
  const dono = donoDaTrava();
  if (dono && dono !== 'conferencia') {
    mudar({ aviso: `Não conferi agora: ${ROTULO_DONO[dono]}.` });
    return 'ocupada';
  }
  if (!tentarTravar('conferencia')) return 'ocupada';
  pedidoDeParar = false;
  mudar({ rodando: true, feitos: 0, total: 0, nome: '', resumo: null, aviso: null, restantes: 0 });
  try {
    const alvo = await alvosDaConferencia(d);
    if (alvo.length === 0) {
      mudar({ rodando: false });
      return 'nada';
    }
    mudar({ total: Math.min(alvo.length, LIMITE_CONFERENCIA_AUTOMATICA) });
    const r = await conferirConversas(
      { db: d.db, pedir: d.pedir, agora: d.agora, aleatorio: d.aleatorio, esperar: d.esperar },
      alvo,
      { limite: LIMITE_CONFERENCIA_AUTOMATICA, parar: () => pedidoDeParar, aoProgredir: (feitos, total, nome) => mudar({ feitos, total, nome }) },
    );
    const porNome = new Map(alvo.map((c) => [c.nome, c.chave] as const));
    for (const f of r.falhas) {
      const chave = porNome.get(f.nome);
      if (chave) falhouNaSessao.add(chave);
    }
    await d.aoTerminar?.(r);
    // Quanto ainda falta (os que passaram do limite, ou ficaram por causa de Parar): alimenta "Conferir os próximos N".
    const sobra = await alvosDaConferencia(d).then((l) => l.length).catch(() => r.restantes);
    mudar({ resumo: resumoDaConferencia(r), aviso: r.parou && r.aviso ? r.aviso : null, restantes: sobra });
    return 'rodou';
  } catch (e) {
    mudar({ aviso: e instanceof Error ? e.message : String(e) });
    return 'rodou';
  } finally {
    mudar({ rodando: false, nome: '' });
    liberar('conferencia');
  }
}
