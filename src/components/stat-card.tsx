import type { LucideIcon } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";

export function StatCard({ title, value, caption, icon: Icon, tone = "teal" }: { title: string; value: string; caption: string; icon: LucideIcon; tone?: "teal" | "blue" | "amber" | "green" }) {
  const colors = { teal: "bg-teal-50 text-teal-700", blue: "bg-blue-50 text-blue-700", amber: "bg-amber-50 text-amber-700", green: "bg-emerald-50 text-emerald-700" };
  return (
    <Card><CardContent className="flex items-start justify-between gap-3">
      <div><p className="text-sm font-medium text-slate-500">{title}</p><p className="mt-3 text-3xl font-semibold tracking-tight text-slate-900">{value}</p><p className="mt-1.5 text-xs text-slate-500">{caption}</p></div>
      <span className={`flex size-10 shrink-0 items-center justify-center rounded-xl ${colors[tone]}`}><Icon size={20} aria-hidden="true" /></span>
    </CardContent></Card>
  );
}
