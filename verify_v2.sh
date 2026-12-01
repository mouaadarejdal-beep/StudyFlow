#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")"
.venv/bin/python -m unittest discover -s tests -v
.venv-v2/bin/python -m unittest discover -s tests_v2 -v
(cd frontend && npm test && npm run build)
exec .venv-v2/bin/python scripts/verify_v2.py "$@"
