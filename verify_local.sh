#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")"
.venv/bin/python -c 'import streamlit, pymupdf, fastjsonschema' || { echo "Install requirements.txt in .venv first." >&2; exit 1; }
.venv/bin/python -m unittest discover -v
exec .venv/bin/python scripts/verify_local.py
