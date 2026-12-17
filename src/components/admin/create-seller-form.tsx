"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Eye, EyeOff, LoaderCircle, UserPlus } from "lucide-react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { createSellerAction } from "@/app/actions/users";
import { createSellerSchema, type CreateSellerInput } from "@/lib/auth/schemas";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

export function CreateSellerForm() {
  const router = useRouter();
  const [showPassword, setShowPassword] = useState(false);
  const form = useForm<CreateSellerInput>({
    resolver: zodResolver(createSellerSchema),
    defaultValues: { displayName: "", email: "", businessWhatsapp: "", password: "" },
  });

  const submit = form.handleSubmit(async (values) => {
    const result = await createSellerAction(values);
    if (!result.ok) {
      toast.error(result.message);
      return;
    }
    form.reset();
    toast.success("Vendedor criado e habilitado para acesso.");
    router.refresh();
  });

  return (
    <Card>
      <CardContent>
        <div className="mb-5 flex items-start gap-3">
          <span className="flex size-10 items-center justify-center rounded-xl bg-teal-50 text-brand"><UserPlus size={19} /></span>
          <div><h2 className="font-semibold text-slate-900">Adicionar vendedor</h2><p className="mt-1 text-sm text-slate-500">A conta será criada ativa com o perfil vendedor.</p></div>
        </div>
        <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2" noValidate>
          <div><FieldLabel htmlFor="displayName">Nome de exibição</FieldLabel><Input id="displayName" autoComplete="name" {...form.register("displayName")} />{form.formState.errors.displayName && <p className="mt-1 text-xs text-red-600">{form.formState.errors.displayName.message}</p>}</div>
          <div><FieldLabel htmlFor="email">E-mail de acesso</FieldLabel><Input id="email" type="email" autoComplete="email" {...form.register("email")} />{form.formState.errors.email && <p className="mt-1 text-xs text-red-600">{form.formState.errors.email.message}</p>}</div>
          <div><FieldLabel htmlFor="businessWhatsapp">WhatsApp comercial</FieldLabel><Input id="businessWhatsapp" type="tel" autoComplete="tel" placeholder="(11) 99999-9999" {...form.register("businessWhatsapp")} />{form.formState.errors.businessWhatsapp && <p className="mt-1 text-xs text-red-600">{form.formState.errors.businessWhatsapp.message}</p>}</div>
          <div><FieldLabel htmlFor="password">Senha temporária</FieldLabel><div className="relative"><Input id="password" type={showPassword ? "text" : "password"} autoComplete="new-password" className="pr-12" {...form.register("password")} /><button type="button" aria-label={showPassword ? "Ocultar senha" : "Mostrar senha"} aria-pressed={showPassword} onClick={() => setShowPassword((value) => !value)} className="absolute right-2 top-1/2 flex size-8 -translate-y-1/2 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100">{showPassword ? <EyeOff size={17} /> : <Eye size={17} />}</button></div>{form.formState.errors.password && <p className="mt-1 text-xs text-red-600">{form.formState.errors.password.message}</p>}</div>
          <div className="sm:col-span-2 sm:flex sm:justify-end"><Button type="submit" disabled={form.formState.isSubmitting}>{form.formState.isSubmitting ? <><LoaderCircle size={17} className="animate-spin" /> Criando...</> : "Criar vendedor"}</Button></div>
        </form>
      </CardContent>
    </Card>
  );
}
