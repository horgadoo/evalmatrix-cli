# evalmatrix-cli

Offline evaluation runner for prompt matrices. It reads an INI matrix, joins variant names to recorded outputs in JSONL fixtures, and emits a Markdown or JSON score table. The scoring model is deterministic and intentionally small so that comparisons remain reproducible.

## Quick start

Requires Node 22 or newer. Run directly with type stripping; no install step is required.

```sh
node --experimental-strip-types src/evalmatrix.ts matrix.ini --out report.md
```

The example matrix uses `fixtures/cases.jsonl` relative to the INI file:

```ini
[fixtures]
path = fixtures/cases.jsonl

[variants]
baseline = Answer with the shortest correct text.
detailed = Answer with a short explanation.
strict = Return JSON only.

[scoring]
weights = exact=0.5,contains=0.3,json=0.2
fail-under = 0.70
```

## Flags

| Flag | Argument | Default | Behavior |
| --- | --- | --- | --- |
| `--out` | path | stdout | Write the report to a file. Parent directories are created. |
| `--format` | `md` or `json` | `md` | Select the report encoding. |
| `--fail-under` | 0..1 | matrix value | Exit 1 when any variant falls below the threshold. |

Exit codes: `0` success, `1` threshold failure, `2` usage or input error.

## Fixture format

Each JSONL line describes one case. `outputs` maps every configured variant to its recorded answer.

```json
{"id":"capital-fr","prompt":"Capital of France?","expected":"Paris","outputs":{"baseline":"Paris","detailed":"Paris is the capital of France.","strict":"Paris"}}
```

The three components are exact match, case-insensitive containment, and valid JSON. Weights are normalized before use.

## Sample output

```text
| Variant | Cases | Exact | Contains | JSON | Weighted |
| --- | ---: | ---: | ---: | ---: | ---: |
| baseline | 3 | 0.667 | 1.000 | 0.000 | 0.633 |
| detailed | 3 | 1.000 | 1.000 | 0.667 | 0.933 |
| strict | 3 | 1.000 | 1.000 | 0.667 | 0.933 |
```

## Tests

```sh
node --experimental-strip-types --test tests/evalmatrix.test.ts
```
