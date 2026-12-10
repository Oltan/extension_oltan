#!/usr/bin/env bash
# Şirket opencode kurulumu (Linux / macOS)
#  - opencode yoksa kurar
#  - company-models plugin'ini ~/.config/opencode/plugin/ altına kopyalar
#  - şirket API anahtarını sorar, doğrular ve opencode'un auth.json dosyasına kaydeder
#
# Etkileşimsiz kullanım:  COMPANY_LLM_API_KEY=xxx ./install.sh
set -euo pipefail

PROVIDER_ID="${COMPANY_LLM_PROVIDER_ID:-sirket}"
BASE_URL="${COMPANY_LLM_BASE_URL:-https://llm.sirket.com/v1}"
BASE_URL="${BASE_URL%/}"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CONFIG_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/opencode"
DATA_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/opencode"
AUTH_FILE="$DATA_DIR/auth.json"

say() { printf '\033[1;36m==>\033[0m %s\n' "$*"; }
die() { printf '\033[1;31mHata:\033[0m %s\n' "$*" >&2; exit 1; }

# 1) opencode
if ! command -v opencode >/dev/null 2>&1; then
  say "opencode bulunamadı, kuruluyor..."
  if command -v npm >/dev/null 2>&1; then
    npm install -g opencode-ai
  else
    curl -fsSL https://opencode.ai/install | bash
  fi
fi

# 2) plugin
say "Plugin kuruluyor: $CONFIG_DIR/plugin/company-models.ts"
mkdir -p "$CONFIG_DIR/plugin"
cp "$SCRIPT_DIR/plugin/company-models.ts" "$CONFIG_DIR/plugin/company-models.ts"

# 3) API anahtarı
API_KEY="${COMPANY_LLM_API_KEY:-}"
while [ -z "$API_KEY" ]; do
  [ -t 0 ] || die "API anahtarı gerekli (COMPANY_LLM_API_KEY ile verin)."
  read -r -s -p "Şirket API anahtarınız: " API_KEY; echo
done

say "Anahtar doğrulanıyor ($BASE_URL/models)..."
HTTP_CODE="$(curl -s -o /dev/null -w '%{http_code}' -H "Authorization: Bearer $API_KEY" "$BASE_URL/models" || true)"
case "$HTTP_CODE" in
  200) say "Anahtar geçerli." ;;
  401|403) die "Anahtar reddedildi (HTTP $HTTP_CODE)." ;;
  *) echo "Uyarı: $BASE_URL adresine ulaşılamadı (HTTP $HTTP_CODE). Anahtar yine de kaydediliyor." ;;
esac

# 4) auth.json'a yaz (mevcut diğer provider kayıtları korunur)
mkdir -p "$DATA_DIR"
umask 077
if command -v python3 >/dev/null 2>&1; then
  AUTH_FILE="$AUTH_FILE" PID="$PROVIDER_ID" KEY="$API_KEY" python3 - <<'PY'
import json, os
p = os.environ["AUTH_FILE"]
try:
    data = json.load(open(p))
except Exception:
    data = {}
data[os.environ["PID"]] = {"type": "api", "key": os.environ["KEY"]}
json.dump(data, open(p, "w"), indent=2)
PY
elif command -v node >/dev/null 2>&1; then
  AUTH_FILE="$AUTH_FILE" PID="$PROVIDER_ID" KEY="$API_KEY" node -e '
const fs = require("fs"), p = process.env.AUTH_FILE;
let d = {}; try { d = JSON.parse(fs.readFileSync(p, "utf8")) } catch {}
d[process.env.PID] = { type: "api", key: process.env.KEY };
fs.writeFileSync(p, JSON.stringify(d, null, 2));'
else
  die "auth.json yazmak için python3 veya node gerekli. Bunun yerine 'opencode auth login' çalıştırın."
fi
chmod 600 "$AUTH_FILE"

say "Kurulum tamam. 'opencode' açıldığında şirket modelleri otomatik yüklenecek."
say "Modelleri görmek için: opencode models $PROVIDER_ID"
