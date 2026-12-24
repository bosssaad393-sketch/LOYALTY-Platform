#!/bin/bash
# watch.sh <folder> <closing time>: starts the server again if it stops answering, until the closing time.
up() { curl -s -m 8 -o /dev/null http://127.0.0.1:3000/start; }
while [ $(date +%s) -lt $(date -d "$2" +%s) ]; do
  up || { sleep 3; up; } || { date; /tmp/run.sh "$1" "$2"; } >> /tmp/watch.log 2>&1
  sleep 10
done
