/**
 * CSP em vigor no host do CRM (lembretes.salvitarn.com.br).
 *
 * O vercel.json tem `routes`, então só os cabeçalhos dentro de `routes` valem (os do bloco
 * `headers` de cima são ignorados pela Vercel; conferido em produção). A rota geral
 * `/(.*)` continua com a CSP mínima para todos os hosts (loja Premium incluída); uma
 * rota extra, restrita ao host do CRM, acrescenta a política completa. Se a Vercel
 * somar as duas, a interseção é a política completa; se a segunda sobrescrever, também.
 *
 * Este teste trava três coisas:
 *  1. o host do CRM tem CSP em vigor (não só Report-Only) com as diretivas esperadas;
 *  2. a loja Premium NÃO foi afetada (nenhuma rota de host premium define CSP, e a
 *     rota geral continua só com a CSP mínima);
 *  3. todo domínio externo citado no código do cliente está classificado: ou liberado
 *     na política, ou numa lista de exceções com o motivo. Domínio novo no código sem
 *     classificação reprova o build — decida se o CRM precisa dele e libere em vercel.json.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';

const ROOT = join(__dirname, '..');
type Route = { src?: string; has?: { type: string; value: string }[]; headers?: Record<string, string>; continue?: boolean };
const vercel = JSON.parse(readFileSync(join(ROOT, 'vercel.json'), 'utf8')) as { routes: Route[] };

const isCrmHostRoute = (r: Route) => r.has?.some(h => h.type === 'host' && h.value === 'lembretes\\.salvitarn\\.com\\.br') && !!r.headers?.['Content-Security-Policy'];
const crmRoute = vercel.routes.find(isCrmHostRoute)!;

function parseCsp(v: string): Map<string, string[]> {
  const m = new Map<string, string[]>();
  for (const part of v.split(';')) {
    const [name, ...vals] = part.trim().split(/\s+/);
    if (name) m.set(name, vals);
  }
  return m;
}

const enforced = parseCsp(crmRoute?.headers?.['Content-Security-Policy'] ?? '');
const reportOnly = parseCsp(crmRoute?.headers?.['Content-Security-Policy-Report-Only'] ?? '');

describe('CSP do CRM — política em vigor', () => {
  it('existe uma rota só do host do CRM com CSP em vigor e Report-Only', () => {
    expect(crmRoute).toBeTruthy();
    expect(crmRoute.src).toBe('/(.*)');
    expect(crmRoute.continue).toBe(true);
    expect(crmRoute.has).toHaveLength(1);
    expect(reportOnly.size).toBeGreaterThan(0);
  });

  it('tem as diretivas esperadas', () => {
    expect(enforced.get('default-src')).toEqual(["'self'"]);
    for (const d of ['script-src', 'style-src', 'img-src', 'font-src', 'connect-src', 'manifest-src', 'worker-src']) {
      expect(enforced.has(d), d).toBe(true);
    }
    expect(enforced.get('object-src')).toEqual(["'none'"]);
    expect(enforced.get('frame-ancestors')).toEqual(["'none'"]);
    expect(enforced.get('base-uri')).toEqual(["'self'"]);
    expect(enforced.get('form-action')).toEqual(["'self'"]);
    expect(enforced.get('worker-src')).toEqual(["'self'"]);
    expect(enforced.get('manifest-src')).toEqual(["'self'"]);
  });

  it('script-src não aceita inline genérico nem eval nem curinga', () => {
    const s = enforced.get('script-src')!;
    expect(s).not.toContain("'unsafe-inline'");
    expect(s).not.toContain("'unsafe-eval'");
    expect(s.some(v => v === '*' || v === 'https:' || v === 'http:' || v === 'data:')).toBe(false);
    expect(s).toContain("'self'");
  });

  it('não libera Facebook/Pixel no CRM (o Pixel nunca carrega no host do CRM)', () => {
    expect(crmRoute.headers!['Content-Security-Policy']).not.toMatch(/facebook/i);
  });

  it('cada script inline executável de client/index.html está liberado por hash', () => {
    const html = readFileSync(join(ROOT, 'client/index.html'), 'utf8');
    const re = /<script(?![^>]*\bsrc=)([^>]*)>([\s\S]*?)<\/script>/g;
    const hashes = enforced.get('script-src')!;
    let n = 0, m: RegExpExecArray | null;
    while ((m = re.exec(html))) {
      if (/application\/ld\+json/.test(m[1]) || m[2].length === 0) continue; // dado / vazio: CSP não executa
      n++;
      const h = `'sha256-${createHash('sha256').update(m[2]).digest('base64')}'`;
      expect(hashes, `script inline sem hash na CSP (rode o cálculo e atualize vercel.json): ${h}`).toContain(h);
    }
    expect(n).toBeGreaterThan(0);
  });
});

describe('CSP do CRM — loja Premium intacta', () => {
  it('nenhuma rota de host premium define CSP', () => {
    for (const r of vercel.routes) {
      const premium = r.has?.some(h => /premium/.test(h.value));
      if (premium) expect(Object.keys(r.headers ?? {}).filter(k => /content-security-policy/i.test(k))).toEqual([]);
    }
  });

  it('a rota geral (todos os hosts) segue só com a CSP mínima', () => {
    const geral = vercel.routes.find(r => r.src === '/(.*)' && !r.has && r.headers?.['Content-Security-Policy']);
    expect(geral).toBeTruthy();
    expect(geral!.headers!['Content-Security-Policy']).toBe("object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'");
  });

  it('só existe UMA rota restrita ao host do CRM com CSP', () => {
    expect(vercel.routes.filter(isCrmHostRoute)).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------
// Varredura de domínios externos no cliente
// ---------------------------------------------------------------------------

/** Sources da política (diretiva → lista) permitem o host? Suporta 'https:' e curinga *.x. */
function permits(sources: string[] | undefined, host: string): boolean {
  if (!sources) return false;
  return sources.some(s => {
    if (s === 'https:') return true;
    if (!/^https?:\/\//.test(s)) return false;
    const h = s.replace(/^https?:\/\//, '');
    return h.startsWith('*.') ? host.endsWith(h.slice(1)) : h === host;
  });
}

/** Domínio → diretivas em que o CRM precisa dele (verificado contra a política). */
const LIBERADOS: Record<string, string[]> = {
  'fonts.googleapis.com': ['style-src', 'connect-src'], // CSS das fontes + runtimeCaching do service worker
  'fonts.gstatic.com': ['font-src'],
  'salvitarn.com.br': ['img-src'], // logotipo (webp/png) no AppShell, login e impressão
};

/** Domínio citado no código que o CRM NÃO precisa liberar, com o motivo. */
const EXCECOES: Record<string, string> = {
  'www.premium.salvitarn.com.br': 'só links/texto (rodapé, e-mails, modelos); nunca buscado pelo navegador',
  'wa.me': 'link de WhatsApp (navegação, não é recurso carregado)',
  'instagram.com': 'link no rodapé da loja (navegação)',
  'melhorrastreio.com.br': 'link de rastreio (navegação)',
  'buscacepinter.correios.com.br': 'link "Não sei meu CEP" da loja (navegação)',
  'www.sintegra.gov.br': 'link de consulta no card do Radar (navegação)',
  'schema.org': 'vocabulário JSON-LD / @context (dado, não recurso)',
  'www.w3.org': 'namespace xmlns de SVG (identificador, não rede)',
  'exemplo.com': 'texto de exemplo em placeholder',
  'connect.facebook.net': 'Pixel: só na loja Premium, depois do consentimento; o index.html aborta no host do CRM',
  'viacep.com.br': 'consulta de CEP só da landing da loja Premium (SalVitaLanding)',
};

function walk(dir: string, out: string[] = []): string[] {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(tsx?|css|html)$/.test(f)) out.push(p);
  }
  return out;
}

describe('CSP do CRM — domínios externos do cliente', () => {
  const files = [...walk(join(ROOT, 'client/src')), join(ROOT, 'client/index.html')];
  const hosts = new Set<string>();
  for (const f of files) {
    for (const m of readFileSync(f, 'utf8').matchAll(/https?:\/\/([a-zA-Z0-9][a-zA-Z0-9.-]*)/g)) hosts.add(m[1].replace(/\.$/, ''));
  }

  it('encontra os domínios conhecidos (varredura funcionando)', () => {
    expect(hosts.has('fonts.googleapis.com')).toBe(true);
    expect(hosts.has('salvitarn.com.br')).toBe(true);
  });

  it('todo domínio está liberado na política ou numa exceção documentada', () => {
    const naoClassificados = [...hosts].filter(h => !(h in LIBERADOS) && !(h in EXCECOES));
    expect(naoClassificados, 'domínio novo no cliente: libere em vercel.json (rota do host lembretes) e em LIBERADOS, ou documente em EXCECOES').toEqual([]);
  });

  it('cada domínio liberado está de fato permitido nas diretivas indicadas', () => {
    for (const [host, diretivas] of Object.entries(LIBERADOS)) {
      for (const d of diretivas) expect(permits(enforced.get(d), host), `${host} em ${d}`).toBe(true);
    }
  });

  it('exceções não ficam obsoletas (todo domínio listado ainda aparece no código)', () => {
    const sobrando = Object.keys(EXCECOES).filter(h => !hosts.has(h));
    expect(sobrando).toEqual([]);
  });
});
