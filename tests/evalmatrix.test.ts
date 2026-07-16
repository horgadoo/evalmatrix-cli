import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseIni } from "../src/ini.ts";
import { parseWeights, scoreOutput } from "../src/scoring.ts";
import { formatMarkdown, loadFixtures, loadMatrix, runMatrix } from "../src/evalmatrix.ts";

test("parses sections and comments", () => {
  const doc = parseIni("; note\n[fixtures]\npath = cases.jsonl\n\n[variants]\nbaseline = short\n");
  assert.equal(doc.fixtures.path, "cases.jsonl");
  assert.equal(doc.variants.baseline, "short");
});

test("normalizes weights", () => {
  const weights = parseWeights("exact=1,contains=1,json=2");
  assert.equal(weights.exact, 0.25);
  assert.throws(() => parseWeights("exact=1,other=2"));
});

test("scores exact containment and json", () => {
  const weights = parseWeights("exact=0.5,contains=0.3,json=0.2");
  const score = scoreOutput("42", "42", weights);
  assert.equal(score.exact, 1);
  assert.equal(score.contains, 1);
  assert.equal(score.json, 1);
  assert.equal(score.weighted, 1);
});

test("runs a matrix from disk", async () => {
  const dir = await mkdtemp(join(tmpdir(), "evalmatrix-"));
  await writeFile(join(dir, "cases.jsonl"), '{"id":"a","prompt":"p","expected":"yes","outputs":{"base":"yes","alt":"no"}}\n', "utf8");
  await writeFile(join(dir, "matrix.ini"), "[fixtures]\npath = cases.jsonl\n\n[variants]\nbase = short\nalt = long\n\n[scoring]\nweights = exact=0.5,contains=0.3,json=0.2\nfail-under = 0.5\n", "utf8");
  const config = await loadMatrix(join(dir, "matrix.ini"));
  const fixtures = await loadFixtures(config.fixturesPath);
  const result = runMatrix(config, fixtures);
  assert.equal(result.aggregate.length, 2);
  assert.match(formatMarkdown(result), /Per fixture/);
});
