#!/bin/bash
# DESC: instala ou atualiza o executor de vendas em SIMULACAO (codigo em /opt, usuario salesexec, unit); nao liga o servico
# ARG: none
# TIMEOUT: 900
set -u
. "$HA_BASE/lib.sh"
. "$HA_BASE/lib-sales.sh"

[ "$(livre_gib /opt)" -ge 2 ] || recusa "menos de 2 GiB livres em /opt"

# 1. Codigo: clona ou atualiza a main (so fast-forward; nunca force, nunca descarta alteracao local).
if [ ! -d "$SX_REPO/.git" ]; then
  [ -e "$SX_REPO" ] && recusa "$SX_REPO existe e nao e um clone git"
  info "clonando o repositorio em $SX_REPO"
  git clone --quiet --branch main https://github.com/tarcyoalves/sal-vita-vendas "$SX_REPO" || die "git clone falhou"
else
  RAMO=$(git -C "$SX_REPO" rev-parse --abbrev-ref HEAD) || die "git falhou em $SX_REPO"
  [ "$RAMO" = main ] || recusa "$SX_REPO esta no branch $RAMO, nao em main"
  [ -z "$(git -C "$SX_REPO" status --porcelain --untracked-files=no)" ] || recusa "$SX_REPO tem alteracoes locais; nada foi mexido"
  info "atualizando $SX_REPO (main, so fast-forward)"
  git -C "$SX_REPO" fetch --quiet origin main || die "git fetch falhou"
  git -C "$SX_REPO" merge --quiet --ff-only origin/main || die "a main local divergiu da origem; nada foi forcado"
fi
info "codigo em $(git -C "$SX_REPO" rev-parse --short HEAD)"
[ -f "$SX_DIR/worker.py" ] || die "worker.py nao encontrado em $SX_DIR"

# 2. Usuario de sistema, sem login e sem home.
if id "$SX_USER" >/dev/null 2>&1; then
  info "usuario $SX_USER ja existe"
else
  useradd --system --no-create-home --home-dir /nonexistent --shell /usr/sbin/nologin "$SX_USER" || die "useradd falhou"
  info "usuario $SX_USER criado"
fi

# 3. Arquivo de ambiente: so cria se nao existir. Sempre em simulacao; segredos e SMTP/IMAP vazios.
if [ -e "$SX_ENV" ]; then
  info "$SX_ENV ja existe: nao foi alterado"
else
  ( umask 077; cat > "$SX_ENV" <<'ENV'
# Executor de vendas Sal Vita. root:root 600. NUNCA copie para o repositorio (ele e publico).
# Segredos: grave com o comando do scripts/sales/hermes-admin/README.md (por SSH, sem passar pelo chat).
SALES_DRY_RUN=1
SALES_API_URL=https://premium.salvitarn.com.br
SALES_EXECUTOR_ID=vps1-hermes
SALES_JANELA=08:00-11:00,14:00-17:00
SALES_CYCLE_SECONDS=900
SALES_MAX_PER_CYCLE=5
SALES_PACING_SECONDS=180
SALES_HERMES_SECRET_READ=
SALES_HERMES_SECRET_PROPOSE=
SALES_HERMES_SECRET_DISPATCH=
# Caixa de prospeccao (so quando o dono escolher; nunca Resend, Brevo, Sendinblue ou SendGrid):
SALES_SMTP_HOST=
SALES_SMTP_PORT=
SALES_SMTP_SECURITY=starttls
SALES_SMTP_USER=
SALES_SMTP_PASSWORD=
SALES_IMAP_HOST=
SALES_IMAP_USER=
SALES_IMAP_PASSWORD=
SALES_FROM_NAME=Sal Vita
SALES_FROM_ADDRESS=
SALES_REPLY_TO=
ENV
  ) || die "nao consegui criar $SX_ENV"
  chown root:root "$SX_ENV" && chmod 600 "$SX_ENV" || die "chmod/chown de $SX_ENV falhou"
  info "$SX_ENV criado (600 root:root, SALES_DRY_RUN=1, segredos vazios)"
fi

# 4. Unit: instala/atualiza e recarrega. NAO habilita nem inicia (isso e sales-executor-ativar).
install -o root -g root -m 644 "$SX_DIR/sales-executor.service" "/etc/systemd/system/$SX_UNIT" || die "install da unit falhou"
systemctl daemon-reload || die "daemon-reload falhou"
info "unit instalada; estado: $(systemctl is-enabled "$SX_UNIT" 2>&1) / $(systemctl is-active "$SX_UNIT" 2>&1)"

# 5. Validacao da configuracao (sem imprimir valores). Sem segredos ela falha: e o esperado.
info "worker.py --check:"
if sx_worker --check; then CHECK=ok; else CHECK="falhou (esperado enquanto os segredos nao forem gravados)"; fi
echo "RESULTADO: instalado em simulacao; servico NAO ligado; SALES_DRY_RUN=$(sx_valor SALES_DRY_RUN); --check: $CHECK"
