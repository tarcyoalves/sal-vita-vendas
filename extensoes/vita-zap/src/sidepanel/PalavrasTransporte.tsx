// "Palavras que indicam motorista ou transportadora" (0.7.86), na aba Dados. A extensão olha só o NOME do contato (nenhuma conversa é lida). Cada palavra vale
// inteira ("moto" não pega "Motorola"); terminando com asterisco vale também quando a palavra continua. Nada aqui envia mensagem nem fala com o CRM.

import { useEffect, useState } from 'react';
import { PALAVRAS_PADRAO, normalizarPalavras, palavrasDoTexto, textoDasPalavras, type PalavrasTransporte as Palavras } from '../shared/transporte';
import { definirPalavrasNoRepo, lerTransporte } from '../shared/zap-extras';
import type { CrmPainel } from './crm';

export function PalavrasTransporte({ crm }: { crm: CrmPainel }) {
  const [motorista, setMotorista] = useState(textoDasPalavras(PALAVRAS_PADRAO.motorista));
  const [transportadora, setTransportadora] = useState(textoDasPalavras(PALAVRAS_PADRAO.transportadora));
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    void lerTransporte(crm.repo).then((e) => {
      if (!vivo) return;
      const p = normalizarPalavras(e.palavras);
      setMotorista(textoDasPalavras(p.motorista));
      setTransportadora(textoDasPalavras(p.transportadora));
    }).catch(() => undefined);
    return () => {
      vivo = false;
    };
  }, [crm.repo]);

  async function salvar() {
    const p: Palavras = normalizarPalavras({ motorista: palavrasDoTexto(motorista), transportadora: palavrasDoTexto(transportadora) });
    await definirPalavrasNoRepo(crm.repo, p);
    setMotorista(textoDasPalavras(p.motorista));
    setTransportadora(textoDasPalavras(p.transportadora));
    setMsg('Salvo. Vale na próxima varredura e na próxima vez que o painel ou o WhatsApp lerem os nomes.');
  }

  async function padrao() {
    await definirPalavrasNoRepo(crm.repo, null);
    setMotorista(textoDasPalavras(PALAVRAS_PADRAO.motorista));
    setTransportadora(textoDasPalavras(PALAVRAS_PADRAO.transportadora));
    setMsg('Voltei para a lista padrão.');
  }

  return (
    <div className="cartao" aria-label="Palavras de transporte" data-testid="palavras-transporte">
      <h3>Transportadoras e motoristas</h3>
      <p className="ajuda">A extensão separa transportadoras e motoristas só pelo nome do contato no WhatsApp (nenhuma conversa é lida). Escreva as palavras separadas por vírgula. Cada palavra vale inteira ("moto" não pega "Motorola"); termine com * para valer também quando a palavra continuar ("motorista*" pega "motoristas").</p>
      <label>
        Palavras de motorista
        <textarea rows={3} value={motorista} onChange={(e) => setMotorista(e.target.value)} data-testid="palavras-motorista" />
      </label>
      <label>
        Palavras de transportadora
        <textarea rows={3} value={transportadora} onChange={(e) => setTransportadora(e.target.value)} data-testid="palavras-transportadora" />
      </label>
      <div className="botoes">
        <button type="button" onClick={() => void salvar()}>Salvar palavras</button>
        <button type="button" onClick={() => void padrao()}>Voltar ao padrão</button>
      </div>
      {msg && <p className="info">{msg}</p>}
    </div>
  );
}
