// 0.7.73: varredura de CÓDIGO das duas funções novas (relatório da campanha e sugestões com um clique). Prova, pelo texto dos arquivos, que:
// nada novo envia mensagem; não há timer, polling nem varredura em segundo plano; não há chamada nova ao CRM; nenhum dado de cliente vai a
// serviço de terceiro; chrome.storage só no RepositorioLocal; chrome.downloads só em sidepanel/downloads.ts; o único .click() de envio fica em envio-humano.ts.

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const RAIZ = join(__dirname, '..');
const SRC = join(RAIZ, 'src');

const semComentarios = (c: string): string => c.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');
const ler = (p: string): string => semComentarios(readFileSync(join(RAIZ, p), 'utf8'));

function listar(dir: string): string[] {
  return readdirSync(dir).flatMap((nome) => {
    const p = join(dir, nome);
    return statSync(p).isDirectory() ? listar(p) : /\.(ts|tsx)$/.test(nome) ? [p] : [];
  });
}
const todos = listar(SRC).map((p) => ({ caminho: relative(RAIZ, p).replace(/\\/g, '/'), codigo: semComentarios(readFileSync(p, 'utf8')) }));

const NOVOS_RELATORIO = ['src/shared/relatorio-campanha.ts', 'src/sidepanel/RelatorioCampanha.tsx'];
const NOVOS_SUGESTOES = [
  'src/shared/sugestoes.ts',
  'src/shared/sugestoes-backup.ts',
  'src/content/crm/mensagens-abertas.ts',
  'src/content/crm/sugestoes-cartao.ts',
  'src/content/crm/sugestoes-conversa.ts',
  'src/sidepanel/Sugestoes.tsx',
];
const NOVOS = [...NOVOS_RELATORIO, ...NOVOS_SUGESTOES];

describe('arquivos novos (0.7.73)', () => {
  it('existem (sanidade do teste)', () => {
    for (const f of NOVOS) expect(todos.map((t) => t.caminho)).toContain(f);
  });

  it('nenhum timer, intervalo, alarme, requestAnimationFrame nem observador', () => {
    for (const f of NOVOS) expect(ler(f), f).not.toMatch(/setTimeout|setInterval|requestAnimationFrame|requestIdleCallback|chrome\.alarms|MutationObserver|IntersectionObserver|\.observe\(/);
  });

  it('nenhuma rede: sem fetch, XMLHttpRequest, WebSocket, sendBeacon, nem URL de serviço externo', () => {
    for (const f of NOVOS) {
      const c = ler(f);
      expect(c, f).not.toMatch(/\bfetch\s*\(|XMLHttpRequest|WebSocket|sendBeacon|EventSource/);
      expect(c, f).not.toMatch(/https?:\/\//);
    }
  });

  it('nenhuma chamada nova ao CRM (nem repositório remoto, nem funil, nem serviço)', () => {
    for (const f of NOVOS) expect(ler(f), f).not.toMatch(/zapFunil|servico-funil|funil-sync|funil-remoto|servico-crm|crm-remoto|crm-rede|crm-transporte|leadDoContato|funilSalvar|ehLeadsCRM|\.conta\(\)|runtime\.sendMessage/);
  });

  it('nenhum clique, evento de teclado, nem dispatchEvent: nada é enviado', () => {
    for (const f of NOVOS) {
      const c = ler(f);
      expect(c, f).not.toMatch(/\.click\s*\(|\.submit\s*\(|requestSubmit|dispatchEvent|KeyboardEvent|InputEvent|MouseEvent|PointerEvent|keydown|keyup|keypress|['"`]Enter['"`]/);
    }
  });

  it('as sugestões não falam em enviar: o código do content script só tem as palavras já permitidas', () => {
    for (const f of NOVOS_SUGESTOES.filter((x) => x.startsWith('src/content/'))) expect(ler(f), f).not.toMatch(/send|enviar/i);
  });

  it('chrome.* não é usado nos arquivos novos (storage só no RepositorioLocal; downloads só no adaptador)', () => {
    for (const f of NOVOS) expect(ler(f), f).not.toMatch(/\bchrome\./);
  });

  it('nenhum segundo módulo de chrome.downloads', () => {
    expect(todos.filter((t) => /chrome\.downloads|\bdownloads\.download/.test(t.codigo)).map((t) => t.caminho).sort()).toEqual(['src/sidepanel/downloads.ts']);
  });

  it('o relatório não escreve nada em lugar nenhum além do arquivo local: sem salvar/gravar/registrar', () => {
    for (const f of NOVOS_RELATORIO) expect(ler(f), f).not.toMatch(/salvar[A-Z]|registrar[A-Z]|\.put\(|\.add\(|\.delete\(|storage|localStorage|indexedDB/);
  });

  it('a única gravação do content script das sugestões passa pelo repositório (estado.fazer), nunca direto no storage', () => {
    const c = ler('src/content/crm/sugestoes-conversa.ts');
    expect(c).toMatch(/estado\.fazer/);
    expect(c).not.toMatch(/localStorage|sessionStorage|indexedDB|document\.cookie/);
  });

  it('as sugestões são avaliadas num lugar só: quando o cabeçalho da conversa aberta é desenhado', () => {
    const idx = ler('src/content/crm/index.ts');
    expect(idx.match(/sugestoes\.atualizar\(/g)).toHaveLength(1);
    expect(idx).toMatch(/atualizarCabecalho[\s\S]*sugestoes\.atualizar\(/);
  });

  it('o texto da resposta rápida vem do cadastro do dono: o módulo de regras não monta texto novo para a caixa', () => {
    const c = ler('src/content/crm/sugestoes-conversa.ts');
    expect(c).toMatch(/renderizarModelo\(s\.acao\.resposta\.texto/);
    expect(ler('src/shared/sugestoes.ts')).not.toMatch(/servico-ia|\bia\b|groq|openai|anthropic|gemini/i);
  });
});

describe('o resto da extensão continua com as mesmas travas', () => {
  it('o único .click() de envio fica em envio-humano.ts', () => {
    expect(todos.filter((t) => /\.click\s*\(|\.submit\s*\(|requestSubmit/.test(t.codigo)).map((t) => t.caminho)).toEqual(['src/content/envio-humano.ts']);
  });

  it('chrome.storage só no RepositorioLocal e nos arquivos que já o usavam', () => {
    const usam = todos.filter((t) => /chrome\.storage/.test(t.codigo) && !NOVOS.includes(t.caminho)).map((t) => t.caminho);
    for (const f of NOVOS) expect(usam).not.toContain(f);
  });

  it('o executor só ganhou o campo "modo" no registro do envio (nada muda no envio automático)', () => {
    const c = ler('src/sidepanel/executor.ts');
    expect(c.match(/modo: \(this\.deps\.obterEnvioAutomatico/g)).toHaveLength(1);
  });
});
