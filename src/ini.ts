export type IniDocument = Record<string, Record<string, string>>;

function unquote(value: string): string {
  if (value.length >= 2) {
    const first = value[0];
    const last = value[value.length - 1];
    if ((first === '"' && last === '"') || (first === "'" && last === "'")) {
      return value.slice(1, -1);
    }
  }
  return value;
}

export function parseIni(text: string): IniDocument {
  const document: IniDocument = {};
  let section = "default";
  document[section] = {};

  for (const [lineNumber, rawLine] of text.split(/\r?\n/).entries()) {
    const line = rawLine.trim();
    if (line.length === 0 || line.startsWith(";") || line.startsWith("#")) continue;
    if (line.startsWith("[") && line.endsWith("]")) {
      section = line.slice(1, -1).trim();
      if (section.length === 0) throw new Error(`empty section on line ${lineNumber + 1}`);
      document[section] ??= {};
      continue;
    }
    const equals = line.indexOf("=");
    if (equals <= 0) throw new Error(`expected key=value on line ${lineNumber + 1}`);
    const key = line.slice(0, equals).trim();
    const value = unquote(line.slice(equals + 1).trim());
    if (key.length === 0) throw new Error(`empty key on line ${lineNumber + 1}`);
    document[section][key] = value;
  }

  return document;
}
