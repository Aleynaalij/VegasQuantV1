#!/usr/bin/env bash
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} == true && ${RUNNER_ENVIRONMENT:-} == github-hosted && ${RUNNER_OS:-} == Linux ]]
sha=49246dd7b4fb1093cdac595a9bd1a4b85b4b75e0
tree=1136502d7ab70ac2aa4f62c113956af9f2b8d5a2
[[ $(git rev-parse "$sha^{tree}") == "$tree" ]]
[[ $(git rev-parse "$sha^") == "16302395f978ae6c6998b0d333ec9a5e1739f9df" ]]
git merge-base --is-ancestor "$sha" HEAD
[[ $(git diff "$sha^" "$sha" | git patch-id --stable | cut -d' ' -f1) == 3bcfce87d244065acf2c2423c48d20fe69a80e13 ]]
git diff --exit-code "$sha" HEAD -- src supabase package.json package-lock.json
echo "Candidate $sha tree $tree harness $(git rev-parse HEAD)"
root="${RUNNER_TEMP:?}/epl395"
mkdir "$root"
trap 'docker rm -fv epl395-test epl395-rest epl395-auth epl395-db >/dev/null 2>&1 || true' EXIT
rm -f "$RUNNER_TEMP/epl395-receipt"
git archive "$sha" | tar -x -C "$root"
cp -r scripts/epl395 "$root/harness"
cd "$root"
test -z "$(find . -maxdepth 1 -name '.env*' ! -name .env.example)"
browser=mcr.microsoft.com/playwright:v1.56.1-noble
for img in "$browser" postgres:16-alpine supabase/gotrue:v2.186.0 postgrest/postgrest:v12.2.12; do docker pull "$img" >/dev/null; done
# Only dependency installation has a network. No application code runs here.
docker run --rm -v "$root:/app" -w /app "$browser" bash -ec 'npm ci --ignore-scripts --no-audit --no-fund; cd harness; npm install --prefix . --ignore-scripts --no-audit --no-fund playwright@1.56.1'
export POSTGRES_PASSWORD=$(openssl rand -hex 24)
export GOTRUE_JWT_SECRET=$(openssl rand -hex 48)
export PGRST_JWT_SECRET=$GOTRUE_JWT_SECRET
export GOTRUE_DB_DATABASE_URL="postgres://auth_owner:$POSTGRES_PASSWORD@127.0.0.1:5432/postgres?sslmode=disable"
export PGRST_DB_URI="postgres://authenticator:$POSTGRES_PASSWORD@127.0.0.1:5432/postgres"
docker run --network none --name epl395-db -d -e POSTGRES_PASSWORD postgres:16-alpine -c listen_addresses=127.0.0.1 >/dev/null
[[ $(docker inspect -f '{{.HostConfig.NetworkMode}}' epl395-db) == none ]]
sql(){ docker exec -i epl395-db psql -Xq -v ON_ERROR_STOP=1 -U postgres; }
for i in {1..60}; do docker exec epl395-db pg_isready -h 127.0.0.1 -U postgres >/dev/null && break; sleep 1; done
sql <<SQL
create role anon;
create role authenticated;
create role service_role bypassrls;
create role authenticator login noinherit password '$POSTGRES_PASSWORD';
grant anon,authenticated,service_role to authenticator;
create role auth_owner login password '$POSTGRES_PASSWORD';
create schema auth authorization auth_owner;
alter role auth_owner set search_path=auth,public;
create extension if not exists pgcrypto;
SQL
net=--network=container:epl395-db
docker run "$net" -d --name epl395-auth -e GOTRUE_JWT_SECRET -e GOTRUE_DB_DATABASE_URL \
 -e GOTRUE_API_HOST=127.0.0.1 -e GOTRUE_API_PORT=9999 -e GOTRUE_DB_DRIVER=postgres \
 -e API_EXTERNAL_URL=http://127.0.0.1:54321/auth/v1 -e GOTRUE_SITE_URL=http://127.0.0.1:3100 \
 -e GOTRUE_EXTERNAL_EMAIL_ENABLED=true -e GOTRUE_DISABLE_SIGNUP=true -e GOTRUE_JWT_AUD=authenticated \
 -e GOTRUE_JWT_DEFAULT_GROUP_NAME=authenticated -e GOTRUE_JWT_ADMIN_ROLES=service_role \
 supabase/gotrue:v2.186.0 >/dev/null
for i in {1..60}; do
  docker exec epl395-db wget -qO /dev/null http://127.0.0.1:9999/health && break
  sleep 1
done
docker exec epl395-db wget -qO /dev/null http://127.0.0.1:9999/health
node harness/schema.mjs > "$RUNNER_TEMP/epl395/schema.sql"
sql < "$RUNNER_TEMP/epl395/schema.sql"
docker run "$net" -d --name epl395-rest -e PGRST_DB_URI -e PGRST_JWT_SECRET -e PGRST_DB_ANON_ROLE=anon \
 -e PGRST_SERVER_HOST=127.0.0.1 -e PGRST_SERVER_PORT=3000 postgrest/postgrest:v12.2.12 >/dev/null
# Fixture preparation ends before the app starts. Never give app/browser admin credentials.
docker run --rm "$net" -v "$root:/app" -w /app -e GOTRUE_JWT_SECRET "$browser" node harness/setup.mjs
sql < harness/seed.sql
docker run "$net" --name epl395-test --shm-size=1g -v "$root:/app" -w /app "$browser" node harness/check.mjs &
test_pid=$!
for i in {1..420}; do
  [[ -f harness/withdraw ]] && break
  kill -0 "$test_pid" || break
  sleep 1
done
test -f harness/withdraw
sql < harness/withdraw.sql
touch harness/withdrawn
wait "$test_pid"
printf '%s %s %s\n' "$sha" "$tree" "$(cat harness/receipt)" > "$RUNNER_TEMP/epl395-receipt"
