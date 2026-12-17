import "server-only";

import { assertActiveAdmin } from "@/lib/auth/dal";
import { createSupabaseAdminClient } from "@/lib/supabase/admin.server";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function getAdminUsers() {
  await assertActiveAdmin();
  const supabase = await createSupabaseServerClient();
  const admin = createSupabaseAdminClient();
  const { data: profiles, error } = await supabase
    .from("profiles")
    .select("id, display_name, business_whatsapp, role, is_active, created_at")
    .order("created_at", { ascending: false });
  if (error) throw new Error("Não foi possível carregar os usuários.");

  const emailById = new Map<string, string>();
  const pageSize = 1000;
  for (let page = 1; ; page += 1) {
    const { data, error: authError } = await admin.auth.admin.listUsers({ page, perPage: pageSize });
    if (authError) throw new Error("Não foi possível carregar os e-mails das contas.");
    for (const user of data.users) if (user.email) emailById.set(user.id, user.email);
    if (data.users.length < pageSize) break;
  }

  return (profiles ?? []).map((profile) => ({
    id: profile.id,
    displayName: profile.display_name,
    businessWhatsapp: profile.business_whatsapp,
    role: profile.role as "admin" | "vendedor",
    isActive: profile.is_active,
    createdAt: profile.created_at,
    email: emailById.get(profile.id) ?? "E-mail indisponível",
  }));
}
