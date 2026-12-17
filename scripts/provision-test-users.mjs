import { randomBytes, randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

function required(name) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Variável obrigatória ausente: ${name}`);
  return value;
}

function parseMode(args) {
  if (args[0] === "--dry-run" && args.length === 1) return { mode: "dry-run" };
  if (args.length !== 2 || args[0] !== "--apply") {
    throw new Error("Use --dry-run ou --apply --confirm-project-ref=<ref>.");
  }
  const prefix = "--confirm-project-ref=";
  if (!args[1].startsWith(prefix)) throw new Error("Confirme o destino com --confirm-project-ref=<ref>.");
  const ref = args[1].slice(prefix.length);
  if (!/^[a-z0-9]{20}$/.test(ref)) throw new Error("A ref do projeto é inválida.");
  return { mode: "apply", ref };
}

async function listAllUsers(client) {
  const users = [];
  const perPage = 1000;
  for (let page = 1; ; page += 1) {
    const { data, error } = await client.auth.admin.listUsers({ page, perPage });
    if (error) throw new Error(`Não foi possível conferir as contas existentes no Supabase Auth (código ${error.code ?? "indisponível"}, HTTP ${error.status ?? "indisponível"}).`);
    users.push(...data.users);
    if (data.users.length < perPage) return users;
  }
}

async function createAuthUser(client, account) {
  const token = randomBytes(32).toString("hex");
  const { error: registerError } = await client.rpc("register_auth_user_provisioning_token", { p_token: token });
  if (registerError) throw new Error("Aplique a migration 009 antes do provisionamento. Nenhum usuário foi criado.");

  const { data, error } = await client.auth.admin.createUser({
    email: account.email,
    password: account.password,
    email_confirm: true,
    user_metadata: {
      display_name: account.displayName,
      business_whatsapp: account.businessWhatsapp,
      server_provisioning_token: token,
    },
  });
  const { error: revokeError } = await client.rpc("revoke_auth_user_provisioning_token", { p_token: token });
  if (error || !data.user) {
    const reasonByCode = {
      weak_password: "a senha não atende à política configurada no Supabase Auth",
      email_address_invalid: "o endereço de e-mail foi recusado pelo Supabase Auth",
      email_address_not_authorized: "o domínio do e-mail não está autorizado pelo Supabase Auth",
      email_provider_disabled: "o provedor de e-mail/senha está desativado no Supabase Auth",
      validation_failed: "o Supabase Auth rejeitou os dados de provisionamento",
    };
    const reason = reasonByCode[error?.code]
      ?? `erro do Supabase Auth (código ${error?.code ?? "indisponível"}, HTTP ${error?.status ?? "indisponível"})`;
    const diagnostic = (error?.message ?? "")
      .replaceAll(account.email, "[email ocultado]")
      .replaceAll(account.password, "[senha ocultada]")
      .replaceAll(account.displayName, "[nome ocultado]")
      .replaceAll(account.businessWhatsapp, "[contato ocultado]")
      .replace(/[\r\n]+/g, " ")
      .slice(0, 180);
    throw new Error(`Falha ao provisionar a conta ${account.role}: ${reason}.${diagnostic ? ` Detalhe: ${diagnostic}` : ""} Valores sensíveis foram ocultados.`);
  }
  const { error: cleanError } = await client.auth.admin.updateUserById(data.user.id, {
    user_metadata: { display_name: account.displayName, business_whatsapp: account.businessWhatsapp },
  });
  if (cleanError) throw new Error(`Conta ${account.role} criada, mas não foi possível limpar os metadados temporários. ID: ${data.user.id}.`);
  if (revokeError) console.warn("Aviso: o token não consumido não foi revogado e expirará em até cinco minutos.");
  return data.user.id;
}

async function ensureBootstrapMigration(client) {
  const nonexistentProfileId = randomUUID();
  const { error } = await client.rpc("service_promote_new_profile_to_admin", {
    p_profile_id: nonexistentProfileId,
  });
  // The function is present and safely refused the random, nonexistent ID.
  if (error?.code === "P0002") return;
  throw new Error("Aplique a migration 008 antes do provisionamento. Nenhum usuário foi criado.");
}

async function ensureNonceMigration(client) {
  const token = randomBytes(32).toString("hex");
  const { error } = await client.rpc("register_auth_user_provisioning_token", { p_token: token });
  if (error) throw new Error(`Falha na checagem da migration 009 (RPC ${error.code ?? "sem código"}, HTTP ${error.status ?? "indisponível"}). Nenhum usuário foi criado.`);
  const { error: revokeError } = await client.rpc("revoke_auth_user_provisioning_token", { p_token: token });
  if (revokeError) throw new Error("Não foi possível concluir a verificação da migration 009. Nenhum usuário foi criado.");
}

async function assertExistingProfile(url, anonKey, user, password, role, label) {
  if (!user) return;
  const userClient = createClient(url, anonKey, { auth: { autoRefreshToken: false, persistSession: false } });
  const { data: sessionData, error: signInError } = await userClient.auth.signInWithPassword({ email: user.email, password });
  if (signInError || !sessionData.user) {
    throw new Error(`A conta existente de ${label} não autenticou com as credenciais configuradas. Nenhuma conta existente foi alterada.`);
  }
  const { data, error } = await userClient.from("profiles")
    .select("role,is_active")
    .eq("id", sessionData.user.id)
    .maybeSingle();
  if (error || !data || data.role !== role || data.is_active !== true) {
    const actualRole = data?.role ?? (error ? `consulta falhou ${error.code ?? "sem código"}` : "sem perfil ou inativo");
    const active = data?.is_active === true ? "ativo" : data?.is_active === false ? "inativo" : "estado indisponível";
    throw new Error(`A conta existente de ${label} está como ${actualRole}/${active}; esperado ${role}/ativo. Nenhuma conta existente foi alterada.`);
  }
}

async function main() {
  const { mode, ref } = parseMode(process.argv.slice(2));
  const url = required("NEXT_PUBLIC_SUPABASE_URL");
  const serviceRoleKey = required("SUPABASE_SERVICE_ROLE_KEY");
  const anonKey = required("NEXT_PUBLIC_SUPABASE_ANON_KEY");
  const adminEmail = required("AUTH_TEST_ADMIN_EMAIL").toLowerCase();
  const sellerEmail = required("AUTH_TEST_SELLER_EMAIL").toLowerCase();
  const adminPassword = required("AUTH_TEST_ADMIN_PASSWORD");
  const sellerPassword = required("AUTH_TEST_SELLER_PASSWORD");
  const adminName = mode === "apply" ? required("AUTH_TEST_ADMIN_NAME") : "Administrador de teste";
  const adminWhatsapp = mode === "apply" ? required("AUTH_TEST_ADMIN_WHATSAPP") : "dry-run";
  const sellerName = mode === "apply" ? required("AUTH_TEST_SELLER_NAME") : "Vendedor de teste";
  const sellerWhatsapp = mode === "apply" ? required("AUTH_TEST_SELLER_WHATSAPP") : "dry-run";

  if (adminEmail === sellerEmail) throw new Error("As contas de administrador e vendedor precisam usar e-mails diferentes.");
  if (mode === "apply") {
    const host = new URL(url).hostname;
    if (host !== `${ref}.supabase.co`) throw new Error("A URL configurada não corresponde à ref confirmada; nenhuma conta foi criada.");
  }

  const client = createClient(url, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const existing = await listAllUsers(client);
  const existingByEmail = new Map(existing.map((user) => [user.email?.toLowerCase(), user]));
  const existingAdmin = existingByEmail.get(adminEmail);
  const existingSeller = existingByEmail.get(sellerEmail);
  await assertExistingProfile(url, anonKey, existingAdmin, adminPassword, "admin", "administrador");
  await assertExistingProfile(url, anonKey, existingSeller, sellerPassword, "vendedor", "vendedor");

  if (mode === "dry-run") {
    console.log(`DRY-RUN concluído: administrador ${existingAdmin ? "já existente e ativo" : "será criado"}; vendedor ${existingSeller ? "já existente e ativo" : "será criado"}. Nenhum usuário foi criado.`);
    console.log("Para aplicar, execute com --apply --confirm-project-ref=<ref> após aplicar as migrations 008 e 009.");
    return;
  }

  await ensureBootstrapMigration(client);
  await ensureNonceMigration(client);

  if (!existingAdmin) {
    const adminId = await createAuthUser(client, {
      email: adminEmail, password: adminPassword, displayName: adminName,
      businessWhatsapp: adminWhatsapp, role: "administrador",
    });
    const { error: promoteError } = await client.rpc("service_promote_new_profile_to_admin", { p_profile_id: adminId });
    if (promoteError) {
      throw new Error("A conta de administrador foi criada como vendedor, mas a promoção não concluiu. Confira essa conta antes de executar novamente.");
    }
  }

  if (!existingSeller) {
    await createAuthUser(client, {
      email: sellerEmail, password: sellerPassword, displayName: sellerName,
      businessWhatsapp: sellerWhatsapp, role: "vendedor",
    });
  }
  console.log("Provisionamento concluído: administrador e vendedor ativos. Nenhuma senha foi exibida.");
}

main().catch((error) => {
  console.error(`Provisionamento não concluído: ${error instanceof Error ? error.message : "erro desconhecido"}`);
  process.exitCode = 1;
});
