// Webmail do cadastro da Receita com o nome da empresa (dono, 29/11/2026): vale como caixa da loja;
// nome de pessoa nunca conta.
import { describe, it, expect } from 'vitest';
import { emailTemNomeDaEmpresa, palavrasProprias, razaoSocialComCpf } from '../server/lib/sales/nomeEmpresaEmail';
import { avaliarElegibilidade, motivosEmailReceita, type EntradaElegibilidade } from '../server/lib/sales/elegibilidade';
import { montarEntradaElegibilidade, type ContextoJornada } from '../server/lib/sales/operacoesPuro';

describe('palavras próprias do nome', () => {
  it('tira forma jurídica, termos genéricos, conectivos curtos e nomes de pessoa', () => {
    expect(palavrasProprias('EMPÓRIO DO SERTÃO LTDA')).toEqual(['emporio', 'sertao']);
    expect(palavrasProprias('MARIA DA SILVA ME')).toEqual([]);
    expect(palavrasProprias('Produtos Naturais Comércio')).toEqual([]);
    expect(palavrasProprias('Mercadinho Bom Preço')).toEqual(['preco']);
  });
  it('razão social com CPF no fim (MEI) é de pessoa', () => {
    expect(razaoSocialComCpf('JOSEFA GOMES DE LIMA 12345678901')).toBe(true);
    expect(razaoSocialComCpf('EMPORIO DO SERTAO LTDA')).toBe(false);
  });
});

describe('o endereço traz o nome da empresa?', () => {
  it('caixa da loja', () => {
    expect(emailTemNomeDaEmpresa('emporiodosertao@gmail.com', ['EMPORIO DO SERTAO', 'EMPORIO DO SERTAO LTDA'])).toBe(true);
    expect(emailTemNomeDaEmpresa('graosdoce.rn@hotmail.com', [null, 'GRAOS DOCE COMERCIO LTDA'])).toBe(true);
  });
  it('nome de pessoa não conta, nem quando é a razão social', () => {
    expect(emailTemNomeDaEmpresa('mariasilva@gmail.com', ['MARIA DA SILVA', 'MARIA DA SILVA ME'])).toBe(false);
    expect(emailTemNomeDaEmpresa('josefa.lima1980@gmail.com', ['CANTINHO NATURAL', 'JOSEFA GOMES DE LIMA 12345678901'])).toBe(false);
  });
  it('palavra do nome de MEI (razão com CPF) não conta, mas a do nome fantasia conta', () => {
    expect(emailTemNomeDaEmpresa('cantinhoverde@gmail.com', ['CANTINHO VERDE', 'JOSEFA GOMES 12345678901'])).toBe(true);
    expect(emailTemNomeDaEmpresa('josefagomes@gmail.com', [null, 'JOSEFA GOMES 12345678901'])).toBe(false);
  });
  it('termo genérico sozinho não conta', () => {
    expect(emailTemNomeDaEmpresa('produtosnaturais@gmail.com', ['PRODUTOS NATURAIS', 'PRODUTOS NATURAIS LTDA'])).toBe(false);
  });
});

const base: EntradaElegibilidade = {
  email: 'emporiodosertao@gmail.com', fonteEmail: 'receita_unica',
  urlFonte: 'https://arquivos.receitafederal.gov.br/dados/cnpj/dados_abertos_cnpj/2026-11/', compartilhadoPor: 1,
  empresaAtiva: true, segmentos: ['loja_natural'], evidencias: ['nome:emporio'], uf: 'RN', ufsDaOnda: ['RN'],
  canal: { ativo: true, politicaAprovada: true }, supressao: { premium: false, crm: false }, passo: 0, jaProspectado: false,
  nomesEmpresa: ['EMPORIO DO SERTAO', 'EMPORIO DO SERTAO LTDA'],
};

describe('elegibilidade', () => {
  it('webmail da Receita conferido com o nome da empresa é elegível', () => {
    expect(avaliarElegibilidade(base)).toMatchObject({ ok: true });
  });
  it('sem os nomes, ou com nome de pessoa, continua recusado', () => {
    expect(avaliarElegibilidade({ ...base, nomesEmpresa: undefined }).motivos).toContain('webmail_sem_publicacao_comercial');
    expect(avaliarElegibilidade({ ...base, email: 'mariasilva@gmail.com', nomesEmpresa: ['MARIA DA SILVA', 'MARIA DA SILVA ME'] }).motivos)
      .toContain('webmail_sem_publicacao_comercial');
  });
  it('a exceção vale só para a Receita conferida (receita_unica)', () => {
    expect(avaliarElegibilidade({ ...base, fonteEmail: 'social' }).motivos).toContain('webmail_sem_publicacao_comercial');
    expect(avaliarElegibilidade({ ...base, fonteEmail: 'receita' }).motivos).toContain('email_do_cadastro_cnpj');
  });
  it('as outras travas continuam: compartilhado, contador, pessoa', () => {
    expect(avaliarElegibilidade({ ...base, compartilhadoPor: 2 }).motivos).toContain('email_compartilhado');
    expect(avaliarElegibilidade({ ...base, email: 'emporiodosertao.contabil@gmail.com' }).motivos).toContain('email_de_contador');
    expect(avaliarElegibilidade({ ...base, email: 'jose.sertao@gmail.com' }).motivos).toContain('email_de_pessoa');
  });
  it('o resumo do importador usa a mesma regra', () => {
    expect(motivosEmailReceita('emporiodosertao@gmail.com', 1, ['EMPORIO DO SERTAO', null])).toEqual([]);
    expect(motivosEmailReceita('emporiodosertao@gmail.com', 1)).toEqual(['webmail_sem_publicacao_comercial']);
    expect(motivosEmailReceita('emporiodosertao@gmail.com', 2, ['EMPORIO DO SERTAO', null])).toEqual(['email_compartilhado']);
  });
  it('o ciclo e o envio passam os nomes da empresa para a regra', () => {
    const c = {
      journeyId: 1, companyId: 1, contactId: 1, email: base.email, fonte: 'receita_unica', urlFonte: base.urlFonte, uf: 'RN',
      cidade: null, empresa: 'EMPORIO DO SERTAO', empresaAtiva: true, segmentos: ['loja_natural'], evidencias: ['nome:emporio'],
      temSite: false, nomesEmpresa: ['EMPORIO DO SERTAO', 'EMPORIO DO SERTAO LTDA'],
    } as ContextoJornada;
    const entrada = montarEntradaElegibilidade(c, {
      compartilhadoPor: 1, supressao: { premium: false, crm: false }, passo: 0, jaProspectado: false,
      canal: { ativo: true, politicaAprovada: true }, ufsDaOnda: ['RN'],
    });
    expect(avaliarElegibilidade(entrada).ok).toBe(true);
  });
});
