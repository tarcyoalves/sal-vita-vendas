// Autoteste no WhatsApp REAL (0.7.81): regras puras (sem DOM, sem storage). Quem lê a página é content/autoteste.ts; quem junta os passos é
// sidepanel/autoteste-motor.ts. SÓ LEITURA: nada é digitado nem enviado.

import { contarAbas, filtroDaConfig, todasAsAbas, usaListaPropria } from './crm-abas';
import { acharNoIndice, criarIndice } from './crm-contatos';
import type { Conversa, DadosCrm } from './crm-tipos';
import type { ContatoVarrido } from './contatos';
import { montarListaPropria } from './lista-propria';
import { TEXTO_MOTIVO_LEITURA, type MotivoLeitura } from './telefone-auto';
import { fundirContato, saiuDoWhatsapp, temMemoriaDeConversa } from './memoria-contato';

export type SituacaoPasso = boolean | 'aviso';

export interface PassoAutoteste {
  /** 1 a 9, como no texto do botão. */
  id: number;
  titulo: string;
  ok: SituacaoPasso;
  /** Motivo em português (ou o que foi conferido). Pode citar nomes: o relatório para copiar troca por "Contato n". */
  motivo: string;
}

export const TITULOS_AUTOTESTE: Record<number, string> = {
  1: 'Lista de conversas, busca, cabeçalho e rodapé',
  2: 'Leitura de 10 linhas da lista',
  3: 'Abrir 3 conversas pelo mesmo caminho da lista própria e do envio',
  4: 'Telefone lido das conversas abertas',
  5: 'Seletores do rodapé (sem digitar)',
  6: 'Lista própria de cada aba: contador x itens',
  7: 'CRM: login, etiquetas, carteira e backup',
  8: 'Selos sobre a prévia (10 linhas visíveis)',
  9: 'Memória de contato (quem já teve conversa não se perde)',
};

/** Frase do passo 4 sobre a leitura do painel "Dados do contato" (nunca traz número). */
export const textoLeituraDados = (m: MotivoLeitura): string => TEXTO_MOTIVO_LEITURA[m];

export const passo = (id: number, ok: SituacaoPasso, motivo: string): PassoAutoteste => ({ id, titulo: TITULOS_AUTOTESTE[id] ?? `Passo ${id}`, ok, motivo });

export interface AlvoAutoteste {
  nome: string;
  telefone?: string;
}

export interface SugestaoAlvo extends AlvoAutoteste {
  /** Por que está sugerido: "da aba Negociando", "com etiqueta", "só pela busca". */
  motivo: string;
}

/** Contatos anotados para o atendente marcar: um da fase Negociando, um com etiqueta e um que nunca apareceu na lista de conversas (achado só pela busca). */
export function sugerirAlvos(dados: DadosCrm): { sugeridos: SugestaoAlvo[]; todos: AlvoAutoteste[] } {
  const contatos = Object.values(dados.contatos).filter((c) => c.nome.trim() !== '');
  const comConversa = new Set(Object.values(dados.conversas).map((c) => c.nome.trim().toLowerCase()));
  const sug: SugestaoAlvo[] = [];
  const tem = (n: string) => sug.some((s) => s.nome === n);
  const poe = (c: { nome: string; telefone?: string }, motivo: string) => {
    if (!tem(c.nome)) sug.push({ nome: c.nome, ...(c.telefone ? { telefone: c.telefone } : {}), motivo });
  };
  const neg = contatos.find((c) => c.fase === 'negociando' && comConversa.has(c.nome.trim().toLowerCase()));
  if (neg) poe(neg, 'da aba Negociando');
  const etq = contatos.find((c) => c.etiquetas.length > 0 && !tem(c.nome) && comConversa.has(c.nome.trim().toLowerCase()));
  if (etq) poe(etq, 'com etiqueta');
  const soBusca = contatos.find((c) => !tem(c.nome) && !comConversa.has(c.nome.trim().toLowerCase()));
  if (soBusca) poe(soBusca, 'achado só pela busca');
  const todos = contatos
    .map((c) => ({ nome: c.nome, ...(c.telefone ? { telefone: c.telefone } : {}) }))
    .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))
    .slice(0, 300);
  return { sugeridos: sug, todos };
}

/** Passo 6: para cada aba da barra, o contador e o tamanho da lista que a aba mostraria (a mesma seleção; abas da lista nativa só têm contador). */
export function conferirAbas(dados: DadosCrm, agora: Date): PassoAutoteste {
  const conversas = Object.values(dados.conversas) as Conversa[];
  const indice = criarIndice(dados);
  const contatoDe = (c: Conversa) => acharNoIndice(indice, { nome: c.nome, telefone: c.telefone });
  const contatos = Object.values(dados.contatos);
  const cont = contarAbas(conversas, contatoDe, dados.config, contatos);
  const filtro = filtroDaConfig(dados.config, false, null);
  const linhas: string[] = [];
  let ok: SituacaoPasso = true;
  for (const aba of todasAsAbas(dados.config)) {
    if (aba.id === 'acompanhar') {
      linhas.push(`${aba.rotulo}: depende dos leads do CRM (passo 7)`);
      continue;
    }
    const n = cont[aba.id] ?? 0;
    if (!usaListaPropria({ ...dados.config, filtroEtiquetas: [] }, aba.id)) {
      linhas.push(`${aba.rotulo}: ${n} (lista do WhatsApp)`);
      continue;
    }
    const r = montarListaPropria({ conversas, contatoDe, config: { ...dados.config, filtroEtiquetas: [] }, contatos, filtro, aba: aba.id, tituloDaAba: aba.rotulo, agora, catalogo: dados.etiquetas, acompanhando: null });
    const bate = r.itens.length === n;
    if (!bate) ok = false;
    linhas.push(`${aba.rotulo}: contador ${n}, lista ${r.itens.length}${bate ? '' : ' (DIFERENTE)'}`);
  }
  if (dados.config.filtroEtiquetas.length > 0) {
    const r = montarListaPropria({ conversas, contatoDe, config: dados.config, contatos, filtro, aba: 'todas', tituloDaAba: 'Etiquetas', agora, catalogo: dados.etiquetas, acompanhando: null });
    linhas.push(`Chip Etiquetas: ${r.itens.length} de ${r.totalDaAba}`);
  } else linhas.push('Chip Etiquetas: desligado');
  return passo(6, ok, linhas.join('; '));
}

/**
 * Relatório para o dono colar no chat: nomes viram "Contato 1..n" e nenhum telefone/número longo sai. `nomes` = todos os nomes que o
 * relatório pode citar (alvos e linhas lidas); o resto do texto é do próprio autoteste.
 */
export function relatorioAnonimo(passos: readonly PassoAutoteste[], nomes: readonly string[], versao: string): string {
  const ordem = [...new Set(nomes.map((n) => n.trim()).filter((n) => n.length >= 2))];
  const porTamanho = [...ordem].sort((a, b) => b.length - a.length);
  const limpar = (t: string): string => {
    let s = t;
    for (const n of porTamanho) s = s.split(n).join(`Contato ${ordem.indexOf(n) + 1}`);
    return s.replace(/\+?\d[\d\s().-]{5,}\d/g, '[número]').replace(/\d{6,}/g, '[número]');
  };
  const rot = (o: SituacaoPasso) => (o === true ? 'OK' : o === 'aviso' ? 'ATENÇÃO' : 'FALHOU');
  const linhas = [`Vita Zap ${versao} - autoteste no WhatsApp real`, ...[...passos].sort((a, b) => a.id - b.id).map((p) => `${p.id}. ${p.titulo}: ${rot(p.ok)} - ${limpar(p.motivo)}`)];
  const falhas = passos.filter((p) => p.ok === false).length;
  linhas.push(falhas === 0 ? 'Resultado: nada falhou.' : `Resultado: ${falhas} passo(s) falharam.`);
  return linhas.join('\n');
}

/**
 * Passo 9 (0.7.82), local: a memória de contato funciona? Faz um ensaio com contatos de mentira (nada é gravado): quem já teve conversa e volta só em
 * "Contatos" NÃO perde a data nem vira "sem conversa", ganha a marca "saiu do WhatsApp Web", e a marca cai quando a conversa volta. Depois confere os
 * contatos guardados de verdade (só leitura): nenhum pode estar marcado como "saiu" sem ter data.
 */
export function conferirMemoria(guardados: ReadonlyArray<ContatoVarrido>): PassoAutoteste {
  const base: ContatoVarrido = { chave: 'teste memoria', nome: 'Teste Memoria', rotuloData: '10/10/2026', ultimaConversa: '2026-10-10', revisarData: null, soNumero: false, pareceGrupo: false, temConversa: true, ultimaDeMim: true, duplicado: false, varridoEm: '2026-10-11T12:00:00.000Z' };
  const soContatos: ContatoVarrido = { ...base, rotuloData: null, ultimaConversa: null, temConversa: false, ultimaDeMim: undefined, varridoEm: '2026-12-01T12:00:00.000Z' };
  const falhas: string[] = [];
  const depois = fundirContato(base, soContatos, { marcarSaida: true });
  if (!depois.temConversa || depois.ultimaConversa !== '2026-10-10') falhas.push('quem já teve conversa foi rebaixado ao voltar só em Contatos');
  if (depois.ultimaDeMim !== true) falhas.push('perdeu "quem falou por último"');
  if (!saiuDoWhatsapp(depois)) falhas.push('não marcou "saiu do WhatsApp Web"');
  const voltou = fundirContato(depois, { ...base, ultimaConversa: '2026-12-05', varridoEm: '2026-12-06T12:00:00.000Z' });
  if (voltou.ultimaConversa !== '2026-12-05' || saiuDoWhatsapp(voltou) || voltou.primeiraConversa !== '2026-10-10') falhas.push('a conversa voltou e a marca ou as datas não ficaram certas');
  const semData = guardados.filter((c) => saiuDoWhatsapp(c) && !temMemoriaDeConversa(c)).length;
  if (semData > 0) falhas.push(`${semData} contato(s) guardado(s) marcado(s) como "saiu" sem data`);
  const comMemoria = guardados.filter((c) => temMemoriaDeConversa(c) && !c.pareceGrupo && !c.soNumero).length;
  const saiu = guardados.filter((c) => saiuDoWhatsapp(c)).length;
  const resumo = `${guardados.length} contato(s) guardado(s), ${comMemoria} com conversa e data, ${saiu} que saíram do WhatsApp Web`;
  return passo(9, falhas.length === 0, falhas.length === 0 ? `ensaio com contatos de mentira OK; ${resumo}` : `${falhas.join('; ')}; ${resumo}`);
}
