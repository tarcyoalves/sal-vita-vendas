import { pgTable, serial, text, integer, bigint, boolean, timestamp, numeric, jsonb, doublePrecision, uniqueIndex, date, varchar, char, index } from 'drizzle-orm/pg-core';
import type { SmbiEspelhoFiscal, SmbiVinculoResultado } from '../../shared/smbiEstados';
import type { RelatorioCredito } from '../../shared/credito';
import type { CadastroContatos, CadastroDivergencia, CadastroSnapshotV1 } from '../../shared/smbiCadastro';

// Generic key/value store for small global toggles (e.g. TV panel on/off).
export const appSettings = pgTable('app_settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// Admin-curated catalog of tags. Attendants pick from this list when tagging
// tasks, instead of free-typing new tags (avoids duplicates/inconsistent naming).
export const tags = pgTable('tags', {
  id: serial('id').primaryKey(),
  name: text('name').notNull().unique(),
  color: text('color').notNull().default('#6366f1'),
  // 'crm' = criada pelo admin no CRM; 'vitazap' = etiqueta comercial criada pelo atendente na extensão (zapCarteira.criarEtiqueta).
  origem: text('origem').notNull().default('crm'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  role: text('role').notNull().default('user'), // 'admin' | 'user'
  mustChangePassword: boolean('must_change_password').default(false).notNull(),
  ipRestrictionEnabled: boolean('ip_restriction_enabled').default(false).notNull(),
  allowedIps: text('allowed_ips').array().default([]).notNull(),
  // IP/data do último login bem-sucedido — permite ao admin ver o IP real do
  // atendente ao configurar restrição, em vez de adivinhar (login não é bloqueado
  // por restrição de IP, então isso é capturado mesmo se o usuário estiver restrito).
  lastLoginIp: text('last_login_ip'),
  lastLoginAt: timestamp('last_login_at'),
  // Dupla verificação (TOTP) — só admin usa. totp_secret_enc é o segredo CIFRADO (AES-256-GCM, ver
  // server/lib/totp.ts); fica preenchido já durante a ativação, mas a dupla só vale quando
  // totp_enabled_at não é nulo. totp_recovery_hashes guarda HMACs dos códigos de recuperação (nunca o código).
  // totp_last_step é o último passo de 30 s aceito (anti-reuso do mesmo código).
  totpSecretEnc: text('totp_secret_enc'),
  totpEnabledAt: timestamp('totp_enabled_at'),
  totpRecoveryHashes: text('totp_recovery_hashes').array().default([]).notNull(),
  totpLastStep: bigint('totp_last_step', { mode: 'number' }),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const sellers = pgTable('sellers', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').notNull().default(0),
  name: text('name').notNull(),
  email: text('email').notNull(),
  phone: text('phone'),
  department: text('department'),
  dailyGoal: integer('daily_goal').default(100),
  workHoursGoal: integer('work_hours_goal').default(8).notNull(),
  status: text('status').notNull().default('active'),
  // Assinatura de e-mail (E-mail Marketing) — HTML final injetado nas campanhas/sequências.
  // Pode conter um <img> apontando para emailSignatureImageUrl (origem da imagem enviada).
  emailSignatureHtml: text('email_signature_html'),
  emailSignatureImageUrl: text('email_signature_image_url'),
  emailSignatureEnabled: boolean('email_signature_enabled').default(true).notNull(),
  emailMarketingEnabled: boolean('email_marketing_enabled').default(false).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const clients = pgTable('clients', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email'),
  phone: text('phone'),
  company: text('company'),
  city: text('city'),
  state: text('state'),
  status: text('status').notNull().default('active'),
  unsubscribed: boolean('unsubscribed').default(false).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const tasks = pgTable('tasks', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').notNull().default(0),
  clientId: integer('client_id').notNull().default(0),
  title: text('title').notNull(),
  description: text('description'),
  notes: text('notes'),
  email: text('email'),
  tags: text('tags').array().default([]).notNull(),
  reminderDate: timestamp('reminder_date'),
  reminderEnabled: boolean('reminder_enabled').default(true),
  status: text('status').notNull().default('pending'),
  priority: text('priority').notNull().default('medium'),
  assignedTo: text('assigned_to'),
  lastContactedAt: timestamp('last_contacted_at'),
  // Lead → cliente ativo: marcado manualmente pelo atendente quando o contato vira venda.
  // Lembretes continuam recorrentes (não "concluem"); isto é um marco de conversão, não de status.
  convertedAt: timestamp('converted_at'),
  // Conta contatos reais (notas relevantes salvas) — usado para medir "quantos contatos até converter"
  contactCount: integer('contact_count').notNull().default(0),
  // Valor da venda quando o lead é convertido em cliente ativo (ticket médio, faturamento)
  orderValue: numeric('order_value', { precision: 10, scale: 2 }),
  orderId: text('order_id'),
  // E-mail Marketing Fase 3 — lead scoring: marcado quando o lead clica em algum
  // e-mail de campanha/sequência (sinal forte de interesse).
  hotLead: boolean('hot_lead').notNull().default(false),
  lastEngagementAt: timestamp('last_engagement_at'),
  // E-mail Marketing F4 — lembrete de lead quente para o atendente. Marcador de
  // dedupe: só cria/renova um lembrete de clique a cada 48h por tarefa.
  hotLeadReminderAt: timestamp('hot_lead_reminder_at'),
  // Identificadores normalizados (somente dígitos) usados para detectar reimportação
  // de leads já excluídos — ver task_deletion_logs.
  cnpj: text('cnpj'),
  phone: text('phone'),
  // Confirmação manual do e-mail: só e-mails confirmados pelo atendente entram em
  // qualquer disparo (campanhas, sequências, automações). E-mails importados começam
  // como não-confirmados; digitar/editar o e-mail à mão confirma automaticamente.
  emailConfirmed: boolean('email_confirmed').notNull().default(false),
  emailConfirmedAt: timestamp('email_confirmed_at'),
  emailConfirmedBy: text('email_confirmed_by'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const reminders = pgTable('reminders', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').notNull(),
  clientName: text('client_name').notNull(),
  clientPhone: text('client_phone'),
  notes: text('notes'),
  scheduledDate: timestamp('scheduled_date').notNull(),
  status: text('status').notNull().default('pending'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const chatMessages = pgTable('chat_messages', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').notNull(),
  content: text('content').notNull(),
  role: text('role').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const knowledgeDocuments = pgTable('knowledge_documents', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').notNull(),
  title: text('title').notNull(),
  content: text('content').notNull(),
  category: text('category'),
  fileUrl: text('file_url'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const workSessions = pgTable('work_sessions', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').notNull(),
  startedAt: timestamp('started_at').defaultNow().notNull(),
  endedAt: timestamp('ended_at'),
  pausedAt: timestamp('paused_at'),
  totalPausedMs: integer('total_paused_ms').default(0).notNull(),
  status: text('status').notNull().default('active'), // active | paused | ended
  dailyGoalHours: integer('daily_goal_hours').default(8).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const siteOrders = pgTable('site_orders', {
  id: serial('id').primaryKey(),
  customerName: text('customer_name').notNull(),
  customerPhone: text('customer_phone').notNull(),
  customerEmail: text('customer_email'),
  customerCpf: text('customer_cpf'),
  postalCode: text('postal_code').notNull(),
  address: text('address').notNull(),
  number: text('number').notNull(),
  complement: text('complement'),
  neighborhood: text('neighborhood').notNull(),
  city: text('city').notNull(),
  state: text('state').notNull(),
  quantity: integer('quantity').notNull().default(1),
  product: text('product').notNull().default('Sal Marinho Integral 1kg'),
  unitPrice: text('unit_price').notNull().default('29.90'),
  shippingServiceId: text('shipping_service_id'),
  shippingServiceName: text('shipping_service_name'),
  shippingPrice: text('shipping_price'),
  totalPrice: text('total_price'),
  status: text('status').notNull().default('pending'),
  paymentStatus: text('payment_status').notNull().default('awaiting'),
  meOrderId: text('me_order_id'),
  meLabelUrl: text('me_label_url'),
  trackingCode: text('tracking_code'),
  mpPreferenceId: text('mp_preference_id'),
  mpPaymentId: text('mp_payment_id'),
  notes: text('notes'),
  couponCode: text('coupon_code'),
  couponDiscount: text('coupon_discount'),
  unpaidFollowupSentAt: timestamp('unpaid_followup_sent_at'),
  // Marketing attribution (captured from the landing URL) so we know which ad
  // drove each sale, and to feed Meta CAPI with click/source data.
  utmSource: text('utm_source'),
  utmMedium: text('utm_medium'),
  utmCampaign: text('utm_campaign'),
  utmContent: text('utm_content'),
  utmTerm: text('utm_term'),
  fbclid: text('fbclid'),
  // Meta CAPI match quality: client signals captured at order creation.
  clientIp: text('client_ip'),
  clientUa: text('client_ua'),
  fbp: text('fbp'),
  fbc: text('fbc'),
  // Reorder reminder (retention): set when the ~45-day "buy again" nudge is sent.
  reorderRemindedAt: timestamp('reorder_reminded_at'),
  // Opaque per-order secret used to authorize tracking/payment without exposing
  // customer data to ID enumeration. Orders created before this column exists
  // are null — those still fall back to full-phone verification.
  trackToken: text('track_token'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const abandonedCarts = pgTable('abandoned_carts', {
  id: serial('id').primaryKey(),
  customerName: text('customer_name').notNull(),
  customerPhone: text('customer_phone').notNull().unique(),
  customerEmail: text('customer_email'),
  postalCode: text('postal_code'),
  quantity: integer('quantity').default(1),
  stepReached: integer('step_reached').default(1), // 1=form 2=shipping 3=payment
  status: text('status').notNull().default('checkout_started'), // checkout_started | redirected_to_payment | abandoned | converted | cancelled
  recovered: boolean('recovered').default(false).notNull(),
  optedOut: boolean('opted_out').default(false).notNull(),
  recoverySentAt: timestamp('recovery_sent_at'),
  abandonedAt: timestamp('abandoned_at'),
  convertedAt: timestamp('converted_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const automationRuns = pgTable('automation_runs', {
  id: serial('id').primaryKey(),
  cartId: integer('cart_id').notNull(),
  customerPhone: text('customer_phone').notNull(),
  ruleName: text('rule_name').notNull().default('abandoned_cart_30m'),
  status: text('status').notNull().default('scheduled'), // scheduled | sent | cancelled | failed
  scheduledFor: timestamp('scheduled_for').notNull(),
  // Delivery attempts so far. A send failure re-schedules instead of burning the
  // run outright; only after MAX_SEND_ATTEMPTS does it become 'failed'.
  attempts: integer('attempts').notNull().default(0),
  sentAt: timestamp('sent_at'),
  cancelledAt: timestamp('cancelled_at'),
  providerResponse: text('provider_response'),
  // AI-generated fields
  aiBody: text('ai_body'),            // AI-generated custom message (overrides template)
  aiReasoning: text('ai_reasoning'),  // AI explanation of its decisions
  aiProcessedAt: timestamp('ai_processed_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const coupons = pgTable('coupons', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  description: text('description'),
  discountType: text('discount_type').notNull().default('percent'), // 'percent' | 'fixed'
  discountValue: text('discount_value').notNull().default('10'),
  minOrderValue: text('min_order_value').default('0'),
  maxUses: integer('max_uses').default(100),
  usedCount: integer('used_count').default(0).notNull(),
  expiresAt: timestamp('expires_at'),
  active: boolean('active').default(true).notNull(),
  useForRecovery: boolean('use_for_recovery').default(false).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const msgTemplates = pgTable('msg_templates', {
  id: serial('id').primaryKey(),
  slug: text('slug').notNull().unique(), // unique key, e.g. 'abandoned_simple'
  type: text('type').notNull(), // 'abandoned' | 'unpaid' | 'failed' | 'general'
  label: text('label').notNull(), // display name in admin
  body: text('body').notNull(), // message body with {variáveis}
  active: boolean('active').default(true).notNull(),
  isDefault: boolean('is_default').default(false).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export type SiteOrder = typeof siteOrders.$inferSelect;
export type AbandonedCart = typeof abandonedCarts.$inferSelect;
export type Coupon = typeof coupons.$inferSelect;
export type AutomationRun = typeof automationRuns.$inferSelect;
export type MsgTemplate = typeof msgTemplates.$inferSelect;

// ── E-mail Marketing (Lembretes CRM) ──────────────────────────────────────────

export const emailTemplateCategories = pgTable('email_template_categories', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  sortOrder: integer('sort_order').default(0).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const emailTemplates = pgTable('email_templates', {
  id: serial('id').primaryKey(),
  categoryIds: jsonb('category_ids').$type<number[]>(),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  subject: text('subject').notNull(),
  htmlBody: text('html_body').notNull(),
  attachments: jsonb('attachments'),
  active: boolean('active').default(true).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const emailCampaigns = pgTable('email_campaigns', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  subject: text('subject').notNull(),
  // Teste A/B de assunto: quando preenchido, os destinatários são divididos
  // ~50/50 — metade recebe `subject`, metade `subjectB`. As Estatísticas comparam
  // a taxa de abertura de cada variante para você saber qual assunto rende mais.
  subjectB: text('subject_b'),
  htmlBody: text('html_body').notNull(),
  status: text('status').notNull().default('draft'), // draft|scheduled|sending|paused|sent
  // Agendamento (E-mail Marketing F4): quando definido e futuro, a campanha fica
  // status 'scheduled'; o cron diário a promove para 'sending' quando venceu.
  scheduledAt: timestamp('scheduled_at'),
  totalRecipients: integer('total_recipients').default(0).notNull(),
  sentCount: integer('sent_count').default(0).notNull(),
  failedCount: integer('failed_count').default(0).notNull(),
  createdByUserId: integer('created_by_user_id').notNull(),
  // Disparo Rápido (Broadcast): envio avulso com lista manual de e-mails + anexos.
  isBroadcast: boolean('is_broadcast').notNull().default(false),
  // Anexos em base64: [{ filename, content }]. Limpos (null) após o envio concluir
  // para não inchar o banco. Só usados durante o envio de broadcasts.
  attachments: jsonb('attachments'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const emailCampaignRecipients = pgTable('email_campaign_recipients', {
  id: serial('id').primaryKey(),
  campaignId: integer('campaign_id').notNull(),
  email: text('email').notNull(),
  name: text('name'),
  replyTo: text('reply_to'),
  taskId: integer('task_id'),
  // Teste A/B: 'A' | 'B' | null. Definido na criação quando a campanha tem
  // subjectB; escolhe qual assunto este destinatário recebe no envio.
  variant: text('variant'),
  status: text('status').notNull().default('pending'), // pending|sending|sent|failed|skipped
  accountKey: text('account_key'),
  messageId: text('message_id'),
  unsubToken: text('unsub_token').notNull(),
  error: text('error'),
  sentAt: timestamp('sent_at'),
  // Momento em que a linha foi reservada ('sending') por um processBatch. Usado
  // para reciclar reservas órfãs (função morreu antes de finalizar) — ver
  // processBatch em server/routers/emailMarketing.ts.
  claimedAt: timestamp('claimed_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const emailSuppressions = pgTable('email_suppressions', {
  id: serial('id').primaryKey(),
  email: text('email').notNull().unique(),
  reason: text('reason').notNull().default('unsubscribe'), // unsubscribe|bounce|complaint|manual
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// Contatos removidos do CRM por terem e-mail de domínio bloqueado (shared/blockedEmailDomains.ts).
// A limpeza do build ARQUIVA aqui antes de excluir, para o dono saber o que saiu e por quê.
export const blockedContacts = pgTable('blocked_contacts', {
  id: serial('id').primaryKey(),
  origem: text('origem').notNull(),       // tarefa | cliente | contato_marketing
  origemId: text('origem_id').notNull(),  // id do registro no momento da exclusão
  email: text('email'),
  domain: text('domain'),
  nome: text('nome'),
  telefone: text('telefone'),
  cnpj: text('cnpj'),
  detalhes: jsonb('detalhes').$type<Record<string, unknown> | null>(),
  motivo: text('motivo').notNull().default('dominio_bloqueado'),
  bloqueadoEm: timestamp('bloqueado_em').defaultNow().notNull(),
});

export const emailSendCounters = pgTable('email_send_counters', {
  id: serial('id').primaryKey(),
  accountKey: text('account_key').notNull(),
  day: text('day').notNull(), // 'YYYY-MM-DD' UTC
  sent: integer('sent').default(0).notNull(),
});

export type EmailTemplateCategory = typeof emailTemplateCategories.$inferSelect;
export type EmailTemplate = typeof emailTemplates.$inferSelect;
export type EmailCampaign = typeof emailCampaigns.$inferSelect;
export type EmailCampaignRecipient = typeof emailCampaignRecipients.$inferSelect;

export const taskDeletionLogs = pgTable('task_deletion_logs', {
  id: serial('id').primaryKey(),
  taskId: integer('task_id').notNull(),
  taskTitle: text('task_title').notNull(),
  taskNotes: text('task_notes'),
  deletedByUserId: integer('deleted_by_user_id').notNull(),
  deletedByName: text('deleted_by_name').notNull(),
  reason: text('reason').notNull(),
  reviewedByAdmin: boolean('reviewed_by_admin').default(false).notNull(),
  // Identificadores normalizados (somente dígitos) — usados para detectar reimportação
  // do mesmo lead via CNPJ ou telefone.
  cnpj: text('cnpj'),
  phone: text('phone'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const passwordResetTokens = pgTable('password_reset_tokens', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').notNull(),
  token: text('token').notNull().unique(),
  expiresAt: timestamp('expires_at').notNull(),
  usedAt: timestamp('used_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export type User = typeof users.$inferSelect;
export type Seller = typeof sellers.$inferSelect;
export type Client = typeof clients.$inferSelect;
export type Task = typeof tasks.$inferSelect;
export type Reminder = typeof reminders.$inferSelect;
export type KnowledgeDocument = typeof knowledgeDocuments.$inferSelect;
export type TaskDeletionLog = typeof taskDeletionLogs.$inferSelect;

// ── E-mail Marketing Fase 2 — Sequências, Automações, Tags, Eventos ─────────

export const emailSequences = pgTable('email_sequences', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  description: text('description'),
  active: boolean('active').default(true).notNull(),
  // E-mail Marketing Fase 3 — sequências recorrentes (loop): ao terminar o
  // último passo, reinicia do passo 1 após `repeatIntervalDays` dias.
  repeat: boolean('repeat').notNull().default(false),
  repeatIntervalDays: integer('repeat_interval_days'), // gap antes de reiniciar o ciclo (nullable)
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const emailSequenceSteps = pgTable('email_sequence_steps', {
  id: serial('id').primaryKey(),
  sequenceId: integer('sequence_id').notNull(),
  stepOrder: integer('step_order').notNull(),      // 1, 2, 3...
  delayDays: integer('delay_days').notNull(),       // dias após a inscrição
  subject: text('subject').notNull(),
  htmlBody: text('html_body').notNull(),
  sendCondition: text('send_condition').notNull().default('always'),
  retryIfNotOpened: boolean('retry_if_not_opened').notNull().default(false),
  retryDelayHours: integer('retry_delay_hours').notNull().default(24),
  maxRetries: integer('max_retries').notNull().default(1),
  retrySubject: text('retry_subject'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const emailSequenceEnrollments = pgTable('email_sequence_enrollments', {
  id: serial('id').primaryKey(),
  sequenceId: integer('sequence_id').notNull(),
  email: text('email').notNull(),
  name: text('name'),
  replyTo: text('reply_to'),
  taskId: integer('task_id'),
  currentStep: integer('current_step').default(0).notNull(), // último passo enviado (0 = nenhum)
  status: text('status').notNull().default('active'),         // active|paused|completed|cancelled
  unsubToken: text('unsub_token').notNull(),
  enrolledAt: timestamp('enrolled_at').defaultNow().notNull(),
  nextSendAt: timestamp('next_send_at'),
  // E-mail Marketing Fase 3 — base de tempo para sequências recorrentes (loop):
  // inicializado = enrolledAt; reiniciado a cada novo ciclo de uma sequência repeat=true.
  cycleStartedAt: timestamp('cycle_started_at'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const emailSequenceSends = pgTable('email_sequence_sends', {
  id: serial('id').primaryKey(),
  enrollmentId: integer('enrollment_id').notNull(),
  stepId: integer('step_id').notNull(),
  status: text('status').notNull().default('sent'), // sending|sent|failed|skipped
  accountKey: text('account_key'),
  messageId: text('message_id'),
  error: text('error'),
  retryNumber: integer('retry_number').notNull().default(0),
  // Base de tempo do ciclo em que este envio ocorreu (= enrollment.cycleStartedAt).
  // Faz parte da chave única (enrollment, step, retry, cycle) para que sequências
  // recorrentes (repeat=true) possam reenviar o mesmo passo em ciclos distintos
  // sem colidir, mantendo a idempotência dentro do ciclo.
  cycleStartedAt: timestamp('cycle_started_at'),
  sentAt: timestamp('sent_at').defaultNow().notNull(),
});

export const emailEvents = pgTable('email_events', {
  id: serial('id').primaryKey(),
  messageId: text('message_id').notNull(),
  recipientEmail: text('recipient_email').notNull(),
  eventType: text('event_type').notNull(), // delivered|opened|clicked|bounced|complained
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const automationRules = pgTable('automation_rules', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  triggerType: text('trigger_type').notNull(),   // lead_created|lead_converted|inactive_days
  triggerConfig: text('trigger_config'),          // JSON, ex: {"days":30}
  actionType: text('action_type').notNull(),     // enroll_sequence|add_tag|cancel_sequences
  actionConfig: text('action_config').notNull(), // JSON, ex: {"sequenceId":3} ou {"tag":"cliente"}
  requiredTags: text('required_tags').array(),    // lead MUST have ALL these tags to trigger
  excludedTags: text('excluded_tags').array(),    // lead MUST NOT have ANY of these tags
  cancelOtherSequences: boolean('cancel_other_sequences').default(false).notNull(),
  active: boolean('active').default(true).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// ── Marketing Lists & Contacts (standalone CSV-imported leads) ────────────────

export const marketingLists = pgTable('marketing_lists', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  description: text('description'),
  contactCount: integer('contact_count').notNull().default(0),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});
export type MarketingList = typeof marketingLists.$inferSelect;

export const marketingContacts = pgTable('marketing_contacts', {
  id: serial('id').primaryKey(),
  email: text('email').notNull(),
  name: text('name'),
  phone: text('phone'),
  company: text('company'),
  city: text('city'),
  state: text('state'),
  listId: integer('list_id'),
  tags: text('tags').array().default([]).notNull(),
  source: text('source').notNull().default('csv_import'), // csv_import | manual
  status: text('status').notNull().default('active'),     // active | unsubscribed
  notes: text('notes'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});
export type MarketingContact = typeof marketingContacts.$inferSelect;

export type EmailSequence = typeof emailSequences.$inferSelect;
export type EmailSequenceStep = typeof emailSequenceSteps.$inferSelect;
export type EmailSequenceEnrollment = typeof emailSequenceEnrollments.$inferSelect;
export type AutomationRule = typeof automationRules.$inferSelect;

// ── B2B Prospecção (Sprint 1 — fundação: inbound /atacado + compliance) ───────
// Escopo mínimo aprovado (PLANO-FINAL-EXECUCAO-B2B.md, Seção 9). NÃO inclui
// lead_scores (Sprint 3) nem qualquer tabela de outbound/enriquecimento —
// essas ficam para sprints futuros. Vive no schema `public` do mesmo Neon
// (sem custo de schema novo); dedup e criação via server/db/b2bMigrate.ts.

export const companies = pgTable('companies', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  tradeName: text('trade_name'),
  segment: text('segment'),
  subsegment: text('subsegment'),
  cnpj: text('cnpj'),
  // 'unverified' | 'cnpj_valid' | 'cnpj_inactive' | 'duplicate' | 'invalid'
  companyValidationStatus: text('company_validation_status').notNull().default('unverified'),
  website: text('website'),
  instagramUrl: text('instagram_url'),
  city: text('city'),
  state: text('state'),
  country: text('country').notNull().default('BR'),
  sourceType: text('source_type'),
  sourceUrl: text('source_url'),
  // 'inbound' | 'outbound' — Sprint 1 só produz 'inbound' (formulário /atacado)
  pipelineType: text('pipeline_type').notNull().default('inbound'),
  pipelineStage: text('pipeline_stage').notNull().default('discovered'),
  status: text('status').notNull().default('active'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const contacts = pgTable('contacts', {
  id: serial('id').primaryKey(),
  companyId: integer('company_id').notNull(),
  name: text('name'),
  role: text('role'),
  email: text('email'),
  phone: text('phone'),
  whatsapp: text('whatsapp'),
  channelType: text('channel_type'),
  isPublicBusinessContact: boolean('is_public_business_contact').notNull().default(true),
  sourceUrl: text('source_url'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const publicSources = pgTable('public_sources', {
  id: serial('id').primaryKey(),
  companyId: integer('company_id').notNull(),
  sourceType: text('source_type').notNull(),
  sourceUrl: text('source_url'),
  capturedAt: timestamp('captured_at').defaultNow().notNull(),
  rawExcerpt: text('raw_excerpt'),
  confidence: integer('confidence'),
});

export const consentRecords = pgTable('consent_records', {
  id: serial('id').primaryKey(),
  companyId: integer('company_id').notNull(),
  contactId: integer('contact_id'),
  formName: text('form_name'),
  consentText: text('consent_text'),
  consentedAt: timestamp('consented_at').defaultNow().notNull(),
  // Never store the raw IP — only a one-way hash, per LGPD data-minimization.
  ipHash: text('ip_hash'),
  userAgent: text('user_agent'),
});

export const suppressionList = pgTable('suppression_list', {
  id: serial('id').primaryKey(),
  email: text('email'),
  phone: text('phone'),
  domain: text('domain'),
  companyId: integer('company_id'),
  reason: text('reason').notNull(), // opt_out | bounce | complaint | manual
  source: text('source'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const auditLogs = pgTable('audit_logs', {
  id: serial('id').primaryKey(),
  entityType: text('entity_type').notNull(),
  entityId: integer('entity_id'),
  action: text('action').notNull(),
  actorType: text('actor_type').notNull(), // ai_agent | human | system
  actorId: text('actor_id'),
  metadataJson: jsonb('metadata_json'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export type Company = typeof companies.$inferSelect;
export type Contact = typeof contacts.$inferSelect;
export type PublicSource = typeof publicSources.$inferSelect;
export type ConsentRecord = typeof consentRecords.$inferSelect;
export type SuppressionEntry = typeof suppressionList.$inferSelect;
export type AuditLog = typeof auditLogs.$inferSelect;

// ── Faturamento & Comissão (migrado do localStorage → Neon em 02/07) ──────────
// IDs são gerados no cliente (uid()) e mantidos como PK text, para que o store
// continue com API síncrona (upsert retorna o objeto na hora). `itens` é jsonb
// (array sempre lido/escrito por inteiro, nunca consultado item a item). Datas
// ficam como text ISO — todo o filtro por mês acontece no cliente (calc.ts).
type FatItemPedido = {
  id: string;
  produtoId: string | null;
  descricao: string;
  quantidade: number;
  pesoKg: number;
  valorUnitario: number;
  pesoBrutoKg?: number;
  // Snapshot da regra do produto no momento em que o item foi adicionado ao
  // pedido — nunca recalculado retroativamente (mesmo padrão de comissaoPct).
  // null = usa a comissão normal do atendente (pedido.comissaoPct).
  comissaoFixaPct?: number | null;
  isentoFrete?: boolean;
};

export const fatProducts = pgTable('fat_products', {
  id: text('id').primaryKey(),
  nome: text('nome').notNull(),
  pesoUnitarioKg: doublePrecision('peso_unitario_kg').notNull().default(0),
  valorUnitario: doublePrecision('valor_unitario').notNull().default(0),
  ativo: boolean('ativo').notNull().default(true),
  criadoEm: text('criado_em').notNull(),
  // null = comissão normal do atendente. Setado = sempre essa % neste produto,
  // independente de quem vender (ex: SAL MARINHO MOIDO INTEGRAL VITA PREMIUM 10X1 KG = 10%).
  comissaoFixaPct: doublePrecision('comissao_fixa_pct'),
  isentoFrete: boolean('isento_frete').notNull().default(false),
});

export const fatOrders = pgTable('fat_orders', {
  id: text('id').primaryKey(),
  taskId: integer('task_id'),
  sellerId: integer('seller_id'),
  sellerName: text('seller_name').notNull().default(''),
  clienteNome: text('cliente_nome').notNull().default(''),
  cnpj: text('cnpj').notNull().default(''),
  razaoSocial: text('razao_social').notNull().default(''),
  cidade: text('cidade').notNull().default(''),
  uf: text('uf').notNull().default(''),
  status: text('status').notNull().default('estimado'), // estimado | faturado
  comissaoPct: doublePrecision('comissao_pct').notNull().default(0),
  itens: jsonb('itens').$type<FatItemPedido[]>().notNull(),
  itensEstimadoSnapshot: jsonb('itens_estimado_snapshot').$type<FatItemPedido[] | null>(),
  prazoPagamentoSal: text('prazo_pagamento_sal').notNull().default(''),
  prazoPagamentoFrete: text('prazo_pagamento_frete').notNull().default(''),
  valorFretePorUnidade: doublePrecision('valor_frete_por_unidade').notNull().default(0),
  observacoes: text('observacoes').notNull().default(''),
  criadoEm: text('criado_em').notNull(),
  // Mês previsto de faturamento/embarque — competência da comissão estimada.
  // Pedido fechado em agosto para embarcar em setembro é comissão de setembro.
  previsaoFaturamentoEm: text('previsao_faturamento_em'),
  faturadoEm: text('faturado_em'),
  valorPago: doublePrecision('valor_pago').notNull().default(0),
  // Revisão do admin — informativa, não bloqueia nenhuma ação do atendente.
  aprovadoEm: text('aprovado_em'),
  aprovadoPor: text('aprovado_por'),
  // Integração com ERP SMBI (smbi.com.br)
  smbiMovsaiId: text('smbi_movsai_id'),
  numeroNfe: text('numero_nfe'),
  numeroCte: text('numero_cte'),
  smbiCondpagSalCod: text('smbi_condpag_sal_cod'),
  smbiCondpagFreteCod: text('smbi_condpag_frete_cod'),
  comissaoComercialProtegida: doublePrecision('comissao_comercial_protegida'),
  smbiSolicitadoEm: text('smbi_solicitado_em'),
  // Liberação manual (admin) de pedido a prazo para cliente com crédito reprovado — por pedido, auditada.
  creditoLiberadoPor: text('credito_liberado_por'),
  creditoLiberadoEm: text('credito_liberado_em'),
  creditoLiberadoMotivo: text('credito_liberado_motivo'),
  // Quem clicou em "Enviar pedido para SMBI". Só a ação do clique grava; o robô ignora pedido sem isto.
  smbiSolicitadoPor: text('smbi_solicitado_por'),
  // Resposta do robô (CONTRATO-ROBO-CRM.md, rota 2): só o POST /api/smbi/pedidos/:id/retorno grava.
  smbiEstado: text('smbi_estado'), // CRIADO | PENDENTE | ERRO | DIVERGENTE (shared/smbiEstados.ts)
  smbiMotivoCodigo: text('smbi_motivo_codigo'),
  smbiMotivoTexto: text('smbi_motivo_texto'),
  smbiTentativa: integer('smbi_tentativa'),
  smbiAtualizadoEm: text('smbi_atualizado_em'),
  smbiConferidoEm: text('smbi_conferido_em'),
  // Última edição do pedido pela tela: o robô compara com o clique para detectar edição posterior.
  atualizadoEm: text('atualizado_em'),
  // Reserva para um ciclo do robô (anti-duplicidade): token + validade. Só a lista do robô grava.
  smbiReservaToken: text('smbi_reserva_token'),
  smbiReservadoAte: text('smbi_reservado_ate'),
  // Espelho fiscal devolvido pelo robô (NF-e/CT-e de N movsais). Nunca altera valor comercial/comissão.
  smbiEspelhoFiscal: jsonb('smbi_espelho_fiscal').$type<SmbiEspelhoFiscal | null>(),
  smbiAlertaDesconto: boolean('smbi_alerta_desconto').notNull().default(false),
  // Vínculo manual com pedido(s) que já existem no SMBI (admin) e a conferência do robô.
  smbiVinculoEstado: text('smbi_vinculo_estado'), // PENDENTE_CONFERENCIA | CONFERIDO | VINCULO_COM_DIVERGENCIA
  smbiVinculoMovsais: jsonb('smbi_vinculo_movsais').$type<string[] | null>(),
  smbiVinculoPor: text('smbi_vinculo_por'),
  smbiVinculoEm: text('smbi_vinculo_em'),
  smbiVinculoResultado: jsonb('smbi_vinculo_resultado').$type<SmbiVinculoResultado | null>(),
  // Envio com escolha de empresa (docs/SMBI-MULTIEMPRESA.md). Todas NULL em pedido legado: sem default empresarial,
  // sem backfill. Só dispararSmbi / vincularSmbi / rotas do robô gravam; upsertPedido e importLocal nunca tocam.
  smbiEmpresaCnpj: text('smbi_empresa_cnpj'), // CNPJ de SMBI_EMPRESAS escolhido no clique
  smbiSolicitacaoId: text('smbi_solicitacao_id'), // UUID gerado no servidor a cada solicitação válida
  smbiSolicitacaoHash: text('smbi_solicitacao_hash'), // sha256 canônico do pedido + empresa no momento do clique
  // ISO (como as demais datas SMBI desta tabela). Fixado UMA vez na primeira reserva; nunca apagado, nem ao vencer a reserva.
  smbiEmpresaTravadaEm: text('smbi_empresa_travada_em'),
  // Marcador do servidor gravado em POST /iniciar ANTES da primeira escrita física no SMBI (risco de escrita).
  smbiEscritaIniciadaEm: text('smbi_escrita_iniciada_em'),
  smbiEmpresaOrigem: text('smbi_empresa_origem'), // ESCOLHA_ENVIO | VINCULO_MANUAL | LEGADO_CONFERIDO
  // Número interno sequencial do pedido no CRM (sequência do banco; NUNCA vem da tela nem é reaproveitado).
  numeroCrm: integer('numero_crm'),
  createdByUserId: integer('created_by_user_id'),
  createdByRole: text('created_by_role'),
});

// Linha do tempo do pedido no SMBI: eventos do robô (EM_OE, FATURADO…) e ações humanas
// (clique, cancelamento, vínculo). Só acrescenta; é a prova de "quem fez o quê e quando".
export const smbiOrderEvents = pgTable('smbi_order_events', {
  id: serial('id').primaryKey(),
  pedidoId: text('pedido_id').notNull(),
  evento: text('evento').notNull(),
  dados: jsonb('dados').$type<Record<string, unknown> | null>(),
  em: text('em'), // hora do evento informada pelo robô (ISO); vazio nas ações da tela
  origem: text('origem').notNull().default('robo'), // robo | tela
  porNome: text('por_nome'),
  criadoEm: timestamp('criado_em').defaultNow().notNull(),
});
export type SmbiOrderEvent = typeof smbiOrderEvents.$inferSelect;

// Uma única linha (id = 1): a chave de parada do robô do SMBI e o último batimento dele.
// `roboAtivo` nasce FALSE: o robô só cria pedido depois que o admin liga a chave na tela.
export const smbiRobotState = pgTable('smbi_robot_state', {
  id: integer('id').primaryKey(),
  roboAtivo: boolean('robo_ativo').notNull().default(false),
  ultimoHeartbeatEm: text('ultimo_heartbeat_em'),
  versao: text('versao'),
  ciclo: integer('ciclo'),
  pendentes: integer('pendentes'),
  pulados: integer('pulados'),
  criados: integer('criados'),
  atualizadoPor: text('atualizado_por'),
  atualizadoEm: text('atualizado_em'),
  // Gate do cadastro assistido (Fase 2). Nasce FALSE e é independente de `roboAtivo`.
  cadastroAtivo: boolean('cadastro_ativo').notNull().default(false),
  cadastroAtualizadoPor: text('cadastro_atualizado_por'),
  cadastroAtualizadoEm: text('cadastro_atualizado_em'),
  // Gate do envio com escolha de empresa. Nasce FALSE: desligado, o fluxo atual segue idêntico.
  multiempresaAtivo: boolean('multiempresa_ativo').notNull().default(false),
  multiempresaAtualizadoPor: text('multiempresa_atualizado_por'),
  multiempresaAtualizadoEm: text('multiempresa_atualizado_em'),
});
export type SmbiRobotState = typeof smbiRobotState.$inferSelect;

// Cadastro assistido de cliente no SMBI (docs/SMBI-CADASTRO-ASSISTIDO.md). Um registro por (empresa, CNPJ):
// cada empresa do SMBI tem a sua base de clientes, e a aprovação de uma não vale para a outra.
// Datas como timestamp (UTC). Estados/transições: shared/smbiCadastro.ts.
export const smbiClientRegistrations = pgTable('smbi_client_registrations', {
  id: text('id').primaryKey(), // UUID gerado no servidor
  // Empresa do SMBI onde o cliente será cadastrado. DEFAULT = A S Comércio só para o ALTER não quebrar linhas
  // existentes (a tabela está vazia em produção); o código sempre informa a empresa explicitamente.
  empresaCnpj: text('empresa_cnpj').notNull().default('51422900000168'),
  cnpj: text('cnpj').notNull(), // 14 dígitos do CLIENTE
  pedidoId: text('pedido_id').notNull(), // pedido originador (o único que a continuidade libera)
  estado: text('estado').notNull().default('PREPARANDO'),
  revisao: integer('revisao').notNull().default(1),
  snapshot: jsonb('snapshot').$type<CadastroSnapshotV1 | null>(),
  snapshotHash: text('snapshot_hash'),
  pedidoHash: text('pedido_hash'),
  // Contatos confirmados pelo CRM; o servidor os mescla por cima do snapshot do worker.
  contatos: jsonb('contatos').$type<CadastroContatos | null>(),
  aprovadoPorId: integer('aprovado_por_id'),
  aprovadoPorNome: text('aprovado_por_nome'),
  aprovadoEm: timestamp('aprovado_em'),
  aprovacaoExpiraEm: timestamp('aprovacao_expira_em'),
  reservaToken: text('reserva_token'),
  reservadoAte: timestamp('reservado_ate'),
  tentativaIniciadaEm: timestamp('tentativa_iniciada_em'),
  erpClienteId: text('erp_cliente_id'),
  conferidoEm: timestamp('conferido_em'),
  motivoCodigo: text('motivo_codigo'),
  divergencias: jsonb('divergencias').$type<Record<string, unknown> | CadastroDivergencia[] | null>(),
  criadoEm: timestamp('criado_em').defaultNow().notNull(),
  atualizadoEm: timestamp('atualizado_em').defaultNow().notNull(),
}, (t) => ({ empresaCnpjUq: uniqueIndex('smbi_client_reg_empresa_cnpj_uq').on(t.empresaCnpj, t.cnpj) }));
export type SmbiClientRegistration = typeof smbiClientRegistrations.$inferSelect;

export const fatCommissions = pgTable('fat_commissions', {
  sellerId: integer('seller_id').primaryKey(),
  pct: doublePrecision('pct').notNull().default(0),
});

// Auditoria de exclusão de pedidos — mesma lógica de task_deletion_logs:
// snapshot dos dados do pedido no momento da exclusão + motivo obrigatório.
export const fatOrderDeletionLogs = pgTable('fat_order_deletion_logs', {
  id: serial('id').primaryKey(),
  pedidoId: text('pedido_id').notNull(),
  clienteNome: text('cliente_nome').notNull().default(''),
  cnpj: text('cnpj').notNull().default(''),
  valorTotal: doublePrecision('valor_total').notNull().default(0),
  sellerId: integer('seller_id'),
  sellerName: text('seller_name').notNull().default(''),
  deletedByUserId: integer('deleted_by_user_id').notNull(),
  deletedByName: text('deleted_by_name').notNull(),
  reason: text('reason').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  // Registro do pedido excluído (a linha em fat_orders é apagada de verdade): número interno e resumo p/ a tela.
  numeroCrm: integer('numero_crm'),
  pedidoSnapshot: jsonb('pedido_snapshot').$type<Record<string, unknown>>(),
});

export type FatProduct = typeof fatProducts.$inferSelect;
export type FatOrder = typeof fatOrders.$inferSelect;
export type FatCommission = typeof fatCommissions.$inferSelect;
export type FatOrderDeletionLog = typeof fatOrderDeletionLogs.$inferSelect;



// ── Catálogo de Documentos (página /documentos) ──────────────────────────────
// A página nasceu guardando anexos e fotos no IndexedDB do navegador, o que
// tornava tudo local: o que o admin subia, as atendentes não viam, e limpar os
// dados do navegador apagava tudo. Estas tabelas põem o conteúdo no servidor,
// compartilhado entre todos os usuários e incluído no backup do banco.
//
// O binário fica em `content` como data URL base64. Não temos storage de
// objetos (S3/Blob) neste projeto, e o volume aqui é de poucas dezenas de
// laudos/certificados — cabe no Postgres. Por isso a listagem NUNCA seleciona
// `content`: só metadados, com o binário buscado sob demanda no download.
export const catalogDocuments = pgTable('catalog_documents', {
  id: serial('id').primaryKey(),
  ownerType: text('owner_type').notNull(),   // 'product' | 'company'
  ownerId: text('owner_id').notNull(),       // ex: 'sal-refinado-bigbag'
  title: text('title').notNull(),
  fileName: text('file_name'),
  fileType: text('file_type').notNull().default('PDF'),
  fileSize: text('file_size'),
  content: text('content').notNull(),        // data URL base64
  uploadedByUserId: integer('uploaded_by_user_id'),
  uploadedByName: text('uploaded_by_name'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// Foto personalizada de um produto do catálogo (sobrescreve a ilustração
// padrão). Uma linha por produto — o upsert troca a foto no lugar.
export const catalogImages = pgTable('catalog_images', {
  ownerId: text('owner_id').primaryKey(),
  imageUrl: text('image_url').notNull(),     // data URL já comprimida no cliente
  updatedByUserId: integer('updated_by_user_id'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export type CatalogDocument = typeof catalogDocuments.$inferSelect;
export type CatalogImage = typeof catalogImages.$inferSelect;

// Especificações técnicas por produto do catálogo (/documentos).
//
// Os valores exibidos antes (pureza "NaCl ≥ 98,5%", granulometria, etc.) foram
// inventados por uma IA e apresentados como "Especificação Técnica Oficial" —
// inclusive no texto que o atendente envia ao cliente por WhatsApp. Para um sal
// alimentício isso é declaração regulada: passa a valer só o que o admin
// preencher aqui, e o que estiver vazio aparece como "não informado".
export const catalogSpecs = pgTable('catalog_specs', {
  ownerId: text('owner_id').primaryKey(),
  weight: text('weight'),
  granulometry: text('granulometry'),
  solubility: text('solubility'),
  purity: text('purity'),
  storage: text('storage'),
  updatedByUserId: integer('updated_by_user_id'),
  updatedByName: text('updated_by_name'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export type CatalogSpec = typeof catalogSpecs.$inferSelect;

// ── Radar de Cargas ──────────────────────────────────────────────────────────
// Cópia local, filtrada, da base aberta de CNPJ da Receita Federal: só
// estabelecimentos ATIVOS com algum CNAE comprador de sal (shared/radar.ts), e só
// das UFs que o importador recebeu. É dado de referência — preenchido por
// scripts/radar/import-receita.ts, nunca pela aplicação. Um lead só vira dado do
// CRM quando o atendente clica em "Criar tarefa" (vai para `tasks`).
// Neon free tier = 512 MB: o importador mede o volume antes de gravar.
export const radarEstablishments = pgTable('radar_establishments', {
  cnpj: text('cnpj').primaryKey(),                    // 14 dígitos
  razaoSocial: text('razao_social').notNull(),
  nomeFantasia: text('nome_fantasia'),
  cnaePrincipal: text('cnae_principal').notNull(),    // 7 dígitos
  cnaesAlvo: text('cnaes_alvo').array().notNull(),    // CNAEs-alvo presentes (principal ou secundário)
  municipioIbge: integer('municipio_ibge').notNull(),
  uf: text('uf').notNull(),
  endereco: text('endereco'),
  cep: text('cep'),
  telefone1: text('telefone1'),                       // DDD + número, só dígitos
  telefone2: text('telefone2'),
  email: text('email'),
  porte: text('porte'),
  dataInicio: text('data_inicio'),                    // YYYY-MM-DD
  sourceRelease: text('source_release').notNull(),    // mês da base da Receita, ex.: "2026-09"
  importedAt: timestamp('imported_at').defaultNow().notNull(),
});

export type RadarEstablishment = typeof radarEstablishments.$inferSelect;

// Fila + cache do enriquecimento por scraping do Radar (shared/radar.ts, Fase 2).
// Escrita pelo router (enfileira) e pelo robô da VPS (processa). O robô pega
// trabalho com FOR UPDATE SKIP LOCKED em SQL raw — de propósito, não reescrever.
export const radarEnrichment = pgTable('radar_enrichment', {
  cnpj: text('cnpj').primaryKey(),
  status: text('status').notNull().default('pendente'),   // pendente | processando | pronto | falhou
  priority: integer('priority').notNull().default(0),     // maior = antes
  requestedAt: timestamp('requested_at').defaultNow().notNull(),
  requestedByUserId: integer('requested_by_user_id'),
  claimedAt: timestamp('claimed_at'),
  finishedAt: timestamp('finished_at'),
  attempts: integer('attempts').notNull().default(0),
  result: jsonb('result'),                                // RadarEnrichmentData
  error: text('error'),
  expiresAt: timestamp('expires_at'),
});

export type RadarEnrichmentRow = typeof radarEnrichment.$inferSelect;

// Radar de Cargas — contato feito pela lista e descarte, por empresa (estado atual,
// uma linha por CNPJ). Compartilhado entre atendentes: evita dois ligarem para a
// mesma empresa e esconde quem já foi descartado. Nada aqui cria tarefa.
export const radarLeadActions = pgTable('radar_lead_actions', {
  cnpj: text('cnpj').primaryKey(),
  contactedAt: timestamp('contacted_at'),
  contactedByUserId: integer('contacted_by_user_id'),
  contactedByName: text('contacted_by_name'),
  contactChannel: text('contact_channel'),              // whatsapp | telefone
  contactCount: integer('contact_count').notNull().default(0),
  discardedAt: timestamp('discarded_at'),
  discardedByUserId: integer('discarded_by_user_id'),
  discardedByName: text('discarded_by_name'),
  discardReason: text('discard_reason'),                // RADAR_DISCARD_REASONS
  discardNote: text('discard_note'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export type RadarLeadActionRow = typeof radarLeadActions.$inferSelect;

// Histórico permanente do Radar (append-only — nunca apagar nem editar linhas):
// cada contato, descarte, restauração e conversão em tarefa. `radar_lead_actions`
// guarda só o estado atual; aqui fica o porquê, para não retrabalhar lead ruim.
export const radarLeadEvents = pgTable('radar_lead_events', {
  id: serial('id').primaryKey(),
  cnpj: text('cnpj').notNull(),
  type: text('type').notNull(),            // contatado | descartado | restaurado | convertido
  channel: text('channel'),                // whatsapp | telefone (contatado)
  reason: text('reason'),                  // motivo do descarte
  note: text('note'),
  taskId: integer('task_id'),              // convertido
  userId: integer('user_id').notNull(),
  userName: text('user_name').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// ── Análise de crédito (CRM Lembretes) — ver docs/ANALISE-CREDITO.md ─────────
// Relatórios normalizados (contrato shared/credito.ts). `payloadBruto` só no servidor, nunca em log nem em resposta.
export const creditReports = pgTable('credit_reports', {
  id: serial('id').primaryKey(),
  documento: text('documento').notNull(), // só dígitos
  tipo: text('tipo').notNull(), // CNPJ | CPF
  taskId: integer('task_id'), // lead/tarefa de origem (opcional)
  // Desnormalizados para busca no arquivo de análises (preenchidos do relatório ou, se faltar, da tarefa/pedido).
  razaoSocial: text('razao_social'),
  municipio: text('municipio'),
  uf: text('uf'),
  provedor: text('provedor').notNull(),
  produto: text('produto').notNull(),
  consultadoEm: timestamp('consultado_em').defaultNow().notNull(),
  relatorio: jsonb('relatorio').$type<RelatorioCredito>().notNull(),
  payloadBruto: jsonb('payload_bruto'),
  veredito: text('veredito').notNull(), // Veredito
  motivos: jsonb('motivos').$type<string[]>().notNull(),
  score: integer('score'),
  custoReais: doublePrecision('custo_reais'),
  consultadoPorUserId: integer('consultado_por_user_id').notNull(),
  motivo: text('motivo').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// Razão de chamadas (pagas e tentativas) + trava contra clique duplo.
export const creditQueries = pgTable('credit_queries', {
  id: serial('id').primaryKey(),
  documento: text('documento').notNull(),
  userId: integer('user_id').notNull(),
  status: text('status').notNull(), // EM_ANDAMENTO | OK | ERRO | REAPROVEITADO
  reportId: integer('report_id'),
  custoReais: doublePrecision('custo_reais'),
  produto: text('produto'), // chave do catálogo (shared/creditoCatalogo.ts); null nas linhas antigas
  erro: text('erro'),
  iniciadoEm: timestamp('iniciado_em').defaultNow().notNull(),
  finalizadoEm: timestamp('finalizado_em'),
});

// Linha única (id = 1): interruptor do bloqueio no SMBI e teto mensal de consultas pagas.
export const creditSettings = pgTable('credit_settings', {
  id: integer('id').primaryKey().default(1),
  bloqueioAtivo: boolean('bloqueio_ativo').notNull().default(false),
  limiteMensal: integer('limite_mensal').notNull().default(50),
  tetoPorConsultaReais: doublePrecision('teto_por_consulta_reais').notNull().default(30),
  atualizadoPorUserId: integer('atualizado_por_user_id'),
  atualizadoPorNome: text('atualizado_por_nome'),
  atualizadoEm: timestamp('atualizado_em').defaultNow().notNull(),
});

// Vínculo relatório ↔ pedido. Sem índice único (legado não pode falhar): a dedupe é INSERT ... WHERE NOT EXISTS.
export const creditReportLinks = pgTable('credit_report_links', {
  id: serial('id').primaryKey(),
  reportId: integer('report_id').notNull(),
  pedidoId: text('pedido_id').notNull(),
  vinculadoEm: timestamp('vinculado_em').defaultNow().notNull(),
  vinculadoPorUserId: integer('vinculado_por_user_id'),
  origem: text('origem').notNull(), // CONSULTA_NO_PEDIDO | ENVIO_SMBI | MANUAL
});

// Histórico de ações do admin sobre pedidos da loja (banco ORDERS). Sem PII: só nomes de campos.
export const adminOrderActions = pgTable('admin_order_actions', {
  id: serial('id').primaryKey(),
  orderId: integer('order_id').notNull(),
  actor: text('actor'),
  action: text('action').notNull(),
  detail: text('detail'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
});

// ── Vita Zap, lote 2 (0.7.60): "não enviar mais" e registro de contato COMPARTILHADOS pelo time ──────────────────
// Nunca guardam texto de mensagem. Chave do contato: telefone canônico (55 + DDD + número, sem o 9 extra) quando existe;
// senão `n:<hash do nome normalizado>`. A extensão manda os dois (telefone e hash do nome) para casar o mesmo contato por
// qualquer um deles. Ver server/lib/zapContatos.ts.
export const zapOptOuts = pgTable('zap_opt_outs', {
  id: serial('id').primaryKey(),
  chave: text('chave').notNull(),
  telefone: text('telefone'),
  nomeHash: text('nome_hash').notNull(),
  nome: text('nome'), // só para mostrar na lista "Não enviar mais" dos outros atendentes
  userId: integer('user_id').notNull(),
  origem: text('origem').notNull(), // manual | ia | campanha | cobranca | reativacao
  criadoEm: timestamp('criado_em').defaultNow().notNull(),
}, (t) => ({ chaveUq: uniqueIndex('zap_opt_outs_chave_uq').on(t.chave) }));

// Contador de tentativas de login/recuperação COMPARTILHADO entre instâncias serverless (lote 2 de revisão, 23/11/2026).
// `chave` é sempre um HASH (HMAC) do escopo + IP/e-mail — nunca e-mail, IP nem senha em claro. Ver server/lib/authAttempts.ts.
// O mesmo DDL existe no banco do Premium (ordersMigrate.ts) para premiumAuth.login.
export const authAttempts = pgTable('auth_attempts', {
  chave: text('chave').primaryKey(),
  janelaInicio: timestamp('janela_inicio').notNull(),
  tentativas: integer('tentativas').notNull().default(1),
});

// Auditoria de quem TIROU um contato de "Não enviar mais" (lote 2 de revisão, 23/11/2026). Só staff (admin/gerente) ou quem marcou
// pode tirar; cada remoção deixa uma linha aqui. Nunca guarda texto de mensagem.
export const zapOptOutRemocoes = pgTable('zap_opt_out_remocoes', {
  id: serial('id').primaryKey(),
  chave: text('chave').notNull(),
  telefone: text('telefone'),
  nomeHash: text('nome_hash').notNull(),
  marcadoPorUserId: integer('marcado_por_user_id').notNull(), // user_id do registro removido
  removidoPorUserId: integer('removido_por_user_id').notNull(),
  removidoPorPapel: text('removido_por_papel').notNull(), // admin | manager | user
  removidoEm: timestamp('removido_em').defaultNow().notNull(),
});

export const zapContatosEnviados = pgTable('zap_contatos_enviados', {
  id: serial('id').primaryKey(),
  chave: text('chave').notNull(),
  telefone: text('telefone'),
  nomeHash: text('nome_hash').notNull(),
  userId: integer('user_id').notNull(), // quem enviou o ÚLTIMO desse tipo
  tipo: text('tipo').notNull(), // campanha | cobranca | reativacao | pedido
  enviadoEm: timestamp('enviado_em').notNull(), // o envio mais recente desse tipo para esse contato
  criadoEm: timestamp('criado_em').defaultNow().notNull(),
}, (t) => ({ chaveTipoUq: uniqueIndex('zap_contatos_enviados_chave_tipo_uq').on(t.chave, t.tipo) }));

// ── Vita Zap: funil de vendas por contato (02/12/2026). ÁREA SEPARADA: não liga a tasks/lead/pedido/SMBI, sem valor nem toneladas. ──
// Identidade do contato = a mesma do opt-out (chave/telefone/nome_hash; ver server/lib/zapContatos.ts). ÚNICO por chave: um contato tem
// UM responsável (quem marcou primeiro). `fase` NULL = fora do funil (linha mantida; nunca se apaga dado) e o responsável fica livre.
export const zapFunil = pgTable('zap_funil', {
  id: serial('id').primaryKey(),
  chave: text('chave').notNull(),
  telefone: text('telefone'),
  nomeHash: text('nome_hash').notNull(),
  nome: text('nome'),
  fase: text('fase'), // novo | orcamento | negociando | fechado | perdido | NULL (fora do funil)
  faseDesde: timestamp('fase_desde').defaultNow().notNull(),
  responsavelUserId: integer('responsavel_user_id'),
  atualizadoEm: timestamp('atualizado_em').defaultNow().notNull(),
  atualizadoPor: integer('atualizado_por'),
  criadoEm: timestamp('criado_em').defaultNow().notNull(),
  // ── Carteira do Vita Zap (03/12/2026): a MESMA linha do contato passa a guardar etiquetas comerciais, notas e vínculo com lead. ──
  // Está na carteira quem tem fase OU etiqueta OU lead vinculado (ver server/lib/zapCarteiraSql.ts). Etiqueta interna da extensão nunca sobe.
  etiquetas: integer('etiquetas').array().notNull().default([]), // ids do catálogo `tags`
  notas: jsonb('notas').notNull().default([]), // [{id, texto (até 2000), autorNome, criadoEm}], máx. 50
  ultimaConversaEm: timestamp('ultima_conversa_em'),
  taskId: integer('task_id'), // lead/tarefa do CRM vinculado (opcional)
  cidade: text('cidade'),
  uf: text('uf'),
}, (t) => ({ chaveUq: uniqueIndex('zap_funil_chave_uq').on(t.chave) }));

export const zapFunilHistorico = pgTable('zap_funil_historico', {
  id: serial('id').primaryKey(),
  funilId: integer('funil_id').notNull(),
  tipo: text('tipo').notNull(), // fase | transferencia
  faseDe: text('fase_de'),
  fasePara: text('fase_para'),
  deUserId: integer('de_user_id'),
  paraUserId: integer('para_user_id'),
  obs: text('obs'), // até 200 caracteres; nunca texto de mensagem
  autorUserId: integer('autor_user_id').notNull(),
  quando: timestamp('quando').defaultNow().notNull(),
});

// ── Vita Zap: backup automático da extensão no CRM (03/12/2026). Só tabelas novas (aditivo). ──
// `dados` (bytea, gzip do JSON de exportação da extensão) NUNCA é lido pelo Drizzle: leitura e gravação passam por
// SQL com encode/decode base64 (ver server/lib/zapBackupStore.ts), por isso a coluna não é declarada aqui.
export const zapBackups = pgTable('zap_backups', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').notNull(),
  criadoEm: timestamp('criado_em').defaultNow().notNull(),
  tamanhoBytes: integer('tamanho_bytes').notNull(), // comprimido
  tamanhoOriginal: integer('tamanho_original').notNull(),
  versaoExtensao: text('versao_extensao').notNull(),
  formato: text('formato').notNull().default('gzip-json-v2'),
  sha256: text('sha256').notNull(),
  origem: text('origem').notNull().default('automatico'), // automatico | manual
});

// Partes temporárias de um envio em andamento (cada parte ≤ 3 MB em base64). Apagadas ao montar e as órfãs (> 1 h) a cada envio.
export const zapBackupPartes = pgTable('zap_backup_partes', {
  uploadId: text('upload_id').notNull(),
  parte: integer('parte').notNull(),
  userId: integer('user_id').notNull(),
  totalPartes: integer('total_partes').notNull(),
  criadoEm: timestamp('criado_em').defaultNow().notNull(),
}, (t) => ({ pk: uniqueIndex('zap_backup_partes_pk').on(t.uploadId, t.parte) }));

// Contador de envios por usuário e dia (São Paulo): proteção contra laço. Sobrevive à retenção dos backups.
export const zapBackupLimite = pgTable('zap_backup_limite', {
  userId: integer('user_id').notNull(),
  dia: text('dia').notNull(), // AAAA-MM-DD
  envios: integer('envios').notNull().default(0),
}, (t) => ({ pk: uniqueIndex('zap_backup_limite_pk').on(t.userId, t.dia) }));

// ── Sal Vita Sales AI (banco do PREMIUM, ORDERS_DATABASE_URL) ─────────────────────────────────
// Venda B2B da caixa de 10 kg. Contrato em shared/sales.ts; migração em server/db/salesMigrate.ts.
// Só acréscimos: nenhuma tabela existente muda. Lead de prospecção reaproveita `companies`/`contacts`
// (pipeline_type = 'outbound'); supressão continua nas listas existentes (suppressEmailGlobal).

export const salesSettings = pgTable('sales_settings', {
  key: text('key').primaryKey(),
  value: jsonb('value').notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
  updatedBy: text('updated_by'),
});

// Uma jornada por CONTATO (e-mail). Estado comercial; supressão e permissão são dimensões à parte.
export const salesJourneys = pgTable('sales_journeys', {
  id: serial('id').primaryKey(),
  contactId: integer('contact_id').notNull(),
  companyId: integer('company_id').notNull(),
  email: text('email').notNull(),
  state: text('state').notNull().default('IDENTIFIED'),
  stateVersion: integer('state_version').notNull().default(1),
  cadenceStep: integer('cadence_step').notNull().default(0),
  nextActionAt: timestamp('next_action_at'),
  pausedReason: text('paused_reason'),
  score: integer('score'),
  scoreReasons: jsonb('score_reasons').$type<string[]>(),
  segments: jsonb('segments').$type<string[]>(),
  eligibility: jsonb('eligibility').$type<{ ok: boolean; motivos: string[]; versao: string; em: string }>(),
  priority: integer('priority').notNull().default(0),
  lastContactedAt: timestamp('last_contacted_at'),
  lastEventAt: timestamp('last_event_at'),
  closedReason: text('closed_reason'),
  // Token do link de descadastro (UUID). `/api/unsubscribe` também procura aqui (server/routers/unsubscribe.ts).
  unsubToken: text('unsub_token'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (t) => ({
  contactUq: uniqueIndex('sales_journeys_contact_uq').on(t.contactId),
  emailUq: uniqueIndex('sales_journeys_email_uq').on(t.email),
  unsubTokenUq: uniqueIndex('sales_journeys_unsub_token_uq').on(t.unsubToken),
}));

// Lote diário de novos contatos (aprovação do dono no modo REVIEW).
export const salesBatches = pgTable('sales_batches', {
  id: serial('id').primaryKey(),
  batchDate: text('batch_date').notNull(), // YYYY-MM-DD, fuso de São Paulo
  status: text('status').notNull().default('draft'), // draft | approved | cancelled
  size: integer('size').notNull().default(0),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  approvedAt: timestamp('approved_at'),
  approvedBy: text('approved_by'),
  cancelledAt: timestamp('cancelled_at'),
}, (t) => ({ dateUq: uniqueIndex('sales_batches_date_uq').on(t.batchDate) }));

// Mensagem lógica (fila de saída). Estados em shared/sales.ts (MESSAGE_STATUSES).
export const salesMessages = pgTable('sales_messages', {
  id: serial('id').primaryKey(),
  logicalKey: text('logical_key').notNull(), // ex.: prosp:<journeyId>:<step>
  journeyId: integer('journey_id').notNull(),
  contactId: integer('contact_id').notNull(),
  companyId: integer('company_id').notNull(),
  batchId: integer('batch_id'),
  channel: text('channel').notNull().default('prospeccao_smtp'),
  step: integer('step').notNull(),
  toEmail: text('to_email').notNull(),
  subject: text('subject').notNull(),
  bodyText: text('body_text').notNull(),
  contentHash: text('content_hash').notNull(),
  messageIdHeader: text('message_id_header').notNull(),
  templateVersion: text('template_version'),
  status: text('status').notNull().default('PENDING'),
  approvedAt: timestamp('approved_at'),
  approvedBy: text('approved_by'),
  reservedBy: text('reserved_by'),
  reservedUntil: timestamp('reserved_until'),
  reservationTokenHash: text('reservation_token_hash'),
  fence: integer('fence').notNull().default(0),
  dispatchTokenHash: text('dispatch_token_hash'),
  dispatchExpiresAt: timestamp('dispatch_expires_at'),
  attempts: integer('attempts').notNull().default(0),
  nextRetryAt: timestamp('next_retry_at'),
  lastAttemptAt: timestamp('last_attempt_at'),
  lastError: text('last_error'),
  acceptedAt: timestamp('accepted_at'),
  failedAt: timestamp('failed_at'),
  cancelledReason: text('cancelled_reason'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (t) => ({
  logicalKeyUq: uniqueIndex('sales_messages_logical_key_uq').on(t.logicalKey),
  messageIdUq: uniqueIndex('sales_messages_message_id_uq').on(t.messageIdHeader),
}));

// Uma linha por tentativa de despacho, gravada ANTES de entregar ao SMTP (conciliação de UNKNOWN).
export const salesMessageAttempts = pgTable('sales_message_attempts', {
  id: serial('id').primaryKey(),
  messageId: integer('message_id').notNull(),
  fence: integer('fence').notNull(),
  executor: text('executor').notNull(),
  startedAt: timestamp('started_at').defaultNow().notNull(),
  outcome: text('outcome'), // DISPATCH_OUTCOMES ou EXPIRED
  smtpResponse: text('smtp_response'),
  finishedAt: timestamp('finished_at'),
});

// Caixa de entrada de eventos (Hermes, site, sistema). idempotency_key garante processar uma vez.
export const salesEvents = pgTable('sales_events', {
  id: serial('id').primaryKey(),
  idempotencyKey: text('idempotency_key').notNull(),
  source: text('source').notNull(), // hermes | site | sistema | admin
  type: text('type').notNull(),
  email: text('email'),
  contactId: integer('contact_id'),
  messageId: integer('message_id'),
  payload: jsonb('payload'),
  receivedAt: timestamp('received_at').defaultNow().notNull(),
  processedAt: timestamp('processed_at'),
  result: text('result'),
}, (t) => ({ keyUq: uniqueIndex('sales_events_key_uq').on(t.idempotencyKey) }));

// Central "Precisa de você": só exceção real.
export const salesExceptions = pgTable('sales_exceptions', {
  id: serial('id').primaryKey(),
  idempotencyKey: text('idempotency_key'),
  kind: text('kind').notNull(),
  severity: text('severity').notNull().default('normal'),
  title: text('title').notNull(),
  detail: text('detail'),
  evidence: jsonb('evidence'),
  companyId: integer('company_id'),
  contactId: integer('contact_id'),
  conversationId: text('conversation_id'),
  proposedAction: jsonb('proposed_action'),
  createdBy: text('created_by').notNull(), // hermes:<skill> | agente | sistema | admin
  status: text('status').notNull().default('open'), // open | resolved | dismissed
  resolvedBy: text('resolved_by'),
  resolvedAt: timestamp('resolved_at'),
  resolution: text('resolution'),
  crmTaskOpId: integer('crm_task_op_id'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
}, (t) => ({ keyUq: uniqueIndex('sales_exceptions_key_uq').on(t.idempotencyKey) }));

// Saída para o banco do CRM (ex.: criar tarefa do atendente). Gravada primeiro aqui, com chave
// de idempotência; o processamento marca as etapas. Ponte = módulo do servidor (V3.1, 16.4).
export const salesSyncOps = pgTable('sales_sync_ops', {
  id: serial('id').primaryKey(),
  idempotencyKey: text('idempotency_key').notNull(),
  kind: text('kind').notNull(), // criar_tarefa_crm
  payload: jsonb('payload').notNull(),
  status: text('status').notNull().default('pending'), // pending | processing | done | failed
  attempts: integer('attempts').notNull().default(0),
  lastError: text('last_error'),
  result: jsonb('result'),
  claimedUntil: timestamp('claimed_until'),
  doneAt: timestamp('done_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (t) => ({ keyUq: uniqueIndex('sales_sync_ops_key_uq').on(t.idempotencyKey) }));

// Opt-in por finalidade, com versão do texto e prova (V3.1, 16.5).
export const salesOptIns = pgTable('sales_opt_ins', {
  id: serial('id').primaryKey(),
  email: text('email').notNull(),
  scope: text('scope').notNull(), // OPT_IN_SCOPES
  consentVersion: text('consent_version').notNull(),
  consentText: text('consent_text').notNull(),
  source: text('source').notNull(), // agente | atacado | checkout
  proof: jsonb('proof'), // { conversationId?, ipHash?, userAgent? }
  createdAt: timestamp('created_at').defaultNow().notNull(),
  revokedAt: timestamp('revoked_at'),
});

// Base homologada do vendedor virtual: cada item é aprovado pelo dono. Só itens 'approved' chegam ao modelo.
export const salesAgentKb = pgTable('sales_agent_kb', {
  id: serial('id').primaryKey(),
  kind: text('kind').notNull(), // produto | politica | objecao | resposta_padrao | proibido
  key: text('key').notNull(),
  title: text('title').notNull(),
  content: text('content').notNull(),
  status: text('status').notNull().default('draft'), // draft | approved | archived
  version: integer('version').notNull().default(1),
  approvedBy: text('approved_by'),
  approvedAt: timestamp('approved_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (t) => ({ keyUq: uniqueIndex('sales_agent_kb_key_uq').on(t.key) }));

export const salesAgentConversations = pgTable('sales_agent_conversations', {
  id: text('id').primaryKey(), // uuid gerado no servidor
  visitorHash: text('visitor_hash'),
  profile: text('profile'), // revenda | consumo | null
  contactEmail: text('contact_email'),
  companyName: text('company_name'),
  status: text('status').notNull().default('open'), // open | handed_off | closed
  flagged: boolean('flagged').notNull().default(false),
  flagReason: text('flag_reason'),
  messageCount: integer('message_count').notNull().default(0),
  startedAt: timestamp('started_at').defaultNow().notNull(),
  lastAt: timestamp('last_at').defaultNow().notNull(),
  expiresAt: timestamp('expires_at'),
});

export const salesAgentMessages = pgTable('sales_agent_messages', {
  id: serial('id').primaryKey(),
  conversationId: text('conversation_id').notNull(),
  role: text('role').notNull(), // user | assistant | tool
  content: text('content').notNull(),
  toolName: text('tool_name'),
  toolPayload: jsonb('tool_payload'),
  blocked: boolean('blocked').notNull().default(false),
  blockReason: text('block_reason'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// Sinal de vida dos executores do Hermes.
export const salesHeartbeats = pgTable('sales_heartbeats', {
  executor: text('executor').primaryKey(),
  version: text('version'),
  lastSeenAt: timestamp('last_seen_at').defaultNow().notNull(),
  payload: jsonb('payload'),
});

// Cópia diária, no banco da Loja, do que o Sales AI precisa saber do CRM (descadastros e último
// e-mail de campanha por endereço). Evita consultar o banco do CRM a cada envio. Cada cópia é uma
// `geracao`; a vigente fica em sales_settings (chave `crm_espelho`). Ver server/lib/sales/espelhoCrm.ts.
export const salesCrmEspelho = pgTable('sales_crm_espelho', {
  geracao: bigint('geracao', { mode: 'number' }).notNull(),
  email: text('email').notNull(),
  suprimido: boolean('suprimido').notNull().default(false),
  ultimoEnvio: timestamp('ultimo_envio'),
}, (t) => ({ geracaoEmailUq: uniqueIndex('sales_crm_espelho_geracao_email_uq').on(t.geracao, t.email) }));

// Conferência do e-mail do cadastro da Receita para o Radar Premium (banco da Loja). O importador
// (`--perfil premium`) conta quantas empresas de TODA a base da Receita das UFs usam o mesmo e-mail;
// 1 = só esta. A ponte só trata o e-mail como `receita_unica` (elegível) se e-mail e release baterem
// com `radar_establishments`. Ver scripts/radar/import-receita.ts e premiumCandidatos.ts.
export const salesRadarEmailReceita = pgTable('sales_radar_email_receita', {
  cnpj: text('cnpj').primaryKey(),
  email: text('email').notNull(),
  empresasComEmail: integer('empresas_com_email').notNull(),
  sourceRelease: text('source_release').notNull(),
  verificadoEm: timestamp('verificado_em').defaultNow().notNull(),
});

// ── Vita Zap: atividade diária do atendente (08/12/2026, contrato 0786). A extensão manda o TOTAL do dia; o servidor guarda o MAIOR
// valor por campo (idempotente, dois computadores não se apagam). `data` = dia no fuso de Fortaleza (AAAA-MM-DD). Sem texto de mensagem.
export const zapAtividadeDiaria = pgTable('zap_atividade_diaria', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  data: date('data', { mode: 'string' }).notNull(),
  contatosFeitos: integer('contatos_feitos').notNull().default(0),
  contatosClientes: integer('contatos_clientes').notNull().default(0),
  agendamentos: integer('agendamentos').notNull().default(0),
  leadsCriados: integer('leads_criados').notNull().default(0),
  fasesMovidas: integer('fases_movidas').notNull().default(0),
  mensagensEnviadas: integer('mensagens_enviadas').notNull().default(0),
  versaoExtensao: varchar('versao_extensao', { length: 20 }),
  atualizadoEm: timestamp('atualizado_em', { withTimezone: true }).defaultNow().notNull(),
}, (t) => ({ userDataUq: uniqueIndex('zap_atividade_diaria_user_data_uq').on(t.userId, t.data) }));

// ── Vita Zap: base única de transportadoras e motoristas (08/12/2026, contrato 0786). Compartilhada por todos os usuários logados.
// Identidade: telefone canônico (com 55, só dígitos) quando houver; senão nome_hash. Nunca se apaga por sincronização.
export const zapTransportadores = pgTable('zap_transportadores', {
  id: serial('id').primaryKey(),
  nomeHash: varchar('nome_hash', { length: 128 }).notNull(),
  telefone: varchar('telefone', { length: 15 }),
  nome: varchar('nome', { length: 200 }).notNull(),
  nomeLimpo: varchar('nome_limpo', { length: 120 }),
  tipo: varchar('tipo', { length: 20 }).notNull(), // motorista | transportadora
  cidade: varchar('cidade', { length: 80 }),
  uf: char('uf', { length: 2 }),
  regioes: text('regioes').array().notNull().default([]),
  notas: text('notas'),
  origem: varchar('origem', { length: 10 }).notNull(), // nome | manual
  criadoPor: integer('criado_por').references(() => users.id, { onDelete: 'set null' }),
  criadoEm: timestamp('criado_em', { withTimezone: true }).defaultNow().notNull(),
  atualizadoEm: timestamp('atualizado_em', { withTimezone: true }).defaultNow().notNull(),
  editadoNoCrmEm: timestamp('editado_no_crm_em', { withTimezone: true }),
}, (t) => ({
  telefoneIdx: index('zap_transportadores_telefone_idx').on(t.telefone),
  nomeHashIdx: index('zap_transportadores_nome_hash_idx').on(t.nomeHash),
  ufIdx: index('zap_transportadores_uf_idx').on(t.uf),
}));

// ── Vita Zap: Memória Comercial Permanente (LGPD-minimizada: zero corpo de mensagem) ──────────────
// Armazena apenas metadados temporais, vínculos comerciais, nível de histórico e auditoria de alterações.
// Chave canônica: `tel:<digits>` quando há telefone válido, ou `nome_hash:<sha256>` quando não há.
export const memoriaComercial = pgTable('memoria_comercial', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  chaveCanonica: text('chave_canonica').notNull(),
  telefoneE164: text('telefone_e164'),
  nomeExibicao: text('nome_exibicao'),
  nomeNormalizado: text('nome_normalizado'),
  taskId: integer('task_id'),
  atendenteResponsavelId: integer('atendente_responsavel_id').references(() => users.id, { onDelete: 'set null' }),
  ultimaInteracaoEm: timestamp('ultima_interacao_em', { withTimezone: true }),
  ultimaEnviadaEm: timestamp('ultima_enviada_em', { withTimezone: true }),
  ultimaRecebidaEm: timestamp('ultima_recebida_em', { withTimezone: true }),
  ultimaCampanhaEm: timestamp('ultima_campanha_em', { withTimezone: true }),
  ultimaCompraEm: timestamp('ultima_compra_em', { withTimezone: true }),
  proximoAgendamentoEm: timestamp('proximo_agendamento_em', { withTimezone: true }),
  optOutGlobal: boolean('opt_out_global').notNull().default(false),
  nivelHistorico: text('nivel_historico').notNull().default('desconhecido'), // confirmado | parcial | desconhecido | nunca_contatado
  origemPrincipal: text('origem_principal').notNull().default('sistema'),
  confiabilidade: integer('confiabilidade').notNull().default(0),
  sincronizadoEm: timestamp('sincronizado_em', { withTimezone: true }).defaultNow().notNull(),
  retencaoAte: timestamp('retencao_ate', { withTimezone: true }),
  criadoEm: timestamp('criado_em', { withTimezone: true }).defaultNow().notNull(),
  atualizadoEm: timestamp('atualizado_em', { withTimezone: true }).defaultNow().notNull(),
}, (t) => ({
  userChaveUq: uniqueIndex('memoria_comercial_user_chave_uq').on(t.userId, t.chaveCanonica),
  telefoneIdx: index('memoria_comercial_telefone_idx').on(t.telefoneE164),
  userInteracaoIdx: index('memoria_comercial_user_interacao_idx').on(t.userId, t.ultimaInteracaoEm),
  taskIdx: index('memoria_comercial_task_idx').on(t.taskId),
}));

export const memoriaComercialEventos = pgTable('memoria_comercial_eventos', {
  id: serial('id').primaryKey(),
  memoriaId: integer('memoria_id').notNull().references(() => memoriaComercial.id, { onDelete: 'cascade' }),
  tipoEvento: text('tipo_evento').notNull(),
  atendenteId: integer('atendente_id').references(() => users.id, { onDelete: 'set null' }),
  origem: text('origem').notNull(),
  ocorreuEm: timestamp('ocorreu_em', { withTimezone: true }).notNull(),
  resumoObjetivo: text('resumo_objetivo'),
  criadoEm: timestamp('criado_em', { withTimezone: true }).defaultNow().notNull(),
}, (t) => ({
  memoriaOcorreuIdx: index('memoria_comercial_eventos_memoria_ocorreu_idx').on(t.memoriaId, t.ocorreuEm),
}));

export const memoriaComercialAuditoria = pgTable('memoria_comercial_auditoria', {
  id: serial('id').primaryKey(),
  memoriaId: integer('memoria_id').notNull().references(() => memoriaComercial.id, { onDelete: 'cascade' }),
  campoAlterado: text('campo_alterado').notNull(),
  valorAnterior: text('valor_anterior'),
  valorNovo: text('valor_novo'),
  origem: text('origem').notNull(),
  usuarioId: integer('usuario_id').references(() => users.id, { onDelete: 'set null' }),
  alteradoEm: timestamp('alterado_em', { withTimezone: true }).defaultNow().notNull(),
}, (t) => ({
  memoriaAlteradoIdx: index('memoria_comercial_auditoria_memoria_alterado_idx').on(t.memoriaId, t.alteradoEm),
}));
