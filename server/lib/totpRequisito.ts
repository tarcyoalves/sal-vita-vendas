// Configuração "Exigir dupla verificação para admins" (app_settings, chave abaixo). Nasce DESLIGADA:
// sem linha no banco = desligada. Ligada, o admin sem TOTP só alcança a tela Segurança da conta.
import { eq } from 'drizzle-orm';
import { db } from '../db';
import { appSettings } from '../db/schema';
import { cached, cacheInvalidate } from './cache';

export const CHAVE_EXIGIR_TOTP = 'require_admin_totp';
const CACHE = 'totp:exigir-admins';

export async function exigirTotpParaAdmins(): Promise<boolean> {
  return cached(CACHE, 30_000, async () => {
    const [row] = await db.select({ value: appSettings.value }).from(appSettings).where(eq(appSettings.key, CHAVE_EXIGIR_TOTP));
    return row?.value === 'true';
  });
}

export async function definirExigirTotpParaAdmins(ligado: boolean): Promise<void> {
  await db.insert(appSettings)
    .values({ key: CHAVE_EXIGIR_TOTP, value: String(ligado) })
    .onConflictDoUpdate({ target: appSettings.key, set: { value: String(ligado), updatedAt: new Date() } });
  cacheInvalidate(CACHE);
}
