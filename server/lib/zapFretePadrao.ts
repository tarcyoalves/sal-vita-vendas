// Tabela de frete inicial do Vita Zap (decisão do dono, 16/12/2026: "já deixe tudo pronto"). Vale só enquanto o admin não salvar a
// própria tabela na tela /admin/frete-vitazap; a tabela salva no banco sempre prevalece. Conta: (frete do motorista + adicional do
// cenário) / fator do prazo; por embalagem = por tonelada × kg / 1000. Cenários separados, nunca somados.
import type { TabelaFrete } from '../../shared/zapFrete';

const TABELA_FRETE_PADRAO: TabelaFrete = {
  prazos: [
    { id: 'p15', rotulo: '15 dias', fator: 0.88 },
    { id: 'p21', rotulo: '21 dias', fator: 0.87 },
    { id: 'p30', rotulo: '30 dias', fator: 0.85 },
    { id: 'p45', rotulo: 'Médio de 45 dias', fator: 0.83 },
    { id: 'p60', rotulo: '60 dias', fator: 0.81 },
  ],
  prazoPadrao: 'p21',
  adicionais: [
    { id: 'batida', rotulo: 'Carga batida', valorPorTonelada: 0 },
    { id: 'paletizada', rotulo: 'Paletizada', valorPorTonelada: 70 },
    { id: 'descarga', rotulo: 'Descarga pela salina', valorPorTonelada: 45 },
  ],
  embalagens: [
    { id: 'f30', rotulo: '30x1 kg', pesoKg: 30 },
    { id: 'f10', rotulo: '10x1 kg', pesoKg: 10 },
    { id: 's25', rotulo: 'Saco 25 kg', pesoKg: 25 },
    { id: 'bb', rotulo: 'Big bag 1.000 kg', pesoKg: 1000 },
  ],
  atualizadoEm: '2026-12-16T00:00:00.000Z',
  atualizadoPor: 'Tabela inicial',
};

/** Tabela inicial (nunca null). */
export function tabelaFretePadrao(): TabelaFrete {
  return TABELA_FRETE_PADRAO;
}
