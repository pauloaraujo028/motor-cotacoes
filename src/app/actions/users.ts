"use server";

import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { assertActiveAdmin } from "@/lib/auth/dal";
import { createSellerSchema, profileAccessSchema } from "@/lib/auth/schemas";
import { createSupabaseAdminClient } from "@/lib/supabase/admin.server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { ActionResult } from "@/app/actions/auth";

export async function createSellerAction(input: unknown): Promise<ActionResult> {
  const parsed = createSellerSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Confira os dados do vendedor." };
  try {
    await assertActiveAdmin();
    const supabase = createSupabaseAdminClient();
    const token = randomBytes(32).toString("hex");
    const { error: registerError } = await supabase.rpc("register_auth_user_provisioning_token", { p_token: token });
    if (registerError) return { ok: false, message: "O provisionamento seguro não está disponível. Aplique a migration 009." };

    const { data, error } = await supabase.auth.admin.createUser({
      email: parsed.data.email,
      password: parsed.data.password,
      email_confirm: true,
      user_metadata: {
        display_name: parsed.data.displayName,
        business_whatsapp: parsed.data.businessWhatsapp,
        server_provisioning_token: token,
      },
    });
    const { error: revokeError } = await supabase.rpc("revoke_auth_user_provisioning_token", { p_token: token });
    if (error) {
      const message = error.message.toLowerCase().includes("already")
        ? "Já existe um usuário com este e-mail."
        : "Não foi possível criar o usuário. Confira os dados e a configuração do Auth.";
      return { ok: false, message };
    }
    if (!data.user) return { ok: false, message: "O Auth não retornou o usuário criado." };
    const { error: cleanError } = await supabase.auth.admin.updateUserById(data.user.id, {
      user_metadata: {
        display_name: parsed.data.displayName,
        business_whatsapp: parsed.data.businessWhatsapp,
      },
    });
    if (cleanError) {
      console.error("Usuário criado, mas os metadados temporários não puderam ser removidos.");
      return { ok: false, message: "Usuário criado, mas a limpeza de segurança falhou. Avise o administrador antes de tentar novamente." };
    }
    if (revokeError) console.warn("Token não consumido será removido por expiração em até cinco minutos.");
    revalidatePath("/admin/users");
    return { ok: true };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : "Não foi possível criar o usuário." };
  }
}

export async function updateProfileAccessAction(input: unknown): Promise<ActionResult> {
  const parsed = profileAccessSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Dados de acesso inválidos." };
  try {
    await assertActiveAdmin();
    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.rpc("admin_set_profile_access", {
      p_profile_id: parsed.data.profileId,
      p_role: parsed.data.role,
      p_is_active: parsed.data.isActive,
    });
    if (error) {
      if (error.code === "42501") return { ok: false, message: "Você não pode alterar seu próprio acesso." };
      if (error.code === "P0002") return { ok: false, message: "Usuário não encontrado." };
      if (error.code === "22023") return { ok: false, message: "Perfil inválido." };
      return { ok: false, message: "Não foi possível atualizar as permissões deste usuário." };
    }
    revalidatePath("/admin/users");
    return { ok: true };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : "Ação permitida somente para administradores ativos." };
  }
}
