export interface Allocation {
  familyId: number;
  name: string;
  sharePct: number;
}

/** Family views stay disabled unless exactly 14 verified shares total 100%. */
export function validateAllocations(rows: Allocation[]): { ok: boolean; problem?: string } {
  if (rows.length !== 14) return { ok: false, problem: `expected 14 families, got ${rows.length}` };
  if (new Set(rows.map((r) => r.familyId)).size !== 14 || rows.some((r) => !Number.isInteger(r.familyId) || r.familyId < 1 || r.familyId > 14))
    return { ok: false, problem: "family ids must be 1 to 14, each once" };
  if (rows.some((r) => !(r.sharePct > 0) || !r.name.trim())) return { ok: false, problem: "every family needs a name and a positive share" };
  const total = rows.reduce((s, r) => s + r.sharePct, 0);
  if (Math.abs(total - 100) > 0.001) return { ok: false, problem: `shares total ${total.toFixed(4)}%, not 100%` };
  return { ok: true };
}
