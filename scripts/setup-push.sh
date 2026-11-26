#!/bin/sh
# One-time setup so delivery requests and new-order alerts reach phones whose screen is off.
# Run it yourself on your computer: the keys are made here and go straight to Vercel; the private key is
# never printed. Afterwards Claude redeploys the app so the new keys take effect.
#
#   sh scripts/setup-push.sh
#
# It does three things:
#   1. makes a Web Push key pair (VAPID) and saves both keys in Vercel (production);
#   2. makes a new CRON_SECRET for the every-minute notification sender and saves it in Vercel;
#   3. prints that CRON_SECRET once, for you to paste into Admin -> Settings -> Integrations ->
#      "Notification delivery secret" (the database's sender sends it with every call).
set -e
cd "$(dirname "$0")/.."
V="npx --yes vercel@latest --scope mertadeal --global-config $HOME/.vercel-mertadeal"

KEYS=$(node -e 'const w=require("web-push");const k=w.generateVAPIDKeys();process.stdout.write(k.publicKey+" "+k.privateKey)')
PUB=${KEYS% *}
PRIV=${KEYS#* }
SECRET=$(node -e 'process.stdout.write(require("crypto").randomBytes(32).toString("hex"))')

for NAME in NEXT_PUBLIC_VAPID_PUBLIC_KEY VAPID_PRIVATE_KEY CRON_SECRET; do
  $V env rm "$NAME" production --yes >/dev/null 2>&1 || true
done
printf %s "$PUB" | $V env add NEXT_PUBLIC_VAPID_PUBLIC_KEY production >/dev/null
printf %s "$PRIV" | $V env add VAPID_PRIVATE_KEY production >/dev/null
printf %s "$SECRET" | $V env add CRON_SECRET production >/dev/null

echo ""
echo "Done: push keys and CRON_SECRET are saved in Vercel (production)."
echo ""
echo "Now paste this into Admin -> Settings -> Integrations -> Notification delivery secret, and Save:"
echo ""
echo "  $SECRET"
echo ""
echo "Then tell Claude 'push keys added' so it redeploys the app."
