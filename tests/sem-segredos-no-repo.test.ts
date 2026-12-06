import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

// O repositório é PÚBLICO. Este teste é o "secret-scan" do portão de deploy (`vercel-build` roda `npm test`):
// reprova se algum arquivo trouxer chave com o FORMATO de provedor que usamos. Só formatos de alta confiança,
// para não gerar falso positivo. O teste nunca imprime o valor achado: só arquivo, linha e tipo.
const RAIZ = resolve(__dirname, '..');
const IGNORAR_PASTAS = new Set(['node_modules', '.git', 'dist', '.claude', '.agents', 'coverage', '.vercel']);
const EXTENSOES = /\.(ts|tsx|js|mjs|cjs|json|md|txt|yml|yaml|sh|ps1|cmd|html|env|example|sql)$/i;

const PADROES: { tipo: string; re: RegExp }[] = [
  { tipo: 'Groq', re: /gsk_[A-Za-z0-9]{40,}/ },
  { tipo: 'Mercado Pago', re: /APP_USR-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/ },
  { tipo: 'Mercado Pago (token)', re: /APP_USR-[0-9]{12,}-[0-9]{6}-[0-9a-f]{32}-[0-9]+/ },
  { tipo: 'Brevo', re: /xkeysib-[a-f0-9]{64}/ },
  { tipo: 'NVIDIA', re: /nvapi-[A-Za-z0-9_-]{50,}/ },
  { tipo: 'OpenRouter', re: /sk-or-v1-[a-f0-9]{64}/ },
  { tipo: 'Google API', re: /AIza[0-9A-Za-z_-]{35}/ },
  { tipo: 'GitHub', re: /\b(?:ghp_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{60,})/ },
  { tipo: 'Vercel', re: /\bvcp_[A-Za-z0-9]{24,}/ },
  { tipo: 'Chave privada', re: /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/ },
  { tipo: 'AWS', re: /\bAKIA[0-9A-Z]{16}\b/ },
  // URL de banco com senha de verdade (host Neon). Marcadores de exemplo (USER, PASSWORD, SENHA, xxx...) não valem.
  { tipo: 'URL de banco Neon com senha', re: /postgres(?:ql)?:\/\/(?!USER|user|usuario|neondb_owner:PASSWORD)[^:\s/'"`]+:(?!PASSWORD|password|SENHA|senha|xxx|\*\*\*|\.\.\.|\$\{|<)[^@\s'"`]{8,}@[^\s'"`]*neon\.tech/ },
];

function arquivos(dir: string, acc: string[] = []): string[] {
  for (const nome of readdirSync(dir)) {
    if (IGNORAR_PASTAS.has(nome)) continue;
    const caminho = join(dir, nome);
    const st = statSync(caminho);
    if (st.isDirectory()) arquivos(caminho, acc);
    else if (st.size < 12_000_000 && (EXTENSOES.test(nome) || nome.startsWith('.env'))) acc.push(caminho);
  }
  return acc;
}

describe('segredos no repositório público', () => {
  it('nenhum arquivo traz chave com formato de provedor', () => {
    const achados: string[] = [];
    for (const arq of arquivos(RAIZ)) {
      if (arq.endsWith('sem-segredos-no-repo.test.ts')) continue;
      const linhas = readFileSync(arq, 'utf8').split('\n');
      linhas.forEach((linha, i) => {
        if (linha.length > 5000) return; // bundle minificado: o padrão acima já é específico, mas poupa tempo
        for (const { tipo, re } of PADROES) {
          if (re.test(linha)) achados.push(`${relative(RAIZ, arq)}:${i + 1} (${tipo})`);
        }
      });
    }
    expect(achados, `Possível segredo no código (valor omitido de propósito). Troque a chave no provedor e remova do arquivo:\n${achados.join('\n')}`).toEqual([]);
  });

  it('os padrões pegam um exemplo sintético de cada tipo (o teste não está cego)', () => {
    const amostras: Record<string, string> = {
      Groq: 'gsk_' + 'a'.repeat(52),
      'Mercado Pago': 'APP_USR-' + '1234abcd-12ab-34cd-56ef-1234567890ab',
      Brevo: 'xkeysib-' + 'a1'.repeat(32),
      NVIDIA: 'nvapi-' + 'A'.repeat(64),
      OpenRouter: 'sk-or-v1-' + 'b2'.repeat(32),
      'Google API': 'AIza' + 'x'.repeat(35),
      GitHub: 'ghp_' + 'c'.repeat(36),
      'Chave privada': '-----BEGIN PRIVATE KEY-----',
      'URL de banco Neon com senha': 'postgresql://dono:S3nhaRealLonga@ep-teste-123.us-east-2.aws.neon.tech/db',
    };
    for (const [tipo, texto] of Object.entries(amostras)) {
      const p = PADROES.find((x) => x.tipo === tipo);
      expect(p, tipo).toBeDefined();
      expect(p!.re.test(texto), tipo).toBe(true);
    }
  });

  it('exemplo com marcador de senha NÃO dispara', () => {
    const p = PADROES.find((x) => x.tipo === 'URL de banco Neon com senha')!;
    expect(p.re.test('postgresql://user:PASSWORD@ep-x.neon.tech/db')).toBe(false);
    expect(p.re.test('postgresql://neondb_owner:PASSWORD@ep-x.neon.tech/db')).toBe(false);
  });
});
