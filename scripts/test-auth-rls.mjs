import assert from "node:assert/strict";
import { createClient } from "@supabase/supabase-js";

function required(name) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Defina ${name} no .env.local antes de executar este teste.`);
  return value;
}

function createUserClient(url, anonKey) {
  return createClient(url, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

async function signIn(client, email, password, label) {
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error || !data.user) throw new Error(`Falha no login da conta de teste ${label}. Confira o e-mail e a senha configurados.`);
  return data.user;
}

async function getProfile(client, id) {
  const { data, error } = await client.from("profiles")
    .select("id, role, is_active")
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error("Falha ao consultar o perfil de teste.");
  return data;
}

async function assertAnonymousCannotRead(client, table) {
  const { data, error } = await client.from(table).select("id").limit(1);
  assert.ok(error || (data ?? []).length === 0, `anon conseguiu ler ${table}`);
}

async function assertForeignRowHidden(adminClient, sellerClient, table, sellerId) {
  const { data: foreignRows, error } = await adminClient.from(table)
    .select("id, owner_id")
    .neq("owner_id", sellerId)
    .limit(1);
  if (error) throw new Error(`Admin não conseguiu preparar a verificação de escopo para ${table}.`);
  const foreign = foreignRows?.[0];
  if (!foreign) return false;

  const { data, error: sellerError } = await sellerClient.from(table)
    .select("id")
    .eq("id", foreign.id)
    .maybeSingle();
  assert.equal(sellerError, null, `consulta de ${table} do vendedor retornou erro inesperado`);
  assert.equal(data, null, `vendedor leu registro de outro proprietário em ${table}`);
  return true;
}

async function main() {
  const args = process.argv.slice(2);
  const withInactiveCycle = args.length === 1 && args[0] === "--with-inactive-cycle";
  if (args.length && !withInactiveCycle) throw new Error("Use sem argumentos ou --with-inactive-cycle.");

  const url = required("NEXT_PUBLIC_SUPABASE_URL");
  const anonKey = required("NEXT_PUBLIC_SUPABASE_ANON_KEY");
  const adminClient = createUserClient(url, anonKey);
  const sellerClient = createUserClient(url, anonKey);
  const anonymousClient = createUserClient(url, anonKey);

  const [adminUser, sellerUser] = await Promise.all([
    signIn(adminClient, required("AUTH_TEST_ADMIN_EMAIL"), required("AUTH_TEST_ADMIN_PASSWORD"), "administrador"),
    signIn(sellerClient, required("AUTH_TEST_SELLER_EMAIL"), required("AUTH_TEST_SELLER_PASSWORD"), "vendedor"),
  ]);
  const [adminProfile, sellerProfile] = await Promise.all([
    getProfile(adminClient, adminUser.id),
    getProfile(sellerClient, sellerUser.id),
  ]);

  assert.ok(adminProfile?.is_active && adminProfile.role === "admin", "conta ADMIN de teste precisa estar ativa e ter role admin");
  assert.ok(sellerProfile?.is_active && sellerProfile.role === "vendedor", "conta SELLER de teste precisa estar ativa e ter role vendedor");
  console.log("PASS: perfis ativos e papéis esperados.");

  for (const table of ["profiles", "clients", "negotiations", "quotes"]) {
    await assertAnonymousCannotRead(anonymousClient, table);
  }
  console.log("PASS: anon não lê perfis, clientes, negociações ou cotações.");

  const { data: visibleProfiles, error: visibleProfilesError } = await sellerClient
    .from("profiles").select("id").limit(1000);
  assert.equal(visibleProfilesError, null);
  assert.deepEqual((visibleProfiles ?? []).map((profile) => profile.id), [sellerUser.id]);
  const { data: hiddenAdminProfile, error: hiddenAdminError } = await sellerClient
    .from("profiles").select("id").eq("id", adminUser.id).maybeSingle();
  assert.equal(hiddenAdminError, null);
  assert.equal(hiddenAdminProfile, null);
  const { data: adminVisibleSeller, error: adminProfileError } = await adminClient
    .from("profiles").select("id").eq("id", sellerUser.id).maybeSingle();
  assert.equal(adminProfileError, null);
  assert.equal(adminVisibleSeller?.id, sellerUser.id);
  console.log("PASS: vendedor vê somente o próprio perfil; admin vê ambos.");

  const { data: directRoleUpdate, error: directRoleError } = await sellerClient
    .from("profiles").update({ role: "admin" }).eq("id", sellerUser.id).select("id");
  assert.ok(directRoleError || (directRoleUpdate ?? []).length === 0, "vendedor alterou diretamente seu papel");
  const { error: promoteSelfError } = await sellerClient.rpc("admin_set_profile_access", {
    p_profile_id: sellerUser.id, p_role: "admin", p_is_active: true,
  });
  assert.ok(promoteSelfError, "vendedor conseguiu usar RPC de gestão de acesso");
  const { error: adminSelfChangeError } = await adminClient.rpc("admin_set_profile_access", {
    p_profile_id: adminUser.id, p_role: "vendedor", p_is_active: false,
  });
  assert.ok(adminSelfChangeError, "admin conseguiu alterar o próprio papel ou estado");
  const { error: bootstrapError } = await sellerClient.rpc("service_promote_new_profile_to_admin", {
    p_profile_id: sellerUser.id,
  });
  assert.ok(bootstrapError, "vendedor conseguiu executar a função de bootstrap reservada ao service_role");
  const unchangedSellerProfile = await getProfile(sellerClient, sellerUser.id);
  assert.equal(unchangedSellerProfile?.role, "vendedor");
  assert.equal(unchangedSellerProfile?.is_active, true);
  console.log("PASS: vendedor não promove a si mesmo; admin não altera a si próprio; bootstrap é inacessível a authenticated.");

  const [hiddenClient, hiddenNegotiation] = await Promise.all([
    assertForeignRowHidden(adminClient, sellerClient, "clients", sellerUser.id),
    assertForeignRowHidden(adminClient, sellerClient, "negotiations", sellerUser.id),
  ]);
  console.log(hiddenClient || hiddenNegotiation
    ? "PASS: vendedor não lê registros de outro proprietário que existem no banco."
    : "SKIP: não há clientes ou negociações de outro proprietário para testar ocultação de linha.");

  if (withInactiveCycle) {
    const { error: deactivateError } = await adminClient.rpc("admin_set_profile_access", {
      p_profile_id: sellerUser.id, p_role: "vendedor", p_is_active: false,
    });
    if (deactivateError) throw new Error("Não foi possível desativar temporariamente o vendedor de teste.");
    let restoreError;
    try {
      const inactiveProfile = await getProfile(sellerClient, sellerUser.id);
      assert.equal(inactiveProfile, null, "usuário inativo conseguiu ler o próprio perfil");
      const { data, error } = await sellerClient.from("negotiations").select("id").limit(1);
      assert.equal(error, null);
      assert.equal(data?.length ?? 0, 0, "usuário inativo conseguiu ler negociações");
    } finally {
      const restored = await adminClient.rpc("admin_set_profile_access", {
        p_profile_id: sellerUser.id, p_role: "vendedor", p_is_active: true,
      });
      restoreError = restored.error;
    }
    if (restoreError) throw new Error("URGENTE: não foi possível reativar o vendedor de teste após o ciclo; reative-o no painel Supabase.");
    console.log("PASS: usuário inativo não lê perfil ou negociações; vendedor de teste restaurado como ativo.");
  } else {
    console.log("PENDENTE: execute com --with-inactive-cycle para testar e restaurar o bloqueio de usuário inativo.");
  }
}

main().catch((error) => {
  console.error(`Teste de autorização/RLS falhou: ${error instanceof Error ? error.message : "erro desconhecido"}`);
  process.exitCode = 1;
});
