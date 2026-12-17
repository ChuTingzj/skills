#!/usr/bin/env python3
"""Search keywords in specific git commits (snapshot or diff mode)."""

from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
from dataclasses import dataclass
from pathlib import Path
from typing import Sequence

SKILL_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_OUTPUT = SKILL_ROOT / "results.json"


class GitError(RuntimeError):
    pass


def run_git(args: Sequence[str], *, check: bool = True) -> subprocess.CompletedProcess[str]:
    result = subprocess.run(
        ["git", *args],
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
    )
    if check and result.returncode != 0:
        message = (result.stderr or result.stdout or "git command failed").strip()
        raise GitError(message)
    return result


def _as_str_list(value: object, field: str) -> list[str]:
    if value is None:
        return []
    if isinstance(value, str):
        return [value] if value != "" else []
    if isinstance(value, list):
        items: list[str] = []
        for item in value:
            if not isinstance(item, str):
                raise ValueError(f"config.{field} items must be strings")
            if item != "":
                items.append(item)
        return items
    raise ValueError(f"config.{field} must be a string or array of strings")


def load_config(path: str) -> dict:
    try:
        with open(path, encoding="utf-8") as fh:
            data = json.load(fh)
    except OSError as exc:
        raise ValueError(f"cannot read config file: {exc}") from exc
    except json.JSONDecodeError as exc:
        raise ValueError(f"invalid JSON in config file: {exc}") from exc

    if not isinstance(data, dict):
        raise ValueError("config root must be a JSON object")

    unknown = sorted(
        set(data)
        - {
            "mode",
            "keywords",
            "keyword",
            "commits",
            "commit",
            "paths",
            "path",
            "context",
            "ignore_case",
            "max_hits",
            "output",
        }
    )
    if unknown:
        raise ValueError(f"unknown config keys: {', '.join(unknown)}")

    keywords = _as_str_list(data.get("keywords", data.get("keyword")), "keywords")
    commits = _as_str_list(data.get("commits", data.get("commit")), "commits")
    paths = _as_str_list(data.get("paths", data.get("path")), "paths")

    mode = data.get("mode", "snapshot")
    if mode not in ("snapshot", "diff"):
        raise ValueError('config.mode must be "snapshot" or "diff"')

    context = data.get("context", 2)
    if not isinstance(context, int) or isinstance(context, bool):
        raise ValueError("config.context must be an integer")
    if context < 0:
        raise ValueError("config.context must be >= 0")

    max_hits = data.get("max_hits", 200)
    if not isinstance(max_hits, int) or isinstance(max_hits, bool):
        raise ValueError("config.max_hits must be an integer")
    if max_hits < 1:
        raise ValueError("config.max_hits must be >= 1")

    ignore_case = data.get("ignore_case", False)
    if not isinstance(ignore_case, bool):
        raise ValueError("config.ignore_case must be a boolean")

    output = data.get("output")
    if output is not None and not isinstance(output, str):
        raise ValueError("config.output must be a string path")

    return {
        "mode": mode,
        "keywords": keywords,
        "commits": commits,
        "paths": paths,
        "context": context,
        "ignore_case": ignore_case,
        "max_hits": max_hits,
        "output": output,
    }


def parse_args(argv: Sequence[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Search keywords in specific git commits and emit structured JSON hits."
    )
    parser.add_argument(
        "-f",
        "--config",
        help="JSON file with search params (CLI flags override file values)",
    )
    parser.add_argument(
        "--mode",
        choices=("snapshot", "diff"),
        default=None,
        help="snapshot: search tree at commit; diff: search that commit's patch (default: snapshot)",
    )
    parser.add_argument(
        "-k",
        "--keyword",
        action="append",
        dest="keywords",
        default=None,
        help="Keyword to search (repeatable)",
    )
    parser.add_argument(
        "-c",
        "--commit",
        action="append",
        dest="commits",
        default=None,
        help="Commit hash or range like A..B / A^..B (repeatable)",
    )
    parser.add_argument(
        "--path",
        action="append",
        dest="paths",
        default=None,
        help="Optional pathspec (repeatable)",
    )
    parser.add_argument(
        "-C",
        "--context",
        type=int,
        default=None,
        help="Context lines around each hit (default: 2)",
    )
    parser.add_argument(
        "-i",
        "--ignore-case",
        action="store_true",
        default=None,
        help="Case-insensitive match",
    )
    parser.add_argument(
        "--max-hits",
        type=int,
        default=None,
        help="Maximum hits to return (default: 200)",
    )
    parser.add_argument(
        "-o",
        "--output",
        default=None,
        help=f"Write results JSON to this path (default: {DEFAULT_OUTPUT})",
    )
    args = parser.parse_args(argv)

    config: dict = {
        "mode": "snapshot",
        "keywords": [],
        "commits": [],
        "paths": [],
        "context": 2,
        "ignore_case": False,
        "max_hits": 200,
        "output": None,
    }
    if args.config:
        try:
            config.update(load_config(args.config))
        except ValueError as exc:
            parser.error(str(exc))

    # CLI overrides config when explicitly provided.
    mode = args.mode if args.mode is not None else config["mode"]
    keywords = (
        [kw for kw in args.keywords if kw != ""]
        if args.keywords is not None
        else list(config["keywords"])
    )
    commits = (
        [c for c in args.commits if c != ""]
        if args.commits is not None
        else list(config["commits"])
    )
    paths = (
        [p for p in args.paths if p != ""]
        if args.paths is not None
        else list(config["paths"])
    )
    context = args.context if args.context is not None else config["context"]
    ignore_case = (
        args.ignore_case if args.ignore_case is not None else config["ignore_case"]
    )
    max_hits = args.max_hits if args.max_hits is not None else config["max_hits"]
    if args.output is not None:
        output = args.output
    elif config.get("output"):
        output = config["output"]
    else:
        output = str(DEFAULT_OUTPUT)

    if context < 0:
        parser.error("--context must be >= 0")
    if max_hits < 1:
        parser.error("--max-hits must be >= 1")
    if not keywords:
        parser.error("at least one non-empty keyword is required (--keyword or config)")
    if not commits:
        parser.error("at least one commit is required (--commit or config)")
    if not output:
        parser.error("output path must be non-empty")

    return argparse.Namespace(
        mode=mode,
        keywords=keywords,
        commits=commits,
        paths=paths,
        context=context,
        ignore_case=ignore_case,
        max_hits=max_hits,
        output=output,
        config=args.config,
    )


def looks_like_range(spec: str) -> bool:
    return ".." in spec


def resolve_commits(specs: Sequence[str]) -> list[str]:
    """Expand commit specs to full SHAs, preserving order and de-duplicating."""
    resolved: list[str] = []
    seen: set[str] = set()

    for spec in specs:
        if looks_like_range(spec):
            result = run_git(["rev-list", "--reverse", spec])
            shas = [line.strip() for line in result.stdout.splitlines() if line.strip()]
            if not shas:
                raise GitError(f"range resolved to no commits: {spec}")
        else:
            result = run_git(["rev-parse", "--verify", f"{spec}^{{commit}}"])
            shas = [result.stdout.strip()]

        for sha in shas:
            if sha not in seen:
                seen.add(sha)
                resolved.append(sha)

    if not resolved:
        raise GitError("no commits resolved from --commit arguments")
    return resolved


def commit_subject(sha: str) -> str:
    result = run_git(["log", "-1", "--format=%s", sha])
    return result.stdout.rstrip("\n")


def short_sha(sha: str) -> str:
    return sha[:7]


def match_keyword(text: str, keywords: Sequence[str], ignore_case: bool) -> str | None:
    haystack = text.lower() if ignore_case else text
    for keyword in keywords:
        needle = keyword.lower() if ignore_case else keyword
        if needle in haystack:
            return keyword
    return None


@dataclass
class HitBudget:
    max_hits: int
    hits: list[dict]
    truncated: bool = False

    def add(self, hit: dict) -> bool:
        """Add a hit. Returns False when budget is exhausted (caller should stop)."""
        if len(self.hits) >= self.max_hits:
            self.truncated = True
            return False
        self.hits.append(hit)
        return True


def pathspec_args(paths: Sequence[str]) -> list[str]:
    if not paths:
        return []
    return ["--", *paths]


def snapshot_context(
    sha: str,
    file_path: str,
    line_no: int,
    context: int,
    cache: dict[tuple[str, str], list[str]],
) -> tuple[list[str], list[str]]:
    if context <= 0:
        return [], []

    key = (sha, file_path)
    if key not in cache:
        result = run_git(["show", f"{sha}:{file_path}"], check=False)
        if result.returncode != 0:
            cache[key] = []
        else:
            cache[key] = result.stdout.splitlines()

    lines = cache[key]
    if not lines or line_no < 1 or line_no > len(lines):
        return [], []

    idx = line_no - 1
    before = lines[max(0, idx - context) : idx]
    after = lines[idx + 1 : idx + 1 + context]
    return before, after


def search_snapshot(
    commits: Sequence[str],
    keywords: Sequence[str],
    paths: Sequence[str],
    context: int,
    ignore_case: bool,
    budget: HitBudget,
) -> None:
    file_cache: dict[tuple[str, str], list[str]] = {}
    subjects = {sha: commit_subject(sha) for sha in commits}

    for sha in commits:
        for keyword in keywords:
            cmd = ["grep", "-n", "-I", "-F"]
            if ignore_case:
                cmd.append("-i")
            cmd.extend(["-e", keyword, sha, *pathspec_args(paths)])
            result = run_git(cmd, check=False)
            # 0 = matches, 1 = no matches, >=2 = error
            if result.returncode >= 2:
                message = (result.stderr or result.stdout or "git grep failed").strip()
                raise GitError(message)
            if result.returncode == 1 or not result.stdout:
                continue

            for raw_line in result.stdout.splitlines():
                # Formats:
                #   <sha>:<path>:<lineno>:<content>
                #   <path>:<lineno>:<content>  (rare when single tree-ish omitted differently)
                parts = raw_line.split(":", 3)
                if len(parts) == 4 and re.fullmatch(r"[0-9a-f]{4,40}", parts[0]):
                    _commit, file_path, line_str, content = parts
                elif len(parts) == 3:
                    file_path, line_str, content = parts
                else:
                    continue

                try:
                    line_no = int(line_str)
                except ValueError:
                    continue

                before, after = snapshot_context(sha, file_path, line_no, context, file_cache)
                hit = {
                    "keyword": keyword,
                    "commit": sha,
                    "commit_short": short_sha(sha),
                    "subject": subjects[sha],
                    "file": file_path,
                    "line": line_no,
                    "change": None,
                    "old_line": None,
                    "new_line": line_no,
                    "content": content,
                    "context_before": before,
                    "context_after": after,
                }
                if not budget.add(hit):
                    return


_HUNK_RE = re.compile(r"^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@")


def search_diff(
    commits: Sequence[str],
    keywords: Sequence[str],
    paths: Sequence[str],
    context: int,
    ignore_case: bool,
    budget: HitBudget,
) -> None:
    # unified=context so git includes enough surrounding lines in the patch itself
    unified = max(context, 0)
    subjects = {sha: commit_subject(sha) for sha in commits}

    for sha in commits:
        cmd = [
            "show",
            "--format=",
            f"--unified={unified}",
            "--no-color",
            sha,
            *pathspec_args(paths),
        ]
        result = run_git(cmd, check=False)
        if result.returncode != 0:
            message = (result.stderr or result.stdout or "git show failed").strip()
            raise GitError(message)

        file_path = ""
        old_line = 0
        new_line = 0
        # Rolling buffers of recent patch lines for context_before
        recent: list[tuple[str, str | None, int | None, int | None]] = []
        # pending after-context collectors keyed by hit index in budget.hits
        pending_after: list[dict] = []

        def flush_pending_on_file_change() -> None:
            pending_after.clear()

        for raw in result.stdout.splitlines():
            if raw.startswith("diff --git "):
                flush_pending_on_file_change()
                recent.clear()
                file_path = ""
                continue
            if raw.startswith("--- "):
                # Provisional path; +++ b/ overrides for add/modify, /dev/null keeps a/ for deletes.
                token = raw[4:]
                if token.startswith("a/"):
                    file_path = token[2:]
                continue
            if raw.startswith("+++ "):
                token = raw[4:]
                if token.startswith("b/"):
                    file_path = token[2:]
                elif token != "/dev/null":
                    file_path = token
                continue
            if raw.startswith("@@"):
                match = _HUNK_RE.match(raw)
                if not match:
                    continue
                old_line = int(match.group(1))
                new_line = int(match.group(3))
                recent.clear()
                continue
            if not raw or raw.startswith("\\"):  # "\ No newline at end of file"
                continue
            if raw[0] not in " +-":
                continue

            change = raw[0]
            text = raw[1:]
            cur_old: int | None
            cur_new: int | None

            if change == " ":
                cur_old, cur_new = old_line, new_line
                old_line += 1
                new_line += 1
            elif change == "-":
                cur_old, cur_new = old_line, None
                old_line += 1
            elif change == "+":
                cur_old, cur_new = None, new_line
                new_line += 1
            else:
                continue

            # Fill context_after for previous hits in this hunk/file
            still_pending: list[dict] = []
            for item in pending_after:
                needed = item["needed"]
                if needed > 0:
                    item["hit"]["context_after"].append(text)
                    item["needed"] = needed - 1
                if item["needed"] > 0:
                    still_pending.append(item)
            pending_after = still_pending

            matched = match_keyword(text, keywords, ignore_case)
            line_no = cur_new if cur_new is not None else cur_old
            recent.append((text, change, cur_old, cur_new))

            if matched is None or not file_path:
                # keep recent bounded
                if len(recent) > context + 1:
                    recent = recent[-(context + 1) :]
                continue

            before = [entry[0] for entry in recent[: -1]][-context:] if context else []
            hit = {
                "keyword": matched,
                "commit": sha,
                "commit_short": short_sha(sha),
                "subject": subjects[sha],
                "file": file_path,
                "line": line_no,
                "change": change,
                "old_line": cur_old,
                "new_line": cur_new,
                "content": text,
                "context_before": before,
                "context_after": [],
            }
            if not budget.add(hit):
                return
            if context > 0:
                pending_after.append({"hit": hit, "needed": context})

            if len(recent) > context + 1:
                recent = recent[-(context + 1) :]


def emit_result(
    *,
    mode: str,
    keywords: Sequence[str],
    commits: Sequence[str],
    budget: HitBudget,
    output: str,
) -> Path:
    payload = {
        "mode": mode,
        "keywords": list(keywords),
        "commits": [short_sha(sha) for sha in commits],
        "truncated": budget.truncated,
        "hit_count": len(budget.hits),
        "hits": budget.hits,
    }
    out_path = Path(output).expanduser()
    if not out_path.is_absolute():
        out_path = Path.cwd() / out_path
    out_path.parent.mkdir(parents=True, exist_ok=True)
    with out_path.open("w", encoding="utf-8") as fh:
        json.dump(payload, fh, ensure_ascii=False, indent=2)
        fh.write("\n")
    return out_path.resolve()


def main(argv: Sequence[str] | None = None) -> int:
    args = parse_args(argv)
    try:
        commits = resolve_commits(args.commits)
        budget = HitBudget(max_hits=args.max_hits, hits=[])
        if args.mode == "snapshot":
            search_snapshot(
                commits,
                args.keywords,
                args.paths,
                args.context,
                args.ignore_case,
                budget,
            )
        else:
            search_diff(
                commits,
                args.keywords,
                args.paths,
                args.context,
                args.ignore_case,
                budget,
            )
        out_path = emit_result(
            mode=args.mode,
            keywords=args.keywords,
            commits=commits,
            budget=budget,
            output=args.output,
        )
        print(f"Wrote {len(budget.hits)} hits to {out_path}", file=sys.stderr)
        return 0
    except GitError as exc:
        print(str(exc), file=sys.stderr)
        return 1
    except OSError as exc:
        print(f"cannot write results: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
