// "Buscar telefones dos clientes sem número" (0.7.83), lado do WhatsApp Web. SÓ LEITURA: abre a conversa pelo caminho ESTRITO do envio (identidade conferida pelo
// título do cabeçalho, só conversa individual, busca limpa no fim), lê o telefone e, se preciso, abre e FECHA o painel "Dados do contato". Não digita, não cola,
// não mexe na caixa de mensagem e não envia nada. Se não tiver CERTEZA de que a conversa aberta é a do contato, não lê nada e diz por quê.

import { mesmaConversa } from '../shared/abrir-por-telefone';
import type { RespostaConteudo } from '../shared/mensagens';
import { telefoneDoJid, telefoneDoNomeExibido } from '../shared/telefone';
import type { MotivoLeitura } from '../shared/telefone-auto';
import { lerDadosDoContato } from './crm/dados-do-contato';
import { esperar, esperarAte } from './dom';
import { abrirConversaEstrita, classificarConversa, tituloAberto } from './execucao';
import { ErroSeletor } from './lista';
import { encontrarTodos } from './selectors';

const idsDasMensagens = (): string[] => encontrarTodos(document, 'mensagem').map((el) => el.getAttribute('data-id') ?? '').filter(Boolean);

/** Telefone que a própria página já mostra: o nome exibido (contato não salvo) ou o id das mensagens (`...@c.us`). */
export function telefoneDaPagina(nome: string): string | null {
  return telefoneDoNomeExibido(nome) ?? encontrarTodos(document, 'mensagem').map((el) => telefoneDoJid(el.getAttribute('data-id') ?? '')).find((t): t is string => t != null) ?? null;
}

export async function lerTelefoneDaConversa(nome: string): Promise<RespostaConteudo> {
  let abertura;
  try {
    abertura = await abrirConversaEstrita(nome);
  } catch (e) {
    if (e instanceof ErroSeletor) return { ok: false, codigo: 'seletor', erro: e.message };
    throw e;
  }
  if (!abertura.ok) {
    const codigo = ['nao_encontrado', 'ambiguo', 'grupo', 'cabecalho', 'nao_confirmado', 'seletor', 'nao_pronto'].includes(abertura.codigo) ? abertura.codigo : 'cabecalho';
    return { ok: false, codigo: codigo as Extract<RespostaConteudo, { ok: false }>['codigo'], erro: abertura.erro };
  }
  await esperarAte(() => (idsDasMensagens().length > 0 ? true : null), 2500);
  await esperar(500); // deixa as mensagens terminarem de aparecer
  const tipo = classificarConversa(idsDasMensagens(), document, nome, false, true);
  if (tipo === 'grupo') return { ok: false, codigo: 'grupo', erro: `"${nome}" é grupo, comunidade ou lista de transmissão.` };
  if (tipo === 'desconhecido') return { ok: false, codigo: 'nao_confirmado', erro: `Não consegui confirmar que "${nome}" é conversa individual. Não li nada.` };

  const daPagina = telefoneDaPagina(nome);
  if (daPagina) return { ok: true, telefone: daPagina, motivoTelefone: 'ok' };

  const dados = await lerDadosDoContato();
  // A conversa ainda é a do contato? (Se o usuário clicou em outra coisa no meio, o número lido não vale.)
  if (!mesmaConversa(tituloAberto(), nome)) return { ok: false, codigo: 'cabecalho', erro: `A conversa aberta mudou durante a leitura: não guardei o número de "${nome}".` };
  const motivo: MotivoLeitura = dados.telefone ? 'ok' : dados.motivo;
  return { ok: true, ...(dados.telefone ? { telefone: dados.telefone } : {}), motivoTelefone: motivo };
}
