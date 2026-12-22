// Cartão no topo do painel (v0.7.69) quando não há nenhuma campanha nem contato varrido: quem já usava o Vita Zap e perdeu os dados
// (removeu a extensão, trocou de computador) é levado direto à restauração do backup.
// 0.7.77: se o CRM tem um backup seu, a restauração é de 1 clique ("Restaurar o backup do CRM de DD/MM às HH:MM"), com confirmação.

interface Props {
  aoRestaurar: () => void;
  aoDispensar: () => void;
  /** O backup mais recente que o CRM tem deste atendente (null = não tem, ou ainda não se sabe). */
  backupCrm?: { criadoEm: number; texto: string } | null;
  aoRestaurarCrm?: () => void;
  restaurandoCrm?: boolean;
  /** Resultado da última tentativa de restaurar do CRM (erro ou sucesso). */
  mensagemCrm?: { tipo: 'info' | 'aviso'; texto: string } | null;
}

export function CartaoVazio({ aoRestaurar, aoDispensar, backupCrm, aoRestaurarCrm, restaurandoCrm, mensagemCrm }: Props) {
  return (
    <div className="cartao" role="status" aria-label="Vita Zap vazio" style={{ margin: '8px 12px' }}>
      <h3>Parece que este Vita Zap está vazio</h3>
      {backupCrm && aoRestaurarCrm ? (
        <p className="ajuda">
          O CRM tem um backup dos seus dados. Se você já usava o Vita Zap, restaure por aqui: uma cópia dos dados atuais é guardada antes, em <b>Downloads</b>. Se está começando agora, é só ignorar este aviso.
        </p>
      ) : (
        <p className="ajuda">
          Se você já usava, restaure o backup. O backup é automático no CRM: entre com a sua conta para ele aparecer aqui. Arquivo no computador é opcional: se você guardou um em <b>Downloads</b>, na pasta <b>VitaZap-backups</b>, dá para restaurar por ele. Se está começando agora, é só ignorar este aviso.
        </p>
      )}
      {mensagemCrm && <p className={mensagemCrm.tipo === 'aviso' ? 'aviso' : 'info'} role="status">{mensagemCrm.texto}</p>}
      <div className="botoes">
        {backupCrm && aoRestaurarCrm && (
          <button type="button" className="primario" disabled={restaurandoCrm} onClick={aoRestaurarCrm}>
            {restaurandoCrm ? 'Restaurando…' : backupCrm.texto}
          </button>
        )}
        <button type="button" className={backupCrm && aoRestaurarCrm ? undefined : 'primario'} onClick={aoRestaurar}>
          Restaurar um backup
        </button>
        <button type="button" onClick={aoDispensar}>
          Estou começando agora
        </button>
      </div>
    </div>
  );
}
