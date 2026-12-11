// Ponte entre a memória do contato (IndexedDB, varredura) e o CRM local da extensão (0.7.82). Nada aqui abre conversa, envia mensagem ou fala com a
// rede: só grava no armazenamento local o que a extensão JÁ leu.

import { listarContatos, mudarEstadoRetornos, salvarContatos, type Banco } from '../shared/banco';
import type { MensagemLida } from '../shared/mensagens';
import { chaveContato } from '../shared/nomes';
import { detectarRetornoNasMensagens, registrarSugestao } from '../shared/retorno-sugerido';
import { acharContato, acharNoIndice, criarIndice } from '../shared/crm-contatos';
import { instanteNoFuso } from '../shared/crm-lembretes';
import { chaveDaConversa, ehContatoCliente } from '../shared/crm-regras';
import type { DadosCrm } from '../shared/crm-tipos';
import type { RepositorioContatos } from '../shared/repositorio';
import { hojeNoFuso, type DataIso } from '../shared/datas';
import { saiuDoWhatsapp } from '../shared/memoria-contato';
import { chaveDoTelefone, normalizarTelefone } from '../shared/telefone';

export type RepoMemoria = Pick<RepositorioContatos, 'carregar' | 'registrarContato' | 'registrarVistos'>;

/**
 * Quem saiu do WhatsApp Web não será mais "visto" na lista pelo CRM da extensão (que aprende o último contato só do que a lista mostra). A data que a
 * memória guarda passa para o contato do CRM (só se ele já existe lá e só se a data for mais nova: `registrarUltimoContatoEm` nunca recua). É a data
 * que a Carteira leva ao CRM junto com o resto. Não cria contato.
 */
export async function levarDatasDeQuemSaiuParaOCrm(db: Banco, crm: { repo: Pick<RepositorioContatos, 'registrarVistos'> }): Promise<number> {
  try {
    const itens = (await listarContatos(db))
      .filter((c) => saiuDoWhatsapp(c) && c.ultimaConversa != null)
      .map((c) => ({ ref: { nome: c.nome }, ultimoContatoEm: instanteNoFuso(c.ultimaConversa as string, 12, 0) }));
    if (itens.length === 0) return 0;
    await crm.repo.registrarVistos(itens);
    return itens.length;
  } catch {
    return 0; // a memória já foi gravada: o CRM local fica para a próxima
  }
}

export type DesfechoTelefone = 'guardado' | 'ja-tinha' | 'invalido' | 'de-outro-contato' | 'fora-do-escopo';

/**
 * Um fluxo que JÁ abre a conversa para ler (conferência, Triagem com IA, follow-up, reativação, Pedir à IA, releitura antes do envio) devolveu o telefone
 * da conversa (o JID das mensagens). Guarda no contato que ainda não tem telefone, com origem 'automatico' (mesmo mecanismo da 0.7.80): um telefone lido
 * sozinho NUNCA vincula o lead sem perguntar. Não abre nada. Não mistura registros: se o número já é de OUTRO contato, não grava.
 */
export async function guardarTelefoneLido(repo: RepoMemoria, nome: string, telefone: string | null | undefined): Promise<DesfechoTelefone> {
  const tel = normalizarTelefone(telefone);
  if (!tel || nome.trim() === '') return 'invalido';
  const dados = await repo.carregar(['contatos']);
  const existente = acharContato(dados, { nome });
  if (existente?.telefone) return 'ja-tinha';
  // Mesma regra do telefone automático (0.7.80): só contato "cliente" ou que o atendente já anotou.
  if (!existente && !ehContatoCliente(nome)) return 'fora-do-escopo';
  const chave = chaveDoTelefone(tel);
  if (Object.values(dados.contatos).some((x) => x.id !== existente?.id && x.telefone && chaveDoTelefone(x.telefone) === chave)) return 'de-outro-contato';
  await repo.registrarContato({ nome, telefone: tel });
  return 'guardado';
}

/**
 * 0.7.83: "Buscar telefones dos clientes sem número": o telefone lido da conversa vai para ESTE contato (pelo id, não pelo nome), com origem 'automatico'.
 * Mesmas salvaguardas: nunca sobrescreve telefone que o contato já tem e nunca grava número que já é de OUTRO contato (os dois registros só se unem pelo botão
 * "Vincular" do usuário).
 */
export async function guardarTelefoneDoContato(repo: RepoMemoria, contatoId: string, telefone: string | null | undefined): Promise<DesfechoTelefone> {
  const tel = normalizarTelefone(telefone);
  if (!tel) return 'invalido';
  const dados = await repo.carregar(['contatos']);
  const c = dados.contatos[contatoId];
  if (!c) return 'fora-do-escopo';
  if (c.telefone) return 'ja-tinha';
  const chave = chaveDoTelefone(tel);
  if (Object.values(dados.contatos).some((x) => x.id !== c.id && x.telefone && chaveDoTelefone(x.telefone) === chave)) return 'de-outro-contato';
  await repo.registrarContato({ contatoId: c.id, nome: c.nome, telefone: tel });
  return 'guardado';
}

/**
 * Uma conversa foi lida (por qualquer fluxo que já abre a conversa): procura, só nas mensagens do CLIENTE, um pedido de retorno com prazo ("me procura em
 * dois meses") e guarda como SUGESTÃO de lembrete. Nada é criado nem enviado: a Triagem mostra e o usuário confirma com um clique.
 */
export async function guardarSugestaoDeRetorno(db: Banco, nome: string, mensagens: ReadonlyArray<MensagemLida>, agora: Date = new Date()): Promise<boolean> {
  const achado = detectarRetornoNasMensagens(mensagens, agora);
  if (!achado) return false;
  await mudarEstadoRetornos(db, (e) => registrarSugestao(e, { chave: chaveContato(nome), nome, ...achado }, agora.getTime()));
  return true;
}

const DATA_ISO_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Sincronia local bidirecional (0.7.94): traz para contatos sem data no IndexedDB as datas já conhecidas em `vz.conversas` ou
 * `vz.contatos` (trazidas da Carteira/Funil do CRM). Sem rede e sem alterar contatos que já têm data WhatsApp mais recente.
 */
export async function trazerDatasDoCrmParaMemoria(
  db: Banco,
  crmDados: DadosCrm | null | undefined,
  agora: Date = new Date(),
): Promise<number> {
  if (!crmDados) return 0;
  const existentes = await listarContatos(db);
  if (existentes.length === 0) return 0;
  const indice = criarIndice(crmDados);
  const atualizados = [];

  for (const c of existentes) {
    if (c.pareceGrupo || c.soNumero) continue;
    const conv = crmDados.conversas[chaveDaConversa(c.nome)] ?? crmDados.conversas[c.chave];
    const dataConv: DataIso | null =
      conv?.dataMsg && DATA_ISO_RE.test(conv.dataMsg)
        ? conv.dataMsg
        : conv?.rotuloData
          ? hojeNoFuso(new Date(conv.vistaEm))
          : null;
    const contatoCrm = acharNoIndice(indice, { nome: c.nome });
    const dataCrm: DataIso | null =
      contatoCrm?.ultimoContatoEm != null && Number.isFinite(contatoCrm.ultimoContatoEm) && contatoCrm.ultimoContatoEm > 0
        ? hojeNoFuso(new Date(contatoCrm.ultimoContatoEm))
        : null;

    const melhor = [dataConv, dataCrm].filter((d): d is DataIso => d != null && DATA_ISO_RE.test(d)).sort().at(-1) ?? null;
    if (!melhor) continue;
    if (c.temConversa && c.ultimaConversa && c.ultimaConversa >= melhor) continue;

    atualizados.push({
      ...c,
      temConversa: true,
      ultimaConversa: melhor,
      rotuloData: c.rotuloData ?? melhor,
      ...(dataConv ? {} : { saiuDoWhatsappEm: c.saiuDoWhatsappEm ?? agora.toISOString() }),
    });
  }

  if (atualizados.length === 0) return 0;
  await salvarContatos(db, atualizados, { listaCompleta: false, agora });
  return atualizados.length;
}
