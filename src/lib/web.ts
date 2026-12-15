import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { userForToken, type User } from "@/lib/auth/core";
import { getDb } from "@/lib/db/client";

export const COOKIE = "al_session";
export const HOME: Record<User["role"], string> = { karthik: "/dashboard", owner: "/owner", family: "/family" };

export async function currentUser(): Promise<User | null> {
  return userForToken(await getDb(), (await cookies()).get(COOKIE)?.value);
}

/** Every protected page and action calls this on the server. */
export async function requireRole(...roles: User["role"][]) {
  const user = await currentUser();
  if (!user) redirect("/login");
  if (!roles.includes(user.role)) redirect(HOME[user.role]);
  return { user, db: await getDb() };
}

/**
 * Read-only pages are open to anyone with the address. A signed-in user still sees only the pages of
 * their role. Anything that changes the system, or shows email addresses, uses requireRole instead.
 */
export async function viewer(...roles: User["role"][]) {
  const user = await currentUser();
  if (user && !roles.includes(user.role)) redirect(HOME[user.role]);
  return { user, db: await getDb() };
}

export const money = (n: number | null | undefined) =>
  n === null || n === undefined ? "Unknown" : `${n < 0 ? "-" : ""}$${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const percent = (n: number | null | undefined) => (n === null || n === undefined ? "Unknown" : `${n >= 0 ? "+" : ""}${n.toFixed(2)}%`);

export const when = (d: Date | string | null | undefined) =>
  d
    ? `${new Intl.DateTimeFormat("en-GB", { timeZone: process.env.DISPLAY_TIMEZONE ?? "Asia/Kolkata", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(d))} IST`
    : "Never";
