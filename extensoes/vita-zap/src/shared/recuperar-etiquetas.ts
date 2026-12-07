// Recuperar etiquetas perdidas (0.7.79). Lê as anotações de um backup antigo (arquivo "Exportar dados do CRM" ou o backup completo a partir
// da 0.7.79, que passou a levar as anotações) e DEVOLVE aos contatos as etiquetas que existiam lá e não existem mais aqui.
// Regras: só ADICIONA (nunca tira etiqueta, nunca apaga contato); o contato é achado pelo id, pelo telefone ou pelo nome (mesma regra de sempre);
// a etiqueta é achada pelo NOME no catálogo atual e, se não existir mais, é recriada com o nome e a cor do backup. Contato que não existe mais aqui é ignorado.
import { acharNoIndice, criarIndice, criarEtiqueta } from './crm-contatos';
import { normalizarTexto } from './nomes';
import { sanearDados } from './crm-store';
import type { Contato, DadosCrm, Etiqueta, GrupoEtiqueta } from './crm-tipos';
import { sanearGrupos } from './grupos-etiqueta';

export interface AnotacoesAntigas {
  contatos: Record<string, Contato>;
  etiquetas: Etiqueta[];
  /** 0.7.83: abas de etiquetas personalizadas do backup (ausente em backup antigo). */
  gruposEtiqueta?: GrupoEtiqueta[];
}

export interface PrevisaoRecuperacao {
  contatos: number;
  etiquetas: number;
  /** Etiquetas do backup que nem existem mais no catálogo e seriam recriadas. */
  recriadas: number;
  itens: Array<{ contatoId: string; nome: string; etiquetas: string[] }>;
}

function obj(v: unknown): Record<string, unknown> | null {
  return typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

/** Aceita o arquivo "vita-zap-crm" (Exportar dados do CRM) ou um backup completo com `lojas.anotacoesCrm`. Null = não é nenhum dos dois ou está vazio. */
export function lerAnotacoesAntigas(bruto: unknown): AnotacoesAntigas | null {
  const o = obj(bruto);
  if (!o) return null;
  const alvo = o.app === 'vita-zap-crm' ? o : obj(obj(o.lojas)?.anotacoesCrm);
  if (!alvo) return null;
  const s = sanearDados({ contatos: alvo.contatos ?? {}, etiquetas: alvo.etiquetas ?? [] });
  const contatos = s.contatos ?? {};
  if (Object.keys(contatos).length === 0) return null;
  return { contatos, etiquetas: s.etiquetas ?? [], gruposEtiqueta: sanearGrupos(alvo.gruposEtiqueta) };
}

function planejar(atual: DadosCrm, antigas: AnotacoesAntigas, mutar: boolean, agora: number): PrevisaoRecuperacao {
  const indice = criarIndice(atual);
  const catalogoAntigo = new Map(antigas.etiquetas.map((e) => [e.id, e]));
  const r: PrevisaoRecuperacao = { contatos: 0, etiquetas: 0, recriadas: 0, itens: [] };
  const recriadas = new Set<string>();
  // As abas personalizadas do backup que não existem mais voltam (só as que faltam), para as etiquetas recriadas caírem na aba certa.
  if (mutar) {
    const atuais = atual.config.gruposEtiqueta ?? [];
    const faltam = (antigas.gruposEtiqueta ?? []).filter((g) => !atuais.some((a) => a.id === g.id));
    if (faltam.length > 0) atual.config = { ...atual.config, gruposEtiqueta: [...atuais, ...faltam] };
  }
  for (const velho of Object.values(antigas.contatos)) {
    const c = acharNoIndice(indice, { contatoId: velho.id, nome: velho.nome, telefone: velho.telefone });
    if (!c) continue;
    const novas: string[] = [];
    for (const idAntigo of velho.etiquetas) {
      const et = catalogoAntigo.get(idAntigo);
      if (!et) continue;
      let local = atual.etiquetas.find((x) => x.id === et.id) ?? (et.crmId != null ? atual.etiquetas.find((x) => x.crmId === et.crmId) : undefined) ?? atual.etiquetas.find((x) => normalizarTexto(x.nome) === normalizarTexto(et.nome));
      if (!local) {
        recriadas.add(normalizarTexto(et.nome));
        if (mutar) {
          const criada = criarEtiqueta(atual, et.nome, et.cor, et.id, et.crmId, et.grupo);
          if ('etiqueta' in criada) local = criada.etiqueta;
        }
      }
      const idLocal = local?.id ?? et.id;
      if (c.etiquetas.includes(idLocal) || novas.includes(idLocal)) continue;
      novas.push(idLocal);
      r.itens.push({ contatoId: c.id, nome: c.nome, etiquetas: [et.nome] });
      if (mutar) c.etiquetas = [...c.etiquetas, idLocal];
    }
    if (novas.length > 0) {
      r.contatos += 1;
      r.etiquetas += novas.length;
      if (mutar) c.atualizadoEm = agora;
    }
  }
  r.recriadas = recriadas.size;
  return r;
}

/** Só calcula (não mexe em nada): "N contatos, M etiquetas a recuperar". */
export function preverRecuperacao(atual: DadosCrm, antigas: AnotacoesAntigas): PrevisaoRecuperacao {
  return planejar(structuredClone(atual), antigas, false, 0);
}

/** Aplica em `dados` (em memória; quem grava é o repositório). Nunca remove nada. */
export function aplicarRecuperacao(dados: DadosCrm, antigas: AnotacoesAntigas, agora: number): PrevisaoRecuperacao {
  return planejar(dados, antigas, true, agora);
}

export interface ArquivoLido {
  nome: string;
  /** Data do arquivo (geradoEm/exportadoEm), se houver. */
  data: string | null;
  anotacoes: AnotacoesAntigas | null;
}

/** Lê o texto de um arquivo escolhido. `anotacoes` nulo = o arquivo não tem contatos com etiquetas (ex.: backup completo anterior à 0.7.79). */
export function lerArquivoDeRecuperacao(nome: string, texto: string): ArquivoLido {
  let bruto: unknown;
  try {
    bruto = JSON.parse(texto);
  } catch {
    return { nome, data: null, anotacoes: null };
  }
  const o = obj(bruto);
  const data = typeof o?.geradoEm === 'string' ? o.geradoEm : typeof o?.exportadoEm === 'string' ? o.exportadoEm : null;
  return { nome, data, anotacoes: lerAnotacoesAntigas(bruto) };
}

/** Une várias fontes numa só (contatos pelo id; etiquetas pelo id): o que achar em qualquer arquivo conta. */
export function unirAnotacoes(fontes: ReadonlyArray<AnotacoesAntigas>): AnotacoesAntigas {
  const contatos: Record<string, Contato> = {};
  const etiquetas = new Map<string, Etiqueta>();
  for (const f of fontes) {
    for (const e of f.etiquetas) if (!etiquetas.has(e.id)) etiquetas.set(e.id, e);
    for (const c of Object.values(f.contatos)) {
      const antes = contatos[c.id];
      contatos[c.id] = antes ? { ...antes, etiquetas: [...new Set([...antes.etiquetas, ...c.etiquetas])] } : { ...c };
    }
  }
  return { contatos, etiquetas: [...etiquetas.values()] };
}
