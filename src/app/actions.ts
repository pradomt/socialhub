"use server";

import bcrypt from "bcryptjs";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/lib/db";
import { createSession, destroySession, requireUserId } from "@/lib/session";

export type FormState = { error?: string } | undefined;

const credentials = z.object({
  email: z.string().trim().toLowerCase().email("E-mail inválido"),
  password: z.string().min(8, "A senha precisa ter pelo menos 8 caracteres"),
});

export async function signup(_: FormState, form: FormData): Promise<FormState> {
  const parsed = credentials.extend({ name: z.string().trim().min(1, "Informe seu nome") }).safeParse({
    name: form.get("name"),
    email: form.get("email"),
    password: form.get("password"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { name, email, password } = parsed.data;

  // Uso próprio: depois da primeira conta, novos cadastros só com ALLOW_SIGNUP=1.
  if (process.env.ALLOW_SIGNUP !== "1" && (await db.user.count()) > 0) {
    return { error: "Os cadastros estão fechados neste SocialHub" };
  }

  if (await db.user.findUnique({ where: { email } })) {
    return { error: "Já existe uma conta com esse e-mail" };
  }
  const user = await db.user.create({
    data: { name, email, passwordHash: await bcrypt.hash(password, 12) },
  });
  await createSession(user.id);
  redirect("/dashboard");
}

export async function login(_: FormState, form: FormData): Promise<FormState> {
  const parsed = credentials.safeParse({ email: form.get("email"), password: form.get("password") });
  if (!parsed.success) return { error: "E-mail ou senha incorretos" };
  const user = await db.user.findUnique({ where: { email: parsed.data.email } });
  if (!user || !(await bcrypt.compare(parsed.data.password, user.passwordHash))) {
    return { error: "E-mail ou senha incorretos" };
  }
  await createSession(user.id);
  redirect("/dashboard");
}

export async function logout() {
  await destroySession();
  redirect("/login");
}

export async function createBrand(_: FormState, form: FormData): Promise<FormState> {
  const userId = await requireUserId();
  const name = z.string().trim().min(1).max(80).safeParse(form.get("name"));
  if (!name.success) return { error: "Informe o nome da marca" };
  const brand = await db.brand.create({
    data: { name: name.data, memberships: { create: { userId, role: "OWNER" } } },
  });
  redirect(`/dashboard/brands/${brand.id}`);
}
