---
name: git-commit-search
description: 在指定 git commit 或 commit 范围内按关键字检索快照（snapshot）或变更（diff），将结构化命中写入 results.json。支持 CLI 参数或 JSON 配置文件。当用户要求在某几次提交中搜索关键字、从 commit 内容提取匹配片段、提供检索参数 JSON、或对比某次提交的 diff 是否包含某字符串时使用。
---

# Git Commit 关键字检索

## 工作流程

1. 确认检索模式：
   - `snapshot`（默认）：在 commit **当时的文件快照**里搜全文。
   - `diff`：只搜该 commit 的 **patch/变更行**。
   - 需要两种都查时，**分别跑两次**，不要混在一次结果里。
2. 收集参数（二选一或组合）：
   - **JSON 配置文件**（推荐批量/可复用）：用户给出文件路径，或把 JSON 写入临时文件（如 `/tmp/git-commit-search.json`），用 `-f` / `--config` 传入。
   - **CLI**：至少一个 `--keyword`、至少一个 `--commit`；可选 `--path`、`--context`、`--ignore-case`、`--max-hits`、`-o`。
   - 同时提供时：**CLI 显式参数覆盖配置文件**中的同名字段。
3. 确保 Python 环境存在后直接跑脚本（无需阅读源码）：

   ```bash
   # 配置文件
   uv run --no-project --python .cursor/skills/git-commit-search/scripts/.venv \
     .cursor/skills/git-commit-search/scripts/search_commits.py \
     -f /tmp/git-commit-search.json

   # 或纯 CLI
   uv run --no-project --python .cursor/skills/git-commit-search/scripts/.venv \
     .cursor/skills/git-commit-search/scripts/search_commits.py \
     --mode snapshot \
     --keyword "<关键字>" \
     --commit <sha或范围>
   ```

4. 读取输出文件（默认 [results.json](results.json)），向用户展示命中摘要：`commit_short`、`subject`、`file`、`line`、`change`（diff 模式）、`content`；若 `truncated: true`，说明已达 `--max-hits` 上限。stderr 会打印 `Wrote N hits to <path>`。
5. 脚本非 0 退出时，把 stderr 原样汇报，不要改用手写 `git grep` / `git show | rg` 冒充成功（排查脚本故障除外）。

## Python 环境（uv）

Python 环境统一用 [uv](https://docs.astral.sh/uv/) 管理，不要用系统 `python3`、`pip` 或 `python3 -m venv`。

- 环境位置：`.cursor/skills/git-commit-search/scripts/.venv`（Python 3.12）。
- `.venv` 不存在时创建：

  ```bash
  uv venv --python 3.12 .cursor/skills/git-commit-search/scripts/.venv
  ```

- 脚本只依赖标准库 + 系统 `git`，无需安装包。
- 未安装 uv 时，提示用户安装（`curl -LsSf https://astral.sh/uv/install.sh | sh`），不要自行回退到系统 Python。

## JSON 配置文件

根对象字段（未知字段报错）：

| 字段 | 类型 | 说明 |
|------|------|------|
| `mode` | string | `snapshot`（默认）或 `diff` |
| `keywords` | string \| string[] | 关键字；也接受别名 `keyword` |
| `commits` | string \| string[] | commit hash 或范围；也接受别名 `commit` |
| `paths` | string \| string[] | 可选 pathspec；也接受别名 `path` |
| `context` | number | 前后文行数，默认 `2` |
| `ignore_case` | boolean | 忽略大小写，默认 `false` |
| `max_hits` | number | 最大命中数，默认 `200` |
| `output` | string | 结果文件路径；默认 skill 目录下 `results.json` |

模板文件：[query.example.json](query.example.json)。复制后改字段再传给 `-f`；不要直接改模板当生产配置。

## 脚本参数

| 参数 | 说明 |
|------|------|
| `-f` / `--config` | JSON 配置文件路径 |
| `--mode` | `snapshot`（默认）或 `diff` |
| `-k` / `--keyword` | 关键字，可重复 |
| `-c` / `--commit` | commit hash 或范围（`A..B`、`A^..B`），可重复 |
| `--path` | pathspec，可重复 |
| `-C` / `--context` | 命中前后文行数，默认 `2` |
| `-i` / `--ignore-case` | 忽略大小写 |
| `--max-hits` | 最大命中数，默认 `200`；超出时 `truncated: true` |
| `-o` / `--output` | 结果 JSON 路径，默认 `.cursor/skills/git-commit-search/results.json` |

## 输出约定

业务结果写入 JSON 文件（默认 [results.json](results.json)，已被 `.gitignore` 忽略），结构如下：

```json
{
  "mode": "snapshot",
  "keywords": ["foo"],
  "commits": ["abc1234"],
  "truncated": false,
  "hit_count": 1,
  "hits": [
    {
      "keyword": "foo",
      "commit": "abc1234…",
      "commit_short": "abc1234",
      "subject": "…",
      "file": "src/a.ts",
      "line": 42,
      "change": null,
      "old_line": null,
      "new_line": 42,
      "content": "  const foo = 1",
      "context_before": ["…"],
      "context_after": ["…"]
    }
  ]
}
```

- `diff` 模式下 `change` 为 `"+"` / `"-"` / `" "`；`line` 优先新行号，删除行用旧行号；同时提供 `old_line` / `new_line`。
- 无命中：`hit_count: 0`，`hits: []`，退出码 0。
- 参数/git/配置/写文件错误：退出码非 0，stderr 纯文本，不写半截 JSON。

## 禁止

- 不要在未指定 commit/范围时默认扫整个仓库历史。
- 不要用散落的 `git grep` / `git log -S` / `git show | rg` 替代本脚本（脚本失败排查除外）。
