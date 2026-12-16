// Tabela de frete do Vita Zap: formato, validação e a conta (função pura). Compartilhado entre o servidor (router zapFrete),
// a tela do admin (simulador) e, por contrato, a extensão. O repositório é público: NENHUM valor de negócio mora aqui;
// os números reais são digitados pelo admin e ficam em app_settings (chave vitazap.frete).
import { z } from 'zod';

export const CHAVE_FRETE = 'vitazap.frete';
export const LIMITE_PRAZOS = 10;
export const LIMITE_ADICIONAIS = 6;
export const LIMITE_EMBALAGENS = 10;
export const LIMITE_PESO_KG = 5000;

const ate = (casas: number) => (n: number) => Math.abs(Math.round(n * 10 ** casas) - n * 10 ** casas) < 1e-6;
const idCampo = z.string().trim().min(1).max(20);
const rotuloCampo = z.string().trim().min(1).max(40);

export const prazoSchema = z.object({
  id: idCampo,
  rotulo: rotuloCampo,
  fator: z.number().gt(0).max(1).refine(ate(4), 'Use no máximo 4 casas decimais'),
}).strict();
export const adicionalSchema = z.object({
  id: idCampo,
  rotulo: rotuloCampo,
  valorPorTonelada: z.number().min(0).refine(ate(2), 'Use no máximo 2 casas decimais'),
}).strict();
export const embalagemSchema = z.object({
  id: idCampo,
  rotulo: rotuloCampo,
  pesoKg: z.number().gt(0).max(LIMITE_PESO_KG),
}).strict();

const unicos = (xs: { id: string }[]) => new Set(xs.map((x) => x.id)).size === xs.length;

/** Entrada de `salvar`: a tabela sem os campos que o servidor preenche. */
export const tabelaFreteInput = z.object({
  prazos: z.array(prazoSchema).min(1).max(LIMITE_PRAZOS),
  prazoPadrao: idCampo,
  adicionais: z.array(adicionalSchema).min(1).max(LIMITE_ADICIONAIS),
  embalagens: z.array(embalagemSchema).min(1).max(LIMITE_EMBALAGENS),
}).strict().superRefine((t, ctx) => {
  if (!unicos(t.prazos)) ctx.addIssue({ code: 'custom', path: ['prazos'], message: 'Há prazos repetidos' });
  if (!unicos(t.adicionais)) ctx.addIssue({ code: 'custom', path: ['adicionais'], message: 'Há cenários repetidos' });
  if (!unicos(t.embalagens)) ctx.addIssue({ code: 'custom', path: ['embalagens'], message: 'Há embalagens repetidas' });
  if (!t.prazos.some((p) => p.id === t.prazoPadrao)) ctx.addIssue({ code: 'custom', path: ['prazoPadrao'], message: 'O prazo padrão precisa ser um dos prazos' });
});

/** Como fica guardada (com quem e quando salvou). */
export const tabelaFreteSchema = z.object({
  prazos: z.array(prazoSchema),
  prazoPadrao: z.string(),
  adicionais: z.array(adicionalSchema),
  embalagens: z.array(embalagemSchema),
  atualizadoEm: z.string(),
  atualizadoPor: z.string().nullable(),
});

export type TabelaFreteInput = z.infer<typeof tabelaFreteInput>;
export type TabelaFrete = z.infer<typeof tabelaFreteSchema>;

export type FreteCenario = {
  id: string;
  rotulo: string;
  porTonelada: number;
  porEmbalagem: { id: string; rotulo: string; valor: number }[];
};
export type FreteCalculado = { prazoId: string; cenarios: FreteCenario[] };

/** Centavos, meio para cima. Só para exibir: a conta interna não arredonda. */
export const arredondar2 = (n: number): number => Math.round(n * 100 + 1e-9) / 100;

/**
 * Para cada cenário `a` e o prazo `p`: porTonelada = (freteMotorista + a.valorPorTonelada) / p.fator;
 * por embalagem = porTonelada * pesoKg / 1000. Cenários são SEPARADOS: nunca se somam dois adicionais.
 * Prazo desconhecido cai no prazo padrão. Retorna null se o frete do motorista não for um número >= 0.
 */
export function calcularFrete(
  freteMotorista: number,
  tabela: Pick<TabelaFreteInput, 'prazos' | 'prazoPadrao' | 'adicionais' | 'embalagens'>,
  prazoId?: string,
): FreteCalculado | null {
  if (!Number.isFinite(freteMotorista) || freteMotorista < 0) return null;
  const prazo = tabela.prazos.find((p) => p.id === prazoId) ?? tabela.prazos.find((p) => p.id === tabela.prazoPadrao);
  if (!prazo) return null;
  return {
    prazoId: prazo.id,
    cenarios: tabela.adicionais.map((a) => {
      const porTonelada = (freteMotorista + a.valorPorTonelada) / prazo.fator;
      return {
        id: a.id,
        rotulo: a.rotulo,
        porTonelada,
        porEmbalagem: tabela.embalagens.map((e) => ({ id: e.id, rotulo: e.rotulo, valor: (porTonelada * e.pesoKg) / 1000 })),
      };
    }),
  };
}
