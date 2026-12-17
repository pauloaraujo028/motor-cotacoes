import { ShieldCheck } from "lucide-react";
import { BrandLogo } from "@/components/brand-logo";
import { LoginForm } from "@/components/login-form";

export default function LoginPage() {
  return (
    <main className="grid min-h-screen bg-white lg:grid-cols-[minmax(360px,0.9fr)_1.1fr]">
      <section className="relative hidden overflow-hidden bg-slate-900 px-10 py-12 text-white lg:flex lg:flex-col lg:justify-between xl:px-16">
        <div className="absolute -right-24 -top-28 size-96 rounded-full border border-white/10" />
        <div className="absolute -bottom-48 -left-32 size-[30rem] rounded-full border border-white/10" />
        <BrandLogo inverse />
        <div className="relative max-w-lg pb-12">
          <div className="mb-6 flex size-12 items-center justify-center rounded-xl bg-teal-500/15 text-teal-300 ring-1 ring-teal-300/20">
            <ShieldCheck size={25} aria-hidden="true" />
          </div>
          <h1 className="text-4xl font-semibold leading-tight tracking-tight xl:text-5xl">Uma gestão mais clara para cada negociação.</h1>
          <p className="mt-5 max-w-md text-base leading-7 text-slate-300">Acesse o ambiente comercial da Vértice Proteção Veicular.</p>
        </div>
        <p className="text-xs text-slate-400">Vértice Proteção Veicular</p>
      </section>

      <section className="flex min-h-screen items-center justify-center px-5 py-10 sm:px-10">
        <div className="w-full max-w-md">
          <div className="mb-10 lg:hidden"><BrandLogo /></div>
          <div className="mb-8">
            <p className="text-sm font-semibold text-brand">ACESSO SEGURO</p>
            <h2 className="mt-2 text-3xl font-semibold tracking-tight text-slate-900">Entre na sua conta</h2>
            <p className="mt-2 text-sm text-slate-500">Use seu e-mail corporativo e sua senha para continuar.</p>
          </div>
          <LoginForm />
          <p className="mt-8 text-center text-xs text-slate-400">Acesso restrito a usuários autorizados.</p>
        </div>
      </section>
    </main>
  );
}
