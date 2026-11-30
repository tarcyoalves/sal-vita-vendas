#!/bin/bash
# Instala as tarefas do executor de vendas no hermes-admin. Rode UMA vez, como root, de dentro do clone:
#   sudo bash scripts/sales/hermes-admin/instalar-tarefas.sh
# Copia 3 tarefas para /usr/local/lib/hermes-admin/tarefas/ e as funcoes comuns para lib-sales.sh.
set -eu
BASE=/usr/local/lib/hermes-admin
AQUI=$(cd "$(dirname "$0")" && pwd)
[ "$(id -u)" -eq 0 ] || { echo "rode com sudo"; exit 1; }
[ -d "$BASE/tarefas" ] || { echo "$BASE/tarefas nao existe (o hermes-admin esta instalado?)"; exit 1; }
[ -x /usr/local/sbin/hermes-admin ] || { echo "/usr/local/sbin/hermes-admin nao encontrado"; exit 1; }
for T in sales-executor-instalar sales-executor-ativar sales-executor-status; do
  bash -n "$AQUI/$T.sh"
  install -o root -g root -m 755 "$AQUI/$T.sh" "$BASE/tarefas/$T.sh"
  echo "instalada: $T"
done
bash -n "$AQUI/comum-sales.sh"
install -o root -g root -m 644 "$AQUI/comum-sales.sh" "$BASE/lib-sales.sh"
echo "instalada: lib-sales.sh"
/usr/local/sbin/hermes-admin listar
