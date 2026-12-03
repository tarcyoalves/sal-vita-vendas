// Monta um WhatsApp FALSO a partir de um retrato REAL (arquivo "vita-zap-retrato-*.json" gerado pelo botão "Gerar retrato do WhatsApp (para suporte)").
// Uso:  node dev/falso-do-retrato.mjs retrato.json falso-do-retrato.html
// O HTML tem a MESMA estrutura (tags, role, aria-label, data-testid, data-icon, data-id, title) da página real; os textos viram "x" do mesmo
// comprimento ("[txt:12]" -> "xxxxxxxxxxxx"). Clicar num elemento DENTRO de uma linha da lista abre a conversa (cabeçalho com o título da linha);
// clicar no contêiner externo não abre (como o real). Serve de entrada para o harness Playwright e para os testes de seletores. Nada é enviado.

import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const VAZIOS = new Set(['input', 'img', 'br', 'hr', 'path', 'use']);
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const texto = (t) => {
  const m = /^\[txt:(\d+)\]$/.exec(t);
  return m ? 'x'.repeat(Math.min(Number(m[1]), 400)) : String(t);
};

/** Um nó do retrato -> HTML. */
export function noParaHtml(no) {
  if (typeof no === 'string') return esc(texto(no));
  if (!no || typeof no !== 'object') return '';
  const attrs = Object.entries(no.a ?? {}).map(([k, v]) => ` ${k}="${esc(k === 'title' || k === 'aria-label' ? texto(v) : v)}"`).join('');
  const abre = `<${no.t}${attrs}>`;
  if (VAZIOS.has(no.t)) return abre;
  return `${abre}${(no.c ?? []).map(noParaHtml).join('')}</${no.t}>`;
}

/** O retrato inteiro -> um HTML completo, com o esqueleto #app/#side/#pane-side/#main que os seletores esperam. */
export function htmlDoRetrato(retrato) {
  const linhas = (retrato.busca?.emUso ? retrato.busca.resultados : retrato.lista) ?? [];
  const lista = linhas.map((l, i) => noParaHtml(l).replace(/^<div /, `<div style="transform:translateY(${i * 72}px);position:absolute;left:0;right:0;height:72px" `)).join('');
  const busca = retrato.busca?.caixa ? noParaHtml(retrato.busca.caixa) : '<input role="textbox" data-tab="3" aria-label="Pesquisar ou começar uma nova conversa">';
  const cab = retrato.cabecalho ? noParaHtml(retrato.cabecalho) : '';
  const rod = retrato.rodape ? noParaHtml(retrato.rodape) : '';
  const msgs = (retrato.mensagens ?? []).map(noParaHtml).join('');
  const gaveta = retrato.gaveta ? noParaHtml(retrato.gaveta) : '';
  return `<!doctype html><html lang="${esc(retrato.idioma || 'pt-BR')}"><head><meta charset="utf-8"><title>WhatsApp falso (do retrato ${esc(retrato.extensao ?? '')})</title>
<style>#app{display:flex;height:100vh}#side{width:420px;position:relative;display:flex;flex-direction:column}#pane-side{flex:1;overflow:auto;position:relative}#lista{position:relative;height:${Math.max(linhas.length, 1) * 72}px}#main{flex:1;display:flex;flex-direction:column}[role=listitem]{border-bottom:1px solid #ddd}</style></head>
<body><div id="app"><div id="side"><header><span>Conversas</span></header><div>${busca}</div><div id="pane-side"><div id="lista">${lista}</div></div></div>
<div id="main">${cab}<div id="msgs">${msgs}</div>${rod}</div>${gaveta}</div>
<script>
(function(){var lista=document.getElementById('lista');var main=document.getElementById('main');
lista.addEventListener('click',function(e){var li=e.target.closest('[role="listitem"]');if(!li||e.target===li)return;
var t=li.querySelector('span[dir="auto"][title], span[title]');var h=main.querySelector('header span[title]');if(t&&h){h.setAttribute('title',t.getAttribute('title'));h.textContent=t.textContent;}
window.__aberturas=(window.__aberturas||[]).concat([t?t.getAttribute('title'):'']);});})();
</script></body></html>`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [entrada, saida] = process.argv.slice(2);
  if (!entrada || !saida) {
    console.error('Uso: node dev/falso-do-retrato.mjs retrato.json falso-do-retrato.html');
    process.exit(1);
  }
  writeFileSync(saida, htmlDoRetrato(JSON.parse(readFileSync(entrada, 'utf8'))));
  console.log(`Gravado ${saida}`);
}
