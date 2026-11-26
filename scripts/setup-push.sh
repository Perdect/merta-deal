#!/bin/sh
# One-time setup so delivery requests and new-order alerts reach phones whose screen is off.
# Run it yourself on your computer (ideally in the Claude app's Terminal panel, so Claude can read the
# result): the keys are made here and go straight to Vercel; the private key is never printed.
#
#   sh scripts/setup-push.sh
#
# It does three things:
#   1. makes a Web Push key pair (VAPID) and saves both keys in Vercel (production);
#   2. makes a new CRON_SECRET for the every-minute notification sender and saves it in Vercel;
#   3. prints that CRON_SECRET once, for you to paste into Admin -> Settings -> Integrations ->
#      "Notification delivery secret" (the database's sender sends it with every call).
# Errors from Vercel are shown and stop the script; nothing is reported as done unless Vercel lists it.
set -e
cd "$(dirname "$0")/.."
V="npx --yes vercel@latest --scope mertadeal --global-config $HOME/.vercel-mertadeal"

KEYS=$(node -e 'const w=require("web-push");const k=w.generateVAPIDKeys();process.stdout.write(k.publicKey+" "+k.privateKey)')
PUB=${KEYS% *}
PRIV=${KEYS#* }
SECRET=$(node -e 'process.stdout.write(require("crypto").randomBytes(32).toString("hex"))')

echo "Saving NEXT_PUBLIC_VAPID_PUBLIC_KEY…"
$V env add NEXT_PUBLIC_VAPID_PUBLIC_KEY --environment production --value "$PUB" --no-sensitive --force --yes
echo "Saving VAPID_PRIVATE_KEY…"
$V env add VAPID_PRIVATE_KEY --environment production --value "$PRIV" --sensitive --force --yes
echo "Saving CRON_SECRET…"
$V env add CRON_SECRET --environment production --value "$SECRET" --sensitive --force --yes

echo ""
echo "Vercel now lists:"
$V env ls --environment production 2>/dev/null | grep -E "VAPID|CRON_SECRET" || true
COUNT=$($V env ls --environment production 2>/dev/null | grep -cE "NEXT_PUBLIC_VAPID_PUBLIC_KEY|VAPID_PRIVATE_KEY" || true)
if [ "$COUNT" -lt 2 ]; then
  echo ""
  echo "The push keys are NOT in Vercel. Copy the messages above to Claude."
  exit 1
fi

echo ""
echo "Done: push keys and the new CRON_SECRET are saved in Vercel (production)."
echo ""
echo "Now paste this into Admin -> Settings -> Integrations -> Notification delivery secret, and Save:"
echo ""
echo "  $SECRET"
echo ""
echo "Then tell Claude 'push keys added' so it redeploys the app."
