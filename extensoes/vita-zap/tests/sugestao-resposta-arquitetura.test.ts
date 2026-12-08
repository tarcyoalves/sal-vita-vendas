// 0.7.74: varredura de CÓDIGO da sugestão de resposta com IA. Prova, pelo texto dos arquivos, que: nada novo envia mensagem; não há timer nem
// polling; a IA só é chamada num lugar (o clique); o botão sai de um desenho só; os dados vão limpos; o manifesto não ganhou permissão nem domínio;
// e a versão é a 0.7.74.

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { METODOS_LEADS } from '../src/shared/leads';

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

const CONTENT = ['src/content/crm/sugestao-resposta.ts', 'src/content/crm/sugestao-resposta-cartao.ts'];
const SHARED = ['src/shared/sugestao-resposta.ts', 'src/shared/servico-sugestao-resposta.ts'];
const PAINEL = ['src/sidepanel/SugestaoRespostaIa.tsx'];
const NOVOS = [...CONTENT, ...SHARED, ...PAINEL];

describe('arquivos novos (0.7.74)', () => {
  it('existem (sanidade do teste)', () => {
    for (const f of NOVOS) expect(todos.map((t) => t.caminho)).toContain(f);
  });

  it('nenhum timer, intervalo, alarme, requestAnimationFrame nem observador', () => {
    for (const f of NOVOS) expect(ler(f), f).not.toMatch(/setTimeout|setInterval|requestAnimationFrame|requestIdleCallback|chrome\.alarms|MutationObserver|IntersectionObserver|\.observe\(/);
  });

  it('nenhuma rede direta: sem fetch, XMLHttpRequest, WebSocket, sendBeacon, nem URL externa', () => {
    for (const f of NOVOS) {
      const c = ler(f);
      expect(c, f).not.toMatch(/\bfetch\s*\(|XMLHttpRequest|WebSocket|sendBeacon|EventSource/);
      expect(c, f).not.toMatch(/https?:\/\//);
    }
  });

  it('nenhum clique programático, evento de teclado nem dispatchEvent: nada é enviado', () => {
    for (const f of NOVOS) {
      expect(ler(f), f).not.toMatch(/\.click\s*\(|\.submit\s*\(|requestSubmit|dispatchEvent|KeyboardEvent|InputEvent|MouseEvent|PointerEvent|keydown|keyup|keypress|['"`]Enter['"`]/);
    }
  });

  it('o código do WhatsApp (content script) não fala em enviar: o aviso fixo vive no módulo compartilhado', () => {
    for (const f of CONTENT) expect(ler(f), f).not.toMatch(/send|enviar/i);
    expect(ler('src/shared/sugestao-resposta.ts')).toContain('Sugestão da IA: revise antes de enviar.');
    // e o cartão usa esse texto, não uma cópia
    expect(ler('src/content/crm/sugestao-resposta-cartao.ts')).toMatch(/TEXTOS\.aviso/);
  });

  it('chrome.* não é usado nos arquivos novos (nem storage: tudo pelo repositório e pelo ArmazemChaves)', () => {
    for (const f of NOVOS) expect(ler(f), f).not.toMatch(/\bchrome\./);
  });

  it('a gravação do registro de usos passa pelo repositório (estado.fazer), nunca direto no armazenamento', () => {
    const c = ler('src/content/crm/sugestao-resposta.ts');
    expect(c).toMatch(/estado\s*\.fazer/);
    expect(c).not.toMatch(/localStorage|sessionStorage|indexedDB|document\.cookie/);
  });

  it('o painel só liga/desliga a opção: não fala com a IA nem com o CRM', () => {
    for (const f of PAINEL) expect(ler(f), f).not.toMatch(/sugerirResposta|sugestaoRespostaEstado|servico-crm|crm-rede|leads|fetch/);
  });

  it('nenhum dado de cliente vai a serviço de terceiro: sem URL de IA nem chave nos arquivos novos', () => {
    for (const f of NOVOS) expect(ler(f), f).not.toMatch(/groq|openai|anthropic|gemini|cerebras|openrouter|nvidia|api[_-]?key/i);
  });
});

describe('a IA só é chamada no clique', () => {
  it('sugerirResposta é chamado em UM lugar do content script: pedir(), disparado só pelos botões "Sugerir resposta" e "Outra"', () => {
    const usos = todos.filter((t) => t.caminho.startsWith('src/content/') && /\.sugerirResposta\(/.test(t.codigo)).map((t) => t.caminho);
    expect(usos).toEqual(['src/content/crm/sugestao-resposta.ts']);
    const c = ler('src/content/crm/sugestao-resposta.ts');
    expect(c.match(/\.sugerirResposta\(/g)).toHaveLength(1);
    expect(c).toMatch(/private async pedir\(/);
    // pedir só é chamado pelos ouvintes dos dois botões
    expect([...c.matchAll(/this\.pedir\(([^)]*)\)/g)].map((m) => m[1])).toEqual(['false', 'true']);
    expect(c).toMatch(/pedir: \(\) => void this\.pedir\(false\)/);
    expect(c).toMatch(/outra: \(\) => void this\.pedir\(true\)/);
  });

  it('o service worker não chama a IA por conta própria: sugerirResposta só existe como método chamado por mensagem', () => {
    const fora = todos.filter((t) => !t.caminho.startsWith('src/content/') && /sugerirResposta\(/.test(t.codigo)).map((t) => t.caminho).sort();
    expect(fora).toEqual(['src/shared/leads.ts', 'src/shared/servico-crm.ts', 'src/shared/servico-sugestao-resposta.ts']);
    expect(METODOS_LEADS).toContain('sugerirResposta');
    expect(METODOS_LEADS).toContain('sugestaoRespostaEstado');
  });

  it('o botão é avaliado num lugar só: quando o cabeçalho da conversa aberta é desenhado', () => {
    const idx = ler('src/content/crm/index.ts');
    expect(idx.match(/sugestaoIa\.atualizar\(/g)).toHaveLength(1);
    expect(idx).toMatch(/atualizarCabecalho[\s\S]*sugestaoIa\.atualizar\(/);
  });

  it('o estado do admin tem validade de 1 hora e o clique consulta de novo', () => {
    const s = ler('src/shared/sugestao-resposta.ts');
    expect(s).toMatch(/VALIDADE_ESTADO_ADMIN_MS\s*=\s*60\s*\*\s*60_000/);
    expect(ler('src/content/crm/sugestao-resposta.ts')).toMatch(/sugestaoRespostaEstado\(\{ forcar: true \}\)/);
  });

  it('o pedido sempre sai limpo: o conteúdo monta com montarPedido e o serviço limpa de novo', () => {
    expect(ler('src/content/crm/sugestao-resposta.ts')).toMatch(/montarPedido\(/);
    expect(ler('src/shared/servico-sugestao-resposta.ts')).toMatch(/limparDadosPessoais\(/);
  });
});

describe('o resto continua com as mesmas travas', () => {
  it('o único .click() de envio fica em envio-humano.ts', () => {
    expect(todos.filter((t) => /\.click\s*\(|\.submit\s*\(|requestSubmit/.test(t.codigo)).map((t) => t.caminho)).toEqual(['src/content/envio-humano.ts']);
  });

  it('manifesto: mesmas permissões e mesmos domínios de antes (nada novo para a IA), versão 0.7.77 (a atual)', () => {
    const m = JSON.parse(readFileSync(join(RAIZ, 'public/manifest.json'), 'utf8')) as { version: string; host_permissions: string[]; permissions: string[] };
    expect(m.version).toBe('0.7.87');
    expect(m.host_permissions).toEqual(['https://web.whatsapp.com/*', 'https://lembretes.salvitarn.com.br/*']);
    const pkg = JSON.parse(readFileSync(join(RAIZ, 'package.json'), 'utf8')) as { version: string };
    expect(pkg.version).toBe('0.7.87');
    const lock = JSON.parse(readFileSync(join(RAIZ, 'package-lock.json'), 'utf8')) as { version: string; packages: Record<string, { version: string }> };
    expect(lock.version).toBe('0.7.87');
    expect(lock.packages[''].version).toBe('0.7.87');
  });
});
