// =====================================================================
// INTÉGRATION + UNITÉ — module4 « Médias » (F-24, F-27) :
//   · validation type/taille/alt (unit, sans base)
//   · upload réel : compression WebP + miniature + enregistrement BDD
//   · refus : anonyme, alt absent, format interdit, fichier corrompu
// =====================================================================
import fs from "node:fs/promises";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import sharp from "sharp";
import { SignJWT } from "jose";
import { GET as listeGET, POST as uploadPOST } from "../../src/app/api/media/route";
import { schemaMetaMedia, verifierFichier } from "../../src/lib/server/media";
import { superQ } from "../helpers/db";
import { creerCast, type Cast } from "../helpers/fixtures";

process.env.DATABASE_URL = "postgres://postgres@127.0.0.1:5433/destinees30_test";
process.env.SUPABASE_JWT_SECRET = "test-jwt-secret-api";
const DOSSIER_TEST = path.join(process.cwd(), ".tmp-media-test");
process.env.MEDIA_LOCAL_DIR = DOSSIER_TEST;

const DB = "destinees30_test";

async function jeton(sub: string): Promise<string> {
  return new SignJWT({ role: "authenticated" })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(sub)
    .setIssuedAt()
    .setExpirationTime("1h")
    .sign(new TextEncoder().encode("test-jwt-secret-api"));
}

/** Buffer → ArrayBuffer « propre » (typage TS strict des BlobPart). */
function partie(b: Buffer): ArrayBuffer {
  return Uint8Array.from(b).buffer as ArrayBuffer;
}

function corpsUpload(
  fichier: File,
  meta: { alt?: string; legende?: string; credit?: string } = {},
): FormData {
  const fd = new FormData();
  fd.append("fichier", fichier);
  if (meta.alt !== undefined) fd.append("alt", meta.alt);
  if (meta.legende !== undefined) fd.append("legende", meta.legende);
  if (meta.credit !== undefined) fd.append("credit", meta.credit);
  return fd;
}

function requeteUpload(fd: FormData, token?: string): Request {
  const headers = new Headers();
  if (token) headers.set("authorization", `Bearer ${token}`);
  return new Request("http://test.local/api/media", { method: "POST", headers, body: fd });
}

describe("validation unitaire (sans stockage)", () => {
  it("formats interdits et tailles refusées", () => {
    expect(verifierFichier({ type: "image/gif", taille: 1000 })).toContain("format non autorisé");
    expect(verifierFichier({ type: "application/pdf", taille: 1000 })).toContain("format non autorisé");
    expect(verifierFichier({ type: "image/png", taille: 0 })).toContain("fichier vide");
    expect(verifierFichier({ type: "image/png", taille: 11 * 1024 * 1024 })).toContain("10 Mo");
    expect(verifierFichier({ type: "image/webp", taille: 500_000 })).toBeNull();
    expect(verifierFichier({ type: "image/jpeg", taille: 1 })).toBeNull();
  });

  it("alt obligatoire (F-24)", () => {
    expect(schemaMetaMedia.safeParse({ alt: "Photo de la ville" }).success).toBe(true);
    expect(schemaMetaMedia.safeParse({}).success).toBe(false); // alt absent
    expect(schemaMetaMedia.safeParse({ alt: "ab" }).success).toBe(false); // trop court
    expect(schemaMetaMedia.safeParse({ alt: "  Photo  ", legende: "Légende", credit: "Crédit" }).success).toBe(
      true,
    );
  });
});

describe("API /api/media", () => {
  let cast: Cast;
  let tokJ1: string;
  let png: Buffer;

  beforeAll(async () => {
    cast = await creerCast(DB);
    tokJ1 = await jeton(cast.j1.id);
    png = await sharp({
      create: { width: 900, height: 700, channels: 3, background: { r: 208, g: 15, b: 32 } },
    })
      .png()
      .toBuffer();
    await fs.rm(DOSSIER_TEST, { recursive: true, force: true });
  });

  afterAll(async () => {
    await fs.rm(DOSSIER_TEST, { recursive: true, force: true });
  });

  it("upload anonyme refusé (401)", async () => {
    const fd = corpsUpload(new File([partie(png)], "x.png", { type: "image/png" }), { alt: "Photo test" });
    const rep = await uploadPOST(requeteUpload(fd));
    expect(rep.status).toBe(401);
  });

  it("alt absent →400 (détail du champ)", async () => {
    const fd = corpsUpload(new File([partie(png)], "x.png", { type: "image/png" }));
    const rep = await uploadPOST(requeteUpload(fd, tokJ1));
    expect(rep.status).toBe(400);
    const detail = await rep.json();
    expect(detail.champs?.some((c: { champ: string }) => c.champ === "alt")).toBe(true);
  });

  it("format interdit →400", async () => {
    const gif = Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64");
    const fd = corpsUpload(new File([partie(gif)], "x.gif", { type: "image/gif" }), { alt: "Image gif test" });
    const rep = await uploadPOST(requeteUpload(fd, tokJ1));
    expect(rep.status).toBe(400);
    expect((await rep.json()).erreur).toContain("format non autorisé");
  });

  it("fichier corrompu (mime piégé) →400", async () => {
    const fd = corpsUpload(new File([partie(Buffer.alloc(2048, 7))], "piège.png", { type: "image/png" }), {
      alt: "Fichier piégé test",
    });
    const rep = await uploadPOST(requeteUpload(fd, tokJ1));
    expect(rep.status).toBe(400);
    expect((await rep.json()).erreur).toContain("image illisible");
  });

  it("upload valide : compression + miniature + enregistrement", async () => {
    const fd = corpsUpload(new File([partie(png)], "photo.png", { type: "image/png" }), {
      alt: "Photo de test de la une",
      legende: "Légende de test",
      credit: "Photo : Rédaction",
    });
    const rep = await uploadPOST(requeteUpload(fd, tokJ1));
    expect(rep.status).toBe(201);
    const { media } = await rep.json();

    // champs attendus
    expect(media.alt).toBe("Photo de test de la une");
    expect(media.legende).toBe("Légende de test");
    expect(media.credit).toBe("Photo : Rédaction");
    expect(media.url).toContain("/uploads/medias/");
    expect(media.miniature).toContain("/thumbs/");
    expect(media.taille_octets).toBeLessThan(png.length); // compressé
    expect(media.largeur).toBe(900); //900 <1600 : pas d'agrandissement

    // fichiers réellement écrits (stockage local)
    const principal = await fs.readFile(path.join(DOSSIER_TEST, media.chemin));
    expect(principal.length).toBe(media.taille_octets);
    const mini = await fs.readFile(path.join(DOSSIER_TEST, "thumbs", path.basename(media.chemin)));
    expect(mini.length).toBeGreaterThan(0);

    // ligne en base
    const rows = await superQ<{ alt: string; mime_type: string }>(
      DB,
      `SELECT alt, mime_type FROM medias WHERE chemin = $1`,
      [media.chemin],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].mime_type).toBe("image/webp");

    // la miniature est bien plus petite que l'image principale
    expect(mini.length).toBeLessThan(principal.length);
  });

  it("bibliothèque : liste réservée aux connectés", async () => {
    const anonyme = await listeGET(new Request("http://test.local/api/media"));
    expect(anonyme.status).toBe(401);

    const connecte = await listeGET(
      new Request("http://test.local/api/media", {
        headers: { authorization: `Bearer ${tokJ1}` },
      }),
    );
    expect(connecte.status).toBe(200);
    const data = await connecte.json();
    expect(data.medias.length).toBeGreaterThanOrEqual(1);
    expect(data.medias[0].url).toContain("/uploads/medias/");
  });
});
