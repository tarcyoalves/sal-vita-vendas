// Autoteste no WhatsApp REAL (0.7.81), SÓ LEITURA: não digita, não cola e não envia nada para ninguém. A única ação na página é ABRIR conversas
// (até 3, escolhidas pelo atendente) pelo mesmo caminho estrito da lista própria e do envio, e voltar à conversa que estava aberta antes.
// Devolve passos com OK/FALHOU e o motivo em português. Os passos 6 e 7 (abas e CRM) são do painel; aqui ficam 1, 2, 3, 4, 5 e 8.

import { passo, textoLeituraDados, type AlvoAutoteste, type PassoAutoteste } from '../shared/autoteste';
import { mesmaConversa } from '../shared/abrir-por-telefone';
import { normalizarTelefone, telefoneDoJid } from '../shared/telefone';
import { limparPreviaDeIcones } from '../shared/previa-icones';
import { abrirConversaDaListaPropria } from './crm/acao-pendente';
import { lerDadosDoContato } from './crm/dados-do-contato';
import { esperarAte } from './dom';
import { diagnosticarRodape } from './envio-humano';
import { classificarConversa, reabrirConversa, tituloAberto } from './execucao';
import { lerLinhaCrm } from './extrair';
import { linhasDaLista } from './lista';
import { encontrar, encontrarTodos } from './selectors';

const MAX_ALVOS = 3;

function estrutura(): PassoAutoteste {
  const falta: string[] = [];
  if (!encontrar(document, 'painelLateral')) falta.push('lista de conversas');
  if (!encontrar(document, 'caixaBusca')) falta.push('caixa de busca');
  const aberta = encontrar(document, 'painelConversa') != null;
  if (aberta) {
    if (!encontrar(document, 'tituloCabecalho') && !tituloAberto()) falta.push('cabeçalho da conversa');
    if (!encontrar(document, 'caixaMensagem')) falta.push('rodapé (caixa de mensagem)');
  }
  if (falta.length > 0) return passo(1, false, `Não encontrei: ${falta.join(', ')}. O layout do WhatsApp Web pode ter mudado.`);
  return passo(1, aberta ? true : 'aviso', aberta ? 'Lista, busca, cabeçalho e rodapé encontrados.' : 'Lista e busca encontradas. Nenhuma conversa estava aberta, então cabeçalho e rodapé não foram conferidos aqui (o passo 3 confere).');
}

function leitura(): { passo: PassoAutoteste; nomes: string[] } {
  const linhas = linhasDaLista()
    .map((el) => lerLinhaCrm(el))
    .filter((l): l is NonNullable<typeof l> => l != null)
    .slice(0, 10);
  if (linhas.length === 0) return { passo: passo(2, false, 'Não consegui ler nenhuma linha da lista (nome, hora e prévia).'), nomes: [] };
  const semNome = linhas.filter((l) => l.nome === '').length;
  const semHora = linhas.filter((l) => !l.rotuloData).length;
  const comIcone = linhas.filter((l) => /(^|\s)(wds-)?ic-/.test(l.previa)).length;
  const grupos = linhas.filter((l) => l.grupo).length;
  const problemas: string[] = [];
  if (semNome) problemas.push(`${semNome} sem nome`);
  if (semHora > linhas.length / 2) problemas.push(`${semHora} sem hora/data reconhecida`);
  if (comIcone) problemas.push(`${comIcone} com nome de ícone na prévia`);
  return {
    nomes: linhas.map((l) => l.nome),
    passo: passo(2, problemas.length === 0, `Li ${linhas.length} linhas (${grupos} grupo(s)). ${problemas.length ? `Problemas: ${problemas.join('; ')}.` : 'Nome, hora e prévia (sem nomes de ícone) lidos.'}`),
  };
}

function telefoneDaConversa(): string | null {
  for (const el of encontrarTodos(document, 'mensagem')) {
    const t = telefoneDoJid(el.getAttribute('data-id') ?? '');
    if (t) return t;
  }
  return null;
}

async function abrirAlvos(alvos: AlvoAutoteste[]): Promise<{ p3: PassoAutoteste; p4: PassoAutoteste }> {
  if (alvos.length === 0) return { p3: passo(3, 'aviso', 'Nenhum contato foi marcado para o teste de abrir conversas.'), p4: passo(4, 'aviso', 'Sem conversas abertas, o telefone não foi conferido.') };
  const antes = tituloAberto();
  // A lista própria da extensão sai da frente durante o teste, como na abertura de verdade.
  const host = document.getElementById('vita-zap-lista');
  const vis = host ? { v: host.style.visibility, p: host.style.pointerEvents } : null;
  if (host) Object.assign(host.style, { visibility: 'hidden', pointerEvents: 'none' });
  const r3: string[] = [];
  const r4: string[] = [];
  let falhou3 = false;
  let falhou4 = false;
  let avisou4 = false;
  try {
    for (const a of alvos.slice(0, MAX_ALVOS)) {
      const r = await abrirConversaDaListaPropria(a.nome, a.telefone ?? null);
      const aberta = tituloAberto();
      if (!r.ok || !(mesmaConversa(aberta, a.nome) || (a.telefone && r.ok))) {
        falhou3 = true;
        r3.push(`${a.nome}: NÃO abriu${r.ok ? '' : ` (${r.erro})`}; a conversa aberta ficou "${aberta ?? 'nenhuma'}"`);
        continue;
      }
      r3.push(`${a.nome}: abriu e o cabeçalho confere`);
      const ids = encontrarTodos(document, 'mensagem').map((el) => el.getAttribute('data-id') ?? '').filter(Boolean);
      if (classificarConversa(ids) === 'grupo') {
        falhou3 = true;
        r3.push(`${a.nome}: é GRUPO (não devia)`);
      }
      await esperarAte(() => encontrarTodos(document, 'mensagem').length > 0, 2500, 150);
      const tel = telefoneDaConversa();
      const esperado = a.telefone ? normalizarTelefone(a.telefone) : null;
      // Nenhum número aparece no relatório: só o que funcionou e, se falhou, o motivo.
      if (!tel) {
        // Normal desde o WhatsApp de 12/2026 (o id das mensagens não traz mais o número): não é aviso; quem decide é o painel Dados do contato, abaixo.
        r4.push(`${a.nome}: o id das mensagens não traz o número (normal no WhatsApp atual)`);
      } else if (esperado && !tel.endsWith(esperado.slice(-8)) && !esperado.endsWith(tel.slice(-8))) {
        falhou4 = true;
        r4.push(`${a.nome}: o telefone lido nas mensagens NÃO é o telefone guardado deste contato`);
      } else r4.push(`${a.nome}: telefone lido do id das mensagens`);
      // 0.7.83: o painel "Dados do contato" (o que o telefone automático e o botão "Buscar telefones" usam quando o id das mensagens não traz o número).
      // Abre e fecha o painel desta conversa, só para ler (se o usuário já o deixou aberto, ele continua aberto).
      const dados = classificarConversa(ids) === 'grupo' ? { telefone: null, motivo: 'grupo' as const } : await lerDadosDoContato();
      if (dados.telefone) r4.push(`${a.nome}: painel Dados do contato: ${textoLeituraDados('ok')}`);
      else {
        avisou4 = true;
        r4.push(`${a.nome}: painel Dados do contato: NÃO leu o número. ${textoLeituraDados(dados.motivo)}`);
      }
    }
    let volta = '';
    if (antes && !mesmaConversa(tituloAberto(), antes)) volta = (await reabrirConversa(antes)) ? ` Voltei à conversa "${antes}".` : ` Não consegui voltar à conversa "${antes}": abra-a você mesmo.`;
    else if (!antes) volta = ' Nenhuma conversa estava aberta antes; a última aberta no teste continua na tela.';
    return {
      p3: passo(3, !falhou3, `${r3.join('; ')}.${volta}`),
      p4: passo(4, falhou4 ? false : avisou4 ? 'aviso' : true, `${r4.join('; ')}.`),
    };
  } finally {
    if (host && vis) Object.assign(host.style, { visibility: vis.v, pointerEvents: vis.p });
  }
}

function rodape(): PassoAutoteste {
  const falta: string[] = [];
  if (!encontrar(document, 'painelConversa')) falta.push('painel da conversa');
  if (!encontrar(document, 'caixaMensagem')) falta.push('caixa de mensagem');
  const botoes = diagnosticarRodape(document);
  if (falta.length > 0) return passo(5, false, `Não encontrei: ${falta.join(', ')}. (Nada foi digitado.)`);
  return passo(5, botoes.length > 0 ? true : 'aviso', botoes.length > 0 ? `Caixa de mensagem e ${botoes.length} botão(ões) do rodapé encontrados. Nada foi digitado.` : 'Caixa de mensagem encontrada, mas nenhum botão no rodapé foi reconhecido. Nada foi digitado.');
}

const caixa = (el: Element) => el.getBoundingClientRect();
const cruza = (a: DOMRect, b: DOMRect) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom && a.width > 0 && a.height > 0 && b.width > 0 && b.height > 0;

function selos(): PassoAutoteste {
  const linhas = linhasDaLista().slice(0, 10);
  let comSelo = 0;
  let medidas = 0;
  let sobrepostos = 0;
  for (const el of linhas) {
    const seloHost = el.querySelector('[data-vita-zap-linha]');
    if (!seloHost) continue;
    comSelo += 1;
    const l = lerLinhaCrm(el);
    if (!l?.previa) continue;
    // O elemento da prévia: a folha de texto cujo texto limpo é a prévia.
    const alvo = [...el.querySelectorAll<HTMLElement>('*')].find((f) => f.children.length === 0 && !seloHost.contains(f) && limparPreviaDeIcones((f.textContent ?? '').trim()) === l.previa);
    if (!alvo) continue;
    // O host do selo tem 0x0 (os selos ficam soltos dentro da sombra dele): mede o que está desenhado lá dentro.
    const desenhados = [...(seloHost.shadowRoot?.querySelectorAll('*') ?? [])].map(caixa).filter((r) => r.width > 0 && r.height > 0);
    const rp = caixa(alvo);
    if (desenhados.length === 0 || rp.width === 0) continue;
    medidas += 1;
    if (desenhados.some((r) => cruza(r, rp))) sobrepostos += 1;
  }
  if (comSelo === 0) return passo(8, 'aviso', 'Nenhuma das 10 linhas visíveis tem selo da extensão (marque uma fase ou etiqueta num contato da lista para medir).');
  if (medidas === 0) return passo(8, 'aviso', `${comSelo} linha(s) com selo, mas não consegui medir as posições.`);
  return passo(8, sobrepostos === 0, sobrepostos === 0 ? `${medidas} linha(s) medidas: nenhum selo cobre a prévia.` : `${sobrepostos} de ${medidas} linha(s) com selo cobrindo a prévia.`);
}

export async function autotesteWhatsApp(alvos: AlvoAutoteste[]): Promise<{ passos: PassoAutoteste[]; nomesCitados: string[] }> {
  const passos: PassoAutoteste[] = [estrutura()];
  const l = leitura();
  passos.push(l.passo);
  const { p3, p4 } = await abrirAlvos(alvos);
  passos.push(p3, p4, rodape(), selos());
  return { passos, nomesCitados: [...alvos.map((a) => a.nome), ...l.nomes] };
}
