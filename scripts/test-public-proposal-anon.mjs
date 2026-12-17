import assert from "node:assert/strict";
import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
if (!url || !anonKey) throw new Error("Defina as variáveis públicas do Supabase no .env.local.");

const anonymous = createClient(url, anonKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});
const { data, error } = await anonymous.rpc("get_public_proposal", {
  p_token: "0".repeat(64),
});
assert.equal(error, null, "RPC pública deve responder sem autenticação");
assert.equal(data, null, "token aleatório não deve revelar proposta");
for (const table of ["public_proposals", "quote_snapshots", "quotes", "clients"]) {
  const { data: rows, error: tableError } = await anonymous.from(table).select("id").limit(1);
  assert.ok(tableError || (rows ?? []).length === 0, `anon não pode ler ${table} diretamente`);
}
console.log("PASS: token inválido não retorna proposta; anon não lê tabelas internas.");
