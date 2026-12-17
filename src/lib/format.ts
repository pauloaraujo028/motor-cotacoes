export function formatBRLFromCents(cents: number): string {
  if (!Number.isSafeInteger(cents)) throw new Error("O valor monetário precisa ser um inteiro seguro em centavos.");
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(cents / 100);
}

export function formatDateBR(date: string | Date): string {
  const parsed = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(parsed.getTime())) return "—";
  return new Intl.DateTimeFormat("pt-BR", { dateStyle: "medium" }).format(parsed);
}
