"""Explicitly linked, read-only Git project summary. No model tool exposes this module."""

import os
import subprocess
from pathlib import Path

from studyflow.db import one


def staged(path):
    try:
        root = Path(path).expanduser().resolve(strict=True)
    except OSError as exc:
        raise ValueError("Project directory unavailable.") from exc
    if not root.is_dir() or not (root / ".git").exists():
        raise ValueError("Choose a local Git working tree root.")
    env = {k: v for k, v in os.environ.items() if not k.startswith("GIT_")}
    env.update(
        GIT_CONFIG_NOSYSTEM="1",
        GIT_CONFIG_GLOBAL=os.devnull,
        GIT_OPTIONAL_LOCKS="0",
        GIT_NO_LAZY_FETCH="1",
        GIT_ALLOW_PROTOCOL="",
        GIT_TERMINAL_PROMPT="0",
    )
    args = [
        "git",
        "--no-pager",
        "--no-optional-locks",
        "-c",
        "core.fsmonitor=false",
        "-c",
        "core.hooksPath=/dev/null",
        "-C",
        str(root),
        "diff",
        "--cached",
        "--name-status",
        "-z",
        "--no-renames",
        "--no-ext-diff",
        "--no-textconv",
        "--ignore-submodules=all",
        "--",
    ]
    try:
        out = subprocess.run(
            args,
            env=env,
            stdin=subprocess.DEVNULL,
            capture_output=True,
            timeout=6,
            check=True,
        )
    except (OSError, subprocess.SubprocessError) as exc:
        raise ValueError("Git could not inspect this project's index.") from exc
    entries = out.stdout.decode("utf-8", "replace").split("\0")
    return {
        "path": str(root),
        "changes": [
            {"status": status, "file": name}
            for status, name in zip(entries[::2], entries[1::2])
        ][:300],
    }


def read(db, wid):
    item = one(db, "SELECT value FROM settings WHERE key=?", f"project/{wid}")
    return staged(item["value"]) if item else {"path": "", "changes": []}
