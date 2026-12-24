#!/bin/bash
# run.sh <folder> <closing time>: stops the old server and starts the one in <folder>, fresh.
pkill -f 'node server.js' ; pkill -f next-server ; sleep 1
cd "/tmp/$1" || exit 1
export PORT=3000 HOSTNAME=0.0.0.0 NODE_ENV=production KEEP_ALIVE_TIMEOUT=75000 NEXT_TELEMETRY_DISABLED=1 PUBLIC_BASE_URL=https://pos.orbyn.co SHOW_UNTIL="$2"
setsid nohup node server.js > "/tmp/$1.log" 2>&1 < /dev/null &
for i in $(seq 1 30); do curl -s -o /dev/null http://127.0.0.1:3000/start && break; sleep 0.3; done
for u in /start /menu/orbyn /t/orbyn-table-code-3 /join/orbyn /staff/till /owner /games; do curl -s -o /dev/null -w "$u %{http_code} %{time_total}s\n" http://127.0.0.1:3000$u; done
