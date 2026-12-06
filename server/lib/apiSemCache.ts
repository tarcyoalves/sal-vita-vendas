// Toda resposta da API (/api/*) é dinâmica e muitas levam dado pessoal ou o cookie da sessão: nenhum cache
// (navegador, proxy de empresa, CDN) pode guardá-la.
//
// Por que existe: o `Cache-Control: no-store` do vercel.json fica no bloco `headers`, que a Vercel IGNORA quando há
// `routes` (ver coordenacao/registro/2026-12-02-claude-seguranca-crm.md). Em produção as respostas da API saíam com
// `public, max-age=0, must-revalidate` (conferido com curl). Aqui o próprio Express fecha isso.
import type { RequestHandler } from 'express';

export const CACHE_CONTROL_API = 'no-store, no-cache, must-revalidate, private';

export const apiSemCache: RequestHandler = (_req, res, next) => {
  res.setHeader('Cache-Control', CACHE_CONTROL_API);
  res.setHeader('Pragma', 'no-cache');
  next();
};
