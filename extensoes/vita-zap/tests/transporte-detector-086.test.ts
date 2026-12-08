// 0.7.86: transportadoras e motoristas pelo NOME. Nomes e telefones fictícios.

import { describe, expect, it } from 'vitest';
import { PALAVRAS_PADRAO, detectarTransporte, normalizarPalavras, palavrasDoTexto, textoDasPalavras } from '../src/shared/transporte';
import { absorverNomes, contagemPorUf, estadoTransporteVazio, filtrarTransportadores, marcarComoNaoTransporte, marcarComoTransporte, mesclarTransporte, normalizarEstadoTransporte, planejarEnvioTransporte, confirmarEnvioTransporte, editarTransportador } from '../src/shared/transporte-base';
import { hashDoNome } from '../src/shared/equipe';
import { regiaoDaUf, ufDoTelefone } from '../src/shared/regiao';

const T = 1_000;

describe('detectarTransporte: o que é transporte', () => {
  it.each([
    ['JULIANO MOTORISTA ARACAJU SE', { tipo: 'motorista', nomeLimpo: 'Juliano', cidade: 'Aracaju', uf: 'SE' }],
    ['Carlos Moto Natal Rn', { tipo: 'motorista', nomeLimpo: 'Carlos', cidade: 'Natal', uf: 'RN' }],
    ['Transp Silva Fortaleza CE', { tipo: 'transportadora', nomeLimpo: 'Silva', cidade: 'Fortaleza', uf: 'CE' }],
    ['LOG Express SP', { tipo: 'transportadora', nomeLimpo: 'Express', uf: 'SP' }],
    ['Transportes Boa Esperança Feira de Santana BA', { tipo: 'transportadora', nomeLimpo: 'Boa Esperança', cidade: 'Feira de Santana', uf: 'BA' }],
    ['Zé Caminhoneiro Mossoró RN', { tipo: 'motorista', nomeLimpo: 'Zé', cidade: 'Mossoró', uf: 'RN' }],
    ['Transportadora Rio Branco', { tipo: 'transportadora', nomeLimpo: 'Rio Branco' }],
    ['Pedro Truck', { tipo: 'motorista', nomeLimpo: 'Pedro' }],
    ['Agregado Marcos Souza PE', { tipo: 'motorista', nomeLimpo: 'Marcos Souza', uf: 'PE' }],
    ['Logística Sul PR', { tipo: 'transportadora', nomeLimpo: 'Sul', uf: 'PR' }],
    ['Maria (Carreteira) Carreta Recife PE', { tipo: 'motorista', nomeLimpo: 'Maria Carreteira', cidade: 'Recife', uf: 'PE' }],
    ['joão-motorista-são luís ma', { tipo: 'motorista', nomeLimpo: 'João', cidade: 'São Luís', uf: 'MA' }],
  ])('%s', (nome, esperado) => {
    const d = detectarTransporte(nome);
    expect(d).toMatchObject(esperado);
  });

  it('"Maria (Carreteira) Carreta ..." : só palavras inteiras da lista contam (Carreteira é da lista, o nome limpo não perde o que não é de tipo)', () => {
    expect(detectarTransporte('Maria Carreta Recife PE')?.tipo).toBe('motorista');
  });

  it.each(['Motorola Assistência', 'Ana Cliente Recife PE', 'Motociclista Lojas', 'Transparente Vidros', 'Logo Marca Design', 'Catálogo Fretadora', 'Marcos Silva', '', '   ', '+55 84 99999-0000', 'Pe Se Ba'])('não é transporte: "%s"', (nome) => {
    expect(detectarTransporte(nome)).toBeNull();
  });

  it('"Fretes" sozinho é transportadora (decisão: a palavra da lista basta), sem nome limpo', () => {
    const d = detectarTransporte('Fretes');
    expect(d).toMatchObject({ tipo: 'transportadora', nomeLimpo: '' });
  });

  it('sem UF no nome, a UF vem do DDD do telefone; com UF no nome, vale a do nome', () => {
    expect(detectarTransporte('Paulo Motorista', { telefone: '5579999990000' })).toMatchObject({ uf: 'SE', ufDoNome: false });
    expect(detectarTransporte('Paulo Motorista RN', { telefone: '5579999990000' })).toMatchObject({ uf: 'RN', ufDoNome: true });
    expect(detectarTransporte('Paulo Motorista', { telefone: '14155550100' })?.uf).toBeUndefined();
  });

  it('sem UF no nome não se arrisca a cidade: o que sobra fica no nome', () => {
    expect(detectarTransporte('João Motorista Autônomo')).toMatchObject({ nomeLimpo: 'João Autônomo' });
    expect(detectarTransporte('João Motorista Autônomo')?.cidade).toBeUndefined();
  });

  it('a lista é editável: palavra nova entra, "*" vale começo de palavra, padrão volta se a lista fica vazia', () => {
    const p = normalizarPalavras({ motorista: palavrasDoTexto('Carreteiro*, bitrem'), transportadora: [] });
    expect(p.motorista).toEqual(['CARRETEIRO*', 'BITREM']);
    expect(p.transportadora).toEqual(PALAVRAS_PADRAO.transportadora);
    expect(detectarTransporte('Ari Bitrem MG', { palavras: p })).toMatchObject({ tipo: 'motorista', nomeLimpo: 'Ari', uf: 'MG' });
    expect(detectarTransporte('Ari Carreteiros MG', { palavras: p })?.tipo).toBe('motorista');
    expect(detectarTransporte('Ari Moto MG', { palavras: p })).toBeNull(); // "moto" saiu da lista
    expect(palavrasDoTexto(textoDasPalavras(['A', 'B*']))).toEqual(['A', 'B*']);
    expect(normalizarPalavras('lixo')).toEqual(PALAVRAS_PADRAO);
  });

  it('regiões: UF -> região e DDD -> UF', () => {
    expect(regiaoDaUf('SE')).toBe('NE'); // Sergipe é do Nordeste
    expect(regiaoDaUf('SP')).toBe('SE');
    expect(regiaoDaUf('xx')).toBeNull();
    expect(ufDoTelefone('5584988887777')).toBe('RN');
  });
});

describe('base local de transportadores', () => {
  const nomes = [{ nome: 'JULIANO MOTORISTA ARACAJU SE' }, { nome: 'Ana Cliente Recife PE' }, { nome: 'Transp Silva Fortaleza CE', telefone: '84999990001' }];

  it('absorve só o que é transporte, com cidade, UF e a região começando pela UF do contato', () => {
    const { estado, resumo } = absorverNomes(estadoTransporteVazio(), nomes, T);
    expect(resumo).toEqual({ novos: 2, atualizados: 0 });
    const j = estado.itens[hashDoNome('JULIANO MOTORISTA ARACAJU SE')]!;
    expect(j).toMatchObject({ tipo: 'motorista', nomeLimpo: 'Juliano', cidade: 'Aracaju', uf: 'SE', regioes: ['SE'], origem: 'nome' });
    expect(Object.keys(estado.itens)).toHaveLength(2);
    expect(estado.itens[hashDoNome('Transp Silva Fortaleza CE')]?.telefone).toBe('558499990001'.replace('558499990001', '5584999990001').replace(/^(55\d{2})9(\d{8})$/, '$1$2'));
  });

  it('é idempotente (de novo = nada muda) e acrescenta o telefone quando ele aparece depois', () => {
    const a = absorverNomes(estadoTransporteVazio(), nomes, T).estado;
    const b = absorverNomes(a, nomes, T + 1);
    expect(b.resumo).toEqual({ novos: 0, atualizados: 0 });
    expect(b.estado).toBe(a);
    const c = absorverNomes(a, [{ nome: 'JULIANO MOTORISTA ARACAJU SE', telefone: '79999990000' }], T + 2);
    expect(c.resumo.atualizados).toBe(1);
    expect(c.estado.itens[hashDoNome('JULIANO MOTORISTA ARACAJU SE')]?.telefone).toBe('557999990000');
  });

  it('"Não é transporte" tira e não volta sozinho; "É transportadora/motorista" volta com origem manual, mesmo sem palavra no nome', () => {
    let e = absorverNomes(estadoTransporteVazio(), nomes, T).estado;
    e = marcarComoNaoTransporte(e, { nome: 'Transp Silva Fortaleza CE' });
    expect(e.itens[hashDoNome('Transp Silva Fortaleza CE')]).toBeUndefined();
    expect(absorverNomes(e, nomes, T + 5).resumo.novos).toBe(0);
    e = marcarComoTransporte(e, { nome: 'Seu Zé do Frete Grande' }, { tipo: 'motorista', regioes: ['pe', 'BA', 'xx'] }, T + 6);
    expect(e.itens[hashDoNome('Seu Zé do Frete Grande')]).toMatchObject({ origem: 'manual', tipo: 'motorista', regioes: ['PE', 'BA'] });
    // a detecção pelo nome não desfaz o que o atendente escolheu
    const f = absorverNomes(e, [{ nome: 'Seu Zé do Frete Grande' }], T + 7).estado;
    expect(f.itens[hashDoNome('Seu Zé do Frete Grande')]?.origem).toBe('manual');
    e = marcarComoTransporte(e, { nome: 'Transp Silva Fortaleza CE' }, { tipo: 'transportadora' }, T + 8);
    expect(e.excluidos).not.toContain(hashDoNome('Transp Silva Fortaleza CE'));
  });

  it('editar regiões vale mais que a detecção; filtros por tipo, UF, região, interesse e busca; contagem por UF', () => {
    let e = absorverNomes(estadoTransporteVazio(), [...nomes, { nome: 'Luiz Motorista Salvador BA' }], T).estado;
    e = editarTransportador(e, hashDoNome('JULIANO MOTORISTA ARACAJU SE'), { regioes: ['SE', 'BA', 'AL'] }, T + 1);
    expect(absorverNomes(e, nomes, T + 2).resumo.atualizados).toBe(0);
    const todos = Object.values(e.itens);
    expect(filtrarTransportadores(todos, { tipo: 'motorista' }).map((t) => t.nomeLimpo)).toEqual(['Juliano', 'Luiz']);
    expect(filtrarTransportadores(todos, { uf: 'CE' }).map((t) => t.nomeLimpo)).toEqual(['Silva']);
    expect(filtrarTransportadores(todos, { regiao: 'NE' })).toHaveLength(3);
    expect(filtrarTransportadores(todos, { regiao: 'SE' })).toHaveLength(0);
    expect(filtrarTransportadores(todos, { interesse: 'AL' }).map((t) => t.nomeLimpo)).toEqual(['Juliano']);
    expect(filtrarTransportadores(todos, { busca: 'aracaju' })).toHaveLength(1);
    expect(contagemPorUf(todos)).toEqual({ SE: 1, CE: 1, BA: 1 });
  });

  it('o plano manda só o que mudou desde a foto confirmada, em lotes de 200, no formato do contrato', () => {
    const muitos = Array.from({ length: 450 }, (_, i) => ({ nome: `Fulano${i} Motorista Natal RN` }));
    let e = absorverNomes(estadoTransporteVazio(), muitos, T).estado;
    const lotes = planejarEnvioTransporte(e);
    expect(lotes.map((l) => l.length)).toEqual([200, 200, 50]);
    for (const l of lotes) e = confirmarEnvioTransporte(e, l, T + 1);
    expect(planejarEnvioTransporte(e)).toEqual([]);
    e = editarTransportador(e, hashDoNome("Fulano3 Motorista Natal RN"), { regioes: ['RN', 'PB'] }, T + 2);
    const depois = planejarEnvioTransporte(e);
    expect(depois).toHaveLength(1);
    expect(depois[0]).toHaveLength(1);
    expect(Object.keys(depois[0]![0]!.item).sort()).toEqual(['cidade', 'nome', 'nomeHash', 'nomeLimpo', 'origem', 'regioes', 'tipo', 'uf']);
  });

  it('estado antigo ou estranho é lido sem erro; backup mescla sem apagar e respeita exclusões', () => {
    expect(normalizarEstadoTransporte(null)).toEqual(estadoTransporteVazio());
    expect(normalizarEstadoTransporte({ itens: { x: { nome: 'A', tipo: 'bicicleta' } }, excluidos: [1, 'h'], fotos: 3 })).toMatchObject({ itens: {}, excluidos: ['h'], fotos: {} });
    const atual = absorverNomes(estadoTransporteVazio(), [{ nome: 'Luiz Motorista Salvador BA' }], T).estado;
    const vindo = absorverNomes(estadoTransporteVazio(), nomes, T).estado;
    const m = mesclarTransporte(atual, { ...vindo, excluidos: [hashDoNome('Transp Silva Fortaleza CE')] }, 'mesclar');
    expect(Object.values(m.itens).map((t) => t.nomeLimpo).sort()).toEqual(['Juliano', 'Luiz']);
    expect(mesclarTransporte(atual, vindo, 'substituir').fotos).toEqual({});
  });
});
