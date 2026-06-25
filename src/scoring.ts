export type Weights = {
  exact: number;
  contains: number;
  json: number;
};

export type Fixture = {
  id: string;
  prompt: string;
  expected: string;
  outputs: Record<string, string>;
};

export type CaseResult = {
  id: string;
  variant: string;
  exact: number;
  contains: number;
  json: number;
  weighted: number;
};

export type VariantScore = {
  variant: string;
  cases: number;
  exact: number;
  contains: number;
  json: number;
  weighted: number;
};

export function parseWeights(spec: string | undefined): Weights {
  const weights: Weights = { exact: 0, contains: 0, json: 0 };
  const source = spec && spec.trim().length > 0 ? spec : "exact=0.5,contains=0.3,json=0.2";
  for (const item of source.split(",")) {
    const [name, rawValue] = item.split("=").map((part) => part.trim());
    if (!name || !rawValue) throw new Error(`invalid weight entry: ${item}`);
    if (name !== "exact" && name !== "contains" && name !== "json") throw new Error(`unknown weight: ${name}`);
    const value = Number(rawValue);
    if (!Number.isFinite(value) || value < 0) throw new Error(`invalid weight value for ${name}`);
    weights[name] = value;
  }
  const total = weights.exact + weights.contains + weights.json;
  if (total <= 0) throw new Error("weights must sum to a positive value");
  return {
    exact: weights.exact / total,
    contains: weights.contains / total,
    json: weights.json / total
  };
}

export function scoreOutput(output: string, expected: string, weights: Weights): Omit<CaseResult, "id" | "variant"> {
  const exact = output.trim() === expected.trim() ? 1 : 0;
  const contains = expected.trim().length > 0 && output.toLowerCase().includes(expected.trim().toLowerCase()) ? 1 : 0;
  let json = 0;
  try {
    JSON.parse(output.trim());
    json = 1;
  } catch {
    json = 0;
  }
  return {
    exact,
    contains,
    json,
    weighted: exact * weights.exact + contains * weights.contains + json * weights.json
  };
}

export function aggregate(results: CaseResult[], variants: string[]): VariantScore[] {
  return variants.map((variant) => {
    const rows = results.filter((result) => result.variant === variant);
    const count = rows.length;
    const mean = (field: "exact" | "contains" | "json" | "weighted") =>
      count === 0 ? 0 : rows.reduce((sum, row) => sum + row[field], 0) / count;
    return {
      variant,
      cases: count,
      exact: mean("exact"),
      contains: mean("contains"),
      json: mean("json"),
      weighted: mean("weighted")
    };
  });
}
