// @vitest-environment jsdom
//
// WhatsApp Web de 12/2026, reconstruído do retrato anônimo do dono: o data-id das mensagens não tem mais "true_"/"false_", e as classes não são
// confiáveis. A mensagem ENVIADA tem o ícone de status com aria-label (" Lida ", "Entregue", "Enviada", "Pendente"); a primeira de um bloco tem
// data-icon="tail-out". A recebida tem "tail-in" e nenhum rótulo de status. Dados fictícios.

import { describe, expect, it } from 'vitest';
import { mensagemEhMinha } from '../src/content/execucao';

function msg(html: string): HTMLElement {
  const d = document.createElement('div');
  d.setAttribute('data-testid', 'conv-msg-3EB0AB12CD34');
  d.setAttribute('data-id', '3EB0AB12CD34EF56');
  d.innerHTML = html;
  return d;
}

describe('mensagem minha no WhatsApp de 12/2026', () => {
  it('reconhece a enviada pelo rótulo de status, com ou sem a "cauda"', () => {
    expect(mensagemEhMinha(msg('<div data-testid="msg-container"><span>Bom dia</span><div data-testid="msg-meta"><span>09:20</span><span aria-label=" Lida "></span></div></div>'))).toBe(true);
    expect(mensagemEhMinha(msg('<span data-icon="tail-out"></span><div data-testid="msg-container"><span>Oi</span></div>'))).toBe(true);
    for (const r of ['Entregue', 'Enviada', 'Pendente', 'Read', 'Delivered']) {
      expect(mensagemEhMinha(msg(`<div data-testid="msg-meta"><span aria-label="${r}"></span></div>`)), r).toBe(true);
    }
  });

  it('não confunde a recebida, nem a que cita uma mensagem minha', () => {
    expect(mensagemEhMinha(msg('<span data-icon="tail-in"></span><div data-testid="msg-container"><span>Bom dia</span><div data-testid="msg-meta"><span>08:12</span></div></div>'))).toBe(false);
    expect(mensagemEhMinha(msg('<div data-testid="quoted-message"><span aria-label=" Lida "></span>texto citado</div><div data-testid="msg-meta"><span>08:12</span></div>'))).toBe(false);
    expect(mensagemEhMinha(msg('<div data-testid="msg-meta"><span aria-label="Mensagem de voz"></span></div>'))).toBe(false);
  });
});
