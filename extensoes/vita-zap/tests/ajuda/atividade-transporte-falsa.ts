// CRM FALSO da 0.7.86: espelha o contrato `zapAtividade` e `zapTransporte` (campos `.strict()`, limites, upsert por maior valor, casamento por telefone OU hash, regiões vazias
// que não apagam, tipo manual que a detecção por nome não troca). Dados fictícios. O servidor de verdade é feito em outro lugar: aqui só se confere o que a extensão manda.

const UFS = new Set(['AC', 'AL', 'AM', 'AP', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MG', 'MS', 'MT', 'PA', 'PB', 'PE', 'PI', 'PR', 'RJ', 'RN', 'RO', 'RR', 'RS', 'SC', 'SE', 'SP', 'TO']);
const CAMPOS_DIA = ['contatosFeitos', 'contatosClientes', 'agendamentos', 'leadsCriados', 'fasesMovidas', 'mensagensEnviadas'] as const;
const CAMPOS_ITEM = new Set(['nomeHash', 'telefone', 'nome', 'nomeLimpo', 'tipo', 'cidade', 'uf', 'regioes', 'notas', 'origem']);

export interface DiaServidor {
  userId: number;
  data: string;
  contatosFeitos: number;
  contatosClientes: number;
  agendamentos: number;
  leadsCriados: number;
  fasesMovidas: number;
  mensagensEnviadas: number;
  versaoExtensao?: string;
}

export interface LinhaTransporte {
  id: number;
  nomeHash: string;
  telefone: string | null;
  nome: string;
  nomeLimpo: string | null;
  tipo: 'motorista' | 'transportadora';
  cidade: string | null;
  uf: string | null;
  regioes: string[];
  notas: string | null;
  origem: 'nome' | 'manual';
  criadoPor: number;
}

export interface ExtrasFalso {
  atividade: { semProcedure: boolean; ativo: boolean; dias: DiaServidor[]; chamadas: Array<Record<string, unknown>> };
  transporte: { semProcedure: boolean; ativo: boolean; linhas: LinhaTransporte[]; chamadas: Array<Record<string, unknown>>; proximoId: number };
}

export const criarExtrasFalso = (): ExtrasFalso => ({ atividade: { semProcedure: false, ativo: false, dias: [], chamadas: [] }, transporte: { semProcedure: false, ativo: false, linhas: [], chamadas: [], proximoId: 1 } });

export type RespostaExtras = { ok: true; dados: unknown } | { ok: false; status: number; code: string; message: string };
const ok = (dados: unknown): RespostaExtras => ({ ok: true, dados });
const ruim = (message: string): RespostaExtras => ({ ok: false, status: 400, code: 'BAD_REQUEST', message });

/** Telefone canônico da Carteira: sem o 9 do celular. */
const canonico = (t: string): string => {
  const m = /^55(\d{2})9(\d{8})$/.exec(t);
  return m ? `55${m[1]}${m[2]}` : t;
};
const comNove = (t: string | null): string | null => {
  if (!t) return null;
  const m = /^55(\d{2})(\d{8})$/.exec(t);
  return m ? `55${m[1]}9${m[2]}` : t;
};

function diaValido(d: Record<string, unknown>, agora: Date): string | null {
  const permitidos = new Set(['data', ...CAMPOS_DIA]);
  for (const k of Object.keys(d)) if (!permitidos.has(k)) return `chave desconhecida "${k}" (strict)`;
  if (typeof d.data !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(d.data)) return 'data inválida';
  const t = Date.parse(`${d.data}T12:00:00Z`);
  if (t > agora.getTime() + 2 * 86_400_000) return 'data no futuro';
  if (t < agora.getTime() - 32 * 86_400_000) return 'data antiga demais';
  for (const c of CAMPOS_DIA) {
    const v = d[c];
    const max = c === 'mensagensEnviadas' ? 50_000 : 5000;
    if (typeof v !== 'number' || !Number.isInteger(v) || v < 0 || v > max) return `${c} inválido`;
  }
  if ((d.contatosClientes as number) > (d.contatosFeitos as number)) return 'contatosClientes maior que contatosFeitos';
  return null;
}

export function tratarAtividade(x: ExtrasFalso, caminho: string, dados: unknown, ator: { id: number; papel: string }, agora: Date): RespostaExtras {
  if (caminho !== 'zapAtividade.registrar') return { ok: false, status: 404, code: 'NOT_FOUND', message: `procedure ${caminho} desconhecida` };
  const d = (dados ?? {}) as Record<string, unknown>;
  x.atividade.chamadas.push(d);
  for (const k of Object.keys(d)) if (k !== 'dias' && k !== 'versaoExtensao') return ruim(`chave desconhecida "${k}" (strict)`);
  if (!Array.isArray(d.dias) || d.dias.length < 1 || d.dias.length > 31) return ruim('dias: 1 a 31 itens');
  if (d.versaoExtensao !== undefined && (typeof d.versaoExtensao !== 'string' || d.versaoExtensao.length > 20)) return ruim('versaoExtensao inválida');
  const datas = new Set<string>();
  for (const item of d.dias) {
    const e = diaValido((item ?? {}) as Record<string, unknown>, agora);
    if (e) return ruim(e);
    const data = (item as { data: string }).data;
    if (datas.has(data)) return ruim('datas repetidas');
    datas.add(data);
  }
  for (const item of d.dias as DiaServidor[]) {
    const atual = x.atividade.dias.find((l) => l.userId === ator.id && l.data === item.data);
    if (!atual) x.atividade.dias.push({ ...item, userId: ator.id, ...(typeof d.versaoExtensao === 'string' ? { versaoExtensao: d.versaoExtensao } : {}) });
    else for (const c of CAMPOS_DIA) atual[c] = Math.max(atual[c], item[c]);
  }
  return ok({ ok: true, gravados: (d.dias as unknown[]).length });
}

function itemValido(i: Record<string, unknown>): string | null {
  for (const k of Object.keys(i)) if (!CAMPOS_ITEM.has(k)) return `chave desconhecida "${k}" (strict)`;
  if (typeof i.nomeHash !== 'string' || i.nomeHash.length < 1 || i.nomeHash.length > 128) return 'nomeHash inválido';
  if (i.telefone !== undefined && (typeof i.telefone !== 'string' || !/^\d{10,15}$/.test(i.telefone))) return 'telefone inválido';
  if (typeof i.nome !== 'string' || i.nome.length < 1 || i.nome.length > 200) return 'nome inválido';
  if (i.nomeLimpo !== undefined && (typeof i.nomeLimpo !== 'string' || i.nomeLimpo.length > 120)) return 'nomeLimpo inválido';
  if (i.tipo !== 'motorista' && i.tipo !== 'transportadora') return 'tipo inválido';
  if (i.cidade !== undefined && (typeof i.cidade !== 'string' || i.cidade.length > 80)) return 'cidade inválida';
  if (i.uf !== undefined && (typeof i.uf !== 'string' || !UFS.has(i.uf))) return 'uf inválida';
  if (!Array.isArray(i.regioes) || i.regioes.length > 27 || i.regioes.some((r) => typeof r !== 'string' || !UFS.has(r)) || new Set(i.regioes).size !== i.regioes.length) return 'regioes inválidas';
  if (i.notas !== undefined && (typeof i.notas !== 'string' || i.notas.length > 2000)) return 'notas inválidas';
  if (i.origem !== 'nome' && i.origem !== 'manual') return 'origem inválida';
  return null;
}

export function tratarTransporte(x: ExtrasFalso, caminho: string, dados: unknown, ator: { id: number; papel: string }): RespostaExtras {
  const d = (dados ?? {}) as Record<string, unknown>;
  if (caminho === 'zapTransporte.sincronizar') {
    x.transporte.chamadas.push(d);
    for (const k of Object.keys(d)) if (k !== 'itens') return ruim(`chave desconhecida "${k}" (strict)`);
    if (!Array.isArray(d.itens) || d.itens.length < 1 || d.itens.length > 200) return ruim('itens: 1 a 200');
    let criados = 0;
    let atualizados = 0;
    for (const bruto of d.itens as Array<Record<string, unknown>>) {
      const e = itemValido(bruto);
      if (e) return ruim(e);
    }
    for (const i of d.itens as Array<Record<string, unknown> & { nomeHash: string; telefone?: string; nome: string; tipo: LinhaTransporte['tipo']; regioes: string[]; origem: 'nome' | 'manual' }>) {
      const tel = i.telefone ? canonico(i.telefone) : null;
      const achada = x.transporte.linhas.find((l) => (tel && l.telefone ? l.telefone === tel : l.nomeHash === i.nomeHash));
      if (!achada) {
        x.transporte.linhas.push({ id: x.transporte.proximoId++, nomeHash: i.nomeHash, telefone: tel, nome: i.nome, nomeLimpo: (i.nomeLimpo as string | undefined) ?? null, tipo: i.tipo, cidade: (i.cidade as string | undefined) ?? null, uf: (i.uf as string | undefined) ?? null, regioes: i.regioes, notas: (i.notas as string | undefined) ?? null, origem: i.origem, criadoPor: ator.id });
        criados += 1;
        continue;
      }
      if (tel) achada.telefone = tel;
      achada.nome = i.nome;
      if (i.nomeLimpo !== undefined) achada.nomeLimpo = i.nomeLimpo as string;
      if (!(achada.origem === 'manual' && i.origem === 'nome')) achada.tipo = i.tipo;
      if (i.cidade !== undefined) achada.cidade = i.cidade as string;
      if (i.uf !== undefined) achada.uf = i.uf as string;
      if (i.regioes.length > 0) achada.regioes = i.regioes;
      if (i.notas !== undefined) achada.notas = i.notas as string;
      if (i.origem === 'manual') achada.origem = 'manual';
      atualizados += 1;
    }
    return ok({ ok: true, criados, atualizados });
  }
  if (caminho === 'zapTransporte.listar') {
    x.transporte.chamadas.push({ listar: d });
    const REG: Record<string, string[]> = { N: ['AC', 'AM', 'AP', 'PA', 'RO', 'RR', 'TO'], NE: ['AL', 'BA', 'CE', 'MA', 'PB', 'PE', 'PI', 'RN', 'SE'], CO: ['DF', 'GO', 'MS', 'MT'], SE: ['ES', 'MG', 'RJ', 'SP'], S: ['PR', 'RS', 'SC'] };
    const busca = typeof d.busca === 'string' ? d.busca.toLowerCase() : '';
    const filtradas = x.transporte.linhas.filter((l) => (!d.tipo || l.tipo === d.tipo) && (!d.uf || l.uf === d.uf) && (!d.regiao || (l.uf != null && (REG[d.regiao as string] ?? []).includes(l.uf))) && (!d.interesse || l.regioes.includes(d.interesse as string)) && (!busca || `${l.nome} ${l.cidade ?? ''}`.toLowerCase().includes(busca)));
    const limite = typeof d.limite === 'number' ? d.limite : 50;
    const depois = typeof d.cursor === 'number' ? d.cursor : 0;
    const pagina = filtradas.filter((l) => l.id > depois).slice(0, limite);
    const contagemPorUf: Record<string, number> = {};
    for (const l of filtradas) if (l.uf) contagemPorUf[l.uf] = (contagemPorUf[l.uf] ?? 0) + 1;
    return ok({
      itens: pagina.map((l) => ({ id: l.id, nome: l.nome, nomeLimpo: l.nomeLimpo, telefone: l.telefone, telefoneWhatsapp: comNove(l.telefone), tipo: l.tipo, cidade: l.cidade, uf: l.uf, regioes: l.regioes, notas: l.notas, origem: l.origem, criadoPorNome: `Usuário ${l.criadoPor}`, atualizadoEm: new Date(0), podeEditar: l.criadoPor === ator.id })),
      proximo: filtradas.filter((l) => l.id > depois).length > limite ? pagina[pagina.length - 1]!.id : null,
      total: filtradas.length,
      contagemPorUf,
    });
  }
  if (caminho === 'zapTransporte.remover') {
    x.transporte.chamadas.push({ remover: d });
    if (ator.papel !== 'admin' && ator.papel !== 'manager') return { ok: false, status: 403, code: 'FORBIDDEN', message: 'Acesso restrito' };
    const i = x.transporte.linhas.findIndex((l) => l.id === d.id);
    if (i < 0) return { ok: false, status: 404, code: 'NOT_FOUND', message: 'Registro não encontrado.' };
    x.transporte.linhas.splice(i, 1);
    return ok({ ok: true });
  }
  return { ok: false, status: 404, code: 'NOT_FOUND', message: `procedure ${caminho} desconhecida` };
}
