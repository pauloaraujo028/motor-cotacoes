import "server-only";

import { createSupabaseServerClient } from "@/lib/supabase/server";
import { loadQuoteDataset } from "@/lib/supabase/quote-dataset.server";
import type { ViewerProfile } from "@/lib/auth/dal";
import type { NegotiationStage } from "@/lib/dashboard/data.server";

export type NegotiationListItem = {
  id: string;
  stage: NegotiationStage;
  createdAt: string;
  updatedAt: string;
  clientId: string;
  clientName: string;
  phone: string;
  email: string;
  vehicleId: string;
  plate: string;
  make: string;
  model: string;
  version: string;
  baseName: string;
  ownerName: string;
};

export async function getNegotiationOptions() {
  const supabase = await createSupabaseServerClient();
  const [dataset, clientsResult] = await Promise.all([
    loadQuoteDataset(),
    supabase.from("clients").select("id,full_name,phone,email").order("full_name").limit(500),
  ]);
  if (clientsResult.error) throw new Error("Não foi possível carregar os clientes disponíveis.");
  return {
    bases: dataset.bases.map((base) => ({ id: base.id, name: base.nome, regions: base.regionais })),
    ufs: dataset.regionais.flatMap((regional) => regional.ufs).sort(),
    clients: clientsResult.data ?? [],
    makes: [...new Set(Object.values(dataset.listas_de_veiculos).flatMap((list) => Object.values(list).flatMap((records) => records.map((record) => record.marca))))].sort((a, b) => a.localeCompare(b, "pt-BR")),
    vehicleTypes: [
      { id: "carro", name: "Carro" },
      { id: "moto", name: "Moto" },
      { id: "caminhao", name: "Caminhão" },
    ],
  };
}

export async function getNegotiations(filters: { search?: string; stage?: string; ownerId?: string; createdFrom?: string; createdTo?: string } = {}): Promise<NegotiationListItem[]> {
  const supabase = await createSupabaseServerClient();
  let query = supabase.from("negotiations")
    .select("id,owner_id,client_id,client_vehicle_id,base_id,stage,created_at,updated_at")
    .order("updated_at", { ascending: false })
    .limit(1000);
  if (filters.stage && ["novo_lead", "cotacao", "em_negociacao", "venda", "perdida"].includes(filters.stage)) {
    query = query.eq("stage", filters.stage);
  }
  if (filters.ownerId) query = query.eq("owner_id", filters.ownerId);
  if (filters.createdFrom && /^\d{4}-\d{2}-\d{2}$/.test(filters.createdFrom)) query = query.gte("created_at", `${filters.createdFrom}T00:00:00.000Z`);
  if (filters.createdTo && /^\d{4}-\d{2}-\d{2}$/.test(filters.createdTo)) query = query.lte("created_at", `${filters.createdTo}T23:59:59.999Z`);
  const { data: negotiations, error } = await query;
  if (error) throw new Error("Não foi possível carregar as negociações.");
  const rows = negotiations ?? [];
  const ids = (key: "client_id" | "client_vehicle_id" | "base_id" | "owner_id") => [...new Set(rows.map((row) => row[key]).filter((id): id is string => Boolean(id)))];
  const [clients, vehicles, bases, profiles] = await Promise.all([
    fetchMap(supabase.from("clients").select("id,full_name,phone,email").in("id", ids("client_id")), "id"),
    fetchMap(supabase.from("client_vehicles").select("id,plate,make,model,vehicle_version").in("id", ids("client_vehicle_id")), "id"),
    ids("base_id").length ? fetchMap(supabase.from("sales_bases").select("id,name").in("id", ids("base_id")), "id") : Promise.resolve(new Map()),
    fetchMap(supabase.from("profiles").select("id,display_name").in("id", ids("owner_id")), "id"),
  ]);
  const search = filters.search?.trim().toLocaleLowerCase("pt-BR");
  return rows.map((row) => {
    const client = clients.get(row.client_id) as { full_name: string; phone: string; email: string } | undefined;
    const vehicle = vehicles.get(row.client_vehicle_id) as { plate: string; make: string; model: string; vehicle_version: string } | undefined;
    const base = row.base_id ? bases.get(row.base_id) as { name: string } | undefined : undefined;
    const owner = profiles.get(row.owner_id) as { display_name: string } | undefined;
    return {
      id: row.id, stage: row.stage as NegotiationStage, createdAt: row.created_at, updatedAt: row.updated_at,
      clientId: row.client_id, clientName: client?.full_name ?? "Cliente", phone: client?.phone ?? "",
      email: client?.email ?? "", vehicleId: row.client_vehicle_id, plate: vehicle?.plate ?? "",
      make: vehicle?.make ?? "", model: vehicle?.model ?? "", version: vehicle?.vehicle_version ?? "",
      baseName: base?.name ?? "Sem base", ownerName: owner?.display_name ?? "Vendedor",
    };
  }).filter((row) => !search || [row.clientName, row.phone, row.email, row.plate, row.make, row.model, row.version, row.ownerName].some((value) => value.toLocaleLowerCase("pt-BR").includes(search)));
}

export async function getNegotiationOwners() {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.from("profiles").select("id,display_name").order("display_name");
  if (error) throw new Error("Não foi possível carregar os responsáveis disponíveis.");
  return data ?? [];
}

async function fetchMap<T extends { id: string }>(query: PromiseLike<{ data: T[] | null; error: { message: string } | null }>, key: "id") {
  const { data, error } = await query;
  if (error) throw new Error("Não foi possível carregar dados relacionados das negociações.");
  return new Map((data ?? []).map((item) => [item[key], item]));
}

export async function getNegotiationDetail(id: string) {
  const supabase = await createSupabaseServerClient();
  const { data: negotiation, error } = await supabase.from("negotiations")
    .select("id,owner_id,client_id,client_vehicle_id,base_id,stage,lost_reason,created_at,updated_at")
    .eq("id", id).maybeSingle();
  if (error || !negotiation) return null;
  const [clientResult, vehicleResult, baseResult, quotesResult, eventsResult, profileResult] = await Promise.all([
    supabase.from("clients").select("id,full_name,phone,email").eq("id", negotiation.client_id).maybeSingle(),
    supabase.from("client_vehicles").select("id,plate,vehicle_type,make,model,vehicle_version,model_year,fipe_value_cents,fipe_code,circulation_uf").eq("id", negotiation.client_vehicle_id).maybeSingle(),
    negotiation.base_id ? supabase.from("sales_bases").select("id,name").eq("id", negotiation.base_id).maybeSingle() : Promise.resolve({ data: null, error: null }),
    supabase.from("quotes").select("id,quote_number,quote_date,valid_until,status,outside_reason,created_at,engine_version").eq("negotiation_id", id).order("quote_number", { ascending: false }),
    supabase.from("negotiation_events").select("id,event_type,from_stage,to_stage,note,metadata,occurred_at,actor_id").eq("negotiation_id", id).order("occurred_at", { ascending: false }),
    supabase.from("profiles").select("id,display_name").eq("id", negotiation.owner_id).maybeSingle(),
  ]);
  if ([clientResult, vehicleResult, baseResult, quotesResult, eventsResult, profileResult].some((result) => result.error)) {
    throw new Error("Não foi possível carregar o histórico da negociação.");
  }
  const quotes = quotesResult.data ?? [];
  const snapshots = quotes.length ? await supabase.from("quote_snapshots").select("quote_id,payload,schema_version,engine_version").in("quote_id", quotes.map((quote) => quote.id)) : { data: [], error: null };
  if (snapshots.error) throw new Error("Não foi possível carregar os snapshots das cotações.");
  const proposals = quotes.length ? await supabase.from("public_proposals")
    .select("id,quote_id,created_at,expires_at,revoked_at")
    .in("quote_id", quotes.map((quote) => quote.id))
    .order("created_at", { ascending: false }) : { data: [], error: null };
  if (proposals.error) throw new Error("Não foi possível carregar os links públicos das cotações.");
  const snapshotByQuote = new Map((snapshots.data ?? []).map((snapshot) => [snapshot.quote_id, snapshot]));
  type ProposalRow = { id: string; quote_id: string; created_at: string; expires_at: string; revoked_at: string | null };
  const proposalsByQuote = new Map<string, ProposalRow[]>();
  for (const proposal of proposals.data ?? []) {
    const items = proposalsByQuote.get(proposal.quote_id) ?? [];
    items.push(proposal);
    proposalsByQuote.set(proposal.quote_id, items);
  }
  return {
    negotiation, client: clientResult.data, vehicle: vehicleResult.data, base: baseResult.data,
    owner: profileResult.data,
    quotes: quotes.map((quote) => ({ ...quote, snapshot: snapshotByQuote.get(quote.id)?.payload ?? null, proposals: proposalsByQuote.get(quote.id) ?? [] })),
    events: eventsResult.data ?? [],
  };
}

export type CommercialViewer = ViewerProfile;
