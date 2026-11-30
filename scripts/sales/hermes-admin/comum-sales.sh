# Funções comuns das tarefas sales-executor-* (não é uma tarefa). Instalado por instalar-tarefas.sh em
# /usr/local/lib/hermes-admin/lib-sales.sh (root:root 644). Nenhuma função imprime valor secreto.

SX_REPO=/opt/sal-vita-vendas
SX_DIR=$SX_REPO/scripts/sales/executor
SX_ENV=/etc/sales-executor.env
SX_UNIT=sales-executor.service
SX_USER=salesexec
SX_CHAVES_SECRETAS="SALES_HERMES_SECRET_READ SALES_HERMES_SECRET_PROPOSE SALES_HERMES_SECRET_DISPATCH"

# Valor de uma chave do arquivo de ambiente (última ocorrência, sem aspas). Só para chaves NÃO secretas.
sx_valor() {
  [ -r "$SX_ENV" ] || return 0
  sed -n "s/^$1=//p" "$SX_ENV" | tail -n 1 | tr -d "\"' \r"
}

# A chave existe e não está vazia? (não imprime o valor)
sx_tem_valor() {
  [ -r "$SX_ENV" ] || return 1
  grep -Eq "^$1=[^[:space:]]+" "$SX_ENV"
}

# Roda worker.py como salesexec, com o MESMO ambiente do serviço (EnvironmentFile lido pelo systemd:
# os segredos nunca passam por linha de comando nem por variável deste shell).
sx_worker() {
  systemd-run --quiet --wait --pipe --collect \
    --property=User=$SX_USER --property=Group=$SX_USER \
    --property=EnvironmentFile=$SX_ENV \
    --property=StateDirectory=sales-executor \
    --setenv=SALES_JOURNAL_PATH=/var/lib/sales-executor/journal.sqlite3 \
    --setenv=PYTHONUNBUFFERED=1 \
    --working-directory=$SX_DIR \
    /usr/bin/python3 worker.py "$@" </dev/null 2>&1 | sx_redigir
  return "${PIPESTATUS[0]}"
}

# Troca por *** qualquer valor de segredo do arquivo de ambiente e qualquer sequência longa com cara de chave.
sx_redigir() {
  SX_ENV="$SX_ENV" python3 -c '
import os, re, sys
segredos = []
try:
    for linha in open(os.environ["SX_ENV"], encoding="utf-8"):
        k, _, v = linha.strip().partition("=")
        if any(p in k for p in ("SECRET", "PASSWORD", "TOKEN")) and len(v.strip("\"\x27")) >= 4:
            segredos.append(v.strip("\"\x27"))
except OSError:
    pass
longa = re.compile(r"[A-Za-z0-9+/_=-]{32,}")
for linha in sys.stdin:
    for s in segredos:
        linha = linha.replace(s, "***")
    sys.stdout.write(longa.sub("***", linha))
'
}
