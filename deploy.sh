#!/usr/bin/env bash
# Run in the server checkout, under the peeper-deploy lock. Keep live data in place.
set -Eeuo pipefail
umask 022
cd "$(dirname "$0")"
root=/var/www/peeper.frenzyradio.online
web="$root/html"
api="$root/backend"
export PEEPER_PREVIEW_DIR=/var/cache/peeper/gift-v1
test -s "$api/peeper.db" && test -s "$api/.env" && test -s "$web/index.html" || {
  echo "This updater requires an existing Peeper installation" >&2
  exit 1
}
nginx -t
(
  cd frontend
  npm ci --include=dev --no-audit --no-fund
  npm run typecheck
  if [[ -d "$web/gifts" ]]; then
    nice -n 15 node scripts/preview-gifts.cjs "$web/gifts" "$PEEPER_PREVIEW_DIR"
  fi
  npm run build
)
test -s frontend/dist/index.html
# Reuse native modules only under the exact lockfile with working binaries.
deps=false
if ! cmp -s backend/package-lock.json "$api/package-lock.json" ||
   ! (cd "$api" && node -e "require('canvas');require('better-sqlite3')(':memory:').close()"); then
  (cd backend && npm ci --omit=dev --no-fund --no-audit)
  deps=true
fi
# Retain a recoverable code snapshot, separate from the live database and its WAL.
install -d -m 700 "$root/releases"
previous=$(mktemp -d "$root/releases/previous-XXXXXXXX")
exclude=(--exclude=node_modules --exclude='.env*' --exclude='*.db*' --exclude='*.sqlite*')
rsync -a "${exclude[@]}" "$api/" "$previous/backend/"
cp "$web/index.html" "$previous/index.html"
cp "$root/DEPLOYED_GIT_COMMIT" "$previous/commit"
if [[ -f "$web/src/sausage-quest/index.html" ]]; then
  cp "$web/src/sausage-quest/index.html" "$previous/quest.html"
fi
echo "Previous release: $previous"

# Prepublish immutable chunks. Keep old URLs available for open Telegram webviews.
rsync -a frontend/dist/assets/ "$web/assets/"
install -d "$web/previews" "$web/src/sausage-quest"
rsync -a --include='*.webp' --exclude='*' "$PEEPER_PREVIEW_DIR/" "$web/previews/"
rsync -a --ignore-existing html/profile/ "$web/profile/"
publish() {
  install -m 644 "$1" "$2.next"
  mv -f "$2.next" "$2"
}
rollback() {
  trap - ERR
  echo "Restoring prior code with the current database" >&2
  rsync -a "$previous/backend/" "$api/"
  if [[ -d "$previous/node_modules" ]]; then
    if [[ -d "$api/node_modules" ]]; then mv "$api/node_modules" "$previous/failed-modules"; fi
    mv "$previous/node_modules" "$api/node_modules"
  fi
  publish "$previous/index.html" "$web/index.html"
  if [[ -s "$previous/quest.html" ]]; then publish "$previous/quest.html" "$web/src/sausage-quest/index.html"; fi
  pm2 restart peeper-backend
  exit 1
}
trap rollback ERR
if [[ "$deps" == true ]]; then
  mv "$api/node_modules" "$previous/node_modules"
  mv backend/node_modules "$api/node_modules"
fi
rsync -a "${exclude[@]}" backend/ "$api/"
install -m 644 ecosystem.config.js "$api/ecosystem.config.js"
pm2 restart peeper-backend
ready=false
for attempt in {1..20}; do
  if curl -fsS --max-time 2 http://127.0.0.1:4000/api/health | grep -q '"status":"ok"' &&
     [[ "$(curl -s --max-time 2 -o /dev/null -w '%{http_code}' http://127.0.0.1:4000/api/gifts/unread)" == 401 ]]; then
    ready=true
    break
  fi
  sleep 1
done
[[ "$ready" == true ]] || rollback
publish frontend/dist/src/sausage-quest/index.html "$web/src/sausage-quest/index.html"
publish frontend/dist/index.html "$web/index.html"
trap - ERR
echo "Peeper online"
