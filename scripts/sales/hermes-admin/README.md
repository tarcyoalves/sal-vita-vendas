# Executor de vendas pelo `hermes-admin`

O Hermes não tem sudo. Estas 3 tarefas deixam ele instalar, ligar e conferir o executor de vendas
(`scripts/sales/executor/`) pelo `hermes-admin`, sempre em **simulação** (`SALES_DRY_RUN=1`).
Nenhuma tarefa troca `SALES_DRY_RUN` para 0: sair da simulação é um ato do dono, editando o arquivo à mão.

| Tarefa | O que faz |
|---|---|
| `sales-executor-instalar` | Clona ou atualiza `/opt/sal-vita-vendas` (main, só fast-forward), cria o usuário de sistema `salesexec` (sem login), cria `/etc/sales-executor.env` (root:root 600) **só se não existir**, com `SALES_DRY_RUN=1` e segredos vazios, instala a unit e roda `daemon-reload`. **Não liga o serviço.** Roda `worker.py --check` e mostra só o resultado (falha enquanto os segredos estiverem vazios: é o esperado). |
| `sales-executor-ativar` | Recusa se faltar `READ`, `PROPOSE` ou `DISPATCH`, se `SALES_DRY_RUN` não for 1 ou se o arquivo não for root:root 600. Roda `--check` e um `--once` (antes de ligar, porque o diário local é travado), faz `enable --now` e mostra o status. |
| `sales-executor-status` | Estado do serviço, últimas 30 linhas do log com segredos trocados por `***`, quais segredos estão preenchidos (nunca o valor) e o `SALES_DRY_RUN`. |

O Hermes chama: `sudo -n /usr/local/sbin/hermes-admin rodar sales-executor-instalar` (e as outras).

`worker.py` roda como `salesexec` por `systemd-run`, com o mesmo `EnvironmentFile` do serviço: os
segredos não passam por linha de comando nem pelo log do `hermes-admin`.

## 1. Instalar as tarefas (o dono, uma vez, por SSH)

```bash
cd ~/sal-vita-vendas && git pull --ff-only
sudo bash scripts/sales/hermes-admin/instalar-tarefas.sh
```

Copia as 3 tarefas para `/usr/local/lib/hermes-admin/tarefas/` (root:root 755), as funções comuns para
`/usr/local/lib/hermes-admin/lib-sales.sh` (root:root 644) e mostra `hermes-admin listar` no fim.
Leia os 4 arquivos `.sh` desta pasta antes de rodar: eles passam a rodar como root.

## 2. Gravar os 3 segredos (o dono, por SSH; fora do `hermes-admin`)

O `hermes-admin` roda sem teclado e grava a saída em log, então os segredos não passam por ele. Rode
antes a tarefa `sales-executor-instalar` (ela cria o arquivo). Depois, por SSH:

```bash
sudo bash -c '
set -eu
F=/etc/sales-executor.env
[ -f "$F" ] || { echo "rode antes a tarefa sales-executor-instalar"; exit 1; }
B="$F.bak-$(date +%Y%m%d-%H%M%S)"
cp -p "$F" "$B" && chmod 600 "$B"
for K in SALES_HERMES_SECRET_READ SALES_HERMES_SECRET_PROPOSE SALES_HERMES_SECRET_DISPATCH; do
  read -rsp "$K (cole e Enter): " V </dev/tty; echo
  [ ${#V} -ge 32 ] || { echo "$K tem ${#V} caracteres; precisa de 32 ou mais. Nada foi gravado."; exit 1; }
  case "$V" in *[[:space:]]*|*\"*|*$(printf "\047")*) echo "$K tem espaço ou aspas. Nada foi gravado."; exit 1;; esac
  export "SX_$K=$V"
done
python3 - "$F" <<"PY"
import os, sys
f = sys.argv[1]
chaves = ["SALES_HERMES_SECRET_READ", "SALES_HERMES_SECRET_PROPOSE", "SALES_HERMES_SECRET_DISPATCH"]
linhas = [l for l in open(f, encoding="utf-8").read().splitlines() if l.split("=", 1)[0] not in chaves]
linhas += [k + "=" + os.environ["SX_" + k] for k in chaves]
tmp = f + ".novo"
fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
with os.fdopen(fd, "w", encoding="utf-8") as out:
    out.write("\n".join(linhas) + "\n")
os.replace(tmp, f)
for k in chaves:
    print(k, "gravado:", len(os.environ["SX_" + k]), "caracteres")
PY
chown root:root "$F"; chmod 600 "$F"
echo "backup: $B"
'
```

- Cada valor é digitado (colado) sem aparecer na tela e nunca passa pelo chat.
- Os valores são os mesmos cadastrados na Vercel (`SALES_HERMES_SECRET_READ`, `_PROPOSE`, `_DISPATCH`).
  O `SALES_HERMES_SECRET_OPERATE` não vai para a VPS do executor: ele é do Hermes, para o ciclo.
- A saída mostra só a contagem de caracteres de cada chave e o caminho do backup.
- Para desfazer: `sudo cp -p <backup> /etc/sales-executor.env`.

## 3. Ligar e conferir (o Hermes)

```bash
sudo -n /usr/local/sbin/hermes-admin rodar sales-executor-ativar
sudo -n /usr/local/sbin/hermes-admin rodar sales-executor-status
```

Depois, no painel (`premium.salvitarn.com.br/sal-vita-vendas`, aba Painel), o executor deve aparecer
"Em dia" dentro da janela (08:00–11:00 e 14:00–17:00, Fortaleza). Fora da janela ele não chama a API.
