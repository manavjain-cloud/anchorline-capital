import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import type { Db } from "@/lib/db/client";

const scrypt = (password: string, salt: Buffer) =>
  new Promise<Buffer>((resolve, reject) => scryptCb(password, salt, 64, { N: 16384, r: 8, p: 1 }, (e, key) => (e ? reject(e) : resolve(key))));

export async function hashPassword(password: string): Promise<string> {
  if (password.length < 12) throw new Error("Passwords must be at least 12 characters.");
  const salt = randomBytes(16);
  return `scrypt:${salt.toString("base64")}:${(await scrypt(password, salt)).toString("base64")}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [kind, salt, hash] = stored.split(":");
  if (kind !== "scrypt" || !salt || !hash) return false;
  const expected = Buffer.from(hash, "base64");
  const actual = await scrypt(password, Buffer.from(salt, "base64"));
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

/** Constant-time comparison for shared secrets; hashing first equalises the lengths. */
export function secretMatches(given: string, expected: string): boolean {
  if (!expected || expected.length < 32) return false;
  const h = (s: string) => createHash("sha256").update(s).digest();
  return timingSafeEqual(h(given), h(expected));
}

const tokenHash = (token: string) => createHash("sha256").update(token).digest("hex");

export interface User {
  id: number;
  email: string;
  role: "karthik" | "owner" | "family";
  familyId: number | null;
}

const WINDOW_MS = 15 * 60_000;
const MAX_ATTEMPTS = 8;
export const SESSION_HOURS = 12;

export async function login(db: Db, email: string, password: string, now = new Date()): Promise<{ token: string; user: User } | { error: string }> {
  const key = email.trim().toLowerCase().slice(0, 200);
  const [{ count }] = await db.query("select count(*)::int as count from login_attempts where key=$1 and at > $2", [key, new Date(now.getTime() - WINDOW_MS)]);
  if (count >= MAX_ATTEMPTS) return { error: "Too many attempts. Try again in 15 minutes." };
  const [row] = await db.query("select * from users where email=$1 and active", [key]);
  if (!row || !(await verifyPassword(password, row.password_hash))) {
    await db.query("insert into login_attempts (key, at) values ($1,$2)", [key, now]);
    return { error: "Email or password is incorrect." };
  }
  const token = randomBytes(32).toString("base64url");
  await db.query("insert into sessions (token_hash, user_id, expires_at) values ($1,$2,$3)", [tokenHash(token), row.id, new Date(now.getTime() + SESSION_HOURS * 36e5)]);
  return { token, user: { id: row.id, email: row.email, role: row.role, familyId: row.family_id } };
}

export async function userForToken(db: Db, token: string | undefined, now = new Date()): Promise<User | null> {
  if (!token) return null;
  const [row] = await db.query(
    "select u.id, u.email, u.role, u.family_id from sessions s join users u on u.id = s.user_id where s.token_hash=$1 and s.expires_at > $2 and u.active",
    [tokenHash(token), now],
  );
  return row ? { id: row.id, email: row.email, role: row.role, familyId: row.family_id } : null;
}

export async function logout(db: Db, token: string) {
  await db.query("delete from sessions where token_hash=$1", [tokenHash(token)]);
}

export async function createUser(db: Db, email: string, password: string, role: User["role"], familyId: number | null) {
  if (role === "family" && !(familyId && familyId >= 1 && familyId <= 14)) throw new Error("A family user needs a family id from 1 to 14.");
  const hash = await hashPassword(password);
  await db.query(
    `insert into users (email, password_hash, role, family_id) values ($1,$2,$3,$4)
     on conflict (email) do update set password_hash=$2, role=$3, family_id=$4, active=true`,
    [email.trim().toLowerCase(), hash, role, role === "family" ? familyId : null],
  );
  await db.query("delete from sessions where user_id = (select id from users where email=$1)", [email.trim().toLowerCase()]);
}
