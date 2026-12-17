import { AppShell } from "@/components/app-shell";
import { requireProfile } from "@/lib/auth/dal";
import { Suspense, type ReactNode } from "react";

export default function PrivateLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense
      fallback={
        <div
          className="min-h-screen animate-pulse bg-slate-50"
          aria-label="Carregando área segura"
        />
      }
    >
      <AuthenticatedShell>{children}</AuthenticatedShell>
    </Suspense>
  );
}

async function AuthenticatedShell({ children }: { children: ReactNode }) {
  const profile = await requireProfile();
  return <AppShell profile={profile}>{children}</AppShell>;
}
