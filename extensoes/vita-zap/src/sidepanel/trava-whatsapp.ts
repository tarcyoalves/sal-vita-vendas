// Uma coisa de cada vez no WhatsApp Web: a campanha comum (aba 3) e o follow-up usam a MESMA aba e o mesmo
// content script. O content script já recusa pedidos simultâneos ('ocupado'), mas aqui o painel evita nem tentar:
// quem está rodando segura a trava; o outro mostra o motivo em vez de disputar a conversa aberta.

export type DonoDaTrava = 'campanha' | 'followup' | 'reativacao' | 'pedido' | 'manual' | 'conferencia' | 'triagem' | 'autoteste' | 'telefones';

let dono: DonoDaTrava | null = null;
/** 0.7.90: no intervalo entre contatos da campanha, o instante (epoch ms) até o qual o WhatsApp está livre para uma leitura curta (só leitura do número). null = não está no intervalo. */
let livreAte: number | null = null;
const ouvintes = new Set<() => void>();
/** 0.7.90: enquanto alguém segura a trava, avisa os ouvintes a cada minuto (o espelho no WhatsApp renova a data; sem renovação ele ignora a trava depois de 10 min). */
export const BATIDA_DA_TRAVA_MS = 60_000;
let batida: ReturnType<typeof setInterval> | null = null;

function avisar(): void {
  for (const fn of ouvintes) fn();
}

export function donoDaTrava(): DonoDaTrava | null {
  return dono;
}

/** Pega a trava se estiver livre (ou já for sua). */
export function tentarTravar(quem: DonoDaTrava): boolean {
  if (dono !== null && dono !== quem) return false;
  if (dono !== quem) {
    dono = quem;
    batida = setInterval(avisar, BATIDA_DA_TRAVA_MS);
    avisar();
  }
  return true;
}

export function livreAteDoIntervalo(): number | null {
  return livreAte;
}

/** Publicado pelo Executor ao entrar na espera do intervalo (instante do próximo contato menos a margem) e limpo (null) ao sair dela, pausar ou parar. */
export function definirLivreAte(ate: number | null): void {
  if (livreAte === ate) return;
  livreAte = ate;
  avisar();
}

export function liberar(quem: DonoDaTrava): void {
  if (dono !== quem) return;
  dono = null;
  livreAte = null;
  if (batida) clearInterval(batida);
  batida = null;
  avisar();
}

export function assinarTrava(fn: () => void): () => void {
  ouvintes.add(fn);
  return () => ouvintes.delete(fn);
}

export const ROTULO_DONO: Record<DonoDaTrava, string> = {
  campanha: 'uma campanha está enviando (aba 3. Envio)',
  followup: 'o follow-up está trabalhando',
  reativacao: 'a reativação está trabalhando',
  pedido: 'o "Pedir à IA" está lendo conversas',
  conferencia: 'a conferência de conversas está lendo as conversas',
  triagem: 'a triagem está lendo conversas com a IA',
  manual: 'uma resposta está sendo colada na conversa',
  autoteste: 'o autoteste está abrindo conversas (aba Dados)',
  telefones: 'a busca de telefones está abrindo as conversas dos clientes (aba Dados)',
};
