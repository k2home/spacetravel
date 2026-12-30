#!/bin/sh
set -eu
node dist/server/persistence/migrate.js
exec node dist/server/main.js
