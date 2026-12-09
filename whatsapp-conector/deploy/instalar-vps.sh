#!/usr/bin/env bash
# Instala o conector na VPS (Ubuntu/Debian) SEM Docker: Node 20+, usuário sem privilégio e serviço systemd.
# Uso (como root, de dentro da pasta whatsapp-conector clonada em /opt/mesbelle):  bash deploy/instalar-vps.sh
set -euo pipefail
[ "$(id -u)" -eq 0 ] || { echo "Rode como root (sudo bash deploy/instalar-vps.sh)"; exit 1; }
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
[ "$DIR" = "/opt/mesbelle/whatsapp-conector" ] || { echo "Clone o repositório em /opt/mesbelle (git clone <repo> /opt/mesbelle) e rode de lá."; exit 1; }

if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 20 ]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi
id mesbelle >/dev/null 2>&1 || useradd --system --home /opt/mesbelle --shell /usr/sbin/nologin mesbelle

cd "$DIR"
[ -f .env ] || { cp .env.example .env; echo ">> Edite $DIR/.env (SYNC_SECRET) e rode este script de novo."; chown mesbelle: .env; chmod 600 .env; exit 0; }
grep -q '^SYNC_SECRET=.\+' .env || { echo "SYNC_SECRET vazio em $DIR/.env"; exit 1; }

sudo -u mesbelle -H npm ci --include=dev --no-audit --no-fund
mkdir -p data && chown -R mesbelle: data .env && chmod 700 data && chmod 600 .env
install -m 644 deploy/mesbelle-whatsapp.service /etc/systemd/system/mesbelle-whatsapp.service
systemctl daemon-reload
systemctl enable --now mesbelle-whatsapp
echo "Pronto. Logs: journalctl -u mesbelle-whatsapp -f"
