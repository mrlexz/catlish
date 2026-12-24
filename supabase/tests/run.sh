#!/bin/sh
# Tests the migration on a throwaway Postgres; nothing else on this computer is touched.
set -e
export LC_ALL=C
cd "$(dirname "$0")"
bin=${PG_BIN:-$(pg_config --bindir)}
dir=$(mktemp -d)
trap '"$bin/pg_ctl" -D "$dir/db" -m immediate stop >/dev/null 2>&1; rm -rf "$dir"' EXIT
"$bin/initdb" -D "$dir/db" -U postgres --locale C -E UTF8 --auth trust >/dev/null
"$bin/pg_ctl" -D "$dir/db" -o "-k $dir -c listen_addresses=" -l "$dir/log" -w start >/dev/null
"$bin/psql" -h "$dir" -U postgres -qAt -v ON_ERROR_STOP=1 -f stub.sql $(printf -- '-f %s ' ../migrations/*.sql) -f test.sql | grep .
