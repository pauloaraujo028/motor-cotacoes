"use client";

import { useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { createNegotiationAction, getVehicleCatalogSuggestionsAction } from "@/app/actions/commercial";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

type Options = {
  bases: Array<{ id: string; name: string; regions: string[] }>;
  ufs: string[];
  clients: Array<{ id: string; full_name: string; phone: string; email: string }>;
  makes: string[];
  vehicleTypes: Array<{ id: string; name: string }>;
};

const control = "h-11 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/15";

export function NegotiationForm({ options }: { options: Options }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState("");
  const [clientChoice, setClientChoice] = useState("");
  const [vehicleType, setVehicleType] = useState<"carro" | "moto" | "caminhao">("carro");
  const [modelSuggestions, setModelSuggestions] = useState<string[]>([]);
  const [catalogPending, startCatalogTransition] = useTransition();

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    const form = new FormData(event.currentTarget);
    const input = Object.fromEntries(form.entries());
    input.existingClientId = clientChoice;
    startTransition(async () => {
      const result = await createNegotiationAction(input);
      if (!result.ok) setError(result.message);
      else if (result.id) router.push(`/negotiations/${result.id}`);
    });
  }

  return (
    <form onSubmit={submit} className="space-y-6">
      <Card><CardContent className="space-y-4">
        <div><h2 className="font-semibold text-slate-900">Cliente</h2><p className="mt-1 text-sm text-slate-500">Selecione um cliente do seu escopo ou cadastre um novo.</p></div>
        <div><FieldLabel htmlFor="existingClientId">Cliente existente</FieldLabel><select id="existingClientId" value={clientChoice} onChange={(event) => setClientChoice(event.target.value)} className={control}><option value="">Cadastrar novo cliente</option>{options.clients.map((client) => <option key={client.id} value={client.id}>{client.full_name} · {client.phone}</option>)}</select></div>
        {!clientChoice && <div className="grid gap-4 sm:grid-cols-3">
          <div><FieldLabel htmlFor="clientName">Nome completo</FieldLabel><Input id="clientName" name="clientName" required={!clientChoice} autoComplete="name" /></div>
          <div><FieldLabel htmlFor="clientPhone">Celular</FieldLabel><Input id="clientPhone" name="clientPhone" required={!clientChoice} autoComplete="tel" /></div>
          <div><FieldLabel htmlFor="clientEmail">E-mail</FieldLabel><Input id="clientEmail" name="clientEmail" type="email" required={!clientChoice} autoComplete="email" /></div>
        </div>}
      </CardContent></Card>

      <Card><CardContent className="space-y-4">
        <div><h2 className="font-semibold text-slate-900">Veículo e base</h2><p className="mt-1 text-sm text-slate-500">A identificação segue o catálogo da tabela vigente. Preencha manualmente se não houver correspondência.</p></div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div><FieldLabel htmlFor="plate">Placa</FieldLabel><Input id="plate" name="plate" required maxLength={12} autoCapitalize="characters" /></div>
          <div><FieldLabel htmlFor="vehicleType">Tipo</FieldLabel><select className={control} id="vehicleType" name="vehicleType" required value={vehicleType} onChange={(event) => setVehicleType(event.target.value as typeof vehicleType)}>{options.vehicleTypes.map((type) => <option value={type.id} key={type.id}>{type.name}</option>)}</select></div>
          <div><FieldLabel htmlFor="make">Marca</FieldLabel><Input id="make" name="make" required list="vehicle-makes" onBlur={(event) => startCatalogTransition(async () => setModelSuggestions(await getVehicleCatalogSuggestionsAction({ type: vehicleType, make: event.currentTarget.value })))} /><datalist id="vehicle-makes">{options.makes.map((make) => <option key={make} value={make} />)}</datalist></div>
          <div><FieldLabel htmlFor="model">Modelo e versão completa para consulta</FieldLabel><Input id="model" name="model" required maxLength={220} list="vehicle-models" placeholder="Selecione uma sugestão ou digite" /><datalist id="vehicle-models">{modelSuggestions.map((model) => <option key={model} value={model} />)}</datalist>{catalogPending && <span className="mt-1 block text-xs text-slate-500">Consultando catálogo oficial…</span>}</div>
          <div><FieldLabel htmlFor="modelYear">Ano modelo</FieldLabel><Input id="modelYear" name="modelYear" type="number" min={1} max={2100} /></div>
          <div><FieldLabel htmlFor="fipeValue">Valor FIPE (R$)</FieldLabel><Input id="fipeValue" name="fipeValue" required inputMode="decimal" placeholder="Ex.: 85.500,00" /></div>
          <div><FieldLabel htmlFor="fipeCode">Código FIPE (opcional)</FieldLabel><Input id="fipeCode" name="fipeCode" /></div>
          <div><FieldLabel htmlFor="uf">UF de circulação</FieldLabel><select className={control} id="uf" name="uf" required defaultValue=""><option value="" disabled>Selecione</option>{options.ufs.map((uf) => <option value={uf} key={uf}>{uf}</option>)}</select></div>
          <div className="sm:col-span-2 lg:col-span-3"><FieldLabel htmlFor="baseId">Base comercial</FieldLabel><select className={control} id="baseId" name="baseId" required defaultValue=""><option value="" disabled>Selecione a base</option>{options.bases.map((base) => <option value={base.id} key={base.id}>{base.name}</option>)}</select></div>
        </div>
      </CardContent></Card>

      {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      <div className="flex flex-wrap justify-end gap-3"><Button type="button" variant="outline" onClick={() => router.push("/negotiations")}>Cancelar</Button><Button disabled={pending}>{pending ? "Salvando…" : "Criar negociação"}</Button></div>
    </form>
  );
}
