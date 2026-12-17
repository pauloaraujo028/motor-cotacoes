import assert from "node:assert/strict";
import { createClient } from "@supabase/supabase-js";
import { createServerClient } from "@supabase/ssr";

const required = (name) => {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Defina ${name} no .env.local.`);
  return value;
};
const supabaseUrl = required("NEXT_PUBLIC_SUPABASE_URL");
const anonKey = required("NEXT_PUBLIC_SUPABASE_ANON_KEY");
const baseUrl = process.env.NEXT_TEST_BASE_URL?.trim() || "http://localhost:3100";

async function authenticatedCookies(prefix) {
  const auth = createClient(supabaseUrl, anonKey, { auth: { autoRefreshToken: false, persistSession: false } });
  const { data, error } = await auth.auth.signInWithPassword({
    email: required(`${prefix}_EMAIL`), password: required(`${prefix}_PASSWORD`),
  });
  if (error || !data.session) throw new Error(`Não foi possível obter sessão temporária para ${prefix}.`);

  const cookieJar = new Map();
  const server = createServerClient(supabaseUrl, anonKey, {
    cookies: {
      getAll: () => [...cookieJar].map(([name, value]) => ({ name, value })),
      setAll: (cookies) => { for (const cookie of cookies) cookieJar.set(cookie.name, cookie.value); },
    },
  });
  const { error: cookieError } = await server.auth.setSession({
    access_token: data.session.access_token,
    refresh_token: data.session.refresh_token,
  });
  if (cookieError || !cookieJar.size) throw new Error(`Não foi possível preparar a sessão SSR de ${prefix}.`);
  return {
    cookie: [...cookieJar].map(([name, value]) => `${name}=${value}`).join("; "),
    client: auth,
  };
}

async function request(path, cookie) {
  const response = await fetch(new URL(path, baseUrl), {
    headers: cookie ? { cookie } : undefined,
    redirect: "manual",
    cache: "no-store",
  });
  const body = await response.text();
  assert.ok(response.status < 500, `${path} retornou HTTP ${response.status}`);
  assert.ok(!/Blocking RouteServer|Date\.now\(\)|Application error/i.test(body), `${path} contém erro de renderização`);
  return { status: response.status, body, location: response.headers.get("location") };
}

const anonymousLogin = await request("/login");
assert.equal(anonymousLogin.status, 200);
const invalidProposal = await request(`/propostas/${"0".repeat(64)}`);
assert.equal(invalidProposal.status, 200);
assert.ok(invalidProposal.body.includes("Proposta indisponível"));

const sellerSession = await authenticatedCookies("AUTH_TEST_SELLER");
const sellerAuth = sellerSession.client;
const { data: ownedRows, error: ownedError } = await sellerAuth.from("negotiations").select("id").limit(1);
assert.equal(ownedError, null);
const detailPath = ownedRows?.[0] ? `/negotiations/${ownedRows[0].id}` : "/negotiations/11111111-1111-1111-1111-111111111111";
for (const path of ["/dashboard", "/negotiations", "/negotiations/new", detailPath, "/funnel"]) {
  const response = await request(path, sellerSession.cookie);
  assert.ok(!response.body.includes("/login"), `${path} redirecionou uma sessão seller válida ao login`);
}
const sellerAdmin = await request("/admin/config", sellerSession.cookie);
assert.ok(!sellerAdmin.body.includes("Configurações comerciais"), "seller acessou a área admin");

const adminSession = await authenticatedCookies("AUTH_TEST_ADMIN");
for (const path of ["/admin/config", "/admin/config/regionals", "/admin/users"]) {
  const response = await request(path, adminSession.cookie);
  assert.ok(response.body.length > 0, `${path} não retornou conteúdo`);
}

console.log("PASS: login e proposta inválida anônimos; rotas comerciais seller; admin protegido; rotas admin; nenhum Blocking RouteServer/Date.now.");
