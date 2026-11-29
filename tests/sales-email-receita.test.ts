// Caminho 1 (dono, 29/11/2026): o e-mail do cadastro da Receita pode ser usado na prospecção do
// Premium, com travas — só esta empresa usa o e-mail na base inteira da Receita das UFs, sem cara de
// contador, de pessoa ou de webmail; e o dono aprova lote a lote (REVIEW).
import { describe, it, expect, vi } from 'vitest';

// premiumCandidatos → enrichment → server/db cria o cliente do banco ao carregar (sem conectar).
vi.hoisted(() => { process.env.DATABASE_URL ??= 'postgres://test:test@localhost:5432/test'; });
import { readFileSync } from 'node:fs';
import { createContadorEmailsReceita } from '../server/lib/radar/receitaParse';
import { avaliarElegibilidade, motivosEmailReceita, pareceContador, type EntradaElegibilidade } from '../server/lib/sales/elegibilidade';
import { emailReceitaConferido, montarCandidatoPremium, urlDadosAbertosCnpj } from '../server/lib/radar/premiumCandidatos';
import { fonteDoCanal, fonteEmailDoRadar, canalDoContato } from '../server/lib/sales/operacoesPuro';
import { perfilTag } from '../server/lib/radar/premiumImport';
import { motivoFiltradoInvalido } from '../server/lib/radar/filteredFile';
import { MOTIVOS } from '../client/src/pages/admin/sales/motivos';

/** Linha de ESTABELECIMENTOS da Receita (30 campos entre aspas, separados por `;`). */
function linha(o: { basico: string; ordem?: string; uf: string; email: string; situacao?: string; cnae?: string }): string {
  const f = new Array<string>(30).fill('');
  f[0] = o.basico; f[1] = o.ordem ?? '0001'; f[2] = '00'; f[3] = '1'; f[5] = o.situacao ?? '02';
  f[11] = o.cnae ?? '4729699'; f[19] = o.uf; f[27] = o.email;
  return f.map((x) => `"${x}"`).join(';');
}

describe('contagem do e-mail na base inteira das UFs', () => {
  it('conta EMPRESAS (CNPJ básico), qualquer CNAE e situação; filial não conta de novo', () => {
    const c = createContadorEmailsReceita(new Set(['RN', 'CE']));
    c.addLine(linha({ basico: '11111111', uf: 'RN', email: 'Loja@Emporio.com.br' }));
    c.addLine(linha({ basico: '11111111', ordem: '0002', uf: 'RN', email: 'loja@emporio.com.br' })); // filial
    c.addLine(linha({ basico: '22222222', uf: 'CE', email: 'escritorio@x.com.br', cnae: '6920601' })); // contador, outro CNAE
    c.addLine(linha({ basico: '33333333', uf: 'RN', email: 'escritorio@x.com.br', situacao: '08' })); // baixada também conta
    c.addLine(linha({ basico: '44444444', uf: 'SP', email: 'so@sp.com.br' })); // fora das UFs
    c.addLine(linha({ basico: '55555555', uf: 'RN', email: '' }));
    expect(c.empresasComEmail('loja@emporio.com.br')).toBe(1);
    expect(c.empresasComEmail('escritorio@x.com.br')).toBe(2);
    expect(c.empresasComEmail('so@sp.com.br')).toBe(0);
    expect(c.stats).toEqual({ linhasComEmail: 4, emailsDistintos: 2 });
  });
});

describe('travas do e-mail da Receita', () => {
  it('limpo só se for de uma empresa e não tiver cara de contador, pessoa ou webmail', () => {
    expect(motivosEmailReceita('contato@emporiodosertao.com.br', 1)).toEqual([]);
    expect(motivosEmailReceita('contato@emporiodosertao.com.br', 2)).toEqual(['email_compartilhado']);
    expect(motivosEmailReceita('contato@emporiodosertao.com.br', 0)).toEqual(['email_compartilhado']);
    expect(motivosEmailReceita('fiscal@contabilidadesilva.com.br', 1)).toEqual(['email_de_contador']);
    expect(motivosEmailReceita('joao.silva@empresa.com.br', 1)).toEqual(['email_de_pessoa']);
    expect(motivosEmailReceita('emporiodosertao@gmail.com', 1)).toEqual(['webmail_sem_publicacao_comercial']);
  });
  it('cara de contador', () => {
    for (const e of ['a@contabil.com.br', 'contador.ze@x.com', 'b@escritoriox.com.br', 'CONTABILIDADE@Y.COM']) expect(pareceContador(e), e).toBe(true);
    for (const e of ['contato@emporio.com.br', 'vendas@granel.com.br']) expect(pareceContador(e), e).toBe(false);
  });
});

const base: EntradaElegibilidade = {
  email: 'contato@emporiodosertao.com.br', fonteEmail: 'receita_unica',
  urlFonte: 'https://arquivos.receitafederal.gov.br/dados/cnpj/dados_abertos_cnpj/2026-11/', compartilhadoPor: 1,
  empresaAtiva: true, segmentos: ['loja_natural'], evidencias: ['nome:emporio'], uf: 'RN', ufsDaOnda: ['RN'],
  canal: { ativo: true, politicaAprovada: true }, supressao: { premium: false, crm: false }, passo: 0, jaProspectado: false,
} as EntradaElegibilidade;

describe('elegibilidade', () => {
  it('receita_unica com e-mail limpo é elegível', () => {
    expect(avaliarElegibilidade(base)).toMatchObject({ ok: true, motivos: [] });
  });
  it('receita sem conferência continua recusada', () => {
    expect(avaliarElegibilidade({ ...base, fonteEmail: 'receita' }).motivos).toContain('email_do_cadastro_cnpj');
  });
  it('receita_unica: contador, pessoa, webmail, compartilhado na base e sem origem são recusados', () => {
    expect(avaliarElegibilidade({ ...base, email: 'fiscal@contabilx.com.br' }).motivos).toContain('email_de_contador');
    expect(avaliarElegibilidade({ ...base, email: 'joao.silva@emporio.com.br' }).motivos).toContain('email_de_pessoa');
    expect(avaliarElegibilidade({ ...base, email: 'emporio@gmail.com' }).motivos).toContain('webmail_sem_publicacao_comercial');
    expect(avaliarElegibilidade({ ...base, compartilhadoPor: 2 }).motivos).toContain('email_compartilhado');
    expect(avaliarElegibilidade({ ...base, urlFonte: null }).motivos).toContain('origem_nao_verificavel');
  });
  it('supressão indisponível continua bloqueando', () => {
    expect(avaliarElegibilidade({ ...base, supressao: { premium: false, crm: null } }).motivos).toContain('supressao_indisponivel');
  });
  it('o painel tem rótulo para o motivo novo', () => {
    expect(MOTIVOS.email_de_contador).toBeTruthy();
  });
});

describe('candidato e ponte', () => {
  const estab = {
    cnpj: '11111111000100', razaoSocial: 'EMPORIO DO SERTAO LTDA', nomeFantasia: 'EMPORIO DO SERTAO', uf: 'RN',
    municipioIbge: 2408003, endereco: null, cep: null, cnaesAlvo: ['4729699'], telefone1: null, telefone2: null,
    email: 'contato@emporiodosertao.com.br', sourceRelease: '2026-11',
  };
  const conf = { email: 'contato@emporiodosertao.com.br', empresasComEmail: 1, sourceRelease: '2026-11' };

  it('conferido: fonte receita_unica com o endereço dos dados abertos do mês', () => {
    const c = montarCandidatoPremium(estab, null, conf);
    expect(c.emails).toEqual([{ email: 'contato@emporiodosertao.com.br', fonte: 'receita_unica', url: urlDadosAbertosCnpj('2026-11') }]);
    expect(urlDadosAbertosCnpj('2026-11')).toBe('https://arquivos.receitafederal.gov.br/dados/cnpj/dados_abertos_cnpj/2026-11/');
    expect(urlDadosAbertosCnpj('nov')).toBeNull();
  });
  it('sem conferência, compartilhado, e-mail trocado ou outro mês: fonte receita (recusada)', () => {
    for (const k of [null, { ...conf, empresasComEmail: 2 }, { ...conf, email: 'outro@x.com.br' }, { ...conf, sourceRelease: '2026-09' }]) {
      expect(emailReceitaConferido(estab, k), JSON.stringify(k)).toBe(false);
      expect(montarCandidatoPremium(estab, null, k).emails[0]).toMatchObject({ fonte: 'receita', url: null });
    }
  });
  it('a fonte nova atravessa contato e elegibilidade', () => {
    expect(fonteEmailDoRadar('receita_unica')).toBe('receita_unica');
    expect(fonteDoCanal(canalDoContato('receita_unica'))).toBe('receita_unica');
    expect(fonteDoCanal('email:receita')).toBe('receita');
  });
  it('a ponte só troca a fonte entre receita e receita_unica', () => {
    const src = readFileSync('server/lib/sales/ponte.ts', 'utf8');
    expect(src).toMatch(/c\.channel_type IN \('email:receita', 'email:receita_unica'\)/);
    expect(src).toMatch(/v\.channel_type IN \('email:receita', 'email:receita_unica'\)/);
  });
  it('a ponte lê a conferência do banco da Loja', () => {
    const src = readFileSync('server/lib/radar/premiumCandidatos.ts', 'utf8');
    expect(src).toMatch(/leftJoin\(salesRadarEmailReceita/);
  });
});

describe('arquivo filtrado', () => {
  it('regra v3: arquivo sem contagem de e-mail (v2) é recusado', () => {
    expect(perfilTag('premium')).toBe('premium@3');
    const esperado = { release: '2026-11', ufs: ['RN'], cnaes: ['4729699'] };
    expect(motivoFiltradoInvalido({ version: 1, ...esperado, perfil: 'premium@2' }, { ...esperado, perfil: perfilTag('premium') })).toMatch(/perfil/);
  });
  it('o importador conta na base inteira e grava a conferência no banco da Loja', () => {
    const src = readFileSync('scripts/radar/import-receita.ts', 'utf8');
    expect(src).toMatch(/createContadorEmailsReceita\(ufsSet\)/);
    expect(src).toMatch(/contador\.addLine\(l\)/);
    expect(src).toMatch(/insert\(salesRadarEmailReceita\)/);
    expect(src).toMatch(/DELETE FROM sales_radar_email_receita s/);
  });
});
