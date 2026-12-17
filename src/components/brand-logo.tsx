import Image from "next/image";

export function BrandLogo({ compact = false, inverse = false }: { compact?: boolean; inverse?: boolean }) {
  return (
    <div className="flex items-center gap-3">
      <Image src="/logo-vertice.svg" alt="" width={42} height={42} priority />
      {!compact && (
        <span className={`text-base font-bold tracking-tight ${inverse ? "text-white" : "text-slate-900"}`}>
          Vértice <span className={inverse ? "text-teal-300" : "text-brand"}>Proteção Veicular</span>
        </span>
      )}
    </div>
  );
}
