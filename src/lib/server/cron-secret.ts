// Secret des crons (/api/cron/*) : comparaison en temps constant.
import { timingSafeEqual } from "node:crypto";

export function secretCronValide(requete: Request): boolean {
  const attendu = process.env.CRON_SECRET;
  if (!attendu) return false;
  const fourni = requete.headers.get("x-cron-secret") ?? "";
  const a = Buffer.from(attendu);
  const b = Buffer.from(fourni);
  return a.length === b.length && timingSafeEqual(a, b);
}
