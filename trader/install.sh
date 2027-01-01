#!/usr/bin/env bash
# Ставит трейдера на чистый Ubuntu/Debian. Ничего не запускает и ключей не спрашивает.
#   curl -fsSL https://raw.githubusercontent.com/unfudio/pumpfiction/main/trader/install.sh | sudo bash
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "Запусти через sudo"; exit 1; }
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq && apt-get install -y -qq git curl ca-certificates nano >/dev/null
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 20 ]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash - >/dev/null && apt-get install -y -qq nodejs >/dev/null
fi
id trader >/dev/null 2>&1 || useradd -r -m trader
if [ -d /opt/pumpfiction/.git ]; then git -C /opt/pumpfiction pull -q; else git clone -q https://github.com/unfudio/pumpfiction /opt/pumpfiction; fi
cd /opt/pumpfiction/trader
[ -f .env ] || cp .env.example .env
chown -R trader /opt/pumpfiction/trader && chmod 600 .env
sed "s#/usr/bin/node#$(command -v node)#" pumpfiction-trader.service > /etc/systemd/system/pumpfiction-trader.service
systemctl daemon-reload
sudo -u trader node trader.test.mjs
cat <<MSG

Установлено в /opt/pumpfiction/trader. IP этого сервера для привязки ключа: $(curl -fsS -m 10 https://api.ipify.org || echo "не определился")

Дальше:
  1. sudo nano /opt/pumpfiction/trader/.env        вписать ключи, USD_PER_TRADE, LEVERAGE, LIVE
  2. cd /opt/pumpfiction/trader && sudo -u trader node trader.mjs check
  3. sudo systemctl enable --now pumpfiction-trader
  4. journalctl -u pumpfiction-trader -f
MSG
