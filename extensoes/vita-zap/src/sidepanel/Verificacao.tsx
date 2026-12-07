// "Verificar se está tudo funcionando" e "Gerar retrato do WhatsApp (para suporte)" (0.7.81), na aba Dados. SÓ LEITURA: abre até 3 conversas que o
// atendente marcar (e volta à que estava aberta), confere a página e o CRM. Não digita nem envia nada para ninguém.

import { useMemo, useState } from 'react';
import { sugerirAlvos, type PassoAutoteste } from '../shared/autoteste';
import { gerarRetratoParaSuporte, rodarAutoteste } from './autoteste-motor';
import type { Banco } from '../shared/banco';
import type { CrmPainel } from './crm';
import { pedir } from './whatsapp';
import { versaoInstalada } from './versao-instalada';

const ROTULO = { true: 'OK', aviso: 'ATENÇÃO', false: 'FALHOU' } as const;

export function Verificacao({ crm, db }: { crm: CrmPainel; db?: Banco }) {
  const { sugeridos, todos } = useMemo(() => (crm.dados ? sugerirAlvos(crm.dados) : { sugeridos: [], todos: [] }), [crm.dados]);
  const [marcados, setMarcados] = useState<string[] | null>(null);
  const escolhidos = marcados ?? sugeridos.map((s) => s.nome);
  const [rodando, setRodando] = useState(false);
  const [passos, setPassos] = useState<PassoAutoteste[] | null>(null);
  const [relatorio, setRelatorio] = useState('');
  const [copiado, setCopiado] = useState(false);
  const [retrato, setRetrato] = useState<{ tipo: 'info' | 'aviso'; texto: string } | null>(null);
  const [gerando, setGerando] = useState(false);

  function alternar(nome: string) {
    const atual = escolhidos.includes(nome) ? escolhidos.filter((n) => n !== nome) : [...escolhidos, nome];
    setMarcados(atual.slice(0, 3));
  }

  async function verificar() {
    setRodando(true);
    setPassos(null);
    setCopiado(false);
    try {
      const alvos = todos.filter((t) => escolhidos.includes(t.nome)).slice(0, 3);
      const r = await rodarAutoteste({ pedir, repo: crm.repo, dados: crm.dados, agora: new Date(), versao: versaoInstalada(), ...(db ? { db } : {}) }, alvos);
      setPassos(r.passos);
      setRelatorio(r.relatorio);
    } finally {
      setRodando(false);
    }
  }

  async function copiar() {
    try {
      await navigator.clipboard.writeText(relatorio);
      setCopiado(true);
    } catch {
      setCopiado(false);
    }
  }

  async function gerarRetrato() {
    setRetrato(null);
    setGerando(true);
    try {
      const r = await gerarRetratoParaSuporte({ pedir, agora: new Date() });
      setRetrato(r.ok ? { tipo: 'info', texto: `Retrato gravado na pasta Downloads, em ${r.arquivo}. Ele só tem a estrutura do WhatsApp (nenhum texto, nome ou número). Mande o arquivo para o suporte.` } : { tipo: 'aviso', texto: `Não gerei o retrato: ${r.erro}` });
    } finally {
      setGerando(false);
    }
  }

  return (
    <div className="cartao" aria-label="Verificar se está tudo funcionando">
      <h3>Verificar se está tudo funcionando</h3>
      <p className="ajuda">
        Roda no WhatsApp Web de verdade e <b>só lê</b>: não digita nem envia nada para ninguém. Abre até 3 conversas que você marcar abaixo (e volta à que estava aberta) para conferir que a conversa certa abre. Deixe o WhatsApp Web aberto e sem envio, conferência ou triagem rodando.
      </p>
      {todos.length === 0 ? (
        <p className="ajuda">Anote alguns contatos (fase ou etiqueta) para poder escolher quais conversas abrir no teste.</p>
      ) : (
        <>
          <p className="ajuda">Conversas para abrir no teste (até 3). Sugeridas: um da aba Negociando, um com etiqueta e um achado só pela busca.</p>
          <ul className="lista" aria-label="Contatos para o teste">
            {todos.map((t) => {
              const sug = sugeridos.find((s) => s.nome === t.nome);
              return (
                <li key={t.nome}>
                  <label className="check">
                    <input type="checkbox" checked={escolhidos.includes(t.nome)} onChange={() => alternar(t.nome)} />
                    {t.nome}
                    {sug && <small> — {sug.motivo}</small>}
                  </label>
                </li>
              );
            })}
          </ul>
        </>
      )}
      <div className="botoes">
        <button type="button" disabled={rodando} onClick={() => void verificar()}>
          {rodando ? 'Verificando…' : 'Verificar se está tudo funcionando'}
        </button>
      </div>
      {passos && (
        <>
          <ol className="lista" aria-label="Resultado do autoteste" data-testid="resultado-autoteste">
            {passos.map((p) => (
              <li key={p.id}>
                <b className={p.ok === false ? 'aviso' : undefined}>
                  {p.id}. {p.titulo}: {ROTULO[String(p.ok) as 'true' | 'aviso' | 'false']}
                </b>
                <div className="ajuda">{p.motivo}</div>
              </li>
            ))}
          </ol>
          <div className="botoes">
            <button type="button" onClick={() => void copiar()}>
              {copiado ? 'Relatório copiado' : 'Copiar relatório'}
            </button>
          </div>
          <p className="ajuda">O relatório copiado troca os nomes por "Contato 1, 2..." e não leva telefones. Cole no chat para o suporte.</p>
        </>
      )}
      <h3>Retrato do WhatsApp (para suporte)</h3>
      <p className="ajuda">Salva em Downloads um arquivo com a ESTRUTURA do WhatsApp Web (lista, cabeçalho, rodapé, busca). Todo texto é trocado por "[txt:12]" (só o tamanho) e os números dos ids viram 0: sem nomes, telefones, mensagens ou mídia.</p>
      <div className="botoes">
        <button type="button" disabled={gerando} onClick={() => void gerarRetrato()}>
          {gerando ? 'Gerando…' : 'Gerar retrato do WhatsApp (para suporte)'}
        </button>
      </div>
      {retrato && <p className={retrato.tipo === 'aviso' ? 'aviso' : 'info'} role="status" data-testid="msg-retrato">{retrato.texto}</p>}
    </div>
  );
}
