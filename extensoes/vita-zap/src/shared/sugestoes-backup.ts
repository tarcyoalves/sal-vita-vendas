// Ponte entre as sugestões (configuração do CRM local, em chrome.storage via repositório) e o backup completo (IndexedDB do painel).
// Nenhum acesso direto a chrome.storage: tudo passa pelo repositório. Nada de rede.

import { lerEspelhoSugestoes, salvarEspelhoSugestoes, type Banco } from './banco';
import type { RepositorioContatos } from './repositorio';
import { mesclarSugestoes, normalizarConfigSugestoes, podar, sugestoesDaConfig, type ConfigSugestoes } from './sugestoes';

/**
 * Copia as sugestões de agora para o espelho do backup. Só copia se o dono já mexeu nelas (sem configuração guardada, o backup não
 * leva nada e a restauração não toca nas sugestões).
 */
export async function espelharSugestoes(db: Banco, repo: Pick<RepositorioContatos, 'carregar'>, agora: Date = new Date()): Promise<void> {
  const dados = await repo.carregar(['config']);
  if (dados.config.sugestoes === undefined) return;
  await salvarEspelhoSugestoes(db, podar(sugestoesDaConfig(dados.config), agora));
}

/** Aplica as sugestões de um backup na configuração local (e no espelho). Backup antigo, sem o campo: não faz nada. */
export async function restaurarSugestoes(
  db: Banco,
  repo: Pick<RepositorioContatos, 'carregar' | 'salvarConfig'>,
  doBackup: ConfigSugestoes | undefined,
  modo: 'mesclar' | 'substituir',
): Promise<void> {
  if (!doBackup) return;
  const { config } = await repo.carregar(['config']);
  const novo = mesclarSugestoes(sugestoesDaConfig(config), normalizarConfigSugestoes(doBackup), modo, config.sugestoes !== undefined);
  await repo.salvarConfig({ ...config, sugestoes: novo });
  await salvarEspelhoSugestoes(db, novo);
}

export { lerEspelhoSugestoes };
