#!/bin/bash
# DESC: liga o executor de vendas em SIMULACAO (recusa sem os 3 segredos ou com SALES_DRY_RUN diferente de 1)
# ARG: none
# TIMEOUT: 300
set -u
. "$HA_BASE/lib.sh"
. "$HA_BASE/lib-sales.sh"

[ -f "$SX_ENV" ] || recusa "$SX_ENV nao existe: rode antes sales-executor-instalar"
[ -f "/etc/systemd/system/$SX_UNIT" ] || recusa "unit nao instalada: rode antes sales-executor-instalar"
[ "$(stat -c '%U:%G %a' "$SX_ENV")" = "root:root 600" ] || recusa "$SX_ENV precisa ser root:root 600"
[ "$(sx_valor SALES_DRY_RUN)" = 1 ] || recusa "SALES_DRY_RUN nao e 1: esta tarefa so liga em simulacao"
for K in $SX_CHAVES_SECRETAS; do
  sx_tem_valor "$K" || recusa "$K vazio em $SX_ENV (grave os segredos pelo comando do README)"
done

# Um ciclo avulso ANTES de ligar: o diario local e travado, entao os dois nao podem rodar juntos.
if systemctl is-active --quiet "$SX_UNIT"; then
  info "servico ja estava ativo: pulando o ciclo avulso"
else
  info "worker.py --check:"
  sx_worker --check || die "configuracao invalida; servico NAO ligado"
  info "worker.py --once (um ciclo; fora da janela ele nao chama a API):"
  sx_worker --once || die "o ciclo avulso falhou; servico NAO ligado"
fi

systemctl enable --now "$SX_UNIT" >/dev/null 2>&1 || die "systemctl enable --now falhou"
sleep 5
EST=$(systemctl is-active "$SX_UNIT" 2>&1)
info "estado: $EST"
systemctl status "$SX_UNIT" --no-pager --lines=10 2>&1 | sx_redigir
[ "$EST" = active ] || die "$SX_UNIT nao ficou ativo"
echo "RESULTADO: executor ligado em simulacao (SALES_DRY_RUN=1)"
