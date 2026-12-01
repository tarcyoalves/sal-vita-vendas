// Cartão no topo do painel (v0.7.69) quando não há nenhuma campanha nem contato varrido: quem já usava o Vita Zap e perdeu os dados
// (removeu a extensão, trocou de computador) é levado direto à restauração do backup.

interface Props {
  aoRestaurar: () => void;
  aoDispensar: () => void;
}

export function CartaoVazio({ aoRestaurar, aoDispensar }: Props) {
  return (
    <div className="cartao" role="status" aria-label="Vita Zap vazio" style={{ margin: '8px 12px' }}>
      <h3>Parece que este Vita Zap está vazio</h3>
      <p className="ajuda">
        Se você já usava, restaure o backup. Ele fica em <b>Downloads</b>, na pasta <b>VitaZap-backups</b>. Se está começando agora, é só ignorar este aviso.
      </p>
      <div className="botoes">
        <button type="button" className="primario" onClick={aoRestaurar}>
          Restaurar um backup
        </button>
        <button type="button" onClick={aoDispensar}>
          Estou começando agora
        </button>
      </div>
    </div>
  );
}
