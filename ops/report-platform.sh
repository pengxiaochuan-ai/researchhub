#!/usr/bin/env bash
# Run on the Hub host. The pipe, never an argument or environment variable,
# supplies the signed native Hub session and a single operator decision.
set -euo pipefail
if [[ -t 0 || $# != 0 ]]; then echo 'A secure JSON input stream is required.' >&2; exit 2; fi
cd "$(dirname "$0")/.."
target="$(docker ps -q --filter label=com.docker.compose.project=researchhub-backend --filter label=com.docker.compose.service=researchhub-api)"
[[ "$target" =~ ^[a-f0-9]{12,64}$ ]] || exit 3
source_code="$(node ops/report-command.mjs platform)"
exec docker exec -i "$target" node --input-type=module --eval "$source_code"
