import { z } from "zod";

export const loginSchema = z.object({
  email: z.string().trim().email("Informe um e-mail válido."),
  password: z.string().min(1, "Informe sua senha."),
});

export const createSellerSchema = z.object({
  displayName: z.string().trim().min(2, "Informe o nome do vendedor."),
  email: z.string().trim().email("Informe um e-mail válido."),
  businessWhatsapp: z.string().trim().min(1, "Informe o WhatsApp comercial."),
  password: z.string().min(1, "Informe uma senha temporária."),
});

export const profileAccessSchema = z.object({
  profileId: z.string().uuid("Usuário inválido."),
  role: z.enum(["admin", "vendedor"]),
  isActive: z.boolean(),
});

export type LoginInput = z.infer<typeof loginSchema>;
export type CreateSellerInput = z.infer<typeof createSellerSchema>;
export type ProfileAccessInput = z.infer<typeof profileAccessSchema>;
