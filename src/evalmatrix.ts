import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseIni } from "./ini.ts";
import { aggregate, parseWeights, scoreOutput } from "./scoring.ts";
import type { CaseResult, Fixture, VariantScore, Weights } from "./scoring.ts";

export type MatrixConfig = {
  fixturesPath: string;
  variants: Record<string, string>;
  weights: Weights;
  failUnder?: number;
};

export type MatrixResult = {
  weights: Weights;
  cases: CaseResult[];
  aggregate: VariantScore[];
};

function requireSection(document: Record<string, Record<string, string>>, name: string): Record<string, string> {
  const value = document[name];
  if (!value) throw new Error(`missing [${name}] section`);
  return value;
}

export async function loadMatrix(matrixPath: string): Promise<MatrixConfig> {
  const absolute = resolve(matrixPath);
  const document = parseIni(await readFile(absolute, "utf8"));
  const fixtures = requireSection(document, "fixtures");
  const variants = requireSection(document, "variants");
  const scoring = document.scoring ?? {};
  if (!fixtures.path) throw new Error("[fixtures] path is required");
  if (Object.keys(variants).length === 0) throw new Error("[variants] must contain at least one entry");
  const rawFailUnder = scoring["fail-under"];
  const failUnder = rawFailUnder === undefined ? undefined : Number(rawFailUnder);
  if (failUnder !== undefined && (!Number.isFinite(failUnder) || failUnder < 0 || failUnder > 1)) {
    throw new Error("fail-under must be between 0 and 1");
  }
  return {
    fixturesPath: resolve(dirname(absolute), fixtures.path),
    variants,
    weights: parseWeights(scoring.weights),
    failUnder
  };
}

export async function loadFixtures(fixturesPath: string): Promise<Fixture[]> {
  const text = await readFile(fixturesPath, "utf8");
  const fixtures: Fixture[] = [];
  for (const [lineNumber, rawLine] of text.split(/\r?\n/).entries()) {
    const line = rawLine.trim();
    if (line.length === 0) continue;
    let value: unknown;
    try {
      value = JSON.parse(line);
    } catch {
      throw new Error(`invalid JSONL on line ${lineNumber + 1}`);
    }
    if (typeof value !== "object" || value === null) throw new Error(`fixture on line ${lineNumber + 1} must be an object`);
    const record = value as Record<string, unknown>;
    if (typeof record.id !== "string" || typeof record.expected !== "string") {
      throw new Error(`fixture on line ${lineNumber + 1} needs id and expected`);
    }
    if (typeof record.outputs !== "object" || record.outputs === null) {
      throw new Error(`fixture on line ${lineNumber + 1} needs outputs`);
    }
    fixtures.push({
      id: record.id,
      prompt: typeof record.prompt === "string" ? record.prompt : "",
      expected: record.expected,
      outputs: record.outputs as Record<string, string>
    });
  }
  return fixtures;
}

export function runMatrix(config: MatrixConfig, fixtures: Fixture[]): MatrixResult {
  const variants = Object.keys(config.variants);
  const cases: CaseResult[] = [];
  for (const fixture of fixtures) {
    for (const variant of variants) {
      const output = fixture.outputs[variant];
      if (typeof output !== "string") throw new Error(`fixture ${fixture.id} is missing output for ${variant}`);
      cases.push({ id: fixture.id, variant, ...scoreOutput(output, fixture.expected, config.weights) });
    }
  }
  return { weights: config.weights, cases, aggregate: aggregate(cases, variants) };
}

function fixed(value: number): string {
  return value.toFixed(3);
}

export function formatMarkdown(result: MatrixResult): string {
  const lines = [
    "# Eval matrix report",
    "",
    `Weights: exact=${fixed(result.weights.exact)}, contains=${fixed(result.weights.contains)}, json=${fixed(result.weights.json)}`,
    "",
    "## Aggregate",
    "",
    "| Variant | Cases | Exact | Contains | JSON | Weighted |",
    "| --- | ---: | ---: | ---: | ---: | ---: |"
  ];
  for (const row of result.aggregate) {
    lines.push(`| ${row.variant} | ${row.cases} | ${fixed(row.exact)} | ${fixed(row.contains)} | ${fixed(row.json)} | ${fixed(row.weighted)} |`);
  }
  lines.push("", "## Per fixture", "", "| Fixture | Variant | Exact | Contains | JSON | Weighted |", "| --- | --- | ---: | ---: | ---: | ---: |");
  for (const row of result.cases) {
    lines.push(`| ${row.id} | ${row.variant} | ${row.exact} | ${row.contains} | ${row.json} | ${fixed(row.weighted)} |`);
  }
  return `${lines.join("\n")}\n`;
}

export function formatJson(result: MatrixResult): string {
  return `${JSON.stringify(result, null, 2)}\n`;
}

export type CliOptions = {
  matrixPath: string;
  outPath?: string;
  format: "md" | "json";
  failUnder?: number;
};

export function parseArgs(argv: string[]): CliOptions {
  let matrixPath = "";
  let outPath: string | undefined;
  let format: "md" | "json" = "md";
  let failUnder: number | undefined;
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--out") {
      outPath = argv[++index];
      if (!outPath) throw new Error("--out requires a path");
    } else if (arg === "--format") {
      const value = argv[++index];
      if (value !== "md" && value !== "json") throw new Error("--format must be md or json");
      format = value;
    } else if (arg === "--fail-under") {
      failUnder = Number(argv[++index]);
      if (!Number.isFinite(failUnder) || failUnder < 0 || failUnder > 1) throw new Error("--fail-under must be between 0 and 1");
    } else if (arg.startsWith("-")) {
      throw new Error(`unknown option: ${arg}`);
    } else if (matrixPath.length === 0) {
      matrixPath = arg;
    } else {
      throw new Error(`unexpected argument: ${arg}`);
    }
  }
  if (matrixPath.length === 0) throw new Error("usage: evalmatrix matrix.ini --out report.md");
  return { matrixPath, outPath, format, failUnder };
}

export async function main(argv = process.argv.slice(2)): Promise<number> {
  try {
    const options = parseArgs(argv);
    const config = await loadMatrix(options.matrixPath);
    const fixtures = await loadFixtures(config.fixturesPath);
    const result = runMatrix(config, fixtures);
    const rendered = options.format === "json" ? formatJson(result) : formatMarkdown(result);
    if (options.outPath) {
      await mkdir(dirname(resolve(options.outPath)), { recursive: true });
      await writeFile(options.outPath, rendered, "utf8");
    } else {
      process.stdout.write(rendered);
    }
    const threshold = options.failUnder ?? config.failUnder;
    if (threshold !== undefined && result.aggregate.some((row) => row.weighted < threshold)) return 1;
    return 0;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`evalmatrix: ${message}\n`);
    return 2;
  }
}

const entry = process.argv[1] ? pathToFileURL(resolve(process.argv[1])).href : "";
if (entry === import.meta.url) {
  main().then((code) => {
    process.exitCode = code;
  });
}
