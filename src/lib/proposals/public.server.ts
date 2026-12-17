import "server-only";

import { createClient } from "@supabase/supabase-js";
import { z } from "zod";

const cents = z.number().int().safe().nonnegative();
const proposalSchema = z.object({
  quote_number: z.number().int().positive(),
  quote_date: z.iso.date(),
  valid_until: z.iso.date(),
  customer_name: z.string().min(1),
  vehicle: z.object({
    type: z.string(), make: z.string(), model: z.string(), version: z.string(),
    model_year: z.number().int().positive().nullable(),
    fipe_value_cents: cents,
    circulation_uf: z.string().length(2).nullable(),
  }),
  fipe_value_cents: cents,
  uf: z.string().length(2).nullable(),
  regional: z.string(),
  price_table: z.object({ name: z.string(), effective_from: z.iso.date(), effective_until: z.iso.date().nullable() }),
  adhesion_original_cents: cents,
  adhesion_final_cents: cents,
  participation: z.object({ tipo: z.enum(["fixa", "percentual"]), bps: z.number().int().nullable(), valor_centavos: cents }),
  tracker_required: z.boolean(),
  selected_plan: z.string().min(1),
  plans: z.array(z.object({
    name: z.string(), selected: z.boolean(),
    monthly_original_cents: cents, additionals_cents: cents, coupon_percent: z.number().int().nonnegative(),
    monthly_final_cents: cents, adhesion_original_cents: cents, adhesion_final_cents: cents,
    services: z.array(z.object({ name: z.string(), detail: z.string().nullable(), text: z.string() })),
    additionals: z.array(z.object({ name: z.string(), price_cents: cents, selected: z.boolean() })),
  })).min(1),
  seller: z.object({ display_name: z.string().min(1), business_whatsapp: z.string().min(1) }),
});

export type PublicProposal = z.infer<typeof proposalSchema>;

export async function getPublicProposal(token: string): Promise<PublicProposal | null> {
  if (!/^[0-9a-fA-F]{64}$/.test(token)) return null;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) throw new Error("Configuração pública do Supabase ausente.");
  const client = createClient(url, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { fetch: (input, init) => fetch(input, { ...init, cache: "no-store" }) },
  });
  const { data, error } = await client.rpc("get_public_proposal", { p_token: token });
  if (error || !data) return null;
  const parsed = proposalSchema.safeParse(data);
  if (!parsed.success) return null;
  const selected = parsed.data.plans.filter((plan) => plan.selected);
  if (selected.length !== 1 || selected[0]?.name !== parsed.data.selected_plan) return null;
  return parsed.data;
}
