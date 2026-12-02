// IA do follow-up do Vita Zap (extensão do WhatsApp Web). Mesma autenticação que a extensão já usa com o CRM:
// cookie de sessão (ou Bearer) do atendente → `protectedProcedure`, com a origem da extensão liberada no csrfGuard.
// Lógica e prompts em server/lib/zapIa.ts. Sem tabela nova, sem log do conteúdo das mensagens.
import { z } from 'zod';
import { TRPCError } from '@trpc/server';
import { eq } from 'drizzle-orm';
import { router, protectedProcedure, adminProcedure } from '../trpc';
import { db } from '../db';
import { appSettings } from '../db/schema';
import { spDateStr } from '../lib/tz';
import {
  ContadorDiario,
  IaIndisponivel,
  LIMITE_DIARIO_CLASSIFICACOES,
  LIMITE_DIARIO_CONFERENCIAS,
  LIMITE_DIARIO_PEDIDOS,
  LIMITE_DIARIO_COBRANCAS,
  LIMITE_DIARIO_REATIVACOES,
  avaliarReativacao,
  classificarConversas,
  conferirInputSchema,
  conferirPedido,
  fallbackConferencia,
  interpretarPedido,
  pedidoInputSchema,
  type ConferenciaPedido,
  classificarInputSchema,
  cobrancaInputSchema,
  fallbackReativacao,
  fallbackRevisar,
  gerarCobranca,
  reativacaoInputSchema,
  type AvaliacaoReativacao,
  type Classificacao,
} from '../lib/zapIa';
import {
  CHAVE_SUGESTAO_RESPOSTA,
  LIMITE_DIARIO_SUGESTOES_RESPOSTA,
  MSG_SUGESTAO_DESLIGADA,
  MSG_SUGESTAO_INSEGURA,
  SugestaoInsegura,
  gerarSugestoesResposta,
  respostaInputSchema,
  sugestaoRespostaLigada,
} from '../lib/zapIaResposta';
import { LIMITE_DIARIO_TRIAGENS, triagemInputSchema, triarConversa } from '../lib/zapIaTriagem';

const classificacoesDoDia = new ContadorDiario(LIMITE_DIARIO_CLASSIFICACOES);
const cobrancasDoDia = new ContadorDiario(LIMITE_DIARIO_COBRANCAS);
const reativacoesDoDia = new ContadorDiario(LIMITE_DIARIO_REATIVACOES);
const pedidosDoDia = new ContadorDiario(LIMITE_DIARIO_PEDIDOS);
const conferenciasDoDia = new ContadorDiario(LIMITE_DIARIO_CONFERENCIAS);
const sugestoesRespostaDoDia = new ContadorDiario(LIMITE_DIARIO_SUGESTOES_RESPOSTA);
const triagensDoDia = new ContadorDiario(LIMITE_DIARIO_TRIAGENS);

export type ZapIaFalha = { ok: false; codigo: 'ia_indisponivel' | 'limite_diario' | 'texto_invalido'; mensagem: string };

const MSG_IA_FORA = 'A IA está indisponível agora. Tente de novo mais tarde; nada foi enviado.';
const MSG_LIMITE = 'Limite diário de uso da IA atingido para o seu usuário. Volta a liberar amanhã.';


/** Interruptor do admin da sugestão de resposta: lê a linha única em app_settings. Ausente = desligado. */
async function sugestaoRespostaEstaLigada(): Promise<boolean> {
  const [linha] = await db.select({ value: appSettings.value }).from(appSettings).where(eq(appSettings.key, CHAVE_SUGESTAO_RESPOSTA));
  return sugestaoRespostaLigada(linha?.value);
}

export const zapIaRouter = router({
  /**
   * Lê as respostas dos clientes a um disparo e diz quem precisa de atenção.
   * Entrada: até 20 conversas {ref, primeiroNome, mensagemCampanha, mensagens[{de, texto, quando?}]}.
   * Saída: {ok:true, itens:[{ref, classe, precisaAtencao, resumo, sugestao, lembreteDias?}], restantesHoje}
   *        ou {ok:false, codigo, mensagem} (IA fora do ar, limite diário).
   */
  classificarConversas: protectedProcedure.input(classificarInputSchema).mutation(async ({ ctx, input }) => {
    const hoje = spDateStr();
    const concedidas = classificacoesDoDia.consumir(ctx.user.id, hoje, input.conversas.length);
    if (concedidas === 0) return { ok: false, codigo: 'limite_diario', mensagem: MSG_LIMITE } satisfies ZapIaFalha;

    const dentro = input.conversas.slice(0, concedidas);
    const fora = input.conversas.slice(concedidas);
    let itens: Classificacao[];
    try {
      itens = await classificarConversas(dentro, input.orientacoes);
    } catch (e) {
      if (e instanceof IaIndisponivel) return { ok: false, codigo: 'ia_indisponivel', mensagem: MSG_IA_FORA } satisfies ZapIaFalha;
      // Falha inesperada: nunca devolve conteúdo na mensagem; o lote todo vai para "revisar".
      itens = dentro.map((c) => fallbackRevisar(c.ref, 'erro ao processar com a IA'));
    }
    const semCota = fora.map((c) => fallbackRevisar(c.ref, 'limite diário da IA atingido'));
    return {
      ok: true as const,
      itens: [...itens, ...semCota],
      restantesHoje: classificacoesDoDia.restante(ctx.user.id, hoje),
    };
  }),

  /**
   * Texto curto e gentil de cobrança (sem link, sem mídia, com o primeiro nome). tentativa 1 ou 2.
   * Opcional: `estilo` (até 500) e `exemplos` (até 10 de até 300) = o jeito de escrever do dono; a IA imita sem copiar
   * e a saída passa pela mesma validação de sempre.
   */
  gerarCobranca: protectedProcedure.input(cobrancaInputSchema).mutation(async ({ ctx, input }) => {
    const hoje = spDateStr();
    if (cobrancasDoDia.consumir(ctx.user.id, hoje, 1) === 0) return { ok: false, codigo: 'limite_diario', mensagem: MSG_LIMITE } satisfies ZapIaFalha;
    try {
      const texto = await gerarCobranca(input);
      return { ok: true as const, texto };
    } catch (e) {
      if (e instanceof IaIndisponivel) return { ok: false, codigo: 'ia_indisponivel', mensagem: MSG_IA_FORA } satisfies ZapIaFalha;
      return { ok: false, codigo: 'texto_invalido', mensagem: 'A IA devolveu um texto que não passou nas regras. Use o modelo local.' } satisfies ZapIaFalha;
    }
  }),
  /**
   * Reativação por inatividade (Vita Zap 0.7.56): lê a ÚLTIMA conversa de clientes parados há 25+ dias e decide
   * precisa_agora | precisa_mais_tempo | aguardando_cliente | delicado | pediu_para_sair | sem_contexto, com um resumo
   * curto (que a extensão salva no CRM). Entrada: até 20 {ref, primeiroNome, diasSemConversa, mensagens[]}.
   * Saída: {ok:true, itens:[{ref, decisao, diasSugeridos?, resumo}], restantesHoje} ou {ok:false, codigo, mensagem}.
   * Mesma LGPD de classificarConversas (sem telefone/CPF/e-mail, só o primeiro nome, conteúdo nunca logado).
   */
  avaliarReativacao: protectedProcedure.input(reativacaoInputSchema).mutation(async ({ ctx, input }) => {
    const hoje = spDateStr();
    const concedidas = reativacoesDoDia.consumir(ctx.user.id, hoje, input.conversas.length);
    if (concedidas === 0) return { ok: false, codigo: 'limite_diario', mensagem: MSG_LIMITE } satisfies ZapIaFalha;
    const dentro = input.conversas.slice(0, concedidas);
    const fora = input.conversas.slice(concedidas);
    let itens: AvaliacaoReativacao[];
    try {
      itens = await avaliarReativacao(dentro, hoje, input.orientacoes);
    } catch (e) {
      if (e instanceof IaIndisponivel) return { ok: false, codigo: 'ia_indisponivel', mensagem: MSG_IA_FORA } satisfies ZapIaFalha;
      itens = dentro.map((c) => fallbackReativacao(c.ref, 'erro ao processar com a IA'));
    }
    const semCota = fora.map((c) => fallbackReativacao(c.ref, 'limite diário da IA atingido'));
    return { ok: true as const, itens: [...itens, ...semCota], restantesHoje: reativacoesDoDia.restante(ctx.user.id, hoje) };
  }),

  /**
   * "Pedir à IA" passo 1 (Vita Zap 0.7.57): o pedido do dono em português vira um plano de busca para ele confirmar/editar.
   * Entrada: {texto (3 a 600), orientacoes?}. Saída: {ok:true, plano:{periodoDias 1-60, quemFalouPorUltimo, respondeu, assunto,
   * termosNomeContato?, perguntas?}, restantesHoje} ou {ok:false, codigo, mensagem}. Não lê conversa nenhuma e não envia nada.
   */
  interpretarPedido: protectedProcedure.input(pedidoInputSchema).mutation(async ({ ctx, input }) => {
    const hoje = spDateStr();
    if (pedidosDoDia.consumir(ctx.user.id, hoje, 1) === 0) return { ok: false, codigo: 'limite_diario', mensagem: MSG_LIMITE } satisfies ZapIaFalha;
    try {
      const plano = await interpretarPedido(input.texto, hoje, input.orientacoes);
      return { ok: true as const, plano, restantesHoje: pedidosDoDia.restante(ctx.user.id, hoje) };
    } catch (e) {
      if (e instanceof IaIndisponivel) return { ok: false, codigo: 'ia_indisponivel', mensagem: MSG_IA_FORA } satisfies ZapIaFalha;
      return { ok: false, codigo: 'texto_invalido', mensagem: 'A IA não conseguiu entender o pedido. Escreva de outro jeito, com mais detalhe.' } satisfies ZapIaFalha;
    }
  }),

  /**
   * "Pedir à IA" passo 2: para cada conversa lida (até 20), diz se corresponde ao plano.
   * Entrada: {assunto, quemFalouPorUltimo?, respondeu?, conversas:[{ref, primeiroNome, mensagens[]}], orientacoes?}.
   * Saída: {ok:true, itens:[{ref, corresponde, motivo, confianca, pediuParaSair?, revisar?}], restantesHoje}.
   * Mesma LGPD de classificarConversas. Item sem resposta válida da IA volta como revisar (falha fechada).
   */
  conferirPedido: protectedProcedure.input(conferirInputSchema).mutation(async ({ ctx, input }) => {
    const hoje = spDateStr();
    const concedidas = conferenciasDoDia.consumir(ctx.user.id, hoje, input.conversas.length);
    if (concedidas === 0) return { ok: false, codigo: 'limite_diario', mensagem: MSG_LIMITE } satisfies ZapIaFalha;
    const dentro = input.conversas.slice(0, concedidas);
    const fora = input.conversas.slice(concedidas);
    let itens: ConferenciaPedido[];
    try {
      itens = await conferirPedido({ ...input, conversas: dentro }, input.orientacoes);
    } catch (e) {
      if (e instanceof IaIndisponivel) return { ok: false, codigo: 'ia_indisponivel', mensagem: MSG_IA_FORA } satisfies ZapIaFalha;
      itens = dentro.map((c) => fallbackConferencia(c.ref, 'erro ao processar com a IA'));
    }
    const semCota = fora.map((c) => fallbackConferencia(c.ref, 'limite diário da IA atingido'));
    return { ok: true as const, itens: [...itens, ...semCota], restantesHoje: conferenciasDoDia.restante(ctx.user.id, hoje) };
  }),

  /**
   * Sugestão de resposta com IA (Vita Zap 0.7.74). OPCIONAL e DESLIGADA por padrão: só responde se o admin ligou
   * (`definirSugestaoResposta`). A IA só devolve texto; nada é enviado. Sem ferramentas, prazo total de 25 s.
   * Entrada: {mensagens:[{de:'cliente'|'nos', texto<=600}] (1 a 12), primeiroNome?<=40, orientacoes?<=1500, estilo?<=600}.
   * Saída: {sugestoes: string[1..2]} (até 400 caracteres cada). Erros (TRPCError, mensagem em português):
   *   FORBIDDEN (desligada pelo admin), TOO_MANY_REQUESTS (60 pedidos/dia por usuário), SERVICE_UNAVAILABLE (IA fora do ar
   *   ou prazo), UNPROCESSABLE_CONTENT (nenhuma sugestão passou na trava de termos proibidos).
   * Privacidade: CPF/CNPJ/telefone/e-mail/PIX/dígitos longos são mascarados aqui também; o conteúdo nunca é logado.
   */
  sugerirResposta: protectedProcedure.input(respostaInputSchema).mutation(async ({ ctx, input }) => {
    if (!(await sugestaoRespostaEstaLigada())) throw new TRPCError({ code: 'FORBIDDEN', message: MSG_SUGESTAO_DESLIGADA });
    const hoje = spDateStr();
    if (sugestoesRespostaDoDia.consumir(ctx.user.id, hoje, 1) === 0) throw new TRPCError({ code: 'TOO_MANY_REQUESTS', message: MSG_LIMITE });
    try {
      const r = await gerarSugestoesResposta(input);
      // Só consumo: nenhum trecho de mensagem, nome ou orientação vai ao log. Não há tabela de uso de IA no sistema.
      console.info(`[ZAP_IA_SUGESTAO] usuario=${ctx.user.id} dia=${hoje} enviado=${r.tamanhoEnviado} sugestoes=${r.sugestoes.length} provedor=${r.provedor}`);
      return { sugestoes: r.sugestoes };
    } catch (e) {
      if (e instanceof SugestaoInsegura) throw new TRPCError({ code: 'UNPROCESSABLE_CONTENT', message: MSG_SUGESTAO_INSEGURA });
      throw new TRPCError({ code: 'SERVICE_UNAVAILABLE', message: MSG_IA_FORA });
    }
  }),

  /**
   * Triagem de UMA conversa (Vita Zap 0.7.75), só sob pedido do atendente. Entrada: {mensagens:[{de:'cliente'|'nos', texto<=600}] (1 a 12),
   * primeiroNome?, fase?, diasSemConversa?, orientacoes?}. Saída: {ok:true, triagem:{intencao, precisaContatoAgora:'sim'|'nao'|'talvez', motivo,
   * acaoSugerida:'responder'|'lembrete'|'fase'|'nao_enviar'|'nada', dataSugeridaLembrete?, faseSugerida?}, restantesHoje}
   * ou {ok:false, codigo:'ia_indisponivel'|'limite_diario', mensagem}. A IA não envia, não marca e não agenda nada.
   * Mesma privacidade de sugerirResposta (máscara, conteúdo nunca logado, trava de termos, prazo de 25 s). 200 por usuário por dia.
   */
  triarConversa: protectedProcedure.input(triagemInputSchema).mutation(async ({ ctx, input }) => {
    const hoje = spDateStr();
    if (triagensDoDia.consumir(ctx.user.id, hoje, 1) === 0) return { ok: false, codigo: 'limite_diario', mensagem: MSG_LIMITE } satisfies ZapIaFalha;
    try {
      const r = await triarConversa(input, hoje);
      console.info(`[ZAP_IA_TRIAGEM] usuario=${ctx.user.id} dia=${hoje} enviado=${r.tamanhoEnviado} provedor=${r.provedor}`);
      return { ok: true as const, triagem: r.triagem, restantesHoje: triagensDoDia.restante(ctx.user.id, hoje) };
    } catch {
      return { ok: false, codigo: 'ia_indisponivel', mensagem: MSG_IA_FORA } satisfies ZapIaFalha;
    }
  }),

  /** Qualquer usuário logado: a sugestão de resposta está ligada pelo admin? A extensão consulta no máximo 1 vez por hora. */
  estadoSugestaoResposta: protectedProcedure.query(async () => ({ ligado: await sugestaoRespostaEstaLigada() })),

  /** Só admin: liga/desliga a sugestão de resposta para todos os atendentes. Nasce desligada (sem linha = desligado). */
  definirSugestaoResposta: adminProcedure.input(z.object({ ligado: z.boolean() })).mutation(async ({ input }) => {
    const valor = String(input.ligado);
    await db
      .insert(appSettings)
      .values({ key: CHAVE_SUGESTAO_RESPOSTA, value: valor, updatedAt: new Date() })
      .onConflictDoUpdate({ target: appSettings.key, set: { value: valor, updatedAt: new Date() } });
    return { ligado: input.ligado };
  }),
});

export type ZapIaRouter = typeof zapIaRouter;
