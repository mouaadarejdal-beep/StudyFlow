#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")"
export STUDYFLOW_V4_DB="${STUDYFLOW_V4_DB:-$PWD/data/studyflow-v4.db}"
exec ./launch_v2.sh
