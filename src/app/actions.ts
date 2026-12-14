"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { login, logout, SESSION_HOURS } from "@/lib/auth/core";
import { getDb } from "@/lib/db/client";
import { audit, setState } from "@/lib/domain/audit";
import { activeConfig, saveConfig, type StrategyConfig } from "@/lib/domain/config";
import { COOKIE, HOME, requireRole } from "@/lib/web";

export async function signIn(_: { error?: string }, form: FormData): Promise<{ error?: string }> {
  const result = await login(await getDb(), String(form.get("email") ?? ""), String(form.get("password") ?? "").slice(0, 200));
  if ("error" in result) return result;
  (await cookies()).set(COOKIE, result.token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_HOURS * 3600,
  });
  redirect(HOME[result.user.role]);
}

export async function signOut() {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (token) await logout(await getDb(), token);
  jar.delete(COOKIE);
  redirect("/login");
}

export async function setKillSwitch(form: FormData) {
  const { user, db } = await requireRole("karthik");
  const value = String(form.get("value"));
  if (!["off", "entries", "all"].includes(value)) return;
  await setState(db, "kill_switch", value);
  await audit(db, new Date(), user.email, "kill_switch", value);
  revalidatePath("/controls");
}

export async function setArmed(form: FormData) {
  const { user, db } = await requireRole("karthik");
  const arm = form.get("value") === "arm";
  if (arm && form.get("accept") !== "on") return;
  const config = await activeConfig(db);
  await setState(db, "armed", arm ? { at: new Date().toISOString(), configVersion: config.version } : null);
  await audit(db, new Date(), user.email, arm ? "pilot_armed" : "pilot_disarmed", `v${config.version}`);
  revalidatePath("/controls");
}

const EDITABLE = [
  "targetPositionPct", "maxPositionPct", "maxHoldingSessions", "minConfidence", "minCashReservePct", "maxNewPositionsPerDay",
  "maxQuoteAgeSeconds", "maxSpreadPct", "minPriceUsd", "maxNewsAgeHours", "exitLeadMinutes", "reportLeadMinutes", "maxAiCallsPerDay",
] as const;

export async function updateSettings(form: FormData) {
  const { user, db } = await requireRole("karthik");
  const { settings } = await activeConfig(db);
  const patch: Partial<StrategyConfig> = {};
  for (const key of EDITABLE) {
    const value = Number(form.get(key));
    if (form.get(key) !== null && form.get(key) !== "" && Number.isFinite(value) && value !== settings[key]) patch[key] = value;
  }
  if (!Object.keys(patch).length) return;
  try {
    const version = await saveConfig(db, patch, { by: user.email, reason: `dashboard: ${JSON.stringify(patch)}`, at: new Date() });
    await audit(db, new Date(), user.email, "config_changed", `v${version}`, patch);
  } catch {
    redirect("/controls?error=Rejected: a value is outside the permitted range.");
  }
  redirect("/controls?saved=1");
}
