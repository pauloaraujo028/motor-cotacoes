/** Return concise, path-based differences without hiding type or value mismatches. */
export function describeDatasetDifferences(actual, expected, limit = 100) {
  const differences = [];
  const visit = (left, right, path) => {
    if (differences.length >= limit) return;
    if (Object.is(left, right)) return;
    if (Array.isArray(left) || Array.isArray(right)) {
      if (!Array.isArray(left) || !Array.isArray(right)) {
        differences.push(`${path}: esperado ${describe(right)}, recebido ${describe(left)}`);
        return;
      }
      if (left.length !== right.length) {
        differences.push(`${path}.length: esperado ${right.length}, recebido ${left.length}`);
      }
      for (let index = 0; index < Math.min(left.length, right.length) && differences.length < limit; index++) {
        visit(left[index], right[index], `${path}[${index}]`);
      }
      return;
    }
    if (isRecord(left) && isRecord(right)) {
      const keys = [...new Set([...Object.keys(left), ...Object.keys(right)])].sort();
      for (const key of keys) {
        if (differences.length >= limit) break;
        const childPath = path ? `${path}.${key}` : key;
        if (!(key in left)) differences.push(`${childPath}: ausente; esperado ${describe(right[key])}`);
        else if (!(key in right)) differences.push(`${childPath}: inesperado ${describe(left[key])}`);
        else visit(left[key], right[key], childPath);
      }
      return;
    }
    differences.push(`${path}: esperado ${describe(right)}, recebido ${describe(left)}`);
  };
  visit(actual, expected, "");
  if (differences.length === limit) differences.push(`... diagnóstico limitado a ${limit} divergências`);
  return differences;
}

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function describe(value) {
  const encoded = JSON.stringify(value);
  return `${encoded} (${value === null ? "null" : Array.isArray(value) ? "array" : typeof value})`;
}
