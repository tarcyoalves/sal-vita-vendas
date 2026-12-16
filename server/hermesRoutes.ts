// Rotas REST da ponte Hermes comercial → CRM Lembretes (contrato: docs/CONTRATO-HERMES-COMERCIAL.md).
// Segredo ÚNICO `HERMES_COMERCIAL_SECRET` (não reutiliza os SALES_HERMES_SECRET_*); ausente/curto = 503 "escopo desativado".
// Kill-switch: HERMES_COMERCIAL_DESLIGADO=1 → 503 em todas as rotas.
// Ordem em TODA rota (igual a server/salesRoutes.ts): limiter → teto de corpo → portão (autentica, SÓ ENTÃO aguarda o schema) → handler.
import type { Express, NextFunction, Request, RequestHandler, Response } from 'express';
import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import { getClientIp } from './lib/clientIp';
import { safeErr } from './lib/logSafe';
import { corpoExcedeLimite, decidirAutenticacao, idDaRota, tamanhoJson, validarCorpo } from './lib/sales/rotasPuro';
import { DESLIGADO_ENV, LIMITE_CORPO_HERMES, SEGREDO_ENV, atendenteBodySchema, interacaoBodySchema, leadBodySchema, tarefaBodySchema } from './lib/hermes/puro';
import { getAtendentes, getLead, getTags, postAtendente, postInteracao, postLead, postTarefa, type RespostaHermes } from './lib/hermes/operacoes';
import { getFollowups, getRelatorioVendas, postGerarTarefas, postResultadoFollowup } from './lib/hermes/operacoesFollowup';
import { resultadoBodySchema } from './lib/hermes/followup';
import { gerarTarefasBodySchema } from './lib/hermes/vendas';

export interface HermesRoutesDeps {
  aguardarSchemas: (req: Request) => Promise<void>;
}

function limitador(max: number): RequestHandler {
  return rateLimit({
    windowMs: 60_000, max, standardHeaders: true, legacyHeaders: false,
    keyGenerator: (req) => ipKeyGenerator(getClientIp(req)),
    message: { error: 'muitas requisições' },
  });
}

function tetoDeCorpo(limite: number): RequestHandler {
  return (req, res, next) => {
    if (corpoExcedeLimite(req.headers['content-length'], limite) || (req.body !== undefined && tamanhoJson(req.body) > limite)) {
      res.status(413).json({ error: 'corpo grande demais' });
      return;
    }
    next();
  };
}

function handler(tag: string, fn: (req: Request) => Promise<RespostaHermes>): RequestHandler {
  return (req, res) => {
    fn(req).then((r) => res.status(r.http).json(r.corpo)).catch((err) => {
      console.error(`[hermes-api] ${tag} falhou:`, safeErr(err));
      if (!res.headersSent) res.status(500).json({ error: 'erro interno' });
    });
  };
}

export const hermesDesligado = (env: Record<string, string | undefined> = process.env): boolean => (env[DESLIGADO_ENV] ?? '').trim() === '1';

export function registerHermesRoutes(app: Express, deps: HermesRoutesDeps): void {
  const portao: RequestHandler = (req: Request, res: Response, next: NextFunction) => {
    if (hermesDesligado()) { res.status(503).json({ error: 'desligado' }); return; }
    const auth = decidirAutenticacao(process.env[SEGREDO_ENV], req.headers.authorization);
    if (!auth.ok) {
      if (auth.http === 401) console.warn(`[hermes-api] ${req.method} ${req.path} → 401`);
      res.status(auth.http).json(auth.corpo);
      return;
    }
    deps.aguardarSchemas(req).then(() => next(), next);
  };

  const leitura = limitador(30);
  const escrita = limitador(20);
  const corpo = tetoDeCorpo(LIMITE_CORPO_HERMES);

  app.post('/api/hermes/lead', escrita, corpo, portao, handler('POST lead', async (req) => {
    const v = validarCorpo(leadBodySchema, req.body);
    return v.ok ? postLead(v.dados) : v;
  }));

  app.post('/api/hermes/tarefa', escrita, corpo, portao, handler('POST tarefa', async (req) => {
    const v = validarCorpo(tarefaBodySchema, req.body);
    return v.ok ? postTarefa(v.dados) : v;
  }));

  app.post('/api/hermes/interacao', escrita, corpo, portao, handler('POST interacao', async (req) => {
    const v = validarCorpo(interacaoBodySchema, req.body);
    return v.ok ? postInteracao(v.dados) : v;
  }));

  app.get('/api/hermes/lead', leitura, portao, handler('GET lead', async (req) => {
    const tel = typeof req.query.telefone === 'string' ? req.query.telefone.slice(0, 30) : '';
    return getLead(tel);
  }));

  app.get('/api/hermes/tags', leitura, portao, handler('GET tags', () => getTags()));
  // O dono escolhe o atendente (sem sorteio): lista dos ativos e definição por telefone.
  app.get('/api/hermes/atendentes', leitura, portao, handler('GET atendentes', () => getAtendentes()));
  app.post('/api/hermes/atendente', escrita, corpo, portao, handler('POST atendente', async (req) => {
    const v = validarCorpo(atendenteBodySchema, req.body);
    return v.ok ? postAtendente(v.dados) : v;
  }));
  // F3 follow-up (o CRM só informa quem acompanhar; quem envia é o Hermes) e F4 inteligência de vendas.
  app.get('/api/hermes/followups', leitura, portao, handler('GET followups', () => getFollowups()));
  app.post('/api/hermes/followups/:id/resultado', escrita, corpo, portao, handler('POST followup resultado', async (req) => {
    const id = idDaRota(req.params.id);
    if (id === null) return { http: 400, corpo: { error: 'id inválido' } };
    const v = validarCorpo(resultadoBodySchema, req.body);
    return v.ok ? postResultadoFollowup(id, v.dados) : v;
  }));
  app.get('/api/hermes/vendas/relatorio', leitura, portao, handler('GET vendas relatorio', () => getRelatorioVendas()));
  app.post('/api/hermes/vendas/gerar-tarefas', escrita, corpo, portao, handler('POST vendas gerar-tarefas', async (req) => {
    const v = validarCorpo(gerarTarefasBodySchema, req.body ?? {});
    return v.ok ? postGerarTarefas(v.dados.limite) : v;
  }));
}
