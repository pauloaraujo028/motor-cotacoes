"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BarChart3, ChevronRight, FileText, Handshake, LayoutDashboard,
  Menu, PanelLeftClose, ShieldCheck, Users, Wrench,
} from "lucide-react";
import { signOutAction } from "@/app/actions/auth";
import type { ViewerProfile } from "@/lib/auth/dal";
import { BrandLogo } from "@/components/brand-logo";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";


function SidebarLink({ href, title, icon: Icon, onNavigate }: { href: string; title: string; icon: typeof LayoutDashboard; onNavigate: () => void }) {
  const pathname = usePathname();
  const active = pathname === href || (href !== "/dashboard" && pathname.startsWith(`${href}/`));
  return (
    <Link href={href} onClick={onNavigate} className={`flex h-10 items-center gap-3 rounded-lg px-3 text-sm font-medium transition ${active ? "bg-teal-50 text-teal-800" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"}`} aria-current={active ? "page" : undefined}>
      <Icon size={18} aria-hidden="true" />{title}
      {active && <ChevronRight className="ml-auto" size={15} aria-hidden="true" />}
    </Link>
  );
}

function Sidebar({ profile, onNavigate }: { profile: ViewerProfile; onNavigate: () => void }) {
  return (
    <div className="flex h-full flex-col bg-white">
      <div className="flex h-[72px] items-center border-b border-slate-100 px-5"><BrandLogo /></div>
      <nav aria-label="Navegação principal" className="flex-1 space-y-7 overflow-y-auto px-3 py-6">
        <section>
          <p className="mb-2 px-3 text-[11px] font-bold uppercase tracking-[0.12em] text-slate-400">Comercial</p>
          <div className="space-y-1">
            <SidebarLink href="/dashboard" title="Visão geral" icon={LayoutDashboard} onNavigate={onNavigate} />
            <SidebarLink href="/negotiations" title="Negociações" icon={Handshake} onNavigate={onNavigate} />
            <SidebarLink href="/negotiations/new" title="Nova negociação" icon={FileText} onNavigate={onNavigate} />
            <SidebarLink href="/funnel" title="Funil comercial" icon={BarChart3} onNavigate={onNavigate} />
          </div>
        </section>
        {profile.role === "admin" && (
          <section>
            <p className="mb-2 px-3 text-[11px] font-bold uppercase tracking-[0.12em] text-slate-400">Administração</p>
            <div className="space-y-1">
              <SidebarLink href="/admin/config" title="Configurações" icon={Wrench} onNavigate={onNavigate} />
              <SidebarLink href="/admin/users" title="Usuários" icon={Users} onNavigate={onNavigate} />
            </div>
          </section>
        )}
      </nav>
      <div className="border-t border-slate-100 p-3">
        <div className="mb-2 flex items-center gap-3 rounded-lg px-2 py-2">
          <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-slate-900 text-sm font-bold text-white">{profile.displayName.trim().slice(0, 1).toUpperCase()}</div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-slate-900">{profile.displayName}</p>
            <p className="text-xs text-slate-500">{profile.role === "admin" ? "Administrador" : "Vendedor"}</p>
          </div>
          {profile.role === "admin" && <ShieldCheck className="text-brand" size={17} aria-label="Perfil administrador" />}
        </div>
        <form action={signOutAction}>
          <Button variant="ghost" size="sm" className="w-full justify-start" type="submit"><PanelLeftClose size={17} />Sair da conta</Button>
        </form>
      </div>
    </div>
  );
}

export function AppShell({ profile, children }: { profile: ViewerProfile; children: React.ReactNode }) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const pathname = usePathname();
  const pageNames: Record<string, string> = { "/dashboard": "Visão geral", "/admin/users": "Usuários", "/negotiations": "Negociações", "/negotiations/new": "Nova negociação", "/funnel": "Funil comercial" };
  const pageName = pageNames[pathname] ?? (pathname.startsWith("/negotiations/") ? "Detalhes da negociação" : "Painel");

  return (
    <div className="min-h-screen bg-slate-50 lg:flex">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[264px] border-r border-slate-200 lg:block"><Sidebar profile={profile} onNavigate={() => setMobileOpen(false)} /></aside>
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <button className="absolute inset-0 bg-slate-950/40" aria-label="Fechar menu" onClick={() => setMobileOpen(false)} />
          <aside className="relative h-full w-[min(86vw,300px)] shadow-xl"><Sidebar profile={profile} onNavigate={() => setMobileOpen(false)} /></aside>
        </div>
      )}
      <div className="min-w-0 flex-1 lg:pl-[264px]">
        <header className="sticky top-0 z-20 flex h-[72px] items-center justify-between border-b border-slate-200 bg-white/95 px-4 backdrop-blur sm:px-7">
          <div className="flex items-center gap-3">
            <Button variant="ghost" size="icon" className="lg:hidden" aria-label="Abrir menu" onClick={() => setMobileOpen(true)}><Menu size={20} /></Button>
            <div className="flex items-center gap-2 text-sm text-slate-500"><span className="hidden sm:inline">Vértice</span><ChevronRight size={14} className="hidden sm:block" /><span className="font-semibold text-slate-900">{pageName}</span></div>
          </div>
          <Badge tone={profile.role === "admin" ? "success" : "neutral"}>{profile.role === "admin" ? "Administrador" : "Vendedor"}</Badge>
        </header>
        <main className="mx-auto w-full max-w-[1440px] px-4 py-7 sm:px-7 lg:px-9">{children}</main>
      </div>
    </div>
  );
}
