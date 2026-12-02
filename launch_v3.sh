#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")"
unset STUDYFLOW_V4_DB
export STUDYFLOW_V3_DB="${STUDYFLOW_V3_DB:-$PWD/data/studyflow-v3.db}"
exec ./launch_v2.sh
