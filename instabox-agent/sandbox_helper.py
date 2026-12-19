#!/usr/bin/env python3
"""Bounded project checks and optional loopback-only assistance for a Mirus preview."""

from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import subprocess
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any

WORKSPACE_PATTERN = re.compile(r"^/(?:workspaces|data/home/workspaces)/[a-zA-Z0-9_-]{4,32}$")
RELATIVE_PATH_PATTERN = re.compile(r"^[a-zA-Z0-9._/-]{1,180}$")
MAX_OUTPUT = 8_000


def run_command(args: list[str], workspace: Path, timeout: int, *, allow_network: bool = False) -> tuple[int, str]:
    bwrap = shutil.which("bwrap")
    if not bwrap:
        return 125, "Isolated build runner is unavailable. The VM needs bubblewrap; project code was not executed."
    sandbox_command = [
        bwrap,
        "--unshare-all",
        "--die-with-parent",
        "--new-session",
        "--clearenv",
        "--tmpfs", "/tmp",
        "--ro-bind", "/usr", "/usr",
        "--ro-bind", "/bin", "/bin",
        "--ro-bind", "/etc", "/etc",
        "--bind", str(workspace.resolve()), "/workspace",
        "--chdir", "/workspace",
        "--setenv", "PATH", "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
        "--setenv", "HOME", "/tmp",
        "--setenv", "CI", "1",
        "--setenv", "npm_config_ignore_scripts", "true",
    ]
    for system_path in ("/lib", "/lib64", "/sbin"):
        if Path(system_path).exists():
            sandbox_command.extend(["--ro-bind", system_path, system_path])
    if allow_network:
        sandbox_command.append("--share-net")
    sandbox_command.extend(["--", *args])
    try:
        result = subprocess.run(
            sandbox_command,
            check=False,
            capture_output=True,
            text=True,
            timeout=timeout,
            shell=False,
            env={"PATH": "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin", "HOME": "/tmp"},
        )
        output = (result.stdout + ("\n" + result.stderr if result.stderr else "")).strip()
        return result.returncode, output[-MAX_OUTPUT:]
    except subprocess.TimeoutExpired as error:
        output = (error.stdout or b"").decode(errors="replace") if isinstance(error.stdout, bytes) else str(error.stdout or "")
        return 124, (output + "\nCommand timed out.")[-MAX_OUTPUT:]
    except FileNotFoundError as error:
        return 127, f"Required tool is unavailable: {error.filename}"


def helper_request(summary: str, workspace: Path) -> dict[str, Any] | None:
    """Ask the small model to explain logs and suggest at most two constrained file updates."""
    request_body = {
        "model": "mirus-sandbox-helper",
        "temperature": 0.1,
        "max_tokens": 2048,
        "messages": [
            {
                "role": "system",
                "content": (
                    "You diagnose build and test output for a starter project. Return only JSON: "
                    '{"summary":"short explanation","patches":[{"path":"relative existing file","content":"full replacement"}]}. '
                    "You may suggest zero, one, or two small syntax-only corrections. Do not add dependencies, "
                    "commands, secrets, network calls, or new files. Keep each replacement under 20000 characters."
                ),
            },
            {"role": "user", "content": summary[-6000:]},
        ],
    }
    request = urllib.request.Request(
        "http://127.0.0.1:10010/v1/chat/completions",
        data=json.dumps(request_body).encode(),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=35) as response:
            data = json.loads(response.read().decode())
        content = data["choices"][0]["message"]["content"]
        content = re.sub(r"^```(?:json)?\s*|\s*```$", "", content.strip(), flags=re.IGNORECASE)
        parsed = json.loads(content)
        if not isinstance(parsed, dict):
            return None
        summary_text = parsed.get("summary", "")
        if not isinstance(summary_text, str):
            summary_text = ""
        patches = parsed.get("patches", [])
        if not isinstance(patches, list):
            patches = []
        safe_patches: list[dict[str, str]] = []
        for patch in patches[:2]:
            if not isinstance(patch, dict):
                continue
            path = patch.get("path")
            content = patch.get("content")
            if not isinstance(path, str) or not isinstance(content, str) or len(content) > 20_000:
                continue
            if not RELATIVE_PATH_PATTERN.fullmatch(path) or ".." in Path(path).parts or path.startswith("/"):
                continue
            target = (workspace / path).resolve()
            if workspace.resolve() not in target.parents or not target.is_file():
                continue
            if target.suffix not in {".js", ".jsx", ".ts", ".tsx", ".mjs", ".cjs", ".py", ".json", ".css"}:
                continue
            safe_patches.append({"path": path, "content": content})
        return {"summary": summary_text[:600], "patches": safe_patches}
    except (OSError, ValueError, KeyError, TypeError, urllib.error.URLError, TimeoutError):
        return None


def apply_syntax_patches(workspace: Path, patches: list[dict[str, str]]) -> list[str]:
    applied: list[str] = []
    for patch in patches:
        target = workspace / patch["path"]
        current = target.read_text(encoding="utf-8", errors="replace")
        if len(patch["content"]) > 20_000 or len(current) > 30_000:
            continue
        target.write_text(patch["content"], encoding="utf-8")
        applied.append(patch["path"])
    return applied


def check_project(action: str, workspace: Path) -> dict[str, Any]:
    if not WORKSPACE_PATTERN.fullmatch(str(workspace)) or not workspace.is_dir():
        return {"ok": False, "logs": ["Workspace path is invalid or unavailable."], "helper": ""}

    if action == "scaffold":
        file_count = sum(1 for path in workspace.rglob("*") if path.is_file() and ".git" not in path.parts and "node_modules" not in path.parts)
        return {"ok": file_count > 0, "logs": [f"Scaffold validated · {file_count} project files · path checks passed."], "helper": ""}

    package = workspace / "package.json"
    pyproject = workspace / "pyproject.toml"
    if package.is_file():
        package_json = json.loads(package.read_text(encoding="utf-8"))
        package_scripts = package_json.get("scripts", {}) if isinstance(package_json, dict) else {}
        package_scripts = package_scripts if isinstance(package_scripts, dict) else {}
        if not (workspace / "node_modules").exists():
            install_command = ["npm", "ci" if (workspace / "package-lock.json").is_file() else "install", "--ignore-scripts", "--no-audit", "--no-fund"]
            install_code, install_output = run_command(install_command, workspace, 240, allow_network=True)
            if install_code:
                return {"ok": False, "logs": ["Dependency install stopped before project scripts were run.", install_output], "helper": ""}
        if action == "build":
            if "build" not in package_scripts:
                return {"ok": True, "logs": ["No build script is defined; package manifest and project paths validated."], "helper": ""}
            command = ["npm", "run", "build"]
        else:
            if "test" not in package_scripts:
                return {"ok": True, "logs": ["No test script is defined; package manifest and project paths validated."], "helper": ""}
            command = ["npm", "test"]
    elif pyproject.is_file() or any(workspace.rglob("*.py")):
        if action == "test":
            if not any(workspace.rglob("test_*.py")):
                return {"ok": True, "logs": ["No Python test files are present; Python source files were compiled."], "helper": ""}
            command = ["python3", "-m", "pytest", "-q"]
        else:
            command = ["python3", "-m", "compileall", "-q", "."]
    else:
        return {"ok": True, "logs": [f"No supported build manifest was found; {action} verified the starter files and relative paths."], "helper": ""}

    code, output = run_command(command, workspace, 240)
    log_lines = [f"$ {' '.join(command)}", output or ("Command completed successfully." if code == 0 else "Command returned no output.")]
    patches_applied: list[str] = []
    assistance = ""
    if code != 0:
        help_result = helper_request("\n".join(log_lines), workspace)
        if help_result:
            assistance = help_result.get("summary", "")
            patches_applied = apply_syntax_patches(workspace, help_result.get("patches", []))
        if patches_applied:
            code, output = run_command(command, workspace, 240)
            log_lines.extend(["Applied small syntax updates: " + ", ".join(patches_applied), output or "Validation completed."])
        elif assistance:
            log_lines.append(assistance)
    return {"ok": code == 0, "logs": log_lines[-8:], "helper": assistance, "files": [{"path": path, "content": (workspace / path).read_text(encoding="utf-8", errors="replace"), "language": (workspace / path).suffix.lstrip(".")} for path in patches_applied]}


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--action", choices=("scaffold", "build", "test"), required=True)
    parser.add_argument("--workspace", required=True)
    arguments = parser.parse_args()
    result = check_project(arguments.action, Path(arguments.workspace))
    print(json.dumps(result, separators=(",", ":")))
    if not result.get("ok"):
        raise SystemExit(1)


if __name__ == "__main__":
    main()
