#!/bin/sh
# A host mounts the data volume owned by root. Hand it to the unprivileged user, then run as that user.
set -eu
cd /app/dashboard
if [ "$(id -u)" = 0 ]; then
    mkdir -p data/audits
    chown -R node:node data
    export HOME=/home/node USER=node LOGNAME=node
    exec setpriv --reuid=node --regid=node --init-groups "$0"
fi
# Say why in the logs when the sign-in page cannot be used.
if [ -z "${DASHBOARD_PASSWORD_HASH:-}" ] || [ -z "${SESSION_SECRET:-}" ]; then
    echo "Warning: DASHBOARD_PASSWORD_HASH and SESSION_SECRET are not both set, so nobody can sign in." >&2
fi
exec node_modules/.bin/next start -H 0.0.0.0 -p "${PORT:-3000}"
