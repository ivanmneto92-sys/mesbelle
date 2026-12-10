#!/usr/bin/env bash
# Backup da sessão do WhatsApp (quem tem esta pasta controla o WhatsApp da loja: guarde com acesso restrito).
# Uso:  bash deploy/backup-sessao.sh [pasta_destino]    (cron diário sugerido: 0 4 * * *)
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DEST="${1:-/var/backups/mesbelle-whatsapp}"
mkdir -p "$DEST" && chmod 700 "$DEST"
ARQ="$DEST/sessao-$(date +%Y%m%d-%H%M).tar.gz"
tar -czf "$ARQ" -C "$DIR/data" sessao && chmod 600 "$ARQ"
ls -1t "$DEST"/sessao-*.tar.gz | tail -n +8 | xargs -r rm -f   # guarda as 7 últimas
echo "Backup: $ARQ"
