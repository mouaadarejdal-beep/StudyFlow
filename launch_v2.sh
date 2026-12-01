#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")"
if [[ ! -x .venv-v2/bin/python || ! -f frontend/node_modules/vite/bin/vite.js ]]; then
  echo 'Install the project-local V2 dependencies using README.md first.' >&2
  exit 1
fi
backend_port="${STUDYFLOW_BACKEND_PORT:-8765}"
frontend_port="${STUDYFLOW_FRONTEND_PORT:-5173}"
.venv-v2/bin/python -m uvicorn studyflow.v2.api:app --host 127.0.0.1 --port "$backend_port" &
backend_pid=$!
(cd frontend && exec node node_modules/vite/bin/vite.js --host 127.0.0.1 --port "$frontend_port" --strictPort) &
frontend_pid=$!
cleanup() { kill "$backend_pid" "$frontend_pid" 2>/dev/null || true; wait "$backend_pid" "$frontend_pid" 2>/dev/null || true; }
trap cleanup EXIT
trap 'exit 130' INT TERM
wait -n "$backend_pid" "$frontend_pid"
