import {
  createPriceBandAction,
  saveAdditionalAction,
  saveBaseAction,
  saveCategoryCeilingAction,
  savePlanAction,
  savePlanCompositionAction,
  savePriceTableAction,
  saveRegionalAction,
  saveServiceAction,
  setPriceBandPlanPriceAction,
  updatePriceBandAction,
} from "@/app/actions/admin-config";
import { getAdminConfigData, isConfigSection } from "@/lib/admin/config.server";
import { requireAdminProfile } from "@/lib/auth/dal";
import Link from "next/link";
import { notFound } from "next/navigation";

type Search = Promise<Record<string, string | string[] | undefined>>;
const input =
  "mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm";
function Field({
  label,
  name,
  value = "",
  type = "text",
  required = false,
}: {
  label: string;
  name: string;
  value?: string | number | null;
  type?: string;
  required?: boolean;
}) {
  return (
    <label className="block text-sm font-medium text-slate-700">
      {label}
      <input
        className={input}
        name={name}
        type={type}
        defaultValue={value ?? ""}
        required={required}
      />
    </label>
  );
}
function Area({
  label,
  name,
  value = "",
}: {
  label: string;
  name: string;
  value?: string;
}) {
  return (
    <label className="block text-sm font-medium text-slate-700">
      {label}
      <textarea
        className={`${input} min-h-20`}
        name={name}
        defaultValue={value}
      />
    </label>
  );
}
function Check({
  label,
  name,
  checked = true,
}: {
  label: string;
  name: string;
  checked?: boolean;
}) {
  return (
    <label className="flex items-center gap-2 text-sm text-slate-700">
      <input type="checkbox" name={name} defaultChecked={checked} />
      {label}
    </label>
  );
}
function FormCard({
  title,
  action,
  children,
}: {
  title: string;
  action: (data: FormData) => void | Promise<void>;
  children: React.ReactNode;
}) {
  return (
    <form
      action={action}
      className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
    >
      <h2 className="mb-4 font-semibold text-slate-900">{title}</h2>
      <div className="grid gap-4 sm:grid-cols-2">{children}</div>
      <button className="mt-4 rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800">
        Salvar configuração
      </button>
    </form>
  );
}
function Listing({ rows }: { rows: unknown[] }) {
  return (
    <details className="rounded-xl border border-slate-200 bg-white p-4">
      <summary className="cursor-pointer font-semibold">
        Registros atuais ({rows.length})
      </summary>
      <pre className="mt-3 max-h-96 overflow-auto whitespace-pre-wrap break-words text-xs text-slate-600">
        {JSON.stringify(rows, null, 2)}
      </pre>
    </details>
  );
}
function Label({ children }: { children: React.ReactNode }) {
  return <p className="text-xs text-slate-500">{children}</p>;
}

export default async function AdminConfigPage({
  params,
  searchParams,
}: {
  params: Promise<{ section: string }>;
  searchParams: Search;
}) {
  await requireAdminProfile();
  const { section: raw } = await params;
  if (!isConfigSection(raw)) notFound();
  const [data, query] = await Promise.all([
    getAdminConfigData(raw),
    searchParams,
  ]);
  const error = typeof query.error === "string" ? query.error : null;
  const title = {
    regionals: "Regionais e UFs",
    bases: "Bases comerciais",
    services: "Serviços",
    additionals: "Adicionais e conflitos",
    plans: "Planos e composições",
    pricing: "Tabelas de preços",
  }[raw];
  const rows = Object.values(data).flatMap((value) =>
    Array.isArray(value) ? value : [],
  );
  return (
    <div className="space-y-6">
      <div>
        <Link className="text-sm text-teal-800 underline" href="/admin/config">
          ← Administração
        </Link>
        <h1 className="mt-2 text-2xl font-bold text-slate-900">{title}</h1>
        <p className="mt-1 text-sm text-slate-600">
          As alterações afetam novas cotações. Cotações existentes mantêm seus
          snapshots.
        </p>
      </div>
      {query.saved === "1" && (
        <p
          role="status"
          className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800"
        >
          Configuração salva.
        </p>
      )}
      {error && (
        <p
          role="alert"
          className="rounded-lg bg-red-50 p-3 text-sm text-red-800"
        >
          {error}
        </p>
      )}
      {raw === "regionals" && (
        <>
          <FormCard
            title="Cadastrar ou editar regional"
            action={saveRegionalAction}
          >
            <Field label="ID oficial" name="id" required />
            <Field label="Nome" name="name" required />
            <Area label="UFs atendidas (separadas por vírgula)" name="ufs" />
            <Check label="Ativa" name="is_active" />
          </FormCard>
          <Listing rows={rows} />
        </>
      )}
      {raw === "bases" && (
        <>
          <FormCard title="Cadastrar ou editar base" action={saveBaseAction}>
            <Field label="ID oficial" name="id" required />
            <Field label="Nome" name="name" required />
            <label className="block text-sm font-medium">
              Público
              <select className={input} name="audience" defaultValue="externo">
                <option value="interno">Interno</option>
                <option value="externo">Externo</option>
              </select>
            </label>
            <Area
              label="IDs das regionais atendidas (separadas por vírgula)"
              name="regional_ids"
            />
            <Check label="Ativa" name="is_active" />
          </FormCard>
          <Listing rows={rows} />
        </>
      )}
      {raw === "services" && (
        <>
          <FormCard
            title="Cadastrar ou editar serviço"
            action={saveServiceAction}
          >
            <Field label="ID oficial" name="id" required />
            <Field label="Nome" name="name" required />
            <Field label="Descrição" name="description" />
            <label className="block text-sm font-medium">
              Tipo
              <select className={input} name="service_type">
                <option value="assistencia">Assistência</option>
                <option value="beneficio">Benefício</option>
              </select>
            </label>
            <Check label="Ativo" name="is_active" />
          </FormCard>
          <Listing rows={rows} />
        </>
      )}
      {raw === "additionals" && (
        <>
          <FormCard
            title="Cadastrar ou editar adicional"
            action={saveAdditionalAction}
          >
            <Field label="ID oficial" name="id" required />
            <Field label="Nome" name="name" required />
            <Field
              label="Preço padrão (centavos inteiros)"
              name="price_cents"
              type="number"
              required
            />
            <Area label="IDs dos adicionais conflitantes" name="conflicts" />
            <Check label="Ativo" name="is_active" />
          </FormCard>
          <Listing rows={rows} />
        </>
      )}
      {raw === "plans" && (
        <>
          <FormCard
            title="Cadastrar ou editar plano e regionais"
            action={savePlanAction}
          >
            <Field label="ID oficial" name="id" required />
            <Field label="Nome" name="name" required />
            <Field label="Descrição" name="description" />
            <label className="block text-sm font-medium">
              Tipo de veículo
              <select className={input} name="vehicle_type">
                <option value="carro">Carro</option>
                <option value="moto">Moto</option>
                <option value="caminhao">Caminhão</option>
              </select>
            </label>
            <Field
              label="Ordem de exibição"
              name="display_order"
              type="number"
            />
            <Area label="IDs das regionais habilitadas" name="regional_ids" />
            <Check label="Ativo" name="is_active" />
          </FormCard>
          <FormCard
            title="Composição do plano por regional"
            action={savePlanCompositionAction}
          >
            <Field label="ID do plano" name="plan_id" required />
            <Field label="ID da regional" name="regional_id" required />
            <Area label="IDs de serviços, na ordem" name="service_ids" />
            <Area
              label="Adicionais e preços (id=centavos, uma linha por adicional)"
              name="additional_prices"
            />
            <Label>
              Informe apenas IDs existentes. Preços em centavos inteiros.
            </Label>
          </FormCard>
          <Listing rows={rows} />
        </>
      )}
      {raw === "pricing" && (
        <>
          <p className="text-sm text-amber-800">
            Tabelas usadas por cotações são preservadas como históricas e não
            podem ser editadas. Cadastre uma nova versão com novo ID para
            alterar valores futuros.
          </p>
          <FormCard
            title="Criar tabela ou editar tabela ainda não utilizada"
            action={savePriceTableAction}
          >
            <Field label="Novo ID da tabela" name="id" required />
            <Field label="ID da regional" name="regional_id" required />
            <Field label="Nome" name="name" required />
            <Field
              label="Início da vigência"
              name="effective_from"
              type="date"
              required
            />
            <Field
              label="Fim da vigência (opcional)"
              name="effective_until"
              type="date"
            />
            <Field
              label="Adesão padrão (centavos)"
              name="default_adhesion_cents"
              type="number"
              required
            />
            <Field
              label="ID da lista oficial de veículos"
              name="vehicle_list_id"
              required
            />
          </FormCard>
          <FormCard
            title="Criar faixa FIPE e preços dos planos"
            action={createPriceBandAction}
          >
            <Field label="ID da tabela" name="price_table_id" required />
            <Field label="ID da categoria" name="category_id" required />
            <Field
              label="FIPE mínima (centavos, inclusivo)"
              name="fipe_from_cents"
              type="number"
              required
            />
            <Field
              label="FIPE máxima (centavos, inclusivo)"
              name="fipe_until_cents"
              type="number"
              required
            />
            <Field
              label="Adesão da faixa (opcional, centavos)"
              name="adhesion_cents"
              type="number"
            />
            <label className="block text-sm font-medium">
              Participação
              <select className={input} name="participation_type">
                <option value="fixa">Fixa</option>
                <option value="percentual">Percentual em pontos-base</option>
              </select>
            </label>
            <Field
              label="Valor da participação (centavos ou pontos-base)"
              name="participation_value"
              type="number"
              required
            />
            <Check
              label="Exige rastreador"
              name="tracker_required"
              checked={false}
            />
            <Area
              label="Preços mensais (id_plano=centavos, uma linha por plano)"
              name="plan_prices"
            />
          </FormCard>
          <FormCard
            title="Editar limites e participação de faixa sem uso"
            action={updatePriceBandAction}
          >
            <Field
              label="ID numérico da faixa"
              name="price_band_id"
              type="number"
              required
            />
            <Field
              label="FIPE mínima (centavos, inclusivo)"
              name="fipe_from_cents"
              type="number"
              required
            />
            <Field
              label="FIPE máxima (centavos, inclusivo)"
              name="fipe_until_cents"
              type="number"
              required
            />
            <Field
              label="Adesão da faixa (opcional, centavos)"
              name="adhesion_cents"
              type="number"
            />
            <label className="block text-sm font-medium">
              Participação
              <select className={input} name="participation_type">
                <option value="fixa">Fixa</option>
                <option value="percentual">Percentual em pontos-base</option>
              </select>
            </label>
            <Field
              label="Valor da participação (centavos ou pontos-base)"
              name="participation_value"
              type="number"
              required
            />
            <Check
              label="Exige rastreador"
              name="tracker_required"
              checked={false}
            />
          </FormCard>
          <FormCard
            title="Atualizar preço de uma faixa sem uso"
            action={setPriceBandPlanPriceAction}
          >
            <Field
              label="ID numérico da faixa"
              name="price_band_id"
              type="number"
              required
            />
            <Field label="ID do plano" name="plan_id" required />
            <Field
              label="Mensalidade (centavos)"
              name="monthly_cents"
              type="number"
              required
            />
          </FormCard>
          <FormCard
            title="Definir teto de categoria em tabela sem uso"
            action={saveCategoryCeilingAction}
          >
            <Field label="ID da tabela" name="price_table_id" required />
            <Field label="ID da categoria" name="category_id" required />
            <Field
              label="Teto FIPE (centavos)"
              name="ceiling_cents"
              type="number"
              required
            />
          </FormCard>
          <Listing rows={rows} />
        </>
      )}
    </div>
  );
}
