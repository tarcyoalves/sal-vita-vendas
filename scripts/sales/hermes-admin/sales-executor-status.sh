#!/bin/bash
# DESC: estado do executor de vendas (servico, ultimas 30 linhas do log sem segredos, SALES_DRY_RUN)
# ARG: none
# TIMEOUT: 60
set -u
. "$HA_BASE/lib.sh"
. "$HA_BASE/lib-sales.sh"

if [ -f "/etc/systemd/system/$SX_UNIT" ]; then
  info "servico: $(systemctl is-enabled "$SX_UNIT" 2>&1) / $(systemctl is-active "$SX_UNIT" 2>&1)"
  systemctl status "$SX_UNIT" --no-pager --lines=0 2>&1 | sx_redigir
  info "ultimas 30 linhas do log:"
  journalctl -u "$SX_UNIT" -n 30 --no-pager -o short-iso 2>&1 | sx_redigir
else
  info "unit nao instalada"
fi
if [ -f "$SX_ENV" ]; then
  info "$SX_ENV: $(stat -c '%U:%G %a' "$SX_ENV")"
  for K in $SX_CHAVES_SECRETAS; do
    if sx_tem_valor "$K"; then info "$K: preenchido"; else info "$K: VAZIO"; fi
  done
else
  info "$SX_ENV nao existe"
fi
[ -d "$SX_REPO/.git" ] && info "codigo em $SX_REPO: $(git -C "$SX_REPO" rev-parse --short HEAD 2>/dev/null)"
echo "RESULTADO: SALES_DRY_RUN=$(sx_valor SALES_DRY_RUN)"
