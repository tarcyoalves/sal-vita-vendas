// @vitest-environment jsdom
// 0.7.81: o script dev/falso-do-retrato.mjs monta um WhatsApp falso a partir de um retrato real; os seletores da extensão têm de achar as linhas nele.
import { describe, expect, it } from 'vitest';
import { gerarRetrato } from '../src/content/retrato';
import { lerLinhaCrm } from '../src/content/extrair';
import { linhasDaLista } from '../src/content/lista';
import { encontrar } from '../src/content/selectors';
// @ts-expect-error módulo .mjs de desenvolvimento, sem tipos
import { htmlDoRetrato } from '../dev/falso-do-retrato.mjs';
import { montarWhatsAppReal } from './ajuda/whatsapp-real-081';

describe('falso montado a partir de um retrato', () => {
  it('reconstrói lista, cabeçalho e rodapé com a mesma estrutura, sem nenhum texto real', () => {
    montarWhatsAppReal([{ nome: 'Euzer Cliente Ibia Mg', telefone: '5531988880001', previa: 'preciso de sal', minha: true }, { nome: 'Game Américas', telefone: '5511900000001', grupo: true }], 'Euzer Cliente Ibia Mg');
    const retrato = JSON.parse(JSON.stringify(gerarRetrato('0.7.81')));
    const html: string = htmlDoRetrato(retrato);
    expect(html).not.toContain('Euzer');
    expect(html).not.toContain('preciso de sal');
    document.documentElement.innerHTML = html.replace(/^[\s\S]*?<html[^>]*>/, '').replace(/<\/html>[\s\S]*$/, '');
    expect(encontrar(document, 'painelLateral')).not.toBeNull();
    expect(encontrar(document, 'caixaBusca')).not.toBeNull();
    const linhas = linhasDaLista();
    expect(linhas).toHaveLength(2);
    const l = lerLinhaCrm(linhas[0]);
    expect(l?.nome).toBe('x'.repeat('Euzer Cliente Ibia Mg'.length));
    expect(l?.previa).not.toMatch(/ic-/);
    expect(lerLinhaCrm(linhas[1])?.grupo).toBe(true); // o ícone de grupo (data-icon) sobrevive no retrato
    expect(document.querySelector('#main header span[title]')).not.toBeNull();
    expect(document.querySelector('#main footer [contenteditable]')).not.toBeNull();
  });
});
