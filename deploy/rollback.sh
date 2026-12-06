#!/usr/bin/env bash
#
# Roll the web + worker images back to a previously deployed tag. Run on the
# VPS from the directory holding docker-compose.prod.yml, .env.production and
# host Nginx configuration:
#
#   IMAGE_TAG=<previous-sha> GHCR_OWNER=<github-owner> ./deploy/rollback.sh
set -euo pipefail

: "${IMAGE_TAG:?Set IMAGE_TAG to the previous image tag (git sha)}"
: "${GHCR_OWNER:?Set GHCR_OWNER to the GitHub owner that publishes the images}"

DOCKER_CONTEXT="${DOCKER_CONTEXT:-private}"
COMPOSE_PROJECT="roomdesigner"
COMPOSE_FILE="docker-compose.prod.yml"

if [ "$DOCKER_CONTEXT" = "default" ]; then
  echo "Refusing to operate on the default Docker daemon." >&2
  exit 1
fi

cd "$(dirname "$0")/.."

test -f "$COMPOSE_FILE" || { echo "$COMPOSE_FILE not found" >&2; exit 1; }
test -f .env.production || { echo ".env.production not found" >&2; exit 1; }

export IMAGE_TAG
export GHCR_OWNER

compose() {
  docker --context "$DOCKER_CONTEXT" compose \
    -p "$COMPOSE_PROJECT" \
    --env-file .env.production \
    -f "$COMPOSE_FILE" \
    "$@"
}

security_options="$(docker --context "$DOCKER_CONTEXT" info --format '{{json .SecurityOptions}}')"
echo "$security_options" | grep -q '"name=rootless"' || {
  echo "Docker context '$DOCKER_CONTEXT' is unavailable or is not rootless." >&2
  exit 1
}

compose config --quiet
compose pull web worker
compose up -d --remove-orphans --wait --wait-timeout 180 web worker

for service in web worker; do
  container_id="$(compose ps -q "$service")"
  test -n "$container_id" || { echo "No container found for $service" >&2; exit 1; }
  health="$(
    docker --context "$DOCKER_CONTEXT" inspect \
      --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' \
      "$container_id"
  )"
  test "$health" = "healthy" || {
    echo "$service is '$health', expected 'healthy'" >&2
    exit 1
  }
  expected_image="ghcr.io/${GHCR_OWNER}/roomdesigner-${service}:${IMAGE_TAG}"
  running_image="$(docker --context "$DOCKER_CONTEXT" inspect --format '{{.Config.Image}}' "$container_id")"
  test "$running_image" = "$expected_image" || {
    echo "$service uses '$running_image', expected '$expected_image'" >&2
    exit 1
  }
done

response="$(curl -fsS --retry 5 --retry-all-errors --retry-delay 2 http://127.0.0.1:5001/api/health)"
echo "$response" | grep -Fq "\"build\":\"${IMAGE_TAG}\"" || {
  echo "Health endpoint does not report rollback build ${IMAGE_TAG}: ${response}" >&2
  exit 1
}
echo "Rolled back web + worker to ${IMAGE_TAG}."
