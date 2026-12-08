// Service worker: abre o painel lateral ao clicar no ícone e cuida dos lembretes
// (alarmes, notificações e o selo de vencidos). Os ouvintes ficam no topo do arquivo porque o
// Chrome acorda o service worker por eles.
// A lógica da campanha roda no painel (que precisa estar aberto): fechar o painel pausa tudo,
// o que é o comportamento seguro.

import { repoDaCarteira, sincronizarCarteira } from '../shared/carteira-sync';
import { aoAlarmeBackupCrm, backupAposAtualizar, iniciarBackupCrm, ligarBackupCrm } from './backup-crm';
import { iniciarCrm, limparAlarmeSyncAntigo } from './crm-sync';
import { criarAtendenteExterno } from './externo';
import { aoAlarmeHistorico, aoClicarAvisoHistorico, garantirAlarmeHistorico, verificarHistorico } from './historico';
import { aoAlarme, aoClicarNotificacao, sincronizar } from './lembretes';
import { ehPedidoPainelAberto } from '../shared/mensagens';
import { RepositorioLocal, repositorioPadrao, usarServicoCrm } from '../shared/repositorio-local';

// O serviço do CRM Lembretes (rede, fila, sincronização) precisa estar registrado ANTES de qualquer repositorioPadrao().
const servicoCrm = iniciarCrm(new RepositorioLocal(), usarServicoCrm);
// Backup dos dados no CRM, 2x por dia (alarmes 11:45 e 17:45). Único módulo com esses alarmes: background/backup-crm.ts.
const repoPadrao = repositorioPadrao();
ligarBackupCrm({
  servico: servicoCrm,
  repo: repoPadrao,
  // Carteira do CRM (0.7.80): na mesma acordada da janela do backup, sobe o que ficou pendente. Sem login ou sem a Carteira no servidor: nenhuma chamada.
  aoJanela: async () => {
    const repoCarteira = repoDaCarteira(repoPadrao);
    if (repoCarteira) await sincronizarCarteira({ repo: repoCarteira, agora: () => Date.now() }, { motivo: 'janela' });
  },
});

function abrirPainelAoClicarNoIcone(): void {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => undefined);
}

chrome.runtime.onInstalled.addListener((detalhes) => {
  abrirPainelAoClicarNoIcone();
  void garantirAlarmeHistorico().catch(() => undefined);
  void iniciarBackupCrm()
    .then(() => (detalhes.reason === 'update' ? backupAposAtualizar() : undefined)) // 0.7.87: depois de atualizar a extensão, uma cópia no CRM (mesmo teto e regra do hash)
    .catch(() => undefined);
  void limparAlarmeSyncAntigo().catch(() => undefined); // até a 0.5.0 havia um alarme de 5 min que mantinha o banco do CRM ligado
  void sincronizar().catch(() => undefined);
});

chrome.runtime.onStartup.addListener(() => {
  abrirPainelAoClicarNoIcone();
  void garantirAlarmeHistorico().catch(() => undefined);
  void verificarHistorico().catch(() => undefined); // computador desligado às 9h: avisa quando o Chrome abre (no máximo uma vez por dia)
  void iniciarBackupCrm().catch(() => undefined); // computador desligado na janela do backup: recupera quando o Chrome abre
  void sincronizar().catch(() => undefined);
});

// Lembrete criado, concluído, adiado ou apagado (no WhatsApp ou no painel): refaz os alarmes e o selo.
repositorioPadrao().aoMudar((e) => {
  if (e.colecoes.includes('lembretes')) void sincronizar().catch(() => undefined);
});

// Botões "Clientes" e "Conectar ao CRM" da barra superior do WhatsApp: abrem o painel lateral (precisa ser chamado
// direto no ouvinte, enquanto o gesto do usuário ainda vale). Em qual aba o painel abre vem da configuração.
chrome.runtime.onMessage.addListener((msg: unknown, remetente) => {
  if (remetente.id !== chrome.runtime.id || !ehPedidoPainelAberto(msg) || remetente.tab?.id == null) return false;
  chrome.sidePanel.open({ tabId: remetente.tab.id }).catch(() => undefined);
  return false;
});

// Página do CRM (/vita-zap) perguntando "você está instalado?": só origem do CRM e só o ping (ver externo.ts).
chrome.runtime.onMessageExternal.addListener(
  criarAtendenteExterno({
    versao: () => chrome.runtime.getManifest().version,
    conectadoAoCrm: async () => (await repositorioPadrao().conta()).usuario != null,
    temPermissao: async () => chrome.permissions.contains({ origins: [`${(await repositorioPadrao().conta()).baseUrl}/*`] }),
  }),
);

chrome.alarms.onAlarm.addListener((alarme) => {
  // Alarme diário do aviso "histórico sumindo" (v0.7.59) ou alarme de lembrete.
  void aoAlarmeBackupCrm(alarme.name)
    .then((eraDoBackup) => (eraDoBackup ? true : aoAlarmeHistorico(alarme.name)))
    .then((tratado) => (tratado ? undefined : aoAlarme(alarme.name)))
    .catch(() => undefined);
});

chrome.notifications.onClicked.addListener((id) => {
  void aoClicarAvisoHistorico(id)
    .then((era) => (era ? undefined : aoClicarNotificacao(id)))
    .catch(() => undefined);
});

chrome.notifications.onButtonClicked.addListener((id) => {
  void aoClicarNotificacao(id).catch(() => undefined);
});

// O service worker pode ter sido reiniciado pelo Chrome: confere a agenda toda vez que carrega.
void sincronizar().catch(() => undefined);
void garantirAlarmeHistorico().catch(() => undefined);
void iniciarBackupCrm().catch(() => undefined); // service worker reiniciado: alarmes do backup no CRM em dia e recuperação, se for o caso
