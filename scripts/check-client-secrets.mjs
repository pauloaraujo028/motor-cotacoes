import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

const root = process.cwd();
const secrets = [
  process.env.SUPABASE_SERVICE_ROLE_KEY,
  process.env.AUTH_TEST_ADMIN_PASSWORD,
  process.env.AUTH_TEST_SELLER_PASSWORD,
].filter((value) => typeof value === "string" && value.length >= 8).map((value) => Buffer.from(value));
if (!secrets.length) throw new Error("Nenhum segredo de servidor/teste foi carregado para a verificação.");
const skipped = new Set(["node_modules", ".git", ".env.local", ".next/cache", ".next/server"]);
const matches = [];
async function walk(relative) {
  const absolute = path.join(root, relative);
  let entries;
  try { entries = await readdir(absolute, { withFileTypes: true }); } catch { return; }
  for (const entry of entries) {
    const child = path.join(relative, entry.name);
    if (entry.isDirectory()) {
      if (skipped.has(child) || entry.name === "node_modules") continue;
      await walk(child);
      continue;
    }
    if (entry.name.startsWith(".env") && entry.name !== ".env.example") continue;
    let content;
    try { content = await readFile(path.join(root, child)); } catch { continue; }
    if (secrets.some((secret) => content.includes(secret))) matches.push(child);
  }
}
await walk("");
if (matches.length) {
  console.error(`FAIL: segredo encontrado em arquivo(s): ${matches.join(", ")}`);
  process.exitCode = 1;
} else {
  console.log("PASS: segredos de servidor/teste não aparecem nos arquivos do projeto nem em bundles estáticos.");
}
