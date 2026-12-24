#!/usr/bin/env bash
set -uo pipefail
LOGS="$(mktemp -d)"
BANCO="$(mktemp -d)"
RESUMO="${GITHUB_STEP_SUMMARY:-/dev/null}"
trap 'pg_ctl -D "$BANCO/dados" -m immediate stop >/dev/null 2>&1; rm -rf "$LOGS" "$BANCO"' EXIT
export APP_ENV=test PROCESS_ROLE=web KEEP_TEST_SCHEMA=0 NEXT_TELEMETRY_DISABLED=1
export DATABASE_URL='postgresql://politizai:ci_only_password@localhost:5432/politizai_crm?schema=public'
export DIRECT_URL="$DATABASE_URL"

echo ci_only_password >"$BANCO/senha"
initdb -D "$BANCO/dados" -U politizai --pwfile="$BANCO/senha" --auth=scram-sha-256 -E UTF8 >"$LOGS/postgres.log" 2>&1 &&
  pg_ctl -D "$BANCO/dados" -w -l "$LOGS/postgres.log" -o "-c listen_addresses=localhost -k $BANCO -c max_locks_per_transaction=1024 -c fsync=off" start >/dev/null &&
  PGPASSWORD=ci_only_password createdb -h localhost -U politizai politizai_crm || { cat "$LOGS/postgres.log"; exit 1; }

etapa() {
  local nome="$1" inicio codigo
  shift
  inicio=$(date +%s)
  "$@" >"$LOGS/$nome.log" 2>&1
  codigo=$?
  echo "$codigo $(($(date +%s) - inicio))" >"$LOGS/$nome.fim"
  echo "[ci] $nome terminou com código $codigo em $(($(date +%s) - inicio))s"
  return "$codigo"
}

integracoes() {
  pnpm db:migrate:deploy && pnpm test:integration -- \
    tests/integration/relational-model.integration.test.ts \
    tests/integration/auth-rbac.integration.test.ts \
    tests/integration/lead-intake.integration.test.ts \
    tests/integration/lead-distribution.integration.test.ts \
    tests/integration/opportunities-sales.integration.test.ts \
    tests/integration/metrics.integration.test.ts
}

etapa segredos pnpm security:scan
etapa tipos pnpm typecheck
etapa testes pnpm exec vitest run --reporter=dot --maxWorkers=3 &
etapa lint pnpm lint &
(
  etapa banco integracoes
  etapa auditoria pnpm audit --audit-level=high
) &
wait
etapa build env NODE_OPTIONS=--max-old-space-size=4096 pnpm build && etapa tela pnpm ci:smoke
etapa cloudflare env CLOUDFLARE_HYPERDRIVE_ID=00000000000000000000000000000000 pnpm build:vinext
pnpm db:test:cleanup -- --confirm=DROP_LOCAL_TEST_SCHEMAS >/dev/null 2>&1

falhou=0
echo "| Etapa | Resultado | Tempo |" >>"$RESUMO"
echo "|---|---|---|" >>"$RESUMO"
for nome in segredos tipos testes lint banco auditoria build tela cloudflare; do
  codigo=1 tempo=0
  [ -f "$LOGS/$nome.fim" ] && read -r codigo tempo <"$LOGS/$nome.fim"
  if [ "$codigo" -eq 0 ]; then
    resultado=passou
  else
    resultado=FALHOU
    falhou=1
  fi
  echo "[ci] $nome: $resultado em ${tempo}s"
  echo "| $nome | $resultado | ${tempo}s |" >>"$RESUMO"
  echo "::group::log de $nome"
  if [ "$codigo" -eq 0 ]; then tail -n 15 "$LOGS/$nome.log"; else tail -n 1000 "$LOGS/$nome.log" 2>/dev/null; fi
  echo "::endgroup::"
done
exit "$falhou"
