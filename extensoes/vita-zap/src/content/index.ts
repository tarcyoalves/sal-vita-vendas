// Content script do WhatsApp Web: recebe pedidos do painel lateral e responde.
// Pedidos possíveis: verificar, varrer (só leitura), abrirEColar, limparCaixa, pararObservacao,
// batimento (o painel está vivo), consultarEnvio e lerConversa (só leitura, follow-up). Não existe pedido de "enviar" avulso:
// o envio automático opcional é parte do abrirEColar (envioAutomatico) e mora em envio-humano.ts.

import type { EventoConteudo, PedidoConteudo, RespostaConteudo } from '../shared/mensagens';
import { abrirConversaPorTelefoneSemRecarregar } from './abrir-por-telefone';
import { esperarFimDaLeitura, marcarOcupado } from './ocupacao';
import { diagnosticarRodape } from './envio-humano';
import { lerTelefoneDaConversa } from './buscar-telefone';
import { abrirEColar, colarAnexo, colarNaConversaAberta, consultarEnvio, lerConversa, limparCaixa, pararObservacao, registrarBatimento } from './execucao';
import { ErroSeletor } from './lista';
import { autotesteWhatsApp } from './autoteste';
import { gerarRetrato } from './retrato';
import { iniciarCrm } from './crm';
import { iniciarBarraFormatacao } from './barra-formatacao';
import { extensaoDesligadaNestaAba } from './desligada';
import { avisarUmaVez } from './crm/ui';
import { encontrar } from './selectors';
import { pararVarredura, varrerLista } from './varredura';

declare global {
  interface Window { __vitaZapCarregado?: boolean }
}
// Pode ser injetado de novo pelo painel (aba aberta antes da instalação): registra uma vez só.
const jaCarregado = window.__vitaZapCarregado === true;
window.__vitaZapCarregado = true;

let ocupado = false;

// Diagnóstico para o dono (0.7.64): no DevTools da aba do WhatsApp, escolha o contexto "Vita Zap" e rode __vitaZapDiagnosticoRodape().
(window as unknown as { __vitaZapDiagnosticoRodape?: () => string[] }).__vitaZapDiagnosticoRodape = () => diagnosticarRodape(document);

function emitir(evento: EventoConteudo): void {
  // O painel pode estar fechado: aí não há ouvinte e o Chrome rejeita — ignorar.
  chrome.runtime.sendMessage(evento).catch(() => undefined);
}

function idiomaSuportado(): string | null {
  const lang = document.documentElement.lang?.trim().toLowerCase();
  if (!lang || lang.startsWith('pt')) return null;
  return `O WhatsApp Web está em "${lang}". Use em português: as datas da lista são lidas como dia/mês.`;
}

function verificar(): RespostaConteudo {
  if (!encontrar(document, 'painelLateral')) {
    return { ok: false, codigo: 'nao_pronto', erro: 'WhatsApp Web não carregado (ou sem login). Abra e espere a lista de conversas aparecer.' };
  }
  const avisos: string[] = [];
  if (!encontrar(document, 'caixaBusca')) avisos.push('Caixa de busca não encontrada (seletor caixaBusca).');
  const idioma = idiomaSuportado();
  if (idioma) avisos.push(idioma);
  return { ok: true, avisos };
}

async function tratar(pedido: PedidoConteudo): Promise<RespostaConteudo> {
  registrarBatimento(); // qualquer pedido do painel prova que ele está vivo
  switch (pedido.tipo) {
    case 'batimento':
      return { ok: true };
    case 'diagnosticarRodape':
      return { ok: true, avisos: diagnosticarRodape(document) };
    case 'autoteste': {
      const r = await autotesteWhatsApp(pedido.alvos.slice(0, 3));
      return { ok: true, passos: r.passos, nomesCitados: r.nomesCitados };
    }
    case 'retratoDom':
      return { ok: true, retrato: gerarRetrato(chrome.runtime.getManifest().version) };
    case 'consultarEnvio':
      return consultarEnvio(pedido.nome, pedido.texto, pedido.idsAntes);
    case 'lerConversa':
      return lerConversa(pedido.nome, pedido.conferir === true);
    case 'lerTelefone':
      return lerTelefoneDaConversa(pedido.nome);
    case 'verificar':
      return verificar();
    case 'pararObservacao':
      pararObservacao();
      return { ok: true };
    case 'pararVarredura':
      pararVarredura();
      return { ok: true };
    case 'colarNaConversa':
      return colarNaConversaAberta(pedido.texto, pedido.substituirRascunho === true, pedido.conversa);
    case 'limparCaixa':
      return limparCaixa(pedido.texto);
    case 'varrer': {
      const idioma = idiomaSuportado();
      if (idioma) return { ok: false, codigo: 'seletor', erro: idioma };
      const r = await varrerLista(pedido.termo, (lidas, unicas) => emitir({ tipo: 'vitaZap:progressoVarredura', lidas, unicas }));
      return { ok: true, linhas: r.linhas, avisos: r.avisos };
    }
    case 'abrirPorTelefone':
      return abrirConversaPorTelefoneSemRecarregar(pedido.telefone, pedido.nomeDica);
    case 'colarAnexo':
      return colarAnexo(pedido.nome, pedido.arquivo, pedido.indice, pedido.envioAutomatico === true, emitir);
    case 'abrirEColar':
      // 0.7.90: se a leitura automática do número (Dados do contato) está em curso, ela termina antes de abrir o próximo contato (teto de 8 s).
      await esperarFimDaLeitura(TETO_ESPERA_LEITURA_MS);
      return abrirEColar(pedido.nome, pedido.texto, (texto, textoConfere) =>
        emitir({ tipo: 'vitaZap:envioDetectado', nome: pedido.nome, texto, textoConfere }),
        pedido.envioAutomatico,
        emitir,
        pedido.substituirRascunho === true,
      );
  }
}

/** Quanto o pedido abrirEColar espera uma leitura automática do número em curso. */
const TETO_ESPERA_LEITURA_MS = 8000;

if (!jaCarregado) chrome.runtime.onMessage.addListener((mensagem: PedidoConteudo, remetente, responder: (r: RespostaConteudo) => void) => {
  if (remetente.id !== chrome.runtime.id) return false;
  if (extensaoDesligadaNestaAba() && mensagem.tipo !== 'batimento') {
    responder({ ok: false, codigo: 'nao_pronto', erro: 'O Vita Zap foi desligado nesta aba ("Usar o WhatsApp sem a extensão"). Recarregue o WhatsApp Web e entre no CRM para usar.' });
    return false;
  }
  const longo = mensagem.tipo === 'varrer' || mensagem.tipo === 'abrirEColar' || mensagem.tipo === 'abrirPorTelefone' || mensagem.tipo === 'consultarEnvio' || mensagem.tipo === 'lerConversa' || mensagem.tipo === 'lerTelefone' || mensagem.tipo === 'autoteste' || mensagem.tipo === 'colarNaConversa';
  if (longo && ocupado) {
    responder({ ok: false, codigo: 'ocupado', erro: 'Outra operação ainda está em andamento.' });
    return false;
  }
  if (longo) {
    ocupado = true;
    marcarOcupado(true);
  }
  tratar(mensagem)
    .then(responder)
    .catch((e: unknown) => {
      if (e instanceof ErroSeletor) responder({ ok: false, codigo: 'seletor', erro: e.message });
      else responder({ ok: false, codigo: 'interno', erro: e instanceof Error ? e.message : String(e) });
    })
    .finally(() => {
      if (longo) {
        ocupado = false;
        marcarOcupado(false);
      }
    });
  return true; // resposta assíncrona
});

// CRM dentro do WhatsApp Web (barra de abas, lembretes, notas...). Falha em silêncio.
if (!jaCarregado) iniciarBarraFormatacao();
if (!jaCarregado && !extensaoDesligadaNestaAba()) iniciarCrm().catch((e: unknown) => avisarUmaVez('crm', 'Não consegui iniciar o CRM.', e));

