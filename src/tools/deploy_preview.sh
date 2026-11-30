#!/usr/bin/env bash
# CIRCArt — build the preview from src/ and deploy it, in one go.
#   src/tools/deploy_preview.sh "commit message"
# Run it from anywhere inside a clone of nambatu/circart-preview.
# 1. assembles a temporary build folder from src/ (the layout build_preview.py expects)
# 2. runs build_preview.py with src/preview/preview.json (edit label/changes/test first)
# 3. commits EVERYTHING (your src/ changes + the build output) and pushes, with retries
# 4. waits for preview-db + Pages; re-runs a Pages deploy that failed with a server error
# The base game (images, artline.json) comes from Admin's game repo nambatu/circart,
# cloned read-only into $GAME if it isn't there yet. Never push to that repo.
set -eu
SRC="$(cd "$(dirname "$0")/.." && pwd)"          # …/circart-preview/src
OUT="$(cd "$SRC/.." && pwd)"                     # …/circart-preview (the repo)
PV="${PV:-$(mktemp -d)}"                         # temporary build folder
trap 'rm -rf "$PV"' EXIT
GAME="${GAME:-$HOME/circart-game}"
MSG="${1:?commit message}"
REPO=nambatu/circart-preview

[ -d "$GAME/.git" ] || git clone -q --depth 1 https://github.com/nambatu/circart "$GAME"

mkdir -p "$PV/app" "$PV/backend/web" "$PV/backend/deck" "$PV/backend/supabase/migrations" "$PV/preview" "$PV/packs" "$PV/dailies"
cp "$SRC"/app/*.js "$SRC"/app/*.css "$SRC"/app/index.html "$PV/app/"
cp "$SRC"/app/*.json "$PV/app/" 2>/dev/null || true
mkdir -p "$PV/weekly" && cp "$SRC"/weekly/*.json "$PV/weekly/" 2>/dev/null || true
[ -d "$SRC/app/vendor" ] && mkdir -p "$PV/app/vendor" && cp -r "$SRC/app/vendor/." "$PV/app/vendor/"
cp "$SRC"/web/online.js "$PV/backend/web/"
cp "$SRC"/deck/*.py "$SRC"/deck/trivia_de.json "$PV/backend/deck/"
cp -r "$SRC"/deck/image_fixes "$PV/backend/deck/"
cp "$SRC"/supabase/migrations/*.sql "$PV/backend/supabase/migrations/"
find "$SRC/preview" -maxdepth 1 -type f -exec cp {} "$PV/preview/" \;
cp "$SRC"/packs/*.json "$PV/packs/" 2>/dev/null || true
cp "$SRC"/dailies/*.json "$PV/dailies/" 2>/dev/null || true
mkdir -p "$PV/legal" && cp "$SRC"/legal/*.html "$PV/legal/" 2>/dev/null || true
[ -d "$SRC/supabase/functions" ] && mkdir -p "$PV/backend/supabase/functions" && cp -r "$SRC/supabase/functions/." "$PV/backend/supabase/functions/"

cd "$OUT"
git pull -q --rebase --autostash origin main || true
PY=""
for cand in python python3; do
  if command -v "$cand" >/dev/null 2>&1 && "$cand" -c "import PIL" 2>/dev/null; then
    PY="$cand"; break
  fi
done
PY="${PY:-$(command -v python3 || command -v python)}"
"$PY" "$PV/preview/build_preview.py" --game "$GAME" --claude "$PV" --out "$OUT" --config "$SRC/preview/preview.json"
for f in docs/*.js; do node --check "$f" || { echo "syntax error in $f"; exit 1; }; done
# the custom domain must survive every deploy (Admin, 30 Nov 2026)
SITE=$("$PY" -c "import json,sys; print(json.load(open(sys.argv[1]))['site'].rstrip('/'))" "$SRC/preview/preview.json")
HOST=$("$PY" -c "from urllib.parse import urlparse; import sys; print(urlparse(sys.argv[1]).hostname or '')" "$SITE")
case "$HOST" in *github.io|"") rm -f docs/CNAME ;; *) echo "$HOST" > docs/CNAME ;; esac
git add -A
git diff --cached --quiet && { echo "nothing to deploy"; exit 0; }
git -c user.name="circart-bot" -c user.email="circart-preview-bot@users.noreply.github.com" commit -q -m "$MSG

Co-Authored-By: Claude <noreply@anthropic.com>"
for i in 1 2 3 4; do
  git pull -q --rebase origin main || true
  if git push -q origin HEAD:main 2>/dev/null; then echo "pushed"; break; fi
  [ $i = 4 ] && { echo "push failed"; exit 1; }
  sleep 15
done
sha=$(git rev-parse HEAD)
echo "waiting for GitHub (preview-db + Pages)…"
sleep 20
if command -v gh >/dev/null 2>&1; then
  for i in $(seq 1 60); do
    pending=$(gh run list -R $REPO -L 6 --json status,headSha --jq "[.[] | select(.headSha==\"$sha\" and .status!=\"completed\")] | length" 2>/dev/null || echo 0)
    [ "$pending" = 0 ] && break
    sleep 10
  done
  while IFS=$'\t' read -r concl name id; do
    echo "$concl  $name"
    if [ "$concl" = failure ] && [[ "$name" == pages* ]]; then
      echo "  Pages failed — re-running once"; gh run rerun "$id" -R $REPO || true
    fi
    if [ "$concl" = failure ] && [ "$name" = "preview-db" ]; then
      echo "ERROR: preview-db failed ($id)"; exit 1
    fi
  done < <(gh run list -R $REPO -L 6 --json name,conclusion,headSha,databaseId --jq ".[] | select(.headSha==\"$sha\") | \"\(.conclusion)\t\(.name)\t\(.databaseId)\"" 2>/dev/null)
else
  "$PY" - "$REPO" "$sha" << 'PYEOF'
import json, sys, time, urllib.request
repo, sha = sys.argv[1], sys.argv[2]
url = f"https://api.github.com/repos/{repo}/actions/runs?head_sha={sha}"
runs = []
for _ in range(60):
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "circart-deploy"})
        with urllib.request.urlopen(req, timeout=15) as r:
            runs = json.loads(r.read().decode("utf-8")).get("workflow_runs") or []
    except Exception:
        runs = []
    if runs and all(x.get("status") == "completed" for x in runs):
        break
    time.sleep(10)
db_failed = False
for x in runs:
    name, concl = x.get("name", "?"), x.get("conclusion") or x.get("status")
    print(f"{concl}  {name}")
    if name == "preview-db" and concl != "success":
        db_failed = True
if db_failed:
    sys.exit("ERROR: preview-db did not succeed")
PYEOF
fi
echo "done: $SITE/"
