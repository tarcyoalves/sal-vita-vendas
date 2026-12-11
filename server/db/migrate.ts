import { neon } from '@neondatabase/serverless';
import { hashPassword } from '../auth';
import { readInitialAdminConfig } from './initialAdmin';

const DATABASE_URL = process.env.NEON_DATABASE_URL ?? process.env.DATABASE_URL!;
export const sql = neon(DATABASE_URL);

/**
 * Envolve o bootstrap para que um erro de configuração NÃO derrube a API.
 *
 * A intenção original — nunca recriar uma credencial previsível — é preservada:
 * em caso de erro o bootstrap é PULADO, não completado com um default. O que
 * muda é o alcance da falha: antes uma variável faltando (ex.: alguém define só
 * INITIAL_ADMIN_EMAIL) lançava aqui e levava junto `ensureTablesExist`, ou
 * seja, tirava o CRM inteiro do ar por um problema que só afeta a criação da
 * conta inicial. Agora o erro aparece no log e o resto da aplicação sobe.
 */
async function bootstrapInitialAdminSafe() {
  try {
    await bootstrapInitialAdmin();
  } catch (err) {
    console.error(
      '[bootstrap] administrador inicial NÃO criado —',
      err instanceof Error ? err.message : err,
    );
  }
}

async function bootstrapInitialAdmin() {
  // Config primeiro, banco depois: sem INITIAL_ADMIN_* não há bootstrap nenhum,
  // então nem vale gastar o round-trip. O fast path roda em todo cold start e
  // uma consulta extra ali sai caro no plano free do Neon.
  const config = readInitialAdminConfig(process.env);
  if (!config) return;

  const rows = await sql`SELECT id FROM users WHERE role = 'admin' LIMIT 1`;
  if (rows.length > 0) return;

  const hash = hashPassword(config.password);
  const inserted = await sql`
    INSERT INTO users (name, email, password_hash, role, must_change_password)
    VALUES (${config.name}, ${config.email}, ${hash}, 'admin', true)
    ON CONFLICT (email) DO NOTHING
    RETURNING id
  `;
  if (inserted.length === 0) {
    throw new Error(
      `[bootstrap] ${config.email} já existe, mas não é administrador; promova a conta explicitamente antes de iniciar`,
    );
  }
  console.log(`[bootstrap] administrador inicial criado para ${config.email}; troca de senha obrigatória`);
}

// ── Passo rápido, ANTES da migração longa ───────────────────────────────────
// A migração completa abaixo tem ~175 comandos em sequência (cada um é uma ida ao Neon
// pelo HTTP) e o api/index.ts a abandona aos 20 s. Quando estoura, o que vem depois dos
// primeiros comandos NUNCA chega ao banco: foi assim que `smbi_solicitado_em` e as tabelas
// do Radar ficaram de fora e o faturamento zerou em 28/09 (HANDOFF-HERMES.md, caso N).
//
// Aqui ficam as colunas/tabelas adicionadas recentemente, checadas com UMA consulta ao
// catálogo (barata, sem trava) e criadas só se faltarem. Continue registrando toda coluna
// nova também na migração longa: é ela que cria bancos novos e mantém o teste
// tests/schema-migrations.test.ts verdadeiro.
async function ensureRadarTables() {
  // Radar de Cargas — preenchida por scripts/radar/import-receita.ts (ver schema.ts).
  await sql`
    CREATE TABLE IF NOT EXISTS radar_establishments (
      cnpj            TEXT PRIMARY KEY,
      razao_social    TEXT NOT NULL,
      nome_fantasia   TEXT,
      cnae_principal  TEXT NOT NULL,
      cnaes_alvo      TEXT[] NOT NULL,
      municipio_ibge  INTEGER NOT NULL,
      uf              TEXT NOT NULL,
      endereco        TEXT,
      cep             TEXT,
      telefone1       TEXT,
      telefone2       TEXT,
      email           TEXT,
      porte           TEXT,
      data_inicio     TEXT,
      source_release  TEXT NOT NULL,
      imported_at     TIMESTAMP NOT NULL DEFAULT now()
    )
  `;
  await sql`CREATE INDEX IF NOT EXISTS radar_establishments_municipio_idx
            ON radar_establishments(municipio_ibge)`;
  // Buscador: contar quantas empresas da base usam o mesmo telefone (escritório de
  // contabilidade costuma aparecer em dezenas). Consulta só pelos telefones da página.
  await sql`CREATE INDEX IF NOT EXISTS radar_establishments_telefone1_idx
            ON radar_establishments(telefone1) WHERE telefone1 IS NOT NULL`;
  await sql`CREATE INDEX IF NOT EXISTS radar_establishments_telefone2_idx
            ON radar_establishments(telefone2) WHERE telefone2 IS NOT NULL`;
  await sql`
    CREATE TABLE IF NOT EXISTS radar_enrichment (
      cnpj                  TEXT PRIMARY KEY,
      status                TEXT NOT NULL DEFAULT 'pendente',
      priority              INTEGER NOT NULL DEFAULT 0,
      requested_at          TIMESTAMP NOT NULL DEFAULT now(),
      requested_by_user_id  INTEGER,
      claimed_at            TIMESTAMP,
      finished_at           TIMESTAMP,
      attempts              INTEGER NOT NULL DEFAULT 0,
      result                JSONB,
      error                 TEXT,
      expires_at            TIMESTAMP
    )
  `;
  await sql`
    CREATE TABLE IF NOT EXISTS radar_lead_actions (
      cnpj                  TEXT PRIMARY KEY,
      contacted_at          TIMESTAMP,
      contacted_by_user_id  INTEGER,
      contacted_by_name     TEXT,
      contact_channel       TEXT,
      contact_count         INTEGER NOT NULL DEFAULT 0,
      discarded_at          TIMESTAMP,
      discarded_by_user_id  INTEGER,
      discarded_by_name     TEXT,
      discard_reason        TEXT,
      discard_note          TEXT,
      updated_at            TIMESTAMP NOT NULL DEFAULT now()
    )
  `;
  await sql`
    CREATE TABLE IF NOT EXISTS radar_lead_events (
      id          SERIAL PRIMARY KEY,
      cnpj        TEXT NOT NULL,
      type        TEXT NOT NULL,
      channel     TEXT,
      reason      TEXT,
      note        TEXT,
      task_id     INTEGER,
      user_id     INTEGER NOT NULL,
      user_name   TEXT NOT NULL,
      created_at  TIMESTAMP NOT NULL DEFAULT now()
    )
  `;
  await sql`CREATE INDEX IF NOT EXISTS radar_lead_events_cnpj_idx ON radar_lead_events(cnpj, created_at)`;
  await sql`CREATE INDEX IF NOT EXISTS radar_enrichment_queue_idx
            ON radar_enrichment(status, priority DESC, requested_at)`;
}

// Número interno do pedido (PED-n): coluna + sequência do banco. Backfill uma única vez, na ordem de criação.
// Sem índice único (regra das tabelas do CRM com legado). Idempotente: só roda se a coluna ainda não existe.
async function ensureNumeroCrm() {
  const [r] = (await sql`SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public'
    AND table_name = 'fat_orders' AND column_name = 'numero_crm') AS ok`) as unknown as Array<{ ok: boolean }>;
  if (r?.ok) return;
  await sql`CREATE SEQUENCE IF NOT EXISTS fat_orders_numero_crm_seq`;
  await sql`ALTER TABLE fat_orders ADD COLUMN IF NOT EXISTS numero_crm INTEGER`;
  await sql`UPDATE fat_orders o SET numero_crm = s.n
    FROM (SELECT id, ROW_NUMBER() OVER (ORDER BY criado_em, id) AS n FROM fat_orders WHERE numero_crm IS NULL) s
    WHERE o.id = s.id`;
  await sql`SELECT setval('fat_orders_numero_crm_seq', COALESCE((SELECT MAX(numero_crm) FROM fat_orders), 0) + 1, false)`;
  await sql`ALTER TABLE fat_orders ALTER COLUMN numero_crm SET DEFAULT nextval('fat_orders_numero_crm_seq')`;
}

// Registro de pedido excluído: número interno + resumo do pedido (colunas nulas; linhas antigas ficam sem).
async function ensureDeletionLogSnapshot() {
  const [r] = (await sql`SELECT to_regclass('public.fat_order_deletion_logs') IS NOT NULL AS tabela,
    EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public'
      AND table_name = 'fat_order_deletion_logs' AND column_name = 'pedido_snapshot') AS coluna`) as unknown as Array<{ tabela: boolean; coluna: boolean }>;
  if (!r?.tabela || r.coluna) return;
  await sql`ALTER TABLE fat_order_deletion_logs ADD COLUMN IF NOT EXISTS numero_crm INTEGER`;
  await sql`ALTER TABLE fat_order_deletion_logs ADD COLUMN IF NOT EXISTS pedido_snapshot JSONB`;
}

/** Análise de crédito: tabelas aditivas (sem índice único). Chamada pela rede de segurança e pela migração longa. */
async function ensureCreditTables() {
  await sql`
    CREATE TABLE IF NOT EXISTS credit_reports (
      id                     SERIAL PRIMARY KEY,
      documento              TEXT NOT NULL,
      tipo                   TEXT NOT NULL,
      task_id                INTEGER,
      razao_social           TEXT,
      municipio              TEXT,
      uf                     TEXT,
      provedor               TEXT NOT NULL,
      produto                TEXT NOT NULL,
      consultado_em          TIMESTAMP NOT NULL DEFAULT now(),
      relatorio              JSONB NOT NULL,
      payload_bruto          JSONB,
      veredito               TEXT NOT NULL,
      motivos                JSONB NOT NULL DEFAULT '[]'::jsonb,
      score                  INTEGER,
      custo_reais            DOUBLE PRECISION,
      consultado_por_user_id INTEGER NOT NULL,
      motivo                 TEXT NOT NULL,
      created_at             TIMESTAMP NOT NULL DEFAULT now()
    )
  `;
  await sql`
    CREATE TABLE IF NOT EXISTS credit_report_links (
      id                      SERIAL PRIMARY KEY,
      report_id               INTEGER NOT NULL,
      pedido_id               TEXT NOT NULL,
      vinculado_em            TIMESTAMP NOT NULL DEFAULT now(),
      vinculado_por_user_id   INTEGER,
      origem                  TEXT NOT NULL
    )
  `;
  await sql`CREATE INDEX IF NOT EXISTS credit_report_links_pedido_idx ON credit_report_links(pedido_id)`;
  await sql`CREATE INDEX IF NOT EXISTS credit_report_links_report_idx ON credit_report_links(report_id)`;
  await sql`CREATE INDEX IF NOT EXISTS credit_reports_doc_idx ON credit_reports(documento, consultado_em DESC)`;
  await sql`
    CREATE TABLE IF NOT EXISTS credit_queries (
      id            SERIAL PRIMARY KEY,
      documento     TEXT NOT NULL,
      user_id       INTEGER NOT NULL,
      status        TEXT NOT NULL,
      report_id     INTEGER,
      custo_reais   DOUBLE PRECISION,
      produto       TEXT,
      erro          TEXT,
      iniciado_em   TIMESTAMP NOT NULL DEFAULT now(),
      finalizado_em TIMESTAMP
    )
  `;
  await sql`CREATE INDEX IF NOT EXISTS credit_queries_doc_idx ON credit_queries(documento, iniciado_em DESC)`;
  await sql`CREATE INDEX IF NOT EXISTS credit_queries_status_idx ON credit_queries(status, iniciado_em)`;
  await sql`
    CREATE TABLE IF NOT EXISTS credit_settings (
      id                     INTEGER PRIMARY KEY DEFAULT 1,
      bloqueio_ativo         BOOLEAN NOT NULL DEFAULT FALSE,
      limite_mensal          INTEGER NOT NULL DEFAULT 50,
      teto_por_consulta_reais DOUBLE PRECISION NOT NULL DEFAULT 30,
      atualizado_por_user_id INTEGER,
      atualizado_por_nome    TEXT,
      atualizado_em          TIMESTAMP NOT NULL DEFAULT now()
    )
  `;
}

/** Seletor de consultas (16/10/2026): colunas aditivas em tabelas de crédito que já existem em produção. */
async function ensureCreditColumns() {
  await sql`ALTER TABLE credit_queries ADD COLUMN IF NOT EXISTS produto TEXT`;
  await sql`ALTER TABLE credit_settings ADD COLUMN IF NOT EXISTS teto_por_consulta_reais DOUBLE PRECISION NOT NULL DEFAULT 30`;
}

/** Vita Zap lote 2 (18/11/2026): "não enviar mais" e contato registrado, COMPARTILHADOS pelo time. Só tabelas novas (aditivo). */
async function ensureZapContatos() {
  await sql`
    CREATE TABLE IF NOT EXISTS zap_opt_outs (
      id         SERIAL PRIMARY KEY,
      chave      TEXT NOT NULL,
      telefone   TEXT,
      nome_hash  TEXT NOT NULL,
      nome       TEXT,
      user_id    INTEGER NOT NULL,
      origem     TEXT NOT NULL,
      criado_em  TIMESTAMP NOT NULL DEFAULT now()
    )
  `;
  await sql`CREATE UNIQUE INDEX IF NOT EXISTS zap_opt_outs_chave_uq ON zap_opt_outs(chave)`;
  await sql`CREATE INDEX IF NOT EXISTS zap_opt_outs_telefone_idx ON zap_opt_outs(telefone)`;
  await sql`CREATE INDEX IF NOT EXISTS zap_opt_outs_nome_hash_idx ON zap_opt_outs(nome_hash)`;
  await sql`
    CREATE TABLE IF NOT EXISTS zap_contatos_enviados (
      id         SERIAL PRIMARY KEY,
      chave      TEXT NOT NULL,
      telefone   TEXT,
      nome_hash  TEXT NOT NULL,
      user_id    INTEGER NOT NULL,
      tipo       TEXT NOT NULL,
      enviado_em TIMESTAMP NOT NULL,
      criado_em  TIMESTAMP NOT NULL DEFAULT now()
    )
  `;
  await sql`CREATE UNIQUE INDEX IF NOT EXISTS zap_contatos_enviados_chave_tipo_uq ON zap_contatos_enviados(chave, tipo)`;
  await sql`CREATE INDEX IF NOT EXISTS zap_contatos_enviados_telefone_idx ON zap_contatos_enviados(telefone)`;
  await sql`CREATE INDEX IF NOT EXISTS zap_contatos_enviados_nome_hash_idx ON zap_contatos_enviados(nome_hash)`;
  // Auditoria de quem tirou um contato de "Não enviar mais" (23/11/2026, lote 2 de revisão).
  await sql`
    CREATE TABLE IF NOT EXISTS zap_opt_out_remocoes (
      id                    SERIAL PRIMARY KEY,
      chave                 TEXT NOT NULL,
      telefone              TEXT,
      nome_hash             TEXT NOT NULL,
      marcado_por_user_id   INTEGER NOT NULL,
      removido_por_user_id  INTEGER NOT NULL,
      removido_por_papel    TEXT NOT NULL,
      removido_em           TIMESTAMP NOT NULL DEFAULT now()
    )
  `;
  await sql`CREATE INDEX IF NOT EXISTS zap_opt_out_remocoes_chave_idx ON zap_opt_out_remocoes(chave)`;
}

/** Vita Zap funil (02/12/2026): fase do funil por contato, área separada. Só tabelas novas (aditivo, nunca apaga). */
async function ensureZapFunil() {
  await sql`
    CREATE TABLE IF NOT EXISTS zap_funil (
      id                   SERIAL PRIMARY KEY,
      chave                TEXT NOT NULL,
      telefone             TEXT,
      nome_hash            TEXT NOT NULL,
      nome                 TEXT,
      fase                 TEXT,
      fase_desde           TIMESTAMP NOT NULL DEFAULT now(),
      responsavel_user_id  INTEGER,
      atualizado_em        TIMESTAMP NOT NULL DEFAULT now(),
      atualizado_por       INTEGER,
      criado_em            TIMESTAMP NOT NULL DEFAULT now()
    )
  `;
  await sql`CREATE UNIQUE INDEX IF NOT EXISTS zap_funil_chave_uq ON zap_funil(chave)`;
  await sql`CREATE INDEX IF NOT EXISTS zap_funil_telefone_idx ON zap_funil(telefone)`;
  await sql`CREATE INDEX IF NOT EXISTS zap_funil_nome_hash_idx ON zap_funil(nome_hash)`;
  await sql`CREATE INDEX IF NOT EXISTS zap_funil_resp_atualizado_idx ON zap_funil(responsavel_user_id, atualizado_em)`;
  await sql`
    CREATE TABLE IF NOT EXISTS zap_funil_historico (
      id              SERIAL PRIMARY KEY,
      funil_id        INTEGER NOT NULL,
      tipo            TEXT NOT NULL,
      fase_de         TEXT,
      fase_para       TEXT,
      de_user_id      INTEGER,
      para_user_id    INTEGER,
      obs             TEXT,
      autor_user_id   INTEGER NOT NULL,
      quando          TIMESTAMP NOT NULL DEFAULT now()
    )
  `;
  await sql`CREATE INDEX IF NOT EXISTS zap_funil_historico_funil_idx ON zap_funil_historico(funil_id, quando)`;
  await ensureZapCarteira();
}

/**
 * Carteira do Vita Zap (03/12/2026): colunas ADITIVAS em zap_funil (o contato continua sendo UMA linha, mesma chave e mesmo responsável)
 * e a origem da etiqueta no catálogo `tags`. Nunca apaga nem renomeia nada. O índice por responsável já existe
 * (zap_funil_resp_atualizado_idx começa por responsavel_user_id).
 */
async function ensureZapCarteira() {
  await sql`ALTER TABLE zap_funil ADD COLUMN IF NOT EXISTS etiquetas INTEGER[] NOT NULL DEFAULT '{}'`;
  await sql`ALTER TABLE zap_funil ADD COLUMN IF NOT EXISTS notas JSONB NOT NULL DEFAULT '[]'::jsonb`;
  await sql`ALTER TABLE zap_funil ADD COLUMN IF NOT EXISTS ultima_conversa_em TIMESTAMP`;
  await sql`ALTER TABLE zap_funil ADD COLUMN IF NOT EXISTS task_id INTEGER`;
  await sql`ALTER TABLE zap_funil ADD COLUMN IF NOT EXISTS cidade TEXT`;
  await sql`ALTER TABLE zap_funil ADD COLUMN IF NOT EXISTS uf TEXT`;
  await sql`CREATE INDEX IF NOT EXISTS zap_funil_etiquetas_gin ON zap_funil USING GIN (etiquetas)`;
  await sql`CREATE INDEX IF NOT EXISTS zap_funil_task_idx ON zap_funil(task_id) WHERE task_id IS NOT NULL`;
  await ensureTagsOrigem();
}

async function ensureTagsOrigem() {
  // IF EXISTS: num banco novo a tabela `tags` só nasce na migração longa (que também acrescenta a coluna).
  await sql`ALTER TABLE IF EXISTS tags ADD COLUMN IF NOT EXISTS origem TEXT NOT NULL DEFAULT 'crm'`;
}

/** Vita Zap backup no CRM (03/12/2026): cópias gzip da extensão, partes temporárias e contador diário. Só tabelas novas (aditivo). */
async function ensureZapBackup() {
  await sql`
    CREATE TABLE IF NOT EXISTS zap_backups (
      id                SERIAL PRIMARY KEY,
      user_id           INTEGER NOT NULL,
      criado_em         TIMESTAMP NOT NULL DEFAULT now(),
      tamanho_bytes     INTEGER NOT NULL,
      tamanho_original  INTEGER NOT NULL,
      versao_extensao   TEXT NOT NULL,
      formato           TEXT NOT NULL DEFAULT 'gzip-json-v2',
      sha256            TEXT NOT NULL,
      origem            TEXT NOT NULL DEFAULT 'automatico',
      dados             BYTEA NOT NULL
    )
  `;
  await sql`CREATE INDEX IF NOT EXISTS zap_backups_user_criado_idx ON zap_backups(user_id, criado_em DESC)`;
  await sql`
    CREATE TABLE IF NOT EXISTS zap_backup_partes (
      upload_id     TEXT NOT NULL,
      parte         INTEGER NOT NULL,
      user_id       INTEGER NOT NULL,
      total_partes  INTEGER NOT NULL,
      criado_em     TIMESTAMP NOT NULL DEFAULT now(),
      dados         BYTEA NOT NULL
    )
  `;
  await sql`CREATE UNIQUE INDEX IF NOT EXISTS zap_backup_partes_pk ON zap_backup_partes(upload_id, parte)`;
  await sql`CREATE INDEX IF NOT EXISTS zap_backup_partes_criado_idx ON zap_backup_partes(criado_em)`;
  await sql`
    CREATE TABLE IF NOT EXISTS zap_backup_limite (
      user_id  INTEGER NOT NULL,
      dia      TEXT NOT NULL,
      envios   INTEGER NOT NULL DEFAULT 0
    )
  `;
  await sql`CREATE UNIQUE INDEX IF NOT EXISTS zap_backup_limite_pk ON zap_backup_limite(user_id, dia)`;
}

/** Vita Zap, contrato 0786 (08/12/2026): atividade diária do atendente e base de transportadoras/motoristas. Só tabelas novas (aditivo). */
async function ensureZapAtividadeTransporte() {
  await sql`
    CREATE TABLE IF NOT EXISTS zap_atividade_diaria (
      id                 SERIAL PRIMARY KEY,
      user_id            INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      data               DATE NOT NULL,
      contatos_feitos    INTEGER NOT NULL DEFAULT 0,
      contatos_clientes  INTEGER NOT NULL DEFAULT 0,
      agendamentos       INTEGER NOT NULL DEFAULT 0,
      leads_criados      INTEGER NOT NULL DEFAULT 0,
      fases_movidas      INTEGER NOT NULL DEFAULT 0,
      mensagens_enviadas INTEGER NOT NULL DEFAULT 0,
      versao_extensao    VARCHAR(20),
      atualizado_em      TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `;
  await sql`CREATE UNIQUE INDEX IF NOT EXISTS zap_atividade_diaria_user_data_uq ON zap_atividade_diaria(user_id, data)`;
  await sql`
    CREATE TABLE IF NOT EXISTS zap_transportadores (
      id                SERIAL PRIMARY KEY,
      nome_hash         VARCHAR(128) NOT NULL,
      telefone          VARCHAR(15),
      nome              VARCHAR(200) NOT NULL,
      nome_limpo        VARCHAR(120),
      tipo              VARCHAR(20) NOT NULL,
      cidade            VARCHAR(80),
      uf                CHAR(2),
      regioes           TEXT[] NOT NULL DEFAULT '{}',
      notas             TEXT,
      origem            VARCHAR(10) NOT NULL,
      criado_por        INTEGER REFERENCES users(id) ON DELETE SET NULL,
      criado_em         TIMESTAMPTZ NOT NULL DEFAULT now(),
      atualizado_em     TIMESTAMPTZ NOT NULL DEFAULT now(),
      editado_no_crm_em TIMESTAMPTZ
    )
  `;
  await sql`CREATE INDEX IF NOT EXISTS zap_transportadores_telefone_idx ON zap_transportadores(telefone)`;
  await sql`CREATE INDEX IF NOT EXISTS zap_transportadores_nome_hash_idx ON zap_transportadores(nome_hash)`;
  await sql`CREATE INDEX IF NOT EXISTS zap_transportadores_uf_idx ON zap_transportadores(uf)`;
  await sql`CREATE UNIQUE INDEX IF NOT EXISTS zap_transportadores_telefone_uq ON zap_transportadores(telefone) WHERE telefone IS NOT NULL`;
}

/** Vita Zap Memória Comercial Permanente (LGPD: apenas metadados, sem corpo de mensagem). */
async function ensureZapMemoria() {
  await sql`
    CREATE TABLE IF NOT EXISTS memoria_comercial (
      id                       SERIAL PRIMARY KEY,
      user_id                  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      chave_canonica           TEXT NOT NULL,
      telefone_e164            TEXT,
      nome_exibicao            TEXT,
      nome_normalizado         TEXT,
      task_id                  INTEGER,
      atendente_responsavel_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      ultima_interacao_em      TIMESTAMPTZ,
      ultima_enviada_em        TIMESTAMPTZ,
      ultima_recebida_em       TIMESTAMPTZ,
      ultima_campanha_em       TIMESTAMPTZ,
      ultima_compra_em         TIMESTAMPTZ,
      proximo_agendamento_em   TIMESTAMPTZ,
      opt_out_global           BOOLEAN NOT NULL DEFAULT false,
      nivel_historico          TEXT NOT NULL DEFAULT 'desconhecido',
      origem_principal         TEXT NOT NULL DEFAULT 'sistema',
      confiabilidade           INTEGER NOT NULL DEFAULT 0,
      sincronizado_em          TIMESTAMPTZ NOT NULL DEFAULT now(),
      retencao_ate             TIMESTAMPTZ,
      criado_em                TIMESTAMPTZ NOT NULL DEFAULT now(),
      atualizado_em            TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `;
  await sql`CREATE UNIQUE INDEX IF NOT EXISTS memoria_comercial_user_chave_uq ON memoria_comercial(user_id, chave_canonica)`;
  await sql`CREATE INDEX IF NOT EXISTS memoria_comercial_telefone_idx ON memoria_comercial(telefone_e164)`;
  await sql`CREATE INDEX IF NOT EXISTS memoria_comercial_user_interacao_idx ON memoria_comercial(user_id, ultima_interacao_em)`;
  await sql`CREATE INDEX IF NOT EXISTS memoria_comercial_task_idx ON memoria_comercial(task_id)`;
  await sql`
    CREATE TABLE IF NOT EXISTS memoria_comercial_eventos (
      id              SERIAL PRIMARY KEY,
      memoria_id      INTEGER NOT NULL REFERENCES memoria_comercial(id) ON DELETE CASCADE,
      tipo_evento     TEXT NOT NULL,
      atendente_id    INTEGER REFERENCES users(id) ON DELETE SET NULL,
      origem          TEXT NOT NULL,
      ocorreu_em      TIMESTAMPTZ NOT NULL,
      resumo_objetivo TEXT,
      criado_em       TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `;
  await sql`CREATE INDEX IF NOT EXISTS memoria_comercial_eventos_memoria_ocorreu_idx ON memoria_comercial_eventos(memoria_id, ocorreu_em)`;
  await sql`
    CREATE TABLE IF NOT EXISTS memoria_comercial_auditoria (
      id             SERIAL PRIMARY KEY,
      memoria_id     INTEGER NOT NULL REFERENCES memoria_comercial(id) ON DELETE CASCADE,
      campo_alterado TEXT NOT NULL,
      valor_anterior TEXT,
      valor_novo     TEXT,
      origem         TEXT NOT NULL,
      usuario_id     INTEGER REFERENCES users(id) ON DELETE SET NULL,
      alterado_em    TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `;
  await sql`CREATE INDEX IF NOT EXISTS memoria_comercial_auditoria_memoria_alterado_idx ON memoria_comercial_auditoria(memoria_id, alterado_em)`;
}

/** Contador de tentativas de login compartilhado entre instâncias (23/11/2026, lote 2 de revisão). Só tabela nova (aditivo). */
async function ensureAuthAttempts() {
  await sql`
    CREATE TABLE IF NOT EXISTS auth_attempts (
      chave         TEXT PRIMARY KEY,
      janela_inicio TIMESTAMP NOT NULL,
      tentativas    INTEGER NOT NULL DEFAULT 1
    )
  `;
  await sql`CREATE INDEX IF NOT EXISTS auth_attempts_janela_idx ON auth_attempts(janela_inicio)`;
}

async function ensureRecentSchema() {
  const [cols, reg, robotCols, userCols] = await Promise.all([
    sql`SELECT column_name FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'fat_orders'`,
    sql`SELECT
          to_regclass('public.radar_establishments') IS NOT NULL
          AND to_regclass('public.radar_enrichment') IS NOT NULL
          AND to_regclass('public.radar_lead_actions') IS NOT NULL
          AND to_regclass('public.radar_lead_events') IS NOT NULL AS radar_ok,
          to_regclass('public.smbi_order_events') IS NOT NULL
          AND to_regclass('public.smbi_robot_state') IS NOT NULL AS smbi_ok,
          to_regclass('public.blocked_contacts') IS NOT NULL AS bloq_ok,
          to_regclass('public.smbi_client_registrations') IS NOT NULL AS cadastro_ok,
          to_regclass('public.smbi_client_reg_empresa_cnpj_uq') IS NOT NULL AS cadastro_empresa_ok,
          to_regclass('public.credit_reports') IS NOT NULL
          AND to_regclass('public.credit_queries') IS NOT NULL
          AND to_regclass('public.credit_settings') IS NOT NULL
          AND to_regclass('public.credit_report_links') IS NOT NULL AS credito_ok,
          (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public'
             AND ((table_name = 'credit_queries' AND column_name = 'produto')
               OR (table_name = 'credit_settings' AND column_name = 'teto_por_consulta_reais'))) = 2 AS credito_cols_ok,
          to_regclass('public.zap_opt_outs') IS NOT NULL
          AND to_regclass('public.zap_contatos_enviados') IS NOT NULL
          AND to_regclass('public.zap_opt_out_remocoes') IS NOT NULL AS zap_contatos_ok,
          to_regclass('public.auth_attempts') IS NOT NULL AS auth_attempts_ok,
          to_regclass('public.zap_funil') IS NOT NULL
          AND to_regclass('public.zap_funil_historico') IS NOT NULL
          AND (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'zap_funil'
                 AND column_name IN ('etiquetas', 'notas', 'ultima_conversa_em', 'task_id', 'cidade', 'uf')) = 6
          AND (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'tags'
                 AND column_name = 'origem') = 1 AS zap_funil_ok,
          to_regclass('public.zap_backups') IS NOT NULL
          AND to_regclass('public.zap_backup_partes') IS NOT NULL
          AND to_regclass('public.zap_backup_limite') IS NOT NULL AS zap_backup_ok,
          to_regclass('public.zap_atividade_diaria') IS NOT NULL
          AND to_regclass('public.zap_transportadores') IS NOT NULL AS zap_atv_ok,
          to_regclass('public.memoria_comercial') IS NOT NULL
          AND to_regclass('public.memoria_comercial_eventos') IS NOT NULL
          AND to_regclass('public.memoria_comercial_auditoria') IS NOT NULL AS zap_memoria_ok`,
    sql`SELECT column_name FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'smbi_robot_state'`,
    sql`SELECT column_name FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'users'`,
  ]);

  // fat_orders só é criada pela migração longa; se ainda não existe, não há o que corrigir aqui.
  const have = new Set((cols as unknown as Array<{ column_name: string }>).map((c) => c.column_name));
  if (have.size > 0) {
    if (!have.has('smbi_movsai_id')) await sql`ALTER TABLE fat_orders ADD COLUMN IF NOT EXISTS smbi_movsai_id TEXT`;
    if (!have.has('numero_nfe')) await sql`ALTER TABLE fat_orders ADD COLUMN IF NOT EXISTS numero_nfe TEXT`;
    if (!have.has('numero_cte')) await sql`ALTER TABLE fat_orders ADD COLUMN IF NOT EXISTS numero_cte TEXT`;
    if (!have.has('smbi_condpag_sal_cod')) await sql`ALTER TABLE fat_orders ADD COLUMN IF NOT EXISTS smbi_condpag_sal_cod TEXT`;
    if (!have.has('smbi_condpag_frete_cod')) await sql`ALTER TABLE fat_orders ADD COLUMN IF NOT EXISTS smbi_condpag_frete_cod TEXT`;
    if (!have.has('comissao_comercial_protegida')) await sql`ALTER TABLE fat_orders ADD COLUMN IF NOT EXISTS comissao_comercial_protegida DOUBLE PRECISION`;
    if (!have.has('smbi_solicitado_em')) await sql`ALTER TABLE fat_orders ADD COLUMN IF NOT EXISTS smbi_solicitado_em TEXT`;
    if (!have.has('smbi_solicitado_por')) await sql`ALTER TABLE fat_orders ADD COLUMN IF NOT EXISTS smbi_solicitado_por TEXT`;
    if (!have.has('smbi_estado')) await sql`ALTER TABLE fat_orders ADD COLUMN IF NOT EXISTS smbi_estado TEXT`;
    if (!have.has('smbi_motivo_codigo')) await sql`ALTER TABLE fat_orders ADD COLUMN IF NOT EXISTS smbi_motivo_codigo TEXT`;
    if (!have.has('smbi_motivo_texto')) await sql`ALTER TABLE fat_orders ADD COLUMN IF NOT EXISTS smbi_motivo_texto TEXT`;
    if (!have.has('smbi_tentativa')) await sql`ALTER TABLE fat_orders ADD COLUMN IF NOT EXISTS smbi_tentativa INTEGER`;
    if (!have.has('smbi_atualizado_em')) await sql`ALTER TABLE fat_orders ADD COLUMN IF NOT EXISTS smbi_atualizado_em TEXT`;
    if (!have.has('smbi_conferido_em')) await sql`ALTER TABLE fat_orders ADD COLUMN IF NOT EXISTS smbi_conferido_em TEXT`;
    if (!have.has('atualizado_em')) await sql`ALTER TABLE fat_orders ADD COLUMN IF NOT EXISTS atualizado_em TEXT`;
    if (!have.has('smbi_reserva_token')) await sql`ALTER TABLE fat_orders ADD COLUMN IF NOT EXISTS smbi_reserva_token TEXT`;
    if (!have.has('smbi_reservado_ate')) await sql`ALTER TABLE fat_orders ADD COLUMN IF NOT EXISTS smbi_reservado_ate TEXT`;
    if (!have.has('smbi_espelho_fiscal')) await sql`ALTER TABLE fat_orders ADD COLUMN IF NOT EXISTS smbi_espelho_fiscal JSONB`;
    if (!have.has('smbi_alerta_desconto')) await sql`ALTER TABLE fat_orders ADD COLUMN IF NOT EXISTS smbi_alerta_desconto BOOLEAN NOT NULL DEFAULT FALSE`;
    if (!have.has('smbi_vinculo_estado')) await sql`ALTER TABLE fat_orders ADD COLUMN IF NOT EXISTS smbi_vinculo_estado TEXT`;
    if (!have.has('smbi_vinculo_movsais')) await sql`ALTER TABLE fat_orders ADD COLUMN IF NOT EXISTS smbi_vinculo_movsais JSONB`;
    if (!have.has('smbi_vinculo_por')) await sql`ALTER TABLE fat_orders ADD COLUMN IF NOT EXISTS smbi_vinculo_por TEXT`;
    if (!have.has('smbi_vinculo_em')) await sql`ALTER TABLE fat_orders ADD COLUMN IF NOT EXISTS smbi_vinculo_em TEXT`;
    if (!have.has('smbi_vinculo_resultado')) await sql`ALTER TABLE fat_orders ADD COLUMN IF NOT EXISTS smbi_vinculo_resultado JSONB`;
    // Envio com escolha de empresa: todas NULL, sem default empresarial e sem backfill de pedido legado.
    if (!have.has('smbi_empresa_cnpj')) await sql`ALTER TABLE fat_orders ADD COLUMN IF NOT EXISTS smbi_empresa_cnpj TEXT`;
    if (!have.has('smbi_solicitacao_id')) await sql`ALTER TABLE fat_orders ADD COLUMN IF NOT EXISTS smbi_solicitacao_id TEXT`;
    if (!have.has('smbi_solicitacao_hash')) await sql`ALTER TABLE fat_orders ADD COLUMN IF NOT EXISTS smbi_solicitacao_hash TEXT`;
    if (!have.has('smbi_empresa_travada_em')) await sql`ALTER TABLE fat_orders ADD COLUMN IF NOT EXISTS smbi_empresa_travada_em TEXT`;
    if (!have.has('smbi_escrita_iniciada_em')) await sql`ALTER TABLE fat_orders ADD COLUMN IF NOT EXISTS smbi_escrita_iniciada_em TEXT`;
    if (!have.has('smbi_empresa_origem')) await sql`ALTER TABLE fat_orders ADD COLUMN IF NOT EXISTS smbi_empresa_origem TEXT`;
    if (!have.has('numero_crm')) await ensureNumeroCrm();
    if (!have.has('credito_liberado_por')) await sql`ALTER TABLE fat_orders ADD COLUMN IF NOT EXISTS credito_liberado_por TEXT`;
    if (!have.has('credito_liberado_em')) await sql`ALTER TABLE fat_orders ADD COLUMN IF NOT EXISTS credito_liberado_em TEXT`;
    if (!have.has('credito_liberado_motivo')) await sql`ALTER TABLE fat_orders ADD COLUMN IF NOT EXISTS credito_liberado_motivo TEXT`;
  }
  // Dupla verificação (TOTP): sem estas colunas TODA consulta em users falha (o Drizzle seleciona todas).
  const userHave = new Set((userCols as unknown as Array<{ column_name: string }>).map((c) => c.column_name));
  if (userHave.size > 0) {
    if (!userHave.has('totp_secret_enc')) await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_secret_enc TEXT`;
    if (!userHave.has('totp_enabled_at')) await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_enabled_at TIMESTAMP`;
    if (!userHave.has('totp_recovery_hashes')) await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_recovery_hashes TEXT[] NOT NULL DEFAULT '{}'`;
    if (!userHave.has('totp_last_step')) await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_last_step BIGINT`;
  }
  const creditoOk = (reg as unknown as Array<{ credito_ok: boolean }>)[0]?.credito_ok === true;
  if (!creditoOk) await ensureCreditTables();
  const creditoColsOk = (reg as unknown as Array<{ credito_cols_ok: boolean }>)[0]?.credito_cols_ok === true;
  if (!creditoColsOk) await ensureCreditColumns();
  await ensureDeletionLogSnapshot();
  // Linha do tempo e chave/batimento do robô do SMBI: sem estas tabelas a rota do robô e o painel
  // do faturamento falham. Só cria se faltar (senão seriam 4 idas ao Neon a cada cold start).
  const smbiOk = (reg as unknown as Array<{ smbi_ok: boolean }>)[0]?.smbi_ok === true;
  if (!smbiOk) {
    await sql`
      CREATE TABLE IF NOT EXISTS smbi_order_events (
        id         SERIAL PRIMARY KEY,
        pedido_id  TEXT NOT NULL,
        evento     TEXT NOT NULL,
        dados      JSONB,
        em         TEXT,
        origem     TEXT NOT NULL DEFAULT 'robo',
        por_nome   TEXT,
        criado_em  TIMESTAMP NOT NULL DEFAULT now()
      )
    `;
    await sql`CREATE INDEX IF NOT EXISTS smbi_order_events_pedido_idx ON smbi_order_events(pedido_id, id)`;
    await sql`CREATE UNIQUE INDEX IF NOT EXISTS smbi_order_events_dedupe_idx ON smbi_order_events(pedido_id, evento, em)`;
    await sql`
      CREATE TABLE IF NOT EXISTS smbi_robot_state (
        id                   INTEGER PRIMARY KEY,
        robo_ativo           BOOLEAN NOT NULL DEFAULT FALSE,
        ultimo_heartbeat_em  TEXT,
        versao               TEXT,
        ciclo                INTEGER,
        pendentes            INTEGER,
        pulados              INTEGER,
        criados              INTEGER,
        atualizado_por       TEXT,
        atualizado_em        TEXT,
        cadastro_ativo       BOOLEAN NOT NULL DEFAULT FALSE,
        cadastro_atualizado_por TEXT,
        cadastro_atualizado_em  TEXT,
        multiempresa_ativo      BOOLEAN NOT NULL DEFAULT FALSE,
        multiempresa_atualizado_por TEXT,
        multiempresa_atualizado_em  TEXT
      )
    `;
  }

  // Cadastro assistido (Fase 2): gate (nasce FALSE) + tabela. Só adiciona; nada é ligado aqui.
  const robotHave = new Set((robotCols as unknown as Array<{ column_name: string }>).map((c) => c.column_name));
  if (robotHave.size > 0) {
    if (!robotHave.has('cadastro_ativo')) await sql`ALTER TABLE smbi_robot_state ADD COLUMN IF NOT EXISTS cadastro_ativo BOOLEAN NOT NULL DEFAULT FALSE`;
    if (!robotHave.has('cadastro_atualizado_por')) await sql`ALTER TABLE smbi_robot_state ADD COLUMN IF NOT EXISTS cadastro_atualizado_por TEXT`;
    if (!robotHave.has('cadastro_atualizado_em')) await sql`ALTER TABLE smbi_robot_state ADD COLUMN IF NOT EXISTS cadastro_atualizado_em TEXT`;
    // Gate do envio com escolha de empresa (nasce FALSE; nada é ligado aqui).
    if (!robotHave.has('multiempresa_ativo')) await sql`ALTER TABLE smbi_robot_state ADD COLUMN IF NOT EXISTS multiempresa_ativo BOOLEAN NOT NULL DEFAULT FALSE`;
    if (!robotHave.has('multiempresa_atualizado_por')) await sql`ALTER TABLE smbi_robot_state ADD COLUMN IF NOT EXISTS multiempresa_atualizado_por TEXT`;
    if (!robotHave.has('multiempresa_atualizado_em')) await sql`ALTER TABLE smbi_robot_state ADD COLUMN IF NOT EXISTS multiempresa_atualizado_em TEXT`;
  }
  const cadastroOk = (reg as unknown as Array<{ cadastro_ok: boolean }>)[0]?.cadastro_ok === true;
  if (!cadastroOk) {
    await sql`
      CREATE TABLE IF NOT EXISTS smbi_client_registrations (
        id                      TEXT PRIMARY KEY,
        empresa_cnpj            TEXT NOT NULL DEFAULT '51422900000168',
        cnpj                    TEXT NOT NULL CHECK (cnpj ~ '^[0-9]{14}$'),
        pedido_id               TEXT NOT NULL,
        estado                  TEXT NOT NULL DEFAULT 'PREPARANDO',
        revisao                 INTEGER NOT NULL DEFAULT 1,
        snapshot                JSONB,
        snapshot_hash           TEXT,
        pedido_hash             TEXT,
        contatos                JSONB,
        aprovado_por_id         INTEGER,
        aprovado_por_nome       TEXT,
        aprovado_em             TIMESTAMP,
        aprovacao_expira_em     TIMESTAMP,
        reserva_token           TEXT,
        reservado_ate           TIMESTAMP,
        tentativa_iniciada_em   TIMESTAMP,
        erp_cliente_id          TEXT,
        conferido_em            TIMESTAMP,
        motivo_codigo           TEXT,
        divergencias            JSONB,
        criado_em               TIMESTAMP NOT NULL DEFAULT now(),
        atualizado_em           TIMESTAMP NOT NULL DEFAULT now()
      )
    `;
    await sql`CREATE INDEX IF NOT EXISTS smbi_client_reg_estado_idx ON smbi_client_registrations(estado, criado_em)`;
    await sql`CREATE INDEX IF NOT EXISTS smbi_client_reg_pedido_idx ON smbi_client_registrations(pedido_id)`;
  }
  // Cadastro POR EMPRESA: a unicidade passa de (cnpj) para (empresa_cnpj, cnpj). O DEFAULT da coluna só protege
  // linhas existentes (a tabela está vazia em produção). Ordem: coluna → índice novo → só então solta a restrição antiga.
  const cadastroEmpresaOk = (reg as unknown as Array<{ cadastro_empresa_ok: boolean }>)[0]?.cadastro_empresa_ok === true;
  if (!cadastroEmpresaOk) {
    await sql`ALTER TABLE smbi_client_registrations ADD COLUMN IF NOT EXISTS empresa_cnpj TEXT NOT NULL DEFAULT '51422900000168'`;
    await sql`CREATE UNIQUE INDEX IF NOT EXISTS smbi_client_reg_empresa_cnpj_uq ON smbi_client_registrations(empresa_cnpj, cnpj)`;
    await sql`ALTER TABLE smbi_client_registrations DROP CONSTRAINT IF EXISTS smbi_client_registrations_cnpj_key`;
  }

  // Arquivo dos contatos removidos por e-mail de domínio bloqueado (a limpeza do build grava aqui antes de excluir).
  const bloqOk = (reg as unknown as Array<{ bloq_ok: boolean }>)[0]?.bloq_ok === true;
  if (!bloqOk) {
    await sql`
      CREATE TABLE IF NOT EXISTS blocked_contacts (
        id            SERIAL PRIMARY KEY,
        origem        TEXT NOT NULL,
        origem_id     TEXT NOT NULL,
        email         TEXT,
        domain        TEXT,
        nome          TEXT,
        telefone      TEXT,
        cnpj          TEXT,
        detalhes      JSONB,
        motivo        TEXT NOT NULL DEFAULT 'dominio_bloqueado',
        bloqueado_em  TIMESTAMP NOT NULL DEFAULT now()
      )
    `;
    await sql`CREATE UNIQUE INDEX IF NOT EXISTS blocked_contacts_origem_idx ON blocked_contacts(origem, origem_id)`;
  }

  const radarOk = (reg as unknown as Array<{ radar_ok: boolean }>)[0]?.radar_ok === true;
  if (!radarOk) await ensureRadarTables();

  // Vita Zap lote 2: tabelas NOVAS do "não enviar mais" e do contato registrado (rede de segurança; a migração longa também as cria).
  const zapContatosOk = (reg as unknown as Array<{ zap_contatos_ok: boolean }>)[0]?.zap_contatos_ok === true;
  if (!zapContatosOk) await ensureZapContatos();

  // Contador de tentativas de login (rede de segurança; a migração longa também o cria).
  const authOk = (reg as unknown as Array<{ auth_attempts_ok: boolean }>)[0]?.auth_attempts_ok === true;
  if (!authOk) await ensureAuthAttempts();

  // Funil do Vita Zap (rede de segurança; a migração longa também o cria).
  const funilOk = (reg as unknown as Array<{ zap_funil_ok: boolean }>)[0]?.zap_funil_ok === true;
  if (!funilOk) await ensureZapFunil();

  // Backup da extensão Vita Zap no CRM (rede de segurança; a migração longa também o cria).
  const zapBackupOk = (reg as unknown as Array<{ zap_backup_ok: boolean }>)[0]?.zap_backup_ok === true;
  if (!zapBackupOk) await ensureZapBackup();

  // Atividade diária do Vita Zap e base de transportadoras (rede de segurança; a migração longa também as cria).
  const zapAtvOk = (reg as unknown as Array<{ zap_atv_ok: boolean }>)[0]?.zap_atv_ok === true;
  if (!zapAtvOk) await ensureZapAtividadeTransporte();

  // Memória comercial permanente do Vita Zap (rede de segurança; a migração longa também a cria).
  const zapMemoriaOk = (reg as unknown as Array<{ zap_memoria_ok: boolean }>)[0]?.zap_memoria_ok === true;
  if (!zapMemoriaOk) await ensureZapMemoria();
}

// Bump this whenever the migrations below change to force exactly one re-run
// across all serverless instances. Format: date + optional suffix.
const SCHEMA_VERSION = '2026-12-11a';

export async function ensureTablesExist() {
  // Antes de tudo (e antes do caminho rápido): garante o que foi criado por último.
  try {
    await ensureRecentSchema();
  } catch (err) {
    console.error('[migrate] ensureRecentSchema falhou:', err);
  }

  // Fast path: if the schema marker matches, the DB is already fully migrated.
  // Skip the ~58 idempotent DDL/ALTER/CREATE INDEX round-trips that would
  // otherwise run on EVERY cold start and burn Neon free-tier compute. The
  // cheap daily purges still run to respect the storage limit.
  try {
    const v = await sql`SELECT value FROM schema_meta WHERE key = 'schema_version' LIMIT 1`;
    if ((v as unknown as Array<{ value: string }>)[0]?.value === SCHEMA_VERSION) {
      // These 4 are independent (no shared state) — firing them together instead
      // of sequentially awaiting each one cuts the cold-start critical path from
      // ~4 network round-trips to ~1, since neon-http pays a fresh HTTP+TLS hop
      // per query with no connection reuse.
      await Promise.allSettled([
        sql`DELETE FROM chat_messages WHERE created_at < (((now() AT TIME ZONE 'America/Sao_Paulo')::date)::timestamp AT TIME ZONE 'America/Sao_Paulo') AT TIME ZONE 'UTC'`,
        sql`DELETE FROM work_sessions WHERE status = 'ended' AND ended_at < NOW() - INTERVAL '400 days'`,
        sql`CREATE TABLE IF NOT EXISTS email_template_categories (id SERIAL PRIMARY KEY, name TEXT NOT NULL, sort_order INTEGER NOT NULL DEFAULT 0, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL)`,
        sql`ALTER TABLE email_templates ADD COLUMN IF NOT EXISTS category_ids JSONB`,
      ]);
      await bootstrapInitialAdminSafe();
      return;
    }
  } catch { /* schema_meta missing → fall through and run the full migration */ }

  // Fast probe: if all 5 core tables already exist, skip DDL and go straight to
  // incremental migrations (ALTER TABLE ADD COLUMN IF NOT EXISTS + indexes).
  let skipDDL = false;
  try {
    const probe = await sql`
      SELECT COUNT(*)::int AS cnt FROM information_schema.tables
      WHERE table_schema = 'public'
        AND table_name IN ('users','sellers','tasks','clients','reminders')
    `;
    const found = (probe as unknown as Array<{ cnt: number }>)[0]?.cnt ?? 0;
    if (found === 5) {
      skipDDL = true;
    } else {
      console.log(`[migrate] probe found ${found}/5 core tables — running full DDL`);
    }
  } catch (err) {
    console.log('[migrate] probe failed, running full DDL:', (err as Error).message);
  }

  if (!skipDDL) {
    await sql`
      CREATE TABLE IF NOT EXISTS users (
        id               SERIAL PRIMARY KEY,
        name             TEXT NOT NULL,
        email            TEXT NOT NULL UNIQUE,
        password_hash    TEXT NOT NULL,
        role             TEXT NOT NULL DEFAULT 'user',
        must_change_password BOOLEAN NOT NULL DEFAULT true,
        created_at       TIMESTAMP DEFAULT NOW()
      )
    `;

    await sql`
      CREATE TABLE IF NOT EXISTS sellers (
        id              SERIAL PRIMARY KEY,
        user_id         INTEGER NOT NULL DEFAULT 0,
        name            TEXT NOT NULL,
        email           TEXT NOT NULL,
        phone           TEXT,
        department      TEXT,
        daily_goal      INTEGER NOT NULL DEFAULT 100,
        work_hours_goal INTEGER NOT NULL DEFAULT 8,
        status          TEXT NOT NULL DEFAULT 'active',
        created_at      TIMESTAMP DEFAULT NOW(),
        updated_at      TIMESTAMP DEFAULT NOW()
      )
    `;

    await sql`
      CREATE TABLE IF NOT EXISTS clients (
        id         SERIAL PRIMARY KEY,
        name       TEXT NOT NULL,
        email      TEXT,
        phone      TEXT,
        company    TEXT,
        city       TEXT,
        state      TEXT,
        status     TEXT NOT NULL DEFAULT 'active',
        created_at TIMESTAMP DEFAULT NOW(),
        updated_at TIMESTAMP DEFAULT NOW()
      )
    `;

    await sql`
      CREATE TABLE IF NOT EXISTS tasks (
        id              SERIAL PRIMARY KEY,
        user_id         INTEGER,
        client_id       INTEGER,
        title           TEXT NOT NULL,
        description     TEXT,
        notes           TEXT,
        reminder_date   TIMESTAMP,
        status          TEXT NOT NULL DEFAULT 'pending',
        priority        TEXT NOT NULL DEFAULT 'medium',
        assigned_to     TEXT,
        order_value     NUMERIC(10,2),
        order_id        TEXT,
        last_contacted_at TIMESTAMP,
        created_at      TIMESTAMP DEFAULT NOW(),
        updated_at      TIMESTAMP DEFAULT NOW()
      )
    `;

    await sql`
      CREATE TABLE IF NOT EXISTS reminders (
        id             SERIAL PRIMARY KEY,
        user_id        INTEGER,
        client_name    TEXT NOT NULL,
        client_phone   TEXT,
        notes          TEXT,
        scheduled_date TIMESTAMP NOT NULL,
        status         TEXT NOT NULL DEFAULT 'pending',
        created_at     TIMESTAMP DEFAULT NOW(),
        updated_at     TIMESTAMP DEFAULT NOW()
      )
    `;

    await sql`
      CREATE TABLE IF NOT EXISTS chat_messages (
        id         SERIAL PRIMARY KEY,
        user_id    INTEGER,
        content    TEXT NOT NULL,
        role       TEXT NOT NULL,
        created_at TIMESTAMP DEFAULT NOW()
      )
    `;

    await sql`
      CREATE TABLE IF NOT EXISTS knowledge_documents (
        id         SERIAL PRIMARY KEY,
        user_id    INTEGER,
        title      TEXT NOT NULL,
        content    TEXT NOT NULL,
        category   TEXT,
        file_url   TEXT,
        created_at TIMESTAMP DEFAULT NOW(),
        updated_at TIMESTAMP DEFAULT NOW()
      )
    `;

    await sql`
      CREATE TABLE IF NOT EXISTS work_sessions (
        id               SERIAL PRIMARY KEY,
        user_id          INTEGER NOT NULL,
        started_at       TIMESTAMP NOT NULL DEFAULT NOW(),
        ended_at         TIMESTAMP,
        paused_at        TIMESTAMP,
        total_paused_ms  INTEGER NOT NULL DEFAULT 0,
        status           TEXT NOT NULL DEFAULT 'active',
        daily_goal_hours INTEGER NOT NULL DEFAULT 8,
        created_at       TIMESTAMP DEFAULT NOW()
      )
    `;
  }

  // app_settings: small global key/value toggles (e.g. TV panel on/off)
  await sql`
    CREATE TABLE IF NOT EXISTS app_settings (
      key        TEXT PRIMARY KEY,
      value      TEXT NOT NULL,
      updated_at TIMESTAMP DEFAULT NOW()
    )
  `;

  // tags: admin-curated catalog so attendants pick from a fixed list instead
  // of free-typing tags on tasks
  await sql`
    CREATE TABLE IF NOT EXISTS tags (
      id         SERIAL PRIMARY KEY,
      name       TEXT NOT NULL UNIQUE,
      color      TEXT NOT NULL DEFAULT '#6366f1',
      created_at TIMESTAMP DEFAULT NOW()
    )
  `;
  await sql`ALTER TABLE tags ADD COLUMN IF NOT EXISTS origem TEXT NOT NULL DEFAULT 'crm'`;

  // task_deletion_logs: audit trail for task deletions made by attendants
  await sql`
    CREATE TABLE IF NOT EXISTS task_deletion_logs (
      id                   SERIAL PRIMARY KEY,
      task_id              INTEGER NOT NULL,
      task_title           TEXT NOT NULL,
      task_notes           TEXT,
      deleted_by_user_id   INTEGER NOT NULL,
      deleted_by_name      TEXT NOT NULL,
      reason               TEXT NOT NULL,
      reviewed_by_admin    BOOLEAN NOT NULL DEFAULT false,
      created_at           TIMESTAMP DEFAULT NOW()
    )
  `;
  await sql`CREATE INDEX IF NOT EXISTS task_del_logs_reviewed_idx ON task_deletion_logs(reviewed_by_admin)`;
  await sql`CREATE INDEX IF NOT EXISTS task_del_logs_user_idx     ON task_deletion_logs(deleted_by_user_id)`;

  // ── E-mail Marketing tables (Lembretes CRM) ────────────────────────────────
  await sql`
    CREATE TABLE IF NOT EXISTS email_templates (
      id         SERIAL PRIMARY KEY,
      slug       TEXT NOT NULL UNIQUE,
      name       TEXT NOT NULL,
      subject    TEXT NOT NULL,
      html_body  TEXT NOT NULL,
      active     BOOLEAN NOT NULL DEFAULT true,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL
    )
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS email_campaigns (
      id                  SERIAL PRIMARY KEY,
      name                TEXT NOT NULL,
      subject             TEXT NOT NULL,
      html_body           TEXT NOT NULL,
      status              TEXT NOT NULL DEFAULT 'draft',
      total_recipients    INTEGER NOT NULL DEFAULT 0,
      sent_count          INTEGER NOT NULL DEFAULT 0,
      failed_count        INTEGER NOT NULL DEFAULT 0,
      created_by_user_id  INTEGER NOT NULL,
      created_at          TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL,
      updated_at          TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL
    )
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS email_campaign_recipients (
      id           SERIAL PRIMARY KEY,
      campaign_id  INTEGER NOT NULL,
      email        TEXT NOT NULL,
      name         TEXT,
      reply_to     TEXT,
      task_id      INTEGER,
      status       TEXT NOT NULL DEFAULT 'pending',
      account_key  TEXT,
      message_id   TEXT,
      unsub_token  TEXT NOT NULL,
      error        TEXT,
      sent_at      TIMESTAMP,
      created_at   TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL
    )
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS email_suppressions (
      id         SERIAL PRIMARY KEY,
      email      TEXT NOT NULL UNIQUE,
      reason     TEXT NOT NULL DEFAULT 'unsubscribe',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL
    )
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS email_send_counters (
      id          SERIAL PRIMARY KEY,
      account_key TEXT NOT NULL,
      day         TEXT NOT NULL,
      sent        INTEGER NOT NULL DEFAULT 0
    )
  `;

  await sql`CREATE INDEX IF NOT EXISTS email_recipients_campaign_idx ON email_campaign_recipients(campaign_id, status)`;
  await sql`CREATE UNIQUE INDEX IF NOT EXISTS email_counter_key_day_idx ON email_send_counters(account_key, day)`;

  // ── E-mail Marketing Fase 2 — Sequências, Automações, Tags, Eventos ────────
  await sql`
    CREATE TABLE IF NOT EXISTS email_sequences (
      id         SERIAL PRIMARY KEY,
      name       TEXT NOT NULL,
      description TEXT,
      active     BOOLEAN NOT NULL DEFAULT true,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL
    )
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS email_sequence_steps (
      id          SERIAL PRIMARY KEY,
      sequence_id INTEGER NOT NULL,
      step_order  INTEGER NOT NULL,
      delay_days  INTEGER NOT NULL,
      subject     TEXT NOT NULL,
      html_body   TEXT NOT NULL,
      created_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL
    )
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS email_sequence_enrollments (
      id           SERIAL PRIMARY KEY,
      sequence_id  INTEGER NOT NULL,
      email        TEXT NOT NULL,
      name         TEXT,
      reply_to     TEXT,
      task_id      INTEGER,
      current_step INTEGER NOT NULL DEFAULT 0,
      status       TEXT NOT NULL DEFAULT 'active',
      unsub_token  TEXT NOT NULL,
      enrolled_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL,
      next_send_at TIMESTAMP,
      updated_at   TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL
    )
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS email_sequence_sends (
      id            SERIAL PRIMARY KEY,
      enrollment_id INTEGER NOT NULL,
      step_id       INTEGER NOT NULL,
      status        TEXT NOT NULL DEFAULT 'sent',
      account_key   TEXT,
      message_id    TEXT,
      error         TEXT,
      sent_at       TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL
    )
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS email_events (
      id              SERIAL PRIMARY KEY,
      message_id      TEXT NOT NULL,
      recipient_email TEXT NOT NULL,
      event_type      TEXT NOT NULL,
      created_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL
    )
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS automation_rules (
      id             SERIAL PRIMARY KEY,
      name           TEXT NOT NULL,
      trigger_type   TEXT NOT NULL,
      trigger_config TEXT,
      action_type    TEXT NOT NULL,
      action_config  TEXT NOT NULL,
      active         BOOLEAN NOT NULL DEFAULT true,
      created_at     TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL,
      updated_at     TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL
    )
  `;

  // ── Marketing Lists & Contacts (standalone CSV-imported leads) ──────────────
  await sql`
    CREATE TABLE IF NOT EXISTS marketing_lists (
      id            SERIAL PRIMARY KEY,
      name          TEXT NOT NULL,
      description   TEXT,
      contact_count INTEGER NOT NULL DEFAULT 0,
      created_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL,
      updated_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL
    )
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS marketing_contacts (
      id         SERIAL PRIMARY KEY,
      email      TEXT NOT NULL,
      name       TEXT,
      phone      TEXT,
      company    TEXT,
      city       TEXT,
      state      TEXT,
      list_id    INTEGER,
      tags       TEXT[] NOT NULL DEFAULT '{}',
      source     TEXT NOT NULL DEFAULT 'csv_import',
      status     TEXT NOT NULL DEFAULT 'active',
      notes      TEXT,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL
    )
  `;

  // ── Incremental migrations (always run, idempotent) ───────────────────────
  await sql`ALTER TABLE tasks     ADD COLUMN IF NOT EXISTS assigned_to       TEXT`;
  await sql`ALTER TABLE tasks     ADD COLUMN IF NOT EXISTS order_value        NUMERIC(10,2)`;
  await sql`ALTER TABLE tasks     ADD COLUMN IF NOT EXISTS order_id           TEXT`;
  await sql`ALTER TABLE tasks     ADD COLUMN IF NOT EXISTS last_contacted_at  TIMESTAMP`;
  await sql`ALTER TABLE tasks     ADD COLUMN IF NOT EXISTS email              TEXT`;
  await sql`ALTER TABLE sellers   ADD COLUMN IF NOT EXISTS user_id            INTEGER NOT NULL DEFAULT 0`;
  await sql`ALTER TABLE sellers   ADD COLUMN IF NOT EXISTS work_hours_goal    INTEGER NOT NULL DEFAULT 8`;
  await sql`ALTER TABLE knowledge_documents ADD COLUMN IF NOT EXISTS file_url TEXT`;
  await sql`ALTER TABLE work_sessions ADD COLUMN IF NOT EXISTS daily_goal_hours INTEGER NOT NULL DEFAULT 8`;
  // Declaradas no schema.ts desde o início, mas nunca migradas aqui: produção as tem
  // (criadas à mão/drizzle-kit), um banco novo não teria. Achadas pelo teste
  // tests/schema-migrations.test.ts em 28/09.
  await sql`ALTER TABLE work_sessions ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP NOT NULL DEFAULT now()`;
  await sql`ALTER TABLE tasks ADD COLUMN IF NOT EXISTS reminder_enabled BOOLEAN DEFAULT true`;
  await sql`ALTER TABLE reminders ADD COLUMN IF NOT EXISTS updated_at         TIMESTAMP DEFAULT NOW()`;
  await sql`ALTER TABLE tasks     ADD COLUMN IF NOT EXISTS updated_at         TIMESTAMP DEFAULT NOW()`;
  await sql`ALTER TABLE tasks     ADD COLUMN IF NOT EXISTS converted_at       TIMESTAMP`;
  await sql`ALTER TABLE tasks     ADD COLUMN IF NOT EXISTS contact_count      INTEGER NOT NULL DEFAULT 0`;
  await sql`ALTER TABLE clients   ADD COLUMN IF NOT EXISTS unsubscribed       BOOLEAN NOT NULL DEFAULT false`;
  await sql`ALTER TABLE tasks     ADD COLUMN IF NOT EXISTS tags               TEXT[] NOT NULL DEFAULT '{}'`;
  // Seed from tags already used on tasks, so existing tags keep working as
  // admin-curated entries from the start. Fica DEPOIS do ALTER acima: em banco sem a coluna
  // `tasks.tags` o SELECT quebrava a migração inteira (tests/schema-migrations.test.ts trava a ordem).
  await sql`
    INSERT INTO tags (name)
    SELECT DISTINCT unnest(tags) FROM tasks WHERE array_length(tags, 1) > 0
    ON CONFLICT (name) DO NOTHING
  `;

  // ── Assinatura de e-mail por atendente (E-mail Marketing — Fase 1) ─────────
  await sql`ALTER TABLE sellers   ADD COLUMN IF NOT EXISTS email_signature_html       TEXT`;
  await sql`ALTER TABLE sellers   ADD COLUMN IF NOT EXISTS email_signature_image_url  TEXT`;
  await sql`ALTER TABLE sellers   ADD COLUMN IF NOT EXISTS email_signature_enabled    BOOLEAN NOT NULL DEFAULT true`;
  await sql`ALTER TABLE sellers   ADD COLUMN IF NOT EXISTS email_marketing_enabled   BOOLEAN NOT NULL DEFAULT false`;

  // ── E-mail Marketing Fase 3 — sequências condicionais, recorrentes, lead scoring ──
  await sql`ALTER TABLE email_sequence_steps ADD COLUMN IF NOT EXISTS send_condition TEXT NOT NULL DEFAULT 'always'`;
  await sql`ALTER TABLE email_sequences ADD COLUMN IF NOT EXISTS repeat BOOLEAN NOT NULL DEFAULT FALSE`;
  await sql`ALTER TABLE email_sequences ADD COLUMN IF NOT EXISTS repeat_interval_days INTEGER`;
  await sql`ALTER TABLE email_sequence_enrollments ADD COLUMN IF NOT EXISTS cycle_started_at TIMESTAMP`;
  // Backfill: inscrições antigas usam enrolled_at como base do ciclo.
  await sql`UPDATE email_sequence_enrollments SET cycle_started_at = enrolled_at WHERE cycle_started_at IS NULL`;
  await sql`ALTER TABLE tasks ADD COLUMN IF NOT EXISTS hot_lead BOOLEAN NOT NULL DEFAULT FALSE`;
  await sql`ALTER TABLE tasks ADD COLUMN IF NOT EXISTS last_engagement_at TIMESTAMP`;
  await sql`CREATE INDEX IF NOT EXISTS tasks_hot_lead_idx ON tasks (hot_lead) WHERE hot_lead = TRUE`;
  // Lembrete automático de lead quente (F4): marcador de dedupe (janela de 48h).
  await sql`ALTER TABLE tasks ADD COLUMN IF NOT EXISTS hot_lead_reminder_at TIMESTAMP`;

  // ── Envio duplicado de campanha — claim atômico ('sending') ────────────────
  // processBatch reserva destinatários flipando 'pending' → 'sending' com
  // RETURNING antes de enviar; claimed_at permite reciclar reservas órfãs.
  await sql`ALTER TABLE email_campaign_recipients ADD COLUMN IF NOT EXISTS claimed_at TIMESTAMP`;

  // ── Envio duplicado de sequências — idempotência por índice único ──────────
  // cycle_started_at entra na chave única para que sequências recorrentes
  // (repeat=true) reenviem o mesmo passo em ciclos distintos sem colidir.
  await sql`ALTER TABLE email_sequence_sends ADD COLUMN IF NOT EXISTS cycle_started_at TIMESTAMP`;
  // Backfill: linhas antigas usam o ciclo da inscrição; se a inscrição sumiu,
  // caem para o próprio sent_at (cada linha vira sua própria "chave de ciclo").
  await sql`
    UPDATE email_sequence_sends s
    SET cycle_started_at = e.cycle_started_at
    FROM email_sequence_enrollments e
    WHERE s.enrollment_id = e.id AND s.cycle_started_at IS NULL
  `;
  await sql`UPDATE email_sequence_sends SET cycle_started_at = sent_at WHERE cycle_started_at IS NULL`;
  // Remove duplicatas históricas (mantém o menor id) para o CREATE UNIQUE INDEX
  // não falhar. IS NOT DISTINCT FROM trata NULLs como iguais por segurança.
  await sql`
    DELETE FROM email_sequence_sends a
    USING email_sequence_sends b
    WHERE a.enrollment_id = b.enrollment_id
      AND a.step_id       = b.step_id
      AND a.retry_number  = b.retry_number
      AND a.cycle_started_at IS NOT DISTINCT FROM b.cycle_started_at
      AND a.id > b.id
  `;
  await sql`CREATE UNIQUE INDEX IF NOT EXISTS email_seq_sends_unique_idx
    ON email_sequence_sends(enrollment_id, step_id, retry_number, cycle_started_at)`;

  // ── Reimportação de leads excluídos — CNPJ/telefone normalizados ───────────
  await sql`ALTER TABLE tasks ADD COLUMN IF NOT EXISTS cnpj TEXT`;
  await sql`ALTER TABLE tasks ADD COLUMN IF NOT EXISTS phone TEXT`;
  await sql`ALTER TABLE task_deletion_logs ADD COLUMN IF NOT EXISTS cnpj TEXT`;
  await sql`ALTER TABLE task_deletion_logs ADD COLUMN IF NOT EXISTS phone TEXT`;
  await sql`CREATE INDEX IF NOT EXISTS task_deletion_logs_cnpj_idx  ON task_deletion_logs (cnpj)  WHERE cnpj  IS NOT NULL`;
  await sql`CREATE INDEX IF NOT EXISTS task_deletion_logs_phone_idx ON task_deletion_logs (phone) WHERE phone IS NOT NULL`;

  // ── Disparo Rápido (Broadcast) — envio avulso com lista manual + anexos ────
  // ── Automações — filtro por tags e cancelamento de sequências ──────────────
  await sql`ALTER TABLE automation_rules ADD COLUMN IF NOT EXISTS required_tags TEXT[]`;
  await sql`ALTER TABLE automation_rules ADD COLUMN IF NOT EXISTS excluded_tags TEXT[]`;
  await sql`ALTER TABLE automation_rules ADD COLUMN IF NOT EXISTS cancel_other_sequences BOOLEAN NOT NULL DEFAULT FALSE`;

  await sql`ALTER TABLE email_campaigns ADD COLUMN IF NOT EXISTS is_broadcast BOOLEAN NOT NULL DEFAULT FALSE`;
  await sql`ALTER TABLE email_campaigns ADD COLUMN IF NOT EXISTS attachments  JSONB`;
  await sql`ALTER TABLE email_templates ADD COLUMN IF NOT EXISTS attachments  JSONB`;

  // ── Agendamento de campanhas (E-mail Marketing F4) ─────────────────────────
  // scheduled_at futuro ⇒ status 'scheduled'; o cron diário promove p/ 'sending'
  // quando vence. Index parcial acelera a varredura de agendadas no cron.
  await sql`ALTER TABLE email_campaigns ADD COLUMN IF NOT EXISTS scheduled_at TIMESTAMP`;
  await sql`CREATE INDEX IF NOT EXISTS email_campaigns_scheduled_idx ON email_campaigns (scheduled_at) WHERE status = 'scheduled'`;

  // ── Teste A/B de assunto ────────────────────────────────────────────────────
  // subject_b na campanha + variant ('A'/'B') por destinatário (split 50/50).
  await sql`ALTER TABLE email_campaigns ADD COLUMN IF NOT EXISTS subject_b TEXT`;
  await sql`ALTER TABLE email_campaign_recipients ADD COLUMN IF NOT EXISTS variant TEXT`;

  // ── Controle de frequência (frequency capping) ─────────────────────────────
  // Config global em app_settings (key 'email_freq_cap', valor JSON). Sem tabela
  // nova — o histórico de envio já vive em email_campaign_recipients.sent_at e
  // email_sequence_sends.sent_at, contados por e-mail na janela configurada.

  // ── Restrição de IP por usuário ─────────────────────────────────────────────
  await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS ip_restriction_enabled BOOLEAN NOT NULL DEFAULT FALSE`;
  await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS allowed_ips TEXT[] NOT NULL DEFAULT '{}'`;
  await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS last_login_ip TEXT`;
  await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMP`;
  // ── Dupla verificação (TOTP) do admin — ver server/lib/totp.ts ──────────────
  await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_secret_enc TEXT`;
  await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_enabled_at TIMESTAMP`;
  await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_recovery_hashes TEXT[] NOT NULL DEFAULT '{}'`;
  await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_last_step BIGINT`;

  // ── Confirmação manual de e-mail — só e-mails confirmados entram em disparo ─
  // Default FALSE: todos os e-mails existentes (importados) começam não-confirmados.
  await sql`ALTER TABLE tasks ADD COLUMN IF NOT EXISTS email_confirmed    BOOLEAN NOT NULL DEFAULT FALSE`;
  await sql`ALTER TABLE tasks ADD COLUMN IF NOT EXISTS email_confirmed_at TIMESTAMP`;
  await sql`ALTER TABLE tasks ADD COLUMN IF NOT EXISTS email_confirmed_by TEXT`;
  await sql`CREATE INDEX IF NOT EXISTS tasks_email_confirmed_idx ON tasks (email) WHERE email_confirmed = TRUE`;

  // Backfill: extract the first e-mail found in tasks.notes for tasks that don't have one yet
  await sql`
    UPDATE tasks
    SET email = lower(substring(notes from '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}'))
    WHERE email IS NULL
      AND notes ~* '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}'
  `;

  // ── Recuperação de senha via e-mail ────────────────────────────────────────
  await sql`
    CREATE TABLE IF NOT EXISTS password_reset_tokens (
      id         SERIAL PRIMARY KEY,
      user_id    INTEGER NOT NULL,
      token      TEXT NOT NULL UNIQUE,
      expires_at TIMESTAMP NOT NULL,
      used_at    TIMESTAMP,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL
    )
  `;
  try { await sql`DELETE FROM password_reset_tokens WHERE expires_at < NOW() - INTERVAL '1 day'`; } catch {}

  // ── Indexes ───────────────────────────────────────────────────────────────
  await sql`CREATE INDEX IF NOT EXISTS tasks_user_id_idx        ON tasks(user_id)`;
  await sql`CREATE INDEX IF NOT EXISTS tasks_status_idx         ON tasks(status)`;
  await sql`CREATE INDEX IF NOT EXISTS tasks_reminder_date_idx     ON tasks(reminder_date)`;
  await sql`CREATE INDEX IF NOT EXISTS tasks_last_contacted_at_idx ON tasks(last_contacted_at)`;
  await sql`CREATE INDEX IF NOT EXISTS tasks_email_idx            ON tasks(email)`;
  await sql`CREATE INDEX IF NOT EXISTS work_sessions_user_id_idx   ON work_sessions(user_id)`;
  await sql`CREATE INDEX IF NOT EXISTS work_sessions_status_idx    ON work_sessions(status)`;
  await sql`CREATE INDEX IF NOT EXISTS work_sessions_started_at_idx ON work_sessions(started_at)`;
  await sql`CREATE INDEX IF NOT EXISTS chat_messages_user_id_idx   ON chat_messages(user_id)`;
  // Índices comuns (não únicos, para não falhar com duplicatas já existentes em produção)
  await sql`CREATE INDEX IF NOT EXISTS tasks_created_at_idx        ON tasks(created_at)`;
  await sql`CREATE INDEX IF NOT EXISTS tasks_cnpj_idx              ON tasks(cnpj)`;
  await sql`CREATE INDEX IF NOT EXISTS tasks_phone_idx             ON tasks(phone)`;
  await sql`CREATE INDEX IF NOT EXISTS tasks_client_id_idx         ON tasks(client_id)`;
  await sql`CREATE INDEX IF NOT EXISTS reminders_user_id_idx       ON reminders(user_id)`;
  await sql`CREATE INDEX IF NOT EXISTS email_recipients_task_id_idx ON email_campaign_recipients(task_id)`;
  await sql`CREATE INDEX IF NOT EXISTS email_seq_enroll_task_id_idx ON email_sequence_enrollments(task_id)`;
  await sql`CREATE INDEX IF NOT EXISTS knowledge_docs_user_id_idx  ON knowledge_documents(user_id)`;
  await sql`CREATE INDEX IF NOT EXISTS sellers_status_idx          ON sellers(status)`;
  await sql`CREATE INDEX IF NOT EXISTS sellers_user_id_idx         ON sellers(user_id)`;

  // ── E-mail Marketing Fase 2 indexes ─────────────────────────────────────────
  await sql`CREATE INDEX IF NOT EXISTS tasks_tags_idx ON tasks USING GIN (tags)`;
  await sql`CREATE INDEX IF NOT EXISTS email_seq_steps_seq_idx ON email_sequence_steps(sequence_id, step_order)`;
  await sql`CREATE INDEX IF NOT EXISTS email_seq_enroll_due_idx ON email_sequence_enrollments(status, next_send_at)`;
  // Replaced: allow same email in same sequence from different tasks (different attendants)
  await sql`DROP INDEX IF EXISTS email_seq_enroll_unique_idx`;
  await sql`CREATE UNIQUE INDEX IF NOT EXISTS email_seq_enroll_unique_v2_idx ON email_sequence_enrollments(sequence_id, email, COALESCE(task_id, 0))`;
  await sql`CREATE INDEX IF NOT EXISTS email_seq_sends_enrollment_idx ON email_sequence_sends(enrollment_id)`;
  await sql`CREATE INDEX IF NOT EXISTS email_events_message_idx ON email_events(message_id)`;
  await sql`CREATE INDEX IF NOT EXISTS email_events_created_idx ON email_events(created_at)`;
  await sql`DELETE FROM email_events WHERE id NOT IN (
    SELECT MIN(id) FROM email_events GROUP BY message_id, event_type
  )`;
  await sql`CREATE UNIQUE INDEX IF NOT EXISTS email_events_dedup_idx ON email_events(message_id, event_type)`;
  await sql`CREATE INDEX IF NOT EXISTS tasks_assigned_to_lower_idx ON tasks (lower(assigned_to))`;

  // ── Template categories ────────────────────────────────────────────────────
  await sql`
    CREATE TABLE IF NOT EXISTS email_template_categories (
      id         SERIAL PRIMARY KEY,
      name       TEXT NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL
    )
  `;
  await sql`ALTER TABLE email_templates ADD COLUMN IF NOT EXISTS category_ids JSONB`;
  // Migrate old single category_id to new category_ids array
  try { await sql`UPDATE email_templates SET category_ids = jsonb_build_array(category_id) WHERE category_id IS NOT NULL AND category_ids IS NULL`; } catch {}
  try { await sql`ALTER TABLE email_templates DROP COLUMN IF EXISTS category_id`; } catch {}

  // ── Reenvio condicional (retry if not opened) ─────────────────────────────
  await sql`ALTER TABLE email_sequence_steps ADD COLUMN IF NOT EXISTS retry_if_not_opened BOOLEAN NOT NULL DEFAULT FALSE`;
  await sql`ALTER TABLE email_sequence_steps ADD COLUMN IF NOT EXISTS retry_delay_hours INTEGER NOT NULL DEFAULT 24`;
  await sql`ALTER TABLE email_sequence_steps ADD COLUMN IF NOT EXISTS max_retries INTEGER NOT NULL DEFAULT 1`;
  await sql`ALTER TABLE email_sequence_steps ADD COLUMN IF NOT EXISTS retry_subject TEXT`;
  await sql`ALTER TABLE email_sequence_sends ADD COLUMN IF NOT EXISTS retry_number INTEGER NOT NULL DEFAULT 0`;

  // ── Marketing Lists & Contacts indexes ──────────────────────────────────────
  await sql`ALTER TABLE marketing_contacts ADD COLUMN IF NOT EXISTS list_id INTEGER`;
  await sql`CREATE UNIQUE INDEX IF NOT EXISTS marketing_contacts_email_idx ON marketing_contacts (lower(email))`;
  await sql`CREATE INDEX IF NOT EXISTS marketing_contacts_tags_idx ON marketing_contacts USING GIN (tags)`;
  await sql`CREATE INDEX IF NOT EXISTS marketing_contacts_status_idx ON marketing_contacts (status)`;
  await sql`CREATE INDEX IF NOT EXISTS marketing_contacts_list_idx ON marketing_contacts (list_id) WHERE list_id IS NOT NULL`;

  // ── Faturamento & Comissão (CRM) — migrado do localStorage → Neon ──────────
  // IDs gerados no cliente (text PK). `itens` em jsonb. Datas em text ISO
  // (filtro por mês é feito no cliente). Ver server/routers/faturamento.ts.
  await sql`
    CREATE TABLE IF NOT EXISTS fat_products (
      id                TEXT PRIMARY KEY,
      nome              TEXT NOT NULL,
      peso_unitario_kg  DOUBLE PRECISION NOT NULL DEFAULT 0,
      valor_unitario    DOUBLE PRECISION NOT NULL DEFAULT 0,
      ativo             BOOLEAN NOT NULL DEFAULT true,
      criado_em         TEXT NOT NULL
    )
  `;
  await sql`
    CREATE TABLE IF NOT EXISTS fat_orders (
      id                        TEXT PRIMARY KEY,
      task_id                   INTEGER,
      seller_id                 INTEGER,
      seller_name               TEXT NOT NULL DEFAULT '',
      cliente_nome              TEXT NOT NULL DEFAULT '',
      cnpj                      TEXT NOT NULL DEFAULT '',
      razao_social              TEXT NOT NULL DEFAULT '',
      cidade                    TEXT NOT NULL DEFAULT '',
      uf                        TEXT NOT NULL DEFAULT '',
      status                    TEXT NOT NULL DEFAULT 'estimado',
      comissao_pct              DOUBLE PRECISION NOT NULL DEFAULT 0,
      itens                     JSONB NOT NULL DEFAULT '[]'::jsonb,
      itens_estimado_snapshot   JSONB,
      prazo_pagamento_sal       TEXT NOT NULL DEFAULT '',
      prazo_pagamento_frete     TEXT NOT NULL DEFAULT '',
      valor_frete_por_unidade   DOUBLE PRECISION NOT NULL DEFAULT 0,
      observacoes               TEXT NOT NULL DEFAULT '',
      criado_em                 TEXT NOT NULL,
      faturado_em               TEXT
    )
  `;
  await sql`
    CREATE TABLE IF NOT EXISTS fat_commissions (
      seller_id INTEGER PRIMARY KEY,
      pct       DOUBLE PRECISION NOT NULL DEFAULT 0
    )
  `;
  await sql`CREATE INDEX IF NOT EXISTS fat_orders_seller_idx ON fat_orders(seller_id)`;
  await sql`CREATE INDEX IF NOT EXISTS fat_orders_status_idx ON fat_orders(status)`;
  // faturamento.getAll ordena por criado_em DESC (lista inteira); sem índice vira sort completo a cada abertura.
  await sql`CREATE INDEX IF NOT EXISTS fat_orders_criado_em_idx ON fat_orders(criado_em)`;

  // Auditoria de exclusão de pedidos — motivo obrigatório + snapshot dos dados.
  await sql`
    CREATE TABLE IF NOT EXISTS fat_order_deletion_logs (
      id                  SERIAL PRIMARY KEY,
      pedido_id           TEXT NOT NULL,
      cliente_nome        TEXT NOT NULL DEFAULT '',
      cnpj                TEXT NOT NULL DEFAULT '',
      valor_total         DOUBLE PRECISION NOT NULL DEFAULT 0,
      seller_id           INTEGER,
      seller_name         TEXT NOT NULL DEFAULT '',
      deleted_by_user_id  INTEGER NOT NULL,
      deleted_by_name     TEXT NOT NULL,
      reason              TEXT NOT NULL,
      created_at          TIMESTAMP DEFAULT NOW()
    )
  `;
  await sql`CREATE INDEX IF NOT EXISTS fat_order_deletion_logs_seller_idx ON fat_order_deletion_logs(seller_id)`;
  await ensureDeletionLogSnapshot();

  // ── Pedidos: aprovação do admin, valor pago, comissão/frete por produto ────
  await sql`ALTER TABLE fat_products ADD COLUMN IF NOT EXISTS comissao_fixa_pct DOUBLE PRECISION`;
  await sql`ALTER TABLE fat_products ADD COLUMN IF NOT EXISTS isento_frete BOOLEAN NOT NULL DEFAULT FALSE`;
  await sql`ALTER TABLE fat_orders ADD COLUMN IF NOT EXISTS valor_pago DOUBLE PRECISION NOT NULL DEFAULT 0`;
  await sql`ALTER TABLE fat_orders ADD COLUMN IF NOT EXISTS aprovado_em TEXT`;
  await sql`ALTER TABLE fat_orders ADD COLUMN IF NOT EXISTS aprovado_por TEXT`;
  await sql`ALTER TABLE fat_orders ADD COLUMN IF NOT EXISTS created_by_user_id INTEGER`;
  await sql`ALTER TABLE fat_orders ADD COLUMN IF NOT EXISTS created_by_role TEXT`;
  // Integração SMBI (497ebd6) — as colunas foram declaradas no schema.ts sem migração
  // e todo SELECT em fat_orders passou a falhar (faturamento zerado em 28/09).
  await sql`ALTER TABLE fat_orders ADD COLUMN IF NOT EXISTS smbi_movsai_id TEXT`;
  await sql`ALTER TABLE fat_orders ADD COLUMN IF NOT EXISTS numero_nfe TEXT`;
  await sql`ALTER TABLE fat_orders ADD COLUMN IF NOT EXISTS numero_cte TEXT`;
  await sql`ALTER TABLE fat_orders ADD COLUMN IF NOT EXISTS smbi_condpag_sal_cod TEXT`;
  await sql`ALTER TABLE fat_orders ADD COLUMN IF NOT EXISTS smbi_condpag_frete_cod TEXT`;
  await sql`ALTER TABLE fat_orders ADD COLUMN IF NOT EXISTS comissao_comercial_protegida DOUBLE PRECISION`;
  await sql`ALTER TABLE fat_orders ADD COLUMN IF NOT EXISTS credito_liberado_por TEXT`;
  await sql`ALTER TABLE fat_orders ADD COLUMN IF NOT EXISTS credito_liberado_em TEXT`;
  await sql`ALTER TABLE fat_orders ADD COLUMN IF NOT EXISTS credito_liberado_motivo TEXT`;
  await ensureCreditTables();
  await ensureCreditColumns();
  await sql`ALTER TABLE fat_orders ADD COLUMN IF NOT EXISTS smbi_solicitado_em TEXT`;
  await sql`ALTER TABLE fat_orders ADD COLUMN IF NOT EXISTS smbi_solicitado_por TEXT`;
  await sql`ALTER TABLE fat_orders ADD COLUMN IF NOT EXISTS smbi_estado TEXT`;
  await sql`ALTER TABLE fat_orders ADD COLUMN IF NOT EXISTS smbi_motivo_codigo TEXT`;
  await sql`ALTER TABLE fat_orders ADD COLUMN IF NOT EXISTS smbi_motivo_texto TEXT`;
  await sql`ALTER TABLE fat_orders ADD COLUMN IF NOT EXISTS smbi_tentativa INTEGER`;
  await sql`ALTER TABLE fat_orders ADD COLUMN IF NOT EXISTS smbi_atualizado_em TEXT`;
  await sql`ALTER TABLE fat_orders ADD COLUMN IF NOT EXISTS smbi_conferido_em TEXT`;
  await sql`ALTER TABLE fat_orders ADD COLUMN IF NOT EXISTS atualizado_em TEXT`;
  await sql`ALTER TABLE fat_orders ADD COLUMN IF NOT EXISTS smbi_reserva_token TEXT`;
  await sql`ALTER TABLE fat_orders ADD COLUMN IF NOT EXISTS smbi_reservado_ate TEXT`;
  await sql`ALTER TABLE fat_orders ADD COLUMN IF NOT EXISTS smbi_espelho_fiscal JSONB`;
  await sql`ALTER TABLE fat_orders ADD COLUMN IF NOT EXISTS smbi_alerta_desconto BOOLEAN NOT NULL DEFAULT FALSE`;
  await sql`ALTER TABLE fat_orders ADD COLUMN IF NOT EXISTS smbi_vinculo_estado TEXT`;
  await sql`ALTER TABLE fat_orders ADD COLUMN IF NOT EXISTS smbi_vinculo_movsais JSONB`;
  await sql`ALTER TABLE fat_orders ADD COLUMN IF NOT EXISTS smbi_vinculo_por TEXT`;
  await sql`ALTER TABLE fat_orders ADD COLUMN IF NOT EXISTS smbi_vinculo_em TEXT`;
  await sql`ALTER TABLE fat_orders ADD COLUMN IF NOT EXISTS smbi_vinculo_resultado JSONB`;
  await sql`ALTER TABLE fat_orders ADD COLUMN IF NOT EXISTS smbi_empresa_cnpj TEXT`;
  await sql`ALTER TABLE fat_orders ADD COLUMN IF NOT EXISTS smbi_solicitacao_id TEXT`;
  await sql`ALTER TABLE fat_orders ADD COLUMN IF NOT EXISTS smbi_solicitacao_hash TEXT`;
  await sql`ALTER TABLE fat_orders ADD COLUMN IF NOT EXISTS smbi_empresa_travada_em TEXT`;
  await sql`ALTER TABLE fat_orders ADD COLUMN IF NOT EXISTS smbi_escrita_iniciada_em TEXT`;
  await sql`ALTER TABLE fat_orders ADD COLUMN IF NOT EXISTS smbi_empresa_origem TEXT`;
  await ensureNumeroCrm();
  await sql`
    CREATE TABLE IF NOT EXISTS smbi_order_events (
      id         SERIAL PRIMARY KEY,
      pedido_id  TEXT NOT NULL,
      evento     TEXT NOT NULL,
      dados      JSONB,
      em         TEXT,
      origem     TEXT NOT NULL DEFAULT 'robo',
      por_nome   TEXT,
      criado_em  TIMESTAMP NOT NULL DEFAULT now()
    )
  `;
  await sql`CREATE INDEX IF NOT EXISTS smbi_order_events_pedido_idx ON smbi_order_events(pedido_id, id)`;
  await sql`CREATE UNIQUE INDEX IF NOT EXISTS smbi_order_events_dedupe_idx ON smbi_order_events(pedido_id, evento, em)`;
  await sql`
    CREATE TABLE IF NOT EXISTS blocked_contacts (
      id            SERIAL PRIMARY KEY,
      origem        TEXT NOT NULL,
      origem_id     TEXT NOT NULL,
      email         TEXT,
      domain        TEXT,
      nome          TEXT,
      telefone      TEXT,
      cnpj          TEXT,
      detalhes      JSONB,
      motivo        TEXT NOT NULL DEFAULT 'dominio_bloqueado',
      bloqueado_em  TIMESTAMP NOT NULL DEFAULT now()
    )
  `;
  await sql`CREATE UNIQUE INDEX IF NOT EXISTS blocked_contacts_origem_idx ON blocked_contacts(origem, origem_id)`;
  await sql`
    CREATE TABLE IF NOT EXISTS smbi_robot_state (
      id                   INTEGER PRIMARY KEY,
      robo_ativo           BOOLEAN NOT NULL DEFAULT FALSE,
      ultimo_heartbeat_em  TEXT,
      versao               TEXT,
      ciclo                INTEGER,
      pendentes            INTEGER,
      pulados              INTEGER,
      criados              INTEGER,
      atualizado_por       TEXT,
      atualizado_em        TEXT,
      cadastro_ativo       BOOLEAN NOT NULL DEFAULT FALSE,
      cadastro_atualizado_por TEXT,
      cadastro_atualizado_em  TEXT,
      multiempresa_ativo      BOOLEAN NOT NULL DEFAULT FALSE,
      multiempresa_atualizado_por TEXT,
      multiempresa_atualizado_em  TEXT
    )
  `;
  await sql`ALTER TABLE smbi_robot_state ADD COLUMN IF NOT EXISTS cadastro_ativo BOOLEAN NOT NULL DEFAULT FALSE`;
  await sql`ALTER TABLE smbi_robot_state ADD COLUMN IF NOT EXISTS cadastro_atualizado_por TEXT`;
  await sql`ALTER TABLE smbi_robot_state ADD COLUMN IF NOT EXISTS cadastro_atualizado_em TEXT`;
  await sql`ALTER TABLE smbi_robot_state ADD COLUMN IF NOT EXISTS multiempresa_ativo BOOLEAN NOT NULL DEFAULT FALSE`;
  await sql`ALTER TABLE smbi_robot_state ADD COLUMN IF NOT EXISTS multiempresa_atualizado_por TEXT`;
  await sql`ALTER TABLE smbi_robot_state ADD COLUMN IF NOT EXISTS multiempresa_atualizado_em TEXT`;
  await sql`
    CREATE TABLE IF NOT EXISTS smbi_client_registrations (
      id                      TEXT PRIMARY KEY,
      empresa_cnpj            TEXT NOT NULL DEFAULT '51422900000168',
      cnpj                    TEXT NOT NULL CHECK (cnpj ~ '^[0-9]{14}$'),
      pedido_id               TEXT NOT NULL,
      estado                  TEXT NOT NULL DEFAULT 'PREPARANDO',
      revisao                 INTEGER NOT NULL DEFAULT 1,
      snapshot                JSONB,
      snapshot_hash           TEXT,
      pedido_hash             TEXT,
      contatos                JSONB,
      aprovado_por_id         INTEGER,
      aprovado_por_nome       TEXT,
      aprovado_em             TIMESTAMP,
      aprovacao_expira_em     TIMESTAMP,
      reserva_token           TEXT,
      reservado_ate           TIMESTAMP,
      tentativa_iniciada_em   TIMESTAMP,
      erp_cliente_id          TEXT,
      conferido_em            TIMESTAMP,
      motivo_codigo           TEXT,
      divergencias            JSONB,
      criado_em               TIMESTAMP NOT NULL DEFAULT now(),
      atualizado_em           TIMESTAMP NOT NULL DEFAULT now()
    )
  `;
  await sql`CREATE INDEX IF NOT EXISTS smbi_client_reg_estado_idx ON smbi_client_registrations(estado, criado_em)`;
  await sql`CREATE INDEX IF NOT EXISTS smbi_client_reg_pedido_idx ON smbi_client_registrations(pedido_id)`;
  await sql`ALTER TABLE smbi_client_registrations ADD COLUMN IF NOT EXISTS empresa_cnpj TEXT NOT NULL DEFAULT '51422900000168'`;
  await sql`CREATE UNIQUE INDEX IF NOT EXISTS smbi_client_reg_empresa_cnpj_uq ON smbi_client_registrations(empresa_cnpj, cnpj)`;
  await sql`ALTER TABLE smbi_client_registrations DROP CONSTRAINT IF EXISTS smbi_client_registrations_cnpj_key`;

  // ── Competência da comissão ────────────────────────────────────────────────
  // Pedido fechado num mês e embarcado no seguinte é comissão do mês em que
  // fatura. Antes disso o pipeline usava criado_em e misturava os dois meses.
  await sql`ALTER TABLE fat_orders ADD COLUMN IF NOT EXISTS previsao_faturamento_em TEXT`;
  // Backfill dos pedidos que já existiam: preserva exatamente o mês em que eles
  // apareciam antes desta mudança (criado_em), em vez de inventar uma previsão.
  await sql`UPDATE fat_orders SET previsao_faturamento_em = criado_em WHERE previsao_faturamento_em IS NULL`;
  await sql`CREATE INDEX IF NOT EXISTS fat_orders_pending_approval_idx ON fat_orders(created_by_role) WHERE aprovado_em IS NULL`;

  // SAL MARINHO MOIDO INTEGRAL VITA PREMIUM 10X1 KG: comissão sempre 10%, nunca
  // soma frete — regra de negócio fixa pedida pelo admin, independente de quem vende.
  await sql`
    UPDATE fat_products
    SET comissao_fixa_pct = 10, isento_frete = TRUE
    WHERE nome ILIKE '%VITA PREMIUM%' AND nome ILIKE '%10X1%'
  `;

  // Backfill: pedidos criados no mesmo instante em que o recurso foi ao ar podem
  // ter itens salvos com o navegador ainda mostrando o catálogo antigo (sem
  // comissao_fixa_pct/isento_frete carregados) — o item ficou sem o snapshot da
  // regra do produto. Sincroniza os itens existentes com o produto atual sempre
  // que o produto carregar uma regra fixa, sem mexer em pedidos sem produto ligado.
  await sql`
    UPDATE fat_orders o
    SET itens = sub.novos_itens
    FROM (
      SELECT o2.id, jsonb_agg(
        CASE
          WHEN p.id IS NOT NULL AND (p.comissao_fixa_pct IS NOT NULL OR p.isento_frete)
            THEN item || jsonb_build_object('comissaoFixaPct', p.comissao_fixa_pct, 'isentoFrete', p.isento_frete)
          ELSE item
        END
        ORDER BY ord
      ) AS novos_itens
      FROM fat_orders o2
      CROSS JOIN LATERAL jsonb_array_elements(o2.itens) WITH ORDINALITY AS t(item, ord)
      LEFT JOIN fat_products p ON p.id = item->>'produtoId'
      GROUP BY o2.id
    ) sub
    WHERE o.id = sub.id
      AND EXISTS (
        SELECT 1 FROM jsonb_array_elements(o.itens) AS item2
        JOIN fat_products p2 ON p2.id = item2->>'produtoId'
        WHERE (p2.comissao_fixa_pct IS NOT NULL OR p2.isento_frete)
          AND (item2->>'comissaoFixaPct') IS DISTINCT FROM (p2.comissao_fixa_pct)::text
      )
  `;

  // Tag auto-gerenciada por tasks.confirmEmail/update (ver EMAIL_CONFIRMED_TAG
  // em server/routers/tasks.ts) — precisa existir no catálogo para aparecer no
  // filtro "Filtrar por tag" mesmo antes de qualquer tarefa ter sido confirmada.
  await sql`INSERT INTO tags (name, color) VALUES ('Email Confirmado', '#16a34a') ON CONFLICT (name) DO NOTHING`;

  // ── Catálogo de Documentos (/documentos) ────────────────────────────────
  // Substitui o armazenamento em IndexedDB do navegador, que deixava cada
  // usuário com a sua própria cópia invisível para os demais.
  await sql`
    CREATE TABLE IF NOT EXISTS catalog_documents (
      id                  SERIAL PRIMARY KEY,
      owner_type          TEXT NOT NULL,
      owner_id            TEXT NOT NULL,
      title               TEXT NOT NULL,
      file_name           TEXT,
      file_type           TEXT NOT NULL DEFAULT 'PDF',
      file_size           TEXT,
      content             TEXT NOT NULL,
      uploaded_by_user_id INTEGER,
      uploaded_by_name    TEXT,
      created_at          TIMESTAMP NOT NULL DEFAULT now()
    )
  `;
  await sql`CREATE INDEX IF NOT EXISTS catalog_documents_owner_idx
            ON catalog_documents(owner_type, owner_id)`;
  await sql`
    CREATE TABLE IF NOT EXISTS catalog_specs (
      owner_id            TEXT PRIMARY KEY,
      weight              TEXT,
      granulometry        TEXT,
      solubility          TEXT,
      purity              TEXT,
      storage             TEXT,
      updated_by_user_id  INTEGER,
      updated_by_name     TEXT,
      updated_at          TIMESTAMP NOT NULL DEFAULT now()
    )
  `;
  await sql`
    CREATE TABLE IF NOT EXISTS catalog_images (
      owner_id            TEXT PRIMARY KEY,
      image_url           TEXT NOT NULL,
      updated_by_user_id  INTEGER,
      updated_at          TIMESTAMP NOT NULL DEFAULT now()
    )
  `;

  await ensureRadarTables();
  await ensureZapContatos();
  await ensureAuthAttempts();
  await ensureZapFunil();
  await ensureZapBackup();
  await ensureZapAtividadeTransporte();
  await ensureZapMemoria();

  // Depois do DDL: em banco novo a tabela `users` só existe a partir daqui, e
  // o fast path acima nunca roda na primeira inicialização. Se o bootstrap
  // ficasse só lá, uma instalação limpa jamais ganharia a conta inicial.
  await bootstrapInitialAdminSafe();

  // Record the schema marker so every subsequent cold start takes the fast path
  // at the top of this function instead of re-running the whole battery above.
  try {
    await sql`CREATE TABLE IF NOT EXISTS schema_meta (key TEXT PRIMARY KEY, value TEXT)`;
    await sql`INSERT INTO schema_meta (key, value) VALUES ('schema_version', ${SCHEMA_VERSION})
              ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
  } catch {}

  // Purge old data to stay within Neon free-tier limits (512 MB storage, ~5 GB transfer/month)
  // Chat: só o dia de hoje em São Paulo. CURRENT_DATE (UTC) apagava a conversa depois das 21h BRT;
  // created_at é gravado em UTC, então a meia-noite de SP é convertida de volta para UTC.
  // Chat: keep only today's messages — each session starts fresh, old history wastes storage+transfer
  try { await sql`DELETE FROM chat_messages WHERE created_at < (((now() AT TIME ZONE 'America/Sao_Paulo')::date)::timestamp AT TIME ZONE 'America/Sao_Paulo') AT TIME ZONE 'UTC'`; } catch {}
  // Work sessions: keep last 400 days of ended sessions (preserva relatórios do ano) (o valor real do status é 'ended', não 'completed')
  try { await sql`DELETE FROM work_sessions WHERE status = 'ended' AND ended_at < NOW() - INTERVAL '400 days'`; } catch {}
}
