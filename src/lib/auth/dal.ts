import "server-only";

import { cache } from "react";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type ViewerProfile = {
  id: string;
  displayName: string;
  businessWhatsapp: string;
  role: "admin" | "vendedor";
};

export const getCurrentProfile = cache(async (): Promise<ViewerProfile | null> => {
  const supabase = await createSupabaseServerClient();
  const { data: { user }, error: userError } = await supabase.auth.getUser();
  if (userError || !user) return null;

  const { data, error } = await supabase
    .from("profiles")
    .select("id, display_name, business_whatsapp, role, is_active")
    .eq("id", user.id)
    .maybeSingle();
  if (error || !data || !data.is_active) return null;
  if (data.role !== "admin" && data.role !== "vendedor") return null;

  return {
    id: data.id,
    displayName: data.display_name,
    businessWhatsapp: data.business_whatsapp,
    role: data.role,
  };
});

export async function requireProfile() {
  // Pages may render concurrently with their parent layout under Cache
  // Components. Gate each page's auth lookup before Supabase Auth calls Date.now.
  await connection();
  const profile = await getCurrentProfile();
  if (!profile) redirect("/login");
  return profile;
}

export async function requireAdminProfile() {
  const profile = await requireProfile();
  if (profile.role !== "admin") notFound();
  return profile;
}

export async function assertActiveAdmin() {
  const profile = await getCurrentProfile();
  if (!profile) throw new Error("Sua sessão expirou ou seu usuário está inativo. Entre novamente.");
  if (profile.role !== "admin") throw new Error("Ação permitida somente para administradores.");
  return profile;
}
