#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PORT="${PORT:-5415}"
URL="http://127.0.0.1:${PORT}"
LOG_FILE="${ROOT}/demo/.vite-record.log"

if [[ -x "/home/artem/.local/share/uv/tools/playwright/bin/python" ]]; then
  PY="/home/artem/.local/share/uv/tools/playwright/bin/python"
else
  PY="python3"
fi

SERVER_PID=""
cleanup() {
  if [[ -n "${SERVER_PID}" ]]; then
    # Terminate the Vite process and any direct child processes cleanly
    pkill -TERM -P "${SERVER_PID}" 2>/dev/null || true
    kill -TERM "${SERVER_PID}" 2>/dev/null || true
    for _ in $(seq 1 20); do
      if ! kill -0 "${SERVER_PID}" 2>/dev/null; then
        break
      fi
      sleep 0.1
    done
    if kill -0 "${SERVER_PID}" 2>/dev/null; then
      pkill -KILL -P "${SERVER_PID}" 2>/dev/null || true
      kill -KILL "${SERVER_PID}" 2>/dev/null || true
    fi
    wait "${SERVER_PID}" 2>/dev/null || true
  fi
  rm -f "${LOG_FILE}" 2>/dev/null || true
}
trap cleanup EXIT

# Start Vite dev server if not already listening on $PORT
if ! curl -sf "${URL}" >/dev/null 2>&1; then
  mkdir -p "${ROOT}/demo"
  echo "[record-demo.sh] Starting Vite dev server on port ${PORT}..."
  if [[ -f "${ROOT}/node_modules/vite/bin/vite.js" ]]; then
    node "${ROOT}/node_modules/vite/bin/vite.js" "${ROOT}" --host 127.0.0.1 --port "${PORT}" --strictPort >"${LOG_FILE}" 2>&1 &
  else
    npx --prefix "${ROOT}" vite --host 127.0.0.1 --port "${PORT}" --strictPort >"${LOG_FILE}" 2>&1 &
  fi
  SERVER_PID=$!
  for _ in $(seq 1 50); do
    if curl -sf "${URL}" >/dev/null 2>&1; then
      break
    fi
    if ! kill -0 "${SERVER_PID}" 2>/dev/null; then
      break
    fi
    sleep 0.2
  done
  if ! curl -sf "${URL}" >/dev/null 2>&1; then
    echo "[record-demo.sh] ERROR: Vite dev server failed to start on ${URL}" >&2
    cat "${LOG_FILE}" >&2 || true
    exit 1
  fi
fi

echo "[record-demo.sh] Recording from ${URL} via ${PY}..."
"${PY}" "${ROOT}/scripts/record-demo.py" --url "${URL}" "$@"
