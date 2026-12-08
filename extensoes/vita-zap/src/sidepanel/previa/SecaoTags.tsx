// 0.7.87: seção "Tags e etiquetas": tags do CRM (com "+ Nova tag"), "tem qualquer uma/todas" e "não tem nenhuma destas". Mesma lógica de antes.

import { useState } from 'react';
import { CORES_ETIQUETA } from '../../shared/crm-tipos';
import { agruparPorAba } from '../../shared/grupos-etiqueta';
import type { GrupoEtiqueta } from '../../shared/crm-tipos';
import { TagsExtras } from '../FiltrosAvancados';
import type { EstadoFiltrosPrevia } from './resumo-filtros';

export interface TagDoCatalogo {
  id: string | number;
  nome: string;
  cor: string;
  contagem: number;
  aba: string;
}

interface Props {
  estado: EstadoFiltrosPrevia;
  mudar: (p: Partial<EstadoFiltrosPrevia>) => void;
  catalogoTags: TagDoCatalogo[];
  gruposEtiqueta: GrupoEtiqueta[];
  /** Cria a etiqueta no CRM; devolve o erro em texto ou o nome criado. Sem CRM: undefined (o botão "+ Nova tag" funciona só com o CRM). */
  criarEtiqueta?: (nome: string, cor: string) => Promise<{ erro: string } | { nome: string }>;
}

export function SecaoTags({ estado, mudar, catalogoTags, gruposEtiqueta, criarEtiqueta }: Props) {
  const [criandoTag, setCriandoTag] = useState(false);
  const [novaTagNome, setNovaTagNome] = useState('');
  const [novaTagCor, setNovaTagCor] = useState<string>(CORES_ETIQUETA[0]);
  const [erroTag, setErroTag] = useState<string | null>(null);
  const sel = estado.tagsSelecionadas;
  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
        <span style={{ fontWeight: 600, fontSize: 13 }}>Tags do CRM (opcional)</span>
        <button type="button" className="pequeno" onClick={() => setCriandoTag(!criandoTag)} style={{ fontSize: 11, padding: '2px 8px' }}>
          {criandoTag ? 'Cancelar' : '+ Nova tag'}
        </button>
      </div>

      {criandoTag && (
        <div style={{ display: 'flex', gap: 6, marginBottom: 8, alignItems: 'center', flexWrap: 'wrap', padding: 8, background: '#f8fafc', borderRadius: 6, border: '1px solid var(--borda)' }}>
          <input type="text" placeholder="Nome da tag (ex: Ativo, Cotação)..." value={novaTagNome} onChange={(e) => setNovaTagNome(e.target.value)} style={{ flex: 1, minWidth: 140, padding: '3px 8px', fontSize: 12 }} />
          <select aria-label="Cor da nova tag" value={novaTagCor} onChange={(e) => setNovaTagCor(e.target.value)} style={{ padding: '3px', fontSize: 12 }}>
            {CORES_ETIQUETA.map((c) => (
              <option key={c} value={c} style={{ background: c, color: '#fff' }}>
                Cor
              </option>
            ))}
          </select>
          <button
            type="button"
            className="primario pequeno"
            disabled={!novaTagNome.trim()}
            onClick={async () => {
              if (!criarEtiqueta || !novaTagNome.trim()) return;
              setErroTag(null);
              const res = await criarEtiqueta(novaTagNome.trim(), novaTagCor);
              if ('erro' in res) {
                setErroTag(res.erro);
              } else {
                setNovaTagNome('');
                setCriandoTag(false);
                mudar({ tagsSelecionadas: [...sel, res.nome] });
              }
            }}
          >
            Salvar tag
          </button>
          {erroTag && (
            <p className="erro" style={{ width: '100%', margin: '4px 0 0 0', fontSize: 11 }}>
              {erroTag}
            </p>
          )}
        </div>
      )}

      {catalogoTags.length === 0 ? (
        <p className="ajuda" style={{ fontSize: 12, margin: '4px 0' }}>
          Nenhuma tag cadastrada ainda. Clique em <b>+ Nova tag</b> acima para criar.
        </p>
      ) : (
        <div data-tags-por-aba>
          {agruparPorAba(catalogoTags, (t) => t.aba, gruposEtiqueta).map((g) => (
            <div key={g.aba.id} data-aba-tags={g.aba.id} style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', margin: '4px 0' }}>
              <span className="ajuda" style={{ fontSize: 11, margin: 0, minWidth: 92 }}>
                {g.aba.nome}:
              </span>
              {g.itens.map((t) => {
                const ativa = sel.includes(t.nome);
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => mudar({ tagsSelecionadas: ativa ? sel.filter((x) => x !== t.nome) : [...sel, t.nome] })}
                    style={{
                      background: ativa ? t.cor : '#f1f5f9',
                      color: ativa ? '#fff' : '#334155',
                      border: ativa ? `1px solid ${t.cor}` : '1px solid #cbd5e1',
                      borderRadius: 14,
                      padding: '2px 9px',
                      fontSize: 11.5,
                      fontWeight: 600,
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                    }}
                  >
                    <span>{t.nome}</span>
                    <span style={{ opacity: 0.8, fontSize: 10 }}>({t.contagem})</span>
                    {ativa && <span>✓</span>}
                  </button>
                );
              })}
            </div>
          ))}
          {sel.length > 0 && (
            <button type="button" onClick={() => mudar({ tagsSelecionadas: [] })} style={{ background: 'none', border: 'none', color: '#dc2626', fontSize: 11, cursor: 'pointer', textDecoration: 'underline' }}>
              Limpar filtro de tags
            </button>
          )}
        </div>
      )}
      <TagsExtras catalogo={catalogoTags} tagsSelecionadas={sel} valor={estado.extras} aoMudar={(extras) => mudar({ extras })} />
    </div>
  );
}
