// Cadeia de provedores de LLM: usada pelo chat/análises do CRM (server/routers/ai.ts, via server/lib/aiChain.ts)
// e por outros routers (hoje: o Radar de Cargas).
//
// Cadeia: antigravity02 → antigravity (opcionais, endpoints do dono) → Groq → Cerebras →
// OpenRouter → NVIDIA → TokenRouter (opcional, último recurso). `antigravity` só entra quando as 3 variáveis estiverem
// configuradas; sem elas, o comportamento é idêntico ao de hoje.
export interface LlmMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface LlmCompletion {
  text: string;
  provider: string;
}

export interface LlmProviderConfig {
  provider: string;
  baseURL: string;
  apiKey: string;
  model: string;
}

// URLs e modelos padrão dos provedores. Fonte única: server/routers/ai.ts (via server/lib/aiChain.ts)
// importa daqui, então o chat do CRM e os demais usos têm a MESMA cadeia.
export const PROVIDER_BASE_URLS: Record<string, string> = {
  groq: 'https://api.groq.com/openai/v1',
  cerebras: 'https://api.cerebras.ai/v1',
  openrouter: 'https://openrouter.ai/api/v1',
  nvidia: 'https://integrate.api.nvidia.com/v1',
};

export const DEFAULT_MODELS: Record<string, string> = {
  groq: 'llama-3.3-70b-versatile',
  cerebras: 'gpt-oss-120b',
  openrouter: 'meta-llama/llama-3.3-70b-instruct:free',
  nvidia: 'meta/llama-3.3-70b-instruct',
};

export function modelFor(provider: string, env: Record<string, string | undefined>): string {
  return env[`${provider.toUpperCase()}_MODEL`] || DEFAULT_MODELS[provider];
}

// Pura — recebe o `env` em vez de ler `process.env` direto, para dar para testar
// sem mexer em variável de ambiente global.
/**
 * Só o código de erro curto que o provedor devolve (ex.: AUTH_002, model_not_found),
 * para diagnóstico no log. Nunca a mensagem inteira: ela pode ecoar parte do pedido.
 */
export function codigoDoErro(corpo: string): string | undefined {
  try {
    const j = JSON.parse(corpo) as { error?: { code?: unknown; type?: unknown } | string; code?: unknown };
    const e = typeof j.error === 'object' && j.error ? j.error : undefined;
    const bruto = e?.code ?? e?.type ?? j.code;
    const v = typeof bruto === 'string' || typeof bruto === 'number' ? String(bruto) : '';
    return /^[A-Za-z0-9_.-]{1,60}$/.test(v) ? v : undefined;
  } catch {
    return undefined;
  }
}

export function buildProviderChain(env: Record<string, string | undefined>): LlmProviderConfig[] {
  const chain: LlmProviderConfig[] = [];

  // antigravity02 (OmniRoute do dono, 17/11/2026) vem primeiro quando as 3 variáveis
  // ANTIGRAVITY02_* existem; o antigravity original continua logo atrás. Configuração
  // parcial é tratada como "não configurado".
  const { ANTIGRAVITY02_BASE_URL, ANTIGRAVITY02_API_KEY, ANTIGRAVITY02_MODEL } = env;
  if (ANTIGRAVITY02_BASE_URL && ANTIGRAVITY02_API_KEY && ANTIGRAVITY02_MODEL) {
    chain.push({
      provider: 'antigravity02',
      baseURL: ANTIGRAVITY02_BASE_URL.replace(/\/+$/, ''),
      apiKey: ANTIGRAVITY02_API_KEY,
      model: ANTIGRAVITY02_MODEL,
    });
  }

  // antigravity só entra com as 3 variáveis presentes — configuração parcial é
  // tratada como "não configurado" (ver PLANO-RADAR-CARGAS.md seção 4).
  const { ANTIGRAVITY_BASE_URL, ANTIGRAVITY_API_KEY, ANTIGRAVITY_MODEL } = env;
  if (ANTIGRAVITY_BASE_URL && ANTIGRAVITY_API_KEY && ANTIGRAVITY_MODEL) {
    chain.push({
      provider: 'antigravity',
      baseURL: ANTIGRAVITY_BASE_URL.replace(/\/+$/, ''),
      apiKey: ANTIGRAVITY_API_KEY,
      model: ANTIGRAVITY_MODEL,
    });
  }

  const rest: { provider: string; apiKey: string | undefined }[] = [
    { provider: 'groq', apiKey: env.GROQ_API_KEY },
    { provider: 'cerebras', apiKey: env.CEREBRAS_API_KEY },
    { provider: 'openrouter', apiKey: env.OPENROUTER_API_KEY },
    { provider: 'nvidia', apiKey: env.NVIDIA_API_KEY },
  ];
  for (const r of rest) {
    if (!r.apiKey) continue;
    chain.push({
      provider: r.provider,
      baseURL: PROVIDER_BASE_URLS[r.provider],
      apiKey: r.apiKey,
      model: modelFor(r.provider, env),
    });
  }

  // tokenrouter (chave gratuita do dono, 03/12/2026): último recurso da cadeia. Endpoint compatível
  // com OpenAI; só entra com as 3 variáveis TOKENROUTER_* (configuração parcial = não configurado).
  const { TOKENROUTER_BASE_URL, TOKENROUTER_API_KEY, TOKENROUTER_MODEL } = env;
  if (TOKENROUTER_BASE_URL && TOKENROUTER_API_KEY && TOKENROUTER_MODEL) {
    chain.push({
      provider: 'tokenrouter',
      baseURL: TOKENROUTER_BASE_URL.replace(/\/+$/, ''),
      apiKey: TOKENROUTER_API_KEY,
      model: TOKENROUTER_MODEL,
    });
  }

  return chain;
}

// fetch com timeout — mesmo motivo do fetchWithTimeout de ai.ts: sem isso, um
// provedor "pendurado" trava a função serverless até o limite dela.
async function fetchWithTimeout(url: string, opts: RequestInit, ms: number): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, { ...opts, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

// Mesma regra de ai.ts: só o 400 (request malformado) não tenta o próximo
// provedor. Tudo mais (429, 401/403, 404, 408, 5xx, erro de rede/abort sem
// status) vale a pena tentar no próximo.
function isRetryable(err: unknown): boolean {
  return (err as { status?: number } | undefined)?.status !== 400;
}

async function callOnce(cfg: LlmProviderConfig, messages: LlmMessage[], opts: { maxTokens: number; temperature: number; timeoutMs: number }): Promise<string> {
  const res = await fetchWithTimeout(`${cfg.baseURL}/chat/completions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${cfg.apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: cfg.model,
      messages,
      max_tokens: opts.maxTokens,
      temperature: opts.temperature,
    }),
  }, opts.timeoutMs);

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    const err = new Error(`LLM API ${res.status}: ${text.slice(0, 300)}`);
    (err as { status?: number }).status = res.status;
    (err as { codigo?: string }).codigo = codigoDoErro(text);
    throw err;
  }
  const data = await res.json() as { choices?: { message?: { content?: string } }[] };
  return data?.choices?.[0]?.message?.content ?? '';
}

export async function completeWithFallback(
  messages: LlmMessage[],
  opts: { maxTokens?: number; temperature?: number; label?: string; timeoutMs?: number } = {},
): Promise<LlmCompletion> {
  const chain = buildProviderChain(process.env);
  if (chain.length === 0) {
    throw new Error(
      'completeWithFallback: nenhum provedor de IA configurado (defina GROQ_API_KEY, CEREBRAS_API_KEY, OPENROUTER_API_KEY, NVIDIA_API_KEY ou os 3 ANTIGRAVITY_* / ANTIGRAVITY02_* / TOKENROUTER_*)',
    );
  }

  const callOpts = {
    maxTokens: opts.maxTokens ?? 800,
    temperature: opts.temperature ?? 0.7,
    timeoutMs: opts.timeoutMs ?? 30000,
  };
  const label = opts.label ?? 'LLM_CHAIN';

  let lastErr: unknown;
  const falhas: string[] = [];
  for (const cfg of chain) {
    try {
      const text = await callOnce(cfg, messages, callOpts);
      return { text, provider: cfg.provider };
    } catch (err) {
      lastErr = err;
      // Nunca logar a chave nem o conteúdo das mensagens — só provedor e status.
      const codigo = (err as { codigo?: string } | undefined)?.codigo;
      const status = (err as { status?: number } | undefined)?.status ?? 'rede';
      console.warn(`[${label}] provedor ${cfg.provider} falhou (status ${status}${codigo ? `, código ${codigo}` : ''})`);
      falhas.push(`${cfg.provider}=${status}`);
      if (!isRetryable(err)) throw err;
    }
  }
  // Uma linha só quando a cadeia INTEIRA falha (sem conteúdo nem chave): é o sinal de que a IA está fora do ar, por exemplo
  // por um modelo aposentado em GROQ_MODEL/NVIDIA_MODEL (todos 404) ou por limite de cota (todos 429).
  console.warn(`[${label}] cadeia inteira falhou: ${falhas.join(',')}`);
  throw lastErr instanceof Error ? lastErr : new Error('completeWithFallback: todos os provedores falharam');
}
