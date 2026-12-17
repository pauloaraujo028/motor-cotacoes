import "server-only";

import { createSupabaseServerClient } from "@/lib/supabase/server";

export type NegotiationStage = "novo_lead" | "cotacao" | "em_negociacao" | "venda" | "perdida";

type RecentNegotiation = {
  id: string;
  stage: NegotiationStage;
  clientName: string;
  vehicleName: string;
  updatedAt: string;
};

export async function getDashboardData() {
  const supabase = await createSupabaseServerClient();
  const [totalResult, inProgressResult, salesResult, recentResult] = await Promise.all([
    supabase.from("negotiations").select("id", { count: "exact", head: true }),
    supabase.from("negotiations").select("id", { count: "exact", head: true }).neq("stage", "venda").neq("stage", "perdida"),
    supabase.from("negotiations").select("id", { count: "exact", head: true }).eq("stage", "venda"),
    supabase.from("negotiations").select("id, stage, client_id, client_vehicle_id, updated_at").order("updated_at", { ascending: false }).limit(6),
  ]);

  const error = totalResult.error ?? inProgressResult.error ?? salesResult.error ?? recentResult.error;
  if (error) throw new Error("Não foi possível carregar os indicadores comerciais. Tente novamente.");

  const recentRows = recentResult.data ?? [];
  const clientIds = [...new Set(recentRows.map((item) => item.client_id))];
  const vehicleIds = [...new Set(recentRows.map((item) => item.client_vehicle_id))];
  const [clientsResult, vehiclesResult] = await Promise.all([
    clientIds.length ? supabase.from("clients").select("id, full_name").in("id", clientIds) : Promise.resolve({ data: [], error: null }),
    vehicleIds.length ? supabase.from("client_vehicles").select("id, make, model, vehicle_version").in("id", vehicleIds) : Promise.resolve({ data: [], error: null }),
  ]);
  if (clientsResult.error || vehiclesResult.error) throw new Error("Não foi possível carregar as negociações recentes.");

  const clients = new Map((clientsResult.data ?? []).map((item) => [item.id, item.full_name]));
  const vehicles = new Map((vehiclesResult.data ?? []).map((item) => [item.id, `${item.make} ${item.model} ${item.vehicle_version}`.trim()]));
  const recent: RecentNegotiation[] = recentRows.map((item) => ({
    id: item.id,
    stage: item.stage as NegotiationStage,
    clientName: clients.get(item.client_id) ?? "Cliente indisponível",
    vehicleName: vehicles.get(item.client_vehicle_id) ?? "Veículo indisponível",
    updatedAt: item.updated_at,
  }));

  const total = totalResult.count ?? 0;
  const sales = salesResult.count ?? 0;
  return {
    total,
    inProgress: inProgressResult.count ?? 0,
    sales,
    conversion: total === 0 ? 0 : (sales / total) * 100,
    recent,
  };
}
