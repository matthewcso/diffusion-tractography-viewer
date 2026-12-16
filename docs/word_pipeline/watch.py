"""Run a configured refresh after Word closes or analysis finishes."""

from __future__ import annotations

import argparse
import subprocess
from pathlib import Path
from time import monotonic, sleep

from .__main__ import read_json


def signature(path):
    try:
        stat = path.stat()
    except FileNotFoundError:
        return None
    return stat.st_mtime_ns, stat.st_size


def word_open(path):
    return any(path.with_name("~$" + name).exists() for name in (path.name, path.name[2:]))


def run(config, interval, once=False):
    document = Path(config["document"])
    tracked = [Path(path) for path in config["analysis_inputs"]]
    command = config["command"]
    accepted = observed = failed = None
    retry_after = 0.0
    retry_delay = max(interval, float(config.get("retry_seconds", 30)))
    while True:
        state = signature(document), tuple(signature(path) for path in tracked)
        ready = state[0] is not None and all(stamp is not None for stamp in state[1]) and not word_open(document)
        can_retry = state != failed or monotonic() >= retry_after
        if ready and state != accepted and (once or state == observed and can_retry):
            status = subprocess.run(command, check=False).returncode
            if once:
                return status
            # Account for the updater's own DOCX write. If the analysis finished
            # again during refresh, its new input signature runs on the next poll.
            finished = signature(document), state[1]
            if status == 0:
                accepted, failed = finished, None
            else:
                failed, retry_after = finished, monotonic() + retry_delay
        elif once:
            raise ValueError("The document or analysis inputs are missing, or the copy is open in Word.")
        observed = state if ready else None
        sleep(interval)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("job", type=Path, help="JSON with the document, analysis_inputs, and command.")
    parser.add_argument("--interval", type=float, default=3)
    parser.add_argument("--once", action="store_true", help="Run the configured refresh once and exit.")
    args = parser.parse_args()
    if args.interval <= 0:
        parser.error("--interval must be positive.")
    try:
        raise SystemExit(run(read_json(args.job), args.interval, once=args.once))
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()

