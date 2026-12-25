"use client";

import { useState } from "react";
import {
  PHOTOS_SUPPLEMENTAIRES_MAX,
  echangerMarqueurs,
  retirerMarqueur,
  type PhotoArticle,
} from "@/lib/corps-article";
import { imageAcceptee } from "@/lib/images";
import { televerserPhoto } from "@/lib/televerser-photo";

/** Photo à la une, telle que l'éditeur la tient (photo 1). */
export interface PhotoUne {
  url: string;
  alt: string;
  legende: string;
  credit: string;
}

/**
 * Section « Photos supplémentaires » de l'éditeur (photos 2, 3 et 4).
 *
 * Chaque emplacement offre : aperçu, téléversement ou adresse, texte
 * alternatif, légende, crédit, déplacement ↑/↓, « Mettre à la une »,
 * « Placer dans le texte » et « Retirer ».
 *
 * La photo N porte le numéro (rang + 2) : la photo 1 est la photo à la une.
 * Quand l'ordre change, les repères « [photo N] » du corps sont mis à jour
 * en même temps, pour qu'une photo placée dans le texte reste la même.
 */
export default function PhotosSupplementaires({
  photos,
  setPhotos,
  setTexte,
  inserer,
  une,
  setUne,
  champ,
  toast,
}: {
  photos: PhotoArticle[];
  setPhotos: (p: PhotoArticle[]) => void;
  /** Modifie le corps de l'article (mise à jour des repères [photo N]) */
  setTexte: (f: (t: string) => string) => void;
  /** Insère un bloc à la position du curseur dans le corps */
  inserer: (bloc: string) => void;
  une: PhotoUne;
  setUne: (p: PhotoUne) => void;
  champ: string;
  toast: (message: string) => void;
}) {
  // Fichier choisi par emplacement, pas encore envoyé (clé = rang)
  const [fichiers, setFichiers] = useState<Record<number, File | null>>({});
  const [envoi, setEnvoi] = useState<number | null>(null);

  const modifier = (rang: number, champs: Partial<PhotoArticle>) =>
    setPhotos(photos.map((p, i) => (i === rang ? { ...p, ...champs } : p)));

  const ajouter = () => {
    if (photos.length >= PHOTOS_SUPPLEMENTAIRES_MAX) return;
    setPhotos([...photos, { url: "", alt: "", legende: "", credit: "" }]);
  };

  /** Échange deux photos et leurs repères dans le texte. */
  const deplacer = (rang: number, sens: -1 | 1) => {
    const cible = rang + sens;
    if (cible < 0 || cible >= photos.length) return;
    const copie = [...photos];
    [copie[rang], copie[cible]] = [copie[cible], copie[rang]];
    setPhotos(copie);
    setFichiers((f) => ({ ...f, [rang]: f[cible] ?? null, [cible]: f[rang] ?? null }));
    setTexte((t) => echangerMarqueurs(t, rang + 2, cible + 2));
  };

  /** Retire la photo ; son repère disparaît, les numéros suivants se décalent. */
  const retirer = (rang: number) => {
    if (!window.confirm(`Retirer la photo ${rang + 2} de cet article ? (le fichier reste dans la médiathèque)`)) return;
    setPhotos(photos.filter((_, i) => i !== rang));
    setFichiers((f) => {
      const suivant: Record<number, File | null> = {};
      Object.entries(f).forEach(([k, v]) => {
        const n = Number(k);
        if (n < rang) suivant[n] = v;
        else if (n > rang) suivant[n - 1] = v;
      });
      return suivant;
    });
    setTexte((t) => retirerMarqueur(t, rang + 2));
  };

  /** Échange cette photo avec la photo à la une (photo 1). */
  const mettreALaUne = (rang: number) => {
    const p = photos[rang];
    if (!p.url) return toast("Téléversez d’abord cette photo");
    const ancienne = une;
    setUne({ url: p.url, alt: p.alt, legende: p.legende ?? "", credit: p.credit ?? "" });
    if (ancienne.url.trim()) {
      // L'ancienne photo à la une prend la place (et le repère éventuel) de celle-ci
      modifier(rang, { url: ancienne.url, alt: ancienne.alt, legende: ancienne.legende, credit: ancienne.credit });
    } else {
      // Pas d'ancienne photo à la une : celle-ci quitte simplement la liste
      setPhotos(photos.filter((_, i) => i !== rang));
      setTexte((t) => retirerMarqueur(t, rang + 2));
    }
    toast("Photo mise à la une — enregistrez l’article pour conserver le changement");
  };

  const envoyer = async (rang: number) => {
    const fichier = fichiers[rang];
    if (!fichier) return toast("Choisissez d’abord un fichier image");
    setEnvoi(rang);
    const r = await televerserPhoto(fichier, {
      alt: photos[rang].alt,
      legende: photos[rang].legende,
      credit: photos[rang].credit,
    });
    setEnvoi(null);
    if (!r.ok) return toast(r.message);
    modifier(rang, r.photo);
    setFichiers((f) => ({ ...f, [rang]: null }));
    toast(`Photo ${rang + 2} téléversée — enregistrez l’article pour la conserver`);
  };

  return (
    <section className="rounded-[10px] border border-line bg-white p-5 space-y-4" aria-labelledby="titre-photos-sup">
      <div>
        <h2 id="titre-photos-sup" className="font-bold text-[15px]">Photos supplémentaires (2 à 4)</h2>
        <p className="text-[12.5px] text-muted mt-1">
          Jusqu’à 4 photos par article, photo à la une comprise. Une photo non placée dans le texte s’affiche en tête de l’article,
          dans une composition adaptée au nombre de photos. « Placer dans le texte » insère le repère [photo N] à l’emplacement du curseur.
        </p>
      </div>

      {photos.map((p, rang) => {
        const numero = rang + 2;
        const apercu = p.url && imageAcceptee(p.url.trim()) ? p.url.trim() : "";
        return (
          <fieldset key={rang} className="rounded-lg border border-line p-4 space-y-3">
            <legend className="px-1 text-[13px] font-bold">Photo {numero}</legend>
            {apercu && (
              <div className="overflow-hidden rounded-lg border border-line bg-soft">
                {/* Aperçu : l'image entière, sans recadrage */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={apercu} alt={p.alt || `Aperçu de la photo ${numero}`} className="max-h-48 w-full object-contain" />
              </div>
            )}
            <div>
              <label htmlFor={`photo-${numero}-alt`} className="block text-[12.5px] font-semibold mb-1">Texte alternatif * (description de l’image)</label>
              <input id={`photo-${numero}-alt`} maxLength={300} value={p.alt} onChange={(e) => modifier(rang, { alt: e.target.value })} className={champ} placeholder="Décrivez l’image pour l’accessibilité" />
            </div>
            <div className="grid sm:grid-cols-[1fr_auto] gap-2 items-end">
              <div>
                <label htmlFor={`photo-${numero}-fichier`} className="block text-[12.5px] font-semibold mb-1">Fichier (JPEG, PNG, WebP ou AVIF)</label>
                <input
                  id={`photo-${numero}-fichier`}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/avif"
                  onChange={(e) => setFichiers((f) => ({ ...f, [rang]: e.target.files?.[0] ?? null }))}
                  className="block w-full text-[12.5px]"
                />
              </div>
              <button
                type="button"
                onClick={() => void envoyer(rang)}
                disabled={!fichiers[rang] || envoi !== null}
                className="rounded-lg bg-ink px-3.5 py-2 text-[12.5px] font-bold text-white disabled:opacity-40"
              >
                {envoi === rang ? "Envoi…" : "Téléverser"}
              </button>
            </div>
            <div>
              <label htmlFor={`photo-${numero}-url`} className="block text-[12.5px] font-semibold mb-1">ou adresse de l’image</label>
              <input id={`photo-${numero}-url`} type="text" inputMode="url" maxLength={2048} value={p.url} onChange={(e) => modifier(rang, { url: e.target.value })} className={champ} placeholder="https://exemple.com/photo.jpg" />
            </div>
            <div className="grid sm:grid-cols-2 gap-2">
              <div>
                <label htmlFor={`photo-${numero}-legende`} className="block text-[12.5px] font-semibold mb-1">Légende</label>
                <input id={`photo-${numero}-legende`} maxLength={500} value={p.legende ?? ""} onChange={(e) => modifier(rang, { legende: e.target.value })} className={champ} placeholder="Légende sous la photo" />
              </div>
              <div>
                <label htmlFor={`photo-${numero}-credit`} className="block text-[12.5px] font-semibold mb-1">Crédit</label>
                <input id={`photo-${numero}-credit`} maxLength={200} value={p.credit ?? ""} onChange={(e) => modifier(rang, { credit: e.target.value })} className={champ} placeholder="Photographe, agence ou source autorisée" />
              </div>
            </div>
            <div className="flex flex-wrap gap-2 pt-1">
              <button type="button" onClick={() => deplacer(rang, -1)} disabled={rang === 0} aria-label={`Monter la photo ${numero}`} className="rounded-lg border border-line bg-white px-3 py-1.5 text-[12.5px] font-semibold disabled:opacity-40">↑ Monter</button>
              <button type="button" onClick={() => deplacer(rang, 1)} disabled={rang === photos.length - 1} aria-label={`Descendre la photo ${numero}`} className="rounded-lg border border-line bg-white px-3 py-1.5 text-[12.5px] font-semibold disabled:opacity-40">↓ Descendre</button>
              <button type="button" onClick={() => inserer(`[photo ${numero}]`)} className="rounded-lg border border-line bg-white px-3 py-1.5 text-[12.5px] font-semibold">Placer dans le texte</button>
              <button type="button" onClick={() => mettreALaUne(rang)} className="rounded-lg border border-line bg-white px-3 py-1.5 text-[12.5px] font-semibold">Mettre à la une</button>
              <button type="button" onClick={() => retirer(rang)} className="rounded-lg px-3 py-1.5 text-[12.5px] font-semibold text-red-700 hover:underline">Retirer</button>
            </div>
          </fieldset>
        );
      })}

      {photos.length < PHOTOS_SUPPLEMENTAIRES_MAX ? (
        <button type="button" onClick={ajouter} className="rounded-lg border border-dashed border-ink/40 px-3.5 py-2 text-[12.5px] font-semibold">
          + Ajouter la photo {photos.length + 2}
        </button>
      ) : (
        <p className="text-[12.5px] text-muted">Maximum atteint : 4 photos par article.</p>
      )}
    </section>
  );
}
