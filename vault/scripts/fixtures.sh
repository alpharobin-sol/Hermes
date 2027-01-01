#!/usr/bin/env bash
# Fetches the mainnet accounts the Kamino tests run against into tests/fixtures (gitignored): Kamino Lend's program,
# the main market's USDC reserve and the accounts around it. Kamino Lend is under its own license; the copy stays on
# your machine and is never committed.
set -euo pipefail
cd "$(dirname "$0")/.."
RPC="${SOLANA_RPC_URL:-https://api.mainnet-beta.solana.com}"
OUT=tests/fixtures
mkdir -p "$OUT"

KLEND=KLend2g3cP87fffoy8q1mQqGKjrxjC8boSyAYavgmjD
RESERVE=D6q6wuQSrifJKZYpR1M8R4YawnLDtDsMmWM1NbBmgJ59
MARKET=7u3HeHxYDLhnCoErrtycNokbQYbWGzLs6JSDqGAv5PfF
USDC=EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v

solana program dump -u "$RPC" "$KLEND" "$OUT/klend.so"
for key in "$RESERVE" "$MARKET" "$USDC"; do
  solana account -u "$RPC" "$key" --output json-compact --output-file "$OUT/$key.json" >/dev/null
done
# The reserve names its liquidity supply vault (offset 160) and collateral mint (offset 2560)
python3 - "$OUT/$RESERVE.json" > "$OUT/reserve-accounts.txt" <<'PY'
import base64, json, sys
data = base64.b64decode(json.load(open(sys.argv[1]))["account"]["data"][0])
B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"
def b58(b):
    n = int.from_bytes(b, "big"); s = ""
    while n: n, r = divmod(n, 58); s = B58[r] + s
    return "1" * (len(b) - len(b.lstrip(b"\0"))) + s
print(b58(data[160:192])); print(b58(data[2560:2592]))
PY
while read -r key; do
  solana account -u "$RPC" "$key" --output json-compact --output-file "$OUT/$key.json" >/dev/null
done < "$OUT/reserve-accounts.txt"
echo "Fixtures in $OUT"
