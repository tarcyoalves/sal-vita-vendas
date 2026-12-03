// @vitest-environment jsdom
// 0.7.81: a prévia da lista mostrava nomes de ícone ("wds-ic-read") lidos de <svg><title>. Só texto visível; ícone sem texto vira rótulo curto.
import { describe, expect, it } from 'vitest';
import { lerLinhaCrm } from '../src/content/extrair';
import { ehNomeDeIcone, limparPreviaDeIcones, rotuloDeIcone } from '../src/shared/previa-icones';

const ic = (n: string): string => `<span data-icon="${n}"><svg><title>${n}</title></svg></span>`;
const linha = (previaHtml: string): HTMLElement => {
  const el = document.createElement('div');
  el.setAttribute('role', 'listitem');
  el.innerHTML = `<div><span dir="auto" title="Ana Cliente">Ana Cliente</span><div>11:40</div></div><div>${previaHtml}</div>`;
  return el;
};

describe('prévia sem nomes de ícone', () => {
  it('linha com ícones e texto: só o texto', () => {
    expect(lerLinhaCrm(linha(`${ic('wds-ic-read')}<span title="ok"><span>preciso de sal</span></span>`))?.previa).toBe('preciso de sal');
  });
  it('só ícone de áudio: "Áudio"; foto: "Foto"; mensagens temporárias; status sozinho: vazio', () => {
    expect(lerLinhaCrm(linha(`${ic('wds-ic-read')}${ic('ic-keyboard-voice-filled')}`))?.previa).toBe('Áudio');
    expect(lerLinhaCrm(linha(ic('wds-ic-image')))?.previa).toBe('Foto');
    expect(lerLinhaCrm(linha(ic('wds-ic-disappearing-messages')))?.previa).toBe('Mensagens temporárias');
    expect(lerLinhaCrm(linha(ic('wds-ic-read')))?.previa).toBe('');
  });
  it('nunca devolve wds-ic-/ic- (nem texto de ícone solto no HTML)', () => {
    const p = lerLinhaCrm(linha('<span>wds-ic-read</span><span>ic-keyboard-voice-filled</span>'))?.previa ?? '';
    expect(p).not.toMatch(/ic-/);
  });
  it('dados já gravados são limpos na exibição', () => {
    expect(limparPreviaDeIcones('wds-ic-read')).toBe('');
    expect(limparPreviaDeIcones('ic-keyboard-voice-filled')).toBe('Áudio');
    expect(limparPreviaDeIcones('wds-ic-disappearing-messages')).toBe('Mensagens temporárias');
    expect(limparPreviaDeIcones('wds-ic-read bom dia')).toBe('bom dia');
    expect(limparPreviaDeIcones('bom dia')).toBe('bom dia');
    expect(ehNomeDeIcone('wds-ic-read')).toBe(true);
    expect(ehNomeDeIcone('ic-ok? sim')).toBe(false);
    expect(rotuloDeIcone('wds-ic-doc-pdf')).toBe('Documento');
    expect(rotuloDeIcone('wds-ic-sticker')).toBe('Figurinha');
  });
});
