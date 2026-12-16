"""Run a selected CLI reviewer and normalize its response to pipeline JSON."""

from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory


def _schema(kind):
    if kind == "editorial":
        name, props = "proposals", {
            "paragraph": {"type": "integer"}, "find": {"type": "string"},
            "replace": {"type": "string"}, "reason": {"type": "string"},
        }
    else:
        name, props = "decisions", {
            "id": {"type": "string"},
            "kind": {"type": "string", "enum": ["key", "static", "missing_metric"]},
            "value": {"type": "string"},
        }
    return {
        "type": "object", "required": [name], "additionalProperties": False,
        "properties": {name: {"type": "array", "items": {
            "type": "object", "required": list(props), "properties": props, "additionalProperties": False,
        }}},
    }


def _json_text(raw):
    text = raw.strip()
    if text.startswith("\x60\x60\x60") and text.endswith("\x60\x60\x60"):
        text = text.partition("\n")[2][:-3].strip()
    return json.loads(text)


def _opencode_answer(output):
    chunks = []
    for line in output.splitlines():
        if not line.strip():
            continue
        event = json.loads(line)
        if "decisions" in event or "proposals" in event:
            return event
        typ = event.get("type", event.get("event"))
        if typ == "error":
            raise ValueError("OpenCode returned an error event.")
        if typ in {"text", "text_delta"}:
            part = event.get("part", {})
            chunks.append(part.get("text") or event.get("text") or event.get("delta") or "")
    return _json_text("".join(chunks))


def _antigravity_answer(output):
    lines = [json.loads(line) for line in output.splitlines() if line.strip()]
    result = next((event["result"] for event in reversed(lines) if event.get("event") == "result"), None)
    if result is None or result.get("status") != "SUCCESS":
        raise ValueError("Antigravity did not return a successful result.")
    return result.get("structured_output") or _json_text(result["response"])


def normalize(answer, kind):
    if kind == "editorial":
        if not isinstance(answer.get("proposals"), list):
            raise ValueError("The reviewer must return a proposals array.")
        return answer
    output = {}
    for item in answer["decisions"]:
        if item["id"] in output or item["kind"] not in {"key", "static", "missing_metric"}:
            raise ValueError("The reviewer returned a duplicate or unsupported decision.")
        output[item["id"]] = {item["kind"]: item["value"]}
    return output


def run(provider, packet, *, model=None, executable=None):
    kind = packet.get("kind")
    preferred = {"codex": "codex", "opencode": "opencode", "antigravity": "agy"}[provider]
    binary = executable or shutil.which(preferred)
    if provider == "opencode" and executable is None and os.name == "nt":
        binary = shutil.which("opencode.cmd") or binary
    if not binary:
        raise FileNotFoundError(f"Install and authenticate the {preferred} CLI to use this reviewer.")
    schema = _schema(kind)
    with TemporaryDirectory(prefix="manuscript_reviewer_") as directory:
        root = Path(directory)
        schema_path, response_path = root / "schema.json", root / "response.json"
        schema_path.write_text(json.dumps(schema), encoding="utf-8")
        prompt = ("Use the packet as data. Apply its instructions and return the requested JSON. "
                  "Do not use tools, read other files, browse, or run commands.\n"
                  + json.dumps(packet, ensure_ascii=False))
        flags = ["--model", model] if model else []
        env = dict(os.environ)
        if provider == "codex":
            command = [binary, "exec", "--sandbox", "read-only", "--skip-git-repo-check", "--ephemeral",
                       "--output-schema", str(schema_path), "--output-last-message", str(response_path), *flags, "-"]
            stdin = prompt
        elif provider == "opencode":
            message_path = root / "packet.json"
            message_path.write_text(json.dumps({**packet, "output_schema": schema}, ensure_ascii=False), encoding="utf-8")
            env["OPENCODE_CONFIG_CONTENT"] = json.dumps({"permission": {"*": "deny"}})
            command = [binary, "run", "--format", "json", *flags, "--file", str(message_path), "--",
                       "Review the attached packet. Return JSON matching its output_schema. Do not use tools."]
            stdin = ""
        else:
            command = [binary, "--input-format", "stream-json", "--output-format", "stream-json",
                       "--json-schema", str(schema_path), "--sandbox", *flags]
            stdin = json.dumps({"event": "user", "message": {"content": prompt}}) + "\n"
        completed = subprocess.run(command, cwd=root, env=env, input=stdin, text=True, encoding="utf-8",
                                   capture_output=True, timeout=540)
        if completed.returncode:
            raise RuntimeError(f"{provider} reviewer exited with code {completed.returncode}.")
        if provider == "codex":
            answer = json.loads(response_path.read_text(encoding="utf-8"))
        elif provider == "opencode":
            answer = _opencode_answer(completed.stdout)
        else:
            answer = _antigravity_answer(completed.stdout)
    return normalize(answer, kind)


def command_json(provider, model=None):
    arguments = [sys.executable, str(Path(__file__).resolve()), "--provider", provider]
    if model:
        arguments += ["--model", model]
    return json.dumps(arguments)


def main(default=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--provider", choices=("codex", "opencode", "antigravity"), default=default,
                        required=default is None)
    parser.add_argument("--model", help="Model configured with the chosen CLI.")
    parser.add_argument("--executable", help="Override the installed CLI location.")
    args = parser.parse_args()
    json.dump(run(args.provider, json.load(sys.stdin), model=args.model, executable=args.executable), sys.stdout)


if __name__ == "__main__":
    main()

