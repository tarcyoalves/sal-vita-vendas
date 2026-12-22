import { absorverNomesNoRepo, enviarExtras, lerTransporte, repoDosExtras, versaoDaExtensao } from '../shared/zap-extras';
import { subirCarteiraDepoisDosNumeros } from './carteira';
import { CHAVES_CRM } from '../shared/crm-remoto';
import { alvosPosVarredura, TETO_NUMEROS_POS_VARREDURA, textoNumerosPosVarredura } from '../shared/numeros-pos-varredura';
import { buscarNumerosPosVarredura } from './numeros-pos-varredura';
import { gravarPausaVarredura } from './crm';
import { useEffect, useRef, useState } from 'react';
import { limparContatos, salvarContatos, type Banco } from '../shared/banco';
import { linhasParaContatos } from '../shared/contatos';
import { guardarTelefoneDoContato, levarDatasDeQuemSaiuParaOCrm, trazerDatasDoCrmParaMemoria } from './memoria-crm';
import { saiuDoWhatsapp, temMemoriaDeConversa } from '../shared/memoria-contato';
import { ehEventoConteudo } from '../shared/mensagens';
import type { DadosLocais } from './App';
import { lerPreferencia, lerSoComConversaMinha, salvarPreferencia, salvarSoComConversaMinha } from './preferencias';
import { TEXTO_AJUDA_SO_MINHA } from '../shared/filtros';
import { pedir } from './whatsapp';
import type { CrmPainel } from './crm';
import { lerConfigTriagem, lerConferirAutomaticamente, salvarConferirAutomaticamente, lerBuscarNumerosDepois, salvarBuscarNumerosDepois } from './preferencias';
import { ConferenciaAuto } from './ConferenciaAuto';
import { pararConferenciaAuto, useConferenciaAuto } from './conferencia-automatica';
import { conferirAutomaticamente, type DependenciasAuto } from './conferencia-automatica';
import { donoDaTrava, assinarTrava, liberar, ROTULO_DONO, tentarTravar } from './trava-whatsapp';
import { resumoDaTriagem, varreduraCompleta } from '../shared/triagem';
import { atualizarCrmDaTriagem, montarTriagem } from './triagem-motor';
import { ComoFunciona } from './ComoFunciona';
import { IconeAlerta, IconeDisquete, IconePausa } from './icones';

interface Props {
  db: Banco;
  dados: DadosLocais;
  aoMudar: () => Promise<void>;
  aoContinuar: () => void;
  /** 0.7.75: com o CRM local, o fim da varredura prepara a Triagem (a aba Hoje mostra). */
  crm?: CrmPainel;
  /** Abre a aba Hoje (onde está a Triagem). */
  irParaHoje?: () => void;
  /** Só para testes: troca o pedido ao WhatsApp, a pausa e o sorteio da conferência automática (e da busca de números do fim da varredura). */
  dependenciasConferir?: Partial<Pick<DependenciasAuto, 'pedir' | 'esperar' | 'aleatorio'>>;
}

export function Varredura({ db, dados, aoMudar, aoContinuar, crm, irParaHoje, dependenciasConferir }: Props) {
  const [termo, setTermo] = useState(() => lerPreferencia('termo', 'CLIENTE'));
  const [soMinha, setSoMinha] = useState(() => lerSoComConversaMinha());
  const [rodando, setRodando] = useState(false);
  const [pausando, setPausando] = useState(false);
  const [progresso, setProgresso] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [avisos, setAvisos] = useState<string[]>([]);
  const [triagemPronta, setTriagemPronta] = useState<string | null>(null);
  const [conferirAuto, setConferirAuto] = useState(() => lerConferirAutomaticamente());
  const [numerosDepois, setNumerosDepois] = useState(() => lerBuscarNumerosDepois());
  const [numeros, setNumeros] = useState<{ feitos: number; total: number; nome: string } | null>(null);
  const [numerosResumo, setNumerosResumo] = useState<string | null>(null);
  const [numerosAviso, setNumerosAviso] = useState<string | null>(null);
  const pararNumeros = useRef(false);
  /** Pausa pedida durante as etapas do fim da varredura (conferência automática e busca de números): nada mais começa sozinho. */
  const pausaPos = useRef(false);
  const conferencia = useConferenciaAuto();
  /** 0.7.87: a varredura continua "em andamento" enquanto as etapas automáticas do fim rodam; o botão Pausar tem que continuar na tela. */
  const etapasDoFim = conferencia.rodando || numeros != null;
  const [dono, setDono] = useState(donoDaTrava());
  useEffect(() => assinarTrava(() => setDono(donoDaTrava())), []);

  useEffect(() => {
    const ouvir = (msg: unknown) => {
      if (ehEventoConteudo(msg) && msg.tipo === 'vitaZap:progressoVarredura') {
        setProgresso(`${msg.lidas} leituras · ${msg.unicas} nomes`);
      }
    };
    chrome.runtime.onMessage.addListener(ouvir);
    return () => chrome.runtime.onMessage.removeListener(ouvir);
  }, []);

  async function varrer() {
    setRodando(true);
    setErro(null);
    setAvisos([]);
    setTriagemPronta(null);
    setNumerosResumo(null);
    setNumerosAviso(null);
    setProgresso('começando…');
    salvarPreferencia('termo', termo);
    let varreduraCompleta0 = false;
    try {
      const v = await pedir({ tipo: 'verificar' }, true);
      if (!v.ok) {
        setErro(v.erro);
        return;
      }
      const r = await pedir({ tipo: 'varrer', termo: termo.trim() });
      if (!r.ok) {
        setErro(r.erro);
        return;
      }
      const agora = new Date();
      const contatos = linhasParaContatos(r.linhas ?? [], agora);
      // 0.7.82: a gravação FUNDE com a memória (quem já teve conversa não é rebaixado). Só a lista inteira, sem termo e lida até o fim, prova que quem não
      // apareceu saiu do WhatsApp Web.
      const listaInteira = termo.trim() === '' && varreduraCompleta(r.avisos ?? []);
      await salvarContatos(db, contatos, { listaCompleta: listaInteira, agora });
      if (crm) {
        await levarDatasDeQuemSaiuParaOCrm(db, crm);
        await trazerDatasDoCrmParaMemoria(db, crm.dados, agora);
      }
      // 0.7.86: os nomes da varredura (inclui a seção "Contatos" da busca) passam pela regra de transportadoras e motoristas; o que mudou sobe ao CRM junto.
      if (crm) {
        const extras = repoDosExtras(crm.repo);
        if (extras) void enviarExtras({ repo: extras, versao: versaoDaExtensao(), fontes: contatos.filter((c) => !c.pareceGrupo && !c.soNumero).map((c) => ({ nome: c.nome })) }, 'fim da varredura').catch(() => undefined);
      }
      setAvisos([...(v.avisos ?? []), ...(r.avisos ?? [])]);
      await aoMudar();
      varreduraCompleta0 = varreduraCompleta(r.avisos ?? []);
      if (crm) await prepararTriagem(crm, varreduraCompleta(r.avisos ?? []));
    } finally {
      setRodando(false);
      setPausando(false);
      setProgresso(null);
    }
    // 0.7.76: varredura COMPLETA + "Só conversa minha" + opção ligada: confere sozinha os contatos "a conferir" (só leitura).
    // 0.7.87: depois dela (uma coisa de cada vez no WhatsApp), busca os números que faltam de quem importa.
    pausaPos.current = false;
    void (async () => {
      if (varreduraCompleta0 && !pausaPos.current) await iniciarConferencia('varredura');
      if (!pausaPos.current) await buscarNumerosDepois();
    })();
  }

  /**
   * 0.7.87: no fim da varredura, abre as conversas de quem importa e ainda não tem número (cliente, fase, lead vinculado, base de Transportes) SÓ PARA LER o
   * número. No máximo 25 por varredura, uma por vez, com pausa humana; o resto fica para a próxima. Respeita a trava de ocupação e o botão Parar.
   */
  async function buscarNumerosDepois() {
    if (!crm || !lerBuscarNumerosDepois()) return;
    const outro = donoDaTrava();
    if (outro && outro !== 'telefones') {
      setNumerosAviso(`Não busquei os números agora: ${ROTULO_DONO[outro]}.`);
      return;
    }
    if (!tentarTravar('telefones')) return;
    pararNumeros.current = false;
    try {
      const vinculos = await crm.repo.lerChave<Record<string, number>>(CHAVES_CRM.vinculos).catch(() => undefined);
      const extras = repoDosExtras(crm.repo);
      const alvos = alvosPosVarredura(await crm.repo.carregar(['contatos', 'etiquetas']), vinculos, extras ? await lerTransporte(extras) : null);
      if (alvos.length === 0) {
        setNumerosResumo('Números: nenhum cliente nem transporte está sem número.');
        return;
      }
      setNumeros({ feitos: 0, total: Math.min(alvos.length, TETO_NUMEROS_POS_VARREDURA), nome: '' });
      const r = await buscarNumerosPosVarredura(
        {
          pedir: dependenciasConferir?.pedir ?? pedir,
          aleatorio: dependenciasConferir?.aleatorio ?? Math.random,
          esperar: dependenciasConferir?.esperar ?? ((ms) => new Promise<void>((ok) => setTimeout(ok, ms))),
          guardarDoContato: async (id, tel) => {
            const d = await guardarTelefoneDoContato(crm.repo, id, tel);
            if (d === 'guardado' && extras) await absorverNomesNoRepo(extras, [{ nome: alvos.find((a) => a.contatoId === id)?.nome ?? '', telefone: tel }]).catch(() => undefined);
            return d;
          },
          guardarDoTransporte: async (nome, tel) => {
            if (extras) await absorverNomesNoRepo(extras, [{ nome, telefone: tel }]);
          },
          lerTransporte: async () => (extras ? lerTransporte(extras) : null),
        },
        alvos,
        { parar: () => pararNumeros.current, aoProgredir: (feitos, total, nome) => setNumeros({ feitos, total, nome }) },
      );
      setNumerosResumo(textoNumerosPosVarredura(r));
      if (r.achados > 0) {
        // Os números achados sobem pelas mesmas portas de sempre (Carteira e Transportes), uma vez no fim.
        await subirCarteiraDepoisDosNumeros(crm.repo);
        if (extras) await enviarExtras({ repo: extras, versao: versaoDaExtensao() }, 'busca de números depois da varredura').catch(() => undefined);
      }
    } catch (e) {
      setNumerosAviso(e instanceof Error ? e.message : String(e));
    } finally {
      setNumeros(null);
      liberar('telefones');
      await crm.recarregar().catch(() => undefined);
      await aoMudar().catch(() => undefined);
    }
  }

  /** Abre as conversas "a conferir" só para LER (mesmo motor do "Conferir nas conversas"). Depois a Prévia e a Triagem são reavaliadas. */
  async function iniciarConferencia(origem: 'varredura' | 'proximos') {
    await conferirAutomaticamente(
      {
        db,
        repo: crm?.repo ?? null,
        dadosCrm: crm?.dados ?? null,
        pedir: dependenciasConferir?.pedir ?? pedir,
        agora: () => new Date(),
        aleatorio: dependenciasConferir?.aleatorio ?? Math.random,
        esperar: dependenciasConferir?.esperar ?? ((ms) => new Promise<void>((ok) => setTimeout(ok, ms))),
        aoTerminar: async () => {
          await aoMudar();
          if (crm) await reavaliarTriagem(crm);
        },
      },
      origem,
    );
  }

  /** Remonta a triagem com o que está guardado (sem consultar o CRM, sem abrir conversa). */
  async function reavaliarTriagem(painel: CrmPainel) {
    try {
      const m = await montarTriagem(db, painel.repo, lerConfigTriagem(), new Date());
      const texto = resumoDaTriagem(m.resultado.contagens);
      setTriagemPronta(texto.endsWith('.') ? texto : `${texto}.`);
    } catch {
      /* a triagem continua com o que mostrava */
    }
  }

  /**
   * Fim da varredura: a ÚNICA consulta ao CRM da triagem (só se a varredura foi completa e há login) e o resumo na tela. Nenhuma
   * conversa é aberta e nenhuma IA é chamada. Qualquer falha aqui só tira o resumo: a varredura já terminou e está gravada.
   */
  async function prepararTriagem(painel: CrmPainel, completa: boolean) {
    try {
      if (completa) await atualizarCrmDaTriagem(db, painel.repo, new Date());
      const m = await montarTriagem(db, painel.repo, lerConfigTriagem(), new Date());
      const texto = `${resumoDaTriagem(m.resultado.contagens)}${completa ? '' : ' (a varredura não foi até o fim: o CRM não foi consultado)'}`;
      setTriagemPronta(texto.endsWith('.') ? texto : `${texto}.`);
    } catch {
      setTriagemPronta(null);
    }
  }

  const c = dados.contatos;
  const resumo = {
    total: c.length,
    comData: c.filter((x) => x.ultimaConversa).length,
    revisar: c.filter((x) => x.temConversa && !x.ultimaConversa).length,
    soNumero: c.filter((x) => x.soNumero).length,
    grupos: c.filter((x) => x.pareceGrupo).length,
    semConversa: c.filter((x) => !x.temConversa).length,
    saiuDoWhatsapp: c.filter((x) => saiuDoWhatsapp(x)).length,
    comMemoria: c.filter((x) => temMemoriaDeConversa(x) && !x.pareceGrupo && !x.soNumero).length,
    duplicados: c.filter((x) => x.duplicado).length,
  };
  const varridoEm = c[0]?.varridoEm ? new Date(c[0].varridoEm).toLocaleString('pt-BR') : null;

  return (
    <section>
      <p className="ajuda">
        Lê a lista de conversas do WhatsApp Web (só leitura): nome salvo e data da última mensagem. Deixe o WhatsApp Web
        aberto nesta janela.
      </p>
      <label>
        Termo de busca no WhatsApp
        <input value={termo} onChange={(e) => setTermo(e.target.value)} placeholder="deixe vazio para varrer TODA a lista de conversas (recomendado)" disabled={rodando} />
      </label>
      <div style={{ display: 'flex', gap: 8, margin: '2px 0 6px 0', flexWrap: 'wrap' }}>
        <button
          type="button"
          className="pequeno"
          style={{ fontSize: 11, padding: '4px 8px', fontWeight: 600, background: termo === '' ? '#dcfce7' : '#f3f4f6', color: termo === '' ? '#166534' : '#374151', border: termo === '' ? '1px solid #86efac' : '1px solid #d1d5db' }}
          onClick={() => setTermo('')}
          disabled={rodando}
        >
          {termo === '' ? '✓ Todas as conversas (ativo)' : 'Varrer todas as conversas (recomendado)'}
        </button>
        <button
          type="button"
          className="pequeno"
          style={{ fontSize: 11, padding: '4px 8px', background: termo === 'CLIENTE' ? '#dcfce7' : '#f3f4f6', color: termo === 'CLIENTE' ? '#166534' : '#374151', border: termo === 'CLIENTE' ? '1px solid #86efac' : '1px solid #d1d5db' }}
          onClick={() => setTermo('CLIENTE')}
          disabled={rodando}
        >
          Buscar apenas "CLIENTE"
        </button>
      </div>
      {termo !== '' && (
        <div style={{ background: '#fef3c7', border: '1px solid #fde68a', borderRadius: 6, padding: '6px 10px', margin: '4px 0 8px 0', fontSize: 11, color: '#92400e' }}>
          <IconeAlerta /> <strong>Atenção:</strong> Ao buscar "{termo}" no WhatsApp, ele mostra apenas ~6 conversas recentes e o restante como contatos sem data.
          <br />
          Para varrer <strong>todas as suas 700+ conversas</strong> e incluir clientes de agosto e meses anteriores, use <strong>"Varrer todas as conversas (recomendado)"</strong>. Na aba <strong>Prévia</strong> você filtra por "{termo}" sem perder ninguém!
        </div>
      )}
      <label className="check" style={{ display: 'flex', alignItems: 'flex-start', gap: 6, cursor: 'pointer', fontSize: 12, fontWeight: 500, margin: '0 0 8px 0' }}>
        <input
          type="checkbox"
          checked={soMinha}
          onChange={(e) => {
            setSoMinha(e.target.checked);
            salvarSoComConversaMinha(e.target.checked);
          }}
        />
        <span>
          Só contatos com conversa já feita por mim (atendente)
          <small className="ajuda" style={{ display: 'block', fontWeight: 400 }}>Entra quem tem sinal de que você já mandou mensagem; os duvidosos vão para "revisar".</small>
        </span>
      </label>
      <ComoFunciona titulo="Como funciona este filtro">
        <p className="ajuda">{TEXTO_AJUDA_SO_MINHA}</p>
      </ComoFunciona>
      <label className="check" style={{ display: 'flex', alignItems: 'flex-start', gap: 6, cursor: 'pointer', fontSize: 12, fontWeight: 500, margin: '0 0 8px 0' }}>
        <input
          type="checkbox"
          checked={conferirAuto}
          onChange={(e) => {
            setConferirAuto(e.target.checked);
            salvarConferirAutomaticamente(e.target.checked);
          }}
        />
        <span>
          Conferir automaticamente depois da varredura
          <small className="ajuda" style={{ display: 'block', fontWeight: 400 }}>Só abre as conversas para ler: não escreve nem envia nada.</small>
        </span>
      </label>
      <ComoFunciona titulo="Como funciona a conferência">
        <p className="ajuda">Vale só com "Só contatos com conversa já feita por mim" ligado e depois de uma varredura completa; confere até 60 por vez e para se você tocar em Parar.</p>
      </ComoFunciona>
      <label className="check" style={{ display: 'flex', alignItems: 'flex-start', gap: 6, cursor: 'pointer', fontSize: 12, fontWeight: 500, margin: '0 0 8px 0' }}>
        <input
          type="checkbox"
          data-testid="numeros-depois"
          checked={numerosDepois}
          disabled={!crm}
          onChange={(e) => {
            setNumerosDepois(e.target.checked);
            salvarBuscarNumerosDepois(e.target.checked);
          }}
        />
        <span>
          Depois da varredura, buscar os números que faltam (clientes e transportes)
          <small className="ajuda" style={{ display: 'block', fontWeight: 400 }}>Lê os números de quem está sem; não envia nada.</small>
        </span>
      </label>
      <ComoFunciona titulo="Como funciona a busca dos números">
        <p className="ajuda">Só abre as conversas para ler o número: não escreve nem envia nada. Vai até {TETO_NUMEROS_POS_VARREDURA} conversas por varredura, uma por vez e com pausa; o que passar disso fica para a próxima varredura. Você pode tocar em Parar.</p>
      </ComoFunciona>
      <div style={{ display: 'flex', gap: 8, margin: '8px 0' }}>
        <button type="button" className="primario" onClick={() => void varrer()} disabled={rodando || etapasDoFim}>
          {rodando || etapasDoFim ? 'Varrendo…' : 'Varrer conversas'}
        </button>
        {!rodando && etapasDoFim && (
          <button
            type="button"
            className="pequeno perigo"
            style={{ padding: '6px 12px' }}
            data-testid="pausar-etapas-do-fim"
            onClick={() => {
              // Para a conferência automática e a busca de números do fim da varredura (o que já foi lido fica guardado).
              pausaPos.current = true;
              pararNumeros.current = true;
              pararConferenciaAuto();
            }}
          >
            <IconePausa /> Pausar varredura
          </button>
        )}
        {rodando && (
          <button
            type="button"
            className="pequeno perigo"
            style={{ padding: '6px 12px' }}
            onClick={async () => {
              pausaPos.current = true;
              setPausando(true);
              // 1º pelo armazenamento (a varredura confere a cada passo, mesmo se a mensagem não chegar à aba);
              // 2º pela mensagem (para na hora). Se nada parar em 10 s, avisa em vez de ficar "Pausando…" para sempre.
              try {
                await gravarPausaVarredura();
              } catch {
                // sem armazenamento: fica só a mensagem
              }
              const r = await pedir({ tipo: 'pararVarredura' }).catch(() => null);
              if (r && !r.ok) setErro(`Pedido de pausa: ${r.erro}`);
              window.setTimeout(() => {
                setPausando((ainda) => {
                  if (ainda) setErro('A varredura não respondeu à pausa. Recarregue a aba do WhatsApp Web (F5) para interromper.');
                  return false;
                });
              }, 10_000);
            }}
            disabled={pausando}
          >
            {pausando ? 'Pausando…' : <><IconePausa /> Pausar varredura</>}
          </button>
        )}
      </div>
      {progresso && <p className="info">{progresso}</p>}
      {numeros && (
        <p className="info" role="status" data-testid="numeros-progresso" style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <span>
            Buscando números: {numeros.feitos} de {numeros.total}
            {numeros.nome ? `: ${numeros.nome}` : ''} (só leitura)
          </span>
          <button type="button" className="pequeno" data-testid="numeros-parar" onClick={() => (pararNumeros.current = true)}>
            Parar
          </button>
        </p>
      )}
      {numerosResumo && (
        <p className="info" role="status" data-testid="numeros-resumo">
          {numerosResumo}
        </p>
      )}
      {numerosAviso && <p className="aviso">{numerosAviso}</p>}
      {erro && <p className="erro">{erro}</p>}
      <ConferenciaAuto aoConferirProximos={() => void iniciarConferencia('proximos')} bloqueio={dono && dono !== 'conferencia' ? ROTULO_DONO[dono] : null} />
      {triagemPronta && (
        <p className="info" role="status" data-triagem-pronta>
          Triagem pronta: {triagemPronta}{' '}
          {irParaHoje && (
            <button type="button" className="pequeno" onClick={irParaHoje}>
              Ver na aba Hoje
            </button>
          )}
        </p>
      )}
      {avisos.map((a) => (
        <p key={a} className="aviso">
          {a}
        </p>
      ))}

      {resumo.total > 0 && (
        <div className="cartao">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
            <h3 style={{ margin: 0 }}><IconeDisquete /> Contatos na memória ({resumo.total})</h3>
            <div style={{ display: 'flex', gap: 6 }}>
              <button
                type="button"
                className="pequeno"
                style={{ fontSize: 11, color: '#dc2626' }}
                data-limpar-lista
                onClick={async () => {
                  const aviso = resumo.comMemoria > 0
                    ? `Limpar a lista de contatos? Os ${resumo.comMemoria} contatos que já tiveram conversa com data FICAM guardados (é a memória de com quem você já falou, mesmo quando o WhatsApp Web não mostra mais a conversa). Só saem os que não têm conversa (contatos da agenda, grupos, só número).`
                    : `Deseja apagar os ${resumo.total} contatos salvos da memória?`;
                  if (window.confirm(aviso)) {
                    await limparContatos(db);
                    await aoMudar();
                  }
                }}
              >
                Limpar lista
              </button>
              {resumo.comMemoria > 0 && (
                <button
                  type="button"
                  className="pequeno"
                  style={{ fontSize: 11, color: '#dc2626' }}
                  data-apagar-memoria
                  onClick={async () => {
                    const aviso = `Apagar TUDO, inclusive a memória? Você vai perder a data e o histórico de ${resumo.comMemoria} contatos que já tiveram conversa. Se o WhatsApp Web já não mostra essas conversas, não há como recuperar essas datas depois (só por um backup). Esta ação não pode ser desfeita.`;
                    if (window.confirm(aviso)) {
                      await limparContatos(db, { tudo: true });
                      await aoMudar();
                    }
                  }}
                >
                  Apagar também a memória
                </button>
              )}
            </div>
          </div>
          <p className="ajuda" style={{ margin: '0 0 8px 0', fontSize: 12 }}>
            {varridoEm ? `Gravados em ${varridoEm}. ` : ''}Ficam salvos aqui para envio geral: você não precisa varrer a cada envio nem no mesmo dia. Quem já teve conversa continua guardado com a data, mesmo quando o WhatsApp Web deixa de mostrar a conversa.
          </p>
          <ul className="numeros">
            <li><b>{resumo.total}</b> salvos</li>
            <li><b>{resumo.comData}</b> com conversa</li>
            <li><b>{resumo.semConversa}</b> contatos da agenda</li>
            {resumo.saiuDoWhatsapp > 0 && <li data-resumo-saiu><b>{resumo.saiuDoWhatsapp}</b> já tiveram conversa e saíram do WhatsApp Web (a data fica guardada)</li>}
            {resumo.soNumero > 0 && <li><b>{resumo.soNumero}</b> só número (fora)</li>}
            {resumo.grupos > 0 && <li><b>{resumo.grupos}</b> grupos (fora)</li>}
          </ul>
          <button type="button" className="primario" onClick={aoContinuar} style={{ marginTop: 10 }}>
            Montar campanha geral ({resumo.total} contatos) →
          </button>
        </div>
      )}
    </section>
  );
}
