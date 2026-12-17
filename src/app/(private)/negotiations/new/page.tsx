import { requireProfile } from "@/lib/auth/dal";
import { getNegotiationOptions } from "@/lib/commercial/data.server";
import { NegotiationForm } from "@/components/commercial/negotiation-form";
import { PageHeader } from "@/components/page-header";

export default async function NewNegotiationPage() {
  await requireProfile();
  const options = await getNegotiationOptions();
  return <><PageHeader title="Nova negociação" description="Cadastre cliente, veículo e base comercial para iniciar uma cotação." /><NegotiationForm options={options} /></>;
}
