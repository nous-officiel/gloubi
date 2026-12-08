#!/bin/sh
# Fige « stable » sur une image précise, puis la redémarre.
#   ./promote.sh            → l'image qui tourne actuellement sur latest
#   ./promote.sh <image>    → une image donnée (ex. ghcr.io/nous-officiel/gloubi@sha256:…)
#   ./promote.sh previous   → revient à l'image d'avant la dernière promotion
set -eu
cd "$(dirname "$0")"
[ -f .env ] || { echo "pas de .env : cp .env.example .env et remplis-le"; exit 1; }

current=$(sed -n 's/^GLOUBI_STABLE_IMAGE=//p' .env)
case "${1:-}" in
  "")
    id=$(docker compose ps -q latest)
    [ -n "$id" ] || { echo "latest ne tourne pas : docker compose up -d latest"; exit 1; }
    ref=$(docker inspect --format '{{.Config.Image}}' "$id")   # ex. ghcr.io/x/gloubi:latest
    repo=${ref%:*}
    image=$(docker image inspect --format '{{range .RepoDigests}}{{println .}}{{end}}' \
      "$(docker inspect --format '{{.Image}}' "$id")" | grep "^$repo@" | head -n 1)
    [ -n "$image" ] || { echo "digest introuvable pour $ref"; exit 1; }
    ;;
  previous)
    image=$(sed -n 's/^GLOUBI_STABLE_PREVIOUS=//p' .env)
    [ -n "$image" ] || { echo "aucune image précédente connue"; exit 1; }
    ;;
  *) image=$1 ;;
esac

[ "$image" = "$current" ] && { echo "stable est déjà sur $image"; exit 0; }
docker pull -q "$image" >/dev/null

grep -v '^GLOUBI_STABLE_IMAGE=\|^GLOUBI_STABLE_PREVIOUS=' .env > .env.tmp || true
{ echo "GLOUBI_STABLE_IMAGE=$image"; [ -n "$current" ] && echo "GLOUBI_STABLE_PREVIOUS=$current"; } >> .env.tmp
mv .env.tmp .env

docker compose up -d --no-deps stable
echo "stable → $image"
