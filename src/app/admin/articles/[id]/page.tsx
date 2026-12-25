"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { appelAPI, getSession, getToken } from "@/lib/client-api";
import { estDirecteur, peutPublier, STATUT_LABEL } from "@/lib/store";
import { supprimerArticle } from "@/lib/suppression-article";
import { useToast } from "@/components/Toast";
import type { Rubrique, Session, StatutArticle } from "@/lib/types";
import { imageAcceptee } from "@/lib/images";
import { metaDe, photosDe, versDoc, versTexte, type PhotoArticle } from "@/lib/corps-article";
import InsertionCitation from "./InsertionCitation";
import PhotosSupplementaires from "./PhotosSupplementaires";

type ArticleEditeur = {
  slug: string;
  titre: string;
  chapo: string;
  contenu: unknown;
  rubrique_slug: string;
  type: "fait" | "opinion" | "analyse";
  statut: StatutArticle;
  meta_description?: string | null;
  image_url?: string | null;
  image_alt?: string | null;
  legende?: string | null;
  credit?: string | null;
  urgent: boolean;
};

// Conversion corps ↔ zone de texte : module partagé src/lib/corps-article.ts
// (paragraphes, citations « > … », repères « [photo N] »), le même que l'API.

/** Éditeur d'article — chargement et enregistrement RÉELS (API). */
export default function EditeurArticlePage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const toast = useToast();

  const [session, setSessionState] = useState<Session | null>(null);
  const [titre, setTitre] = useState("");
  const [chapeau, setChapeau] = useState("");
  const [contenu, setContenu] = useState("");
  const [rubrique, setRubrique] = useState("");
  const [rubriques, setRubriques] = useState<Rubrique[]>([]);
  const [type, setType] = useState("fait");
  const [meta, setMeta] = useState("");
  const [imageUrl, setImageUrl] = useState("");
  const [imageAlt, setImageAlt] = useState("");
  const [imageLegende, setImageLegende] = useState("");
  const [imageCredit, setImageCredit] = useState("");
  const [fichierImage, setFichierImage] = useState<File | null>(null);
  const [uploadEnCours, setUploadEnCours] = useState(false);
  // Photos 2 à 4 (la photo 1 est la photo à la une)
  const [photos, setPhotos] = useState<PhotoArticle[]>([]);
  // Tribune / opinion signée : nom et fonction de l'auteur, localisation éditoriale
  const [signatureNom, setSignatureNom] = useState("");
  const [signatureFonction, setSignatureFonction] = useState("");
  const [lieu, setLieu] = useState("");
  // Zone de texte du corps : sert à insérer citations et photos à l'emplacement du curseur
  const zoneCorps = useRef<HTMLTextAreaElement>(null);
  // Dernière position du curseur dans le corps : un clic sur un bouton
  // (« Insérer une citation », « Placer dans le texte ») fait perdre le focus
  // à la zone de texte, on garde donc la position à chaque déplacement.
  const curseur = useRef<number | null>(null);
  const [urgence, setUrgence] = useState(false);
  const [statut, setStatutLocal] = useState<StatutArticle>("brouillon");
  const [charge, setCharge] = useState(false);
  const [introuvable, setIntrouvable] = useState(false);
  const [enCours, setEnCours] = useState(false);

  const charger = useCallback(async () => {
    const [art, rubs] = await Promise.all([
      appelAPI<{ article: ArticleEditeur }>(`/api/articles/${params.id}`, {}, false),
      fetch("/api/rubriques").then((r) => r.json()) as Promise<{ rubriques?: Rubrique[] }>,
    ]);
    setRubriques(rubs.rubriques ?? []);
    if (!art.ok) {
      setIntrouvable(true);
      setCharge(true);
      return;
    }
    const a = art.corps.article;
    setTitre(a.titre);
    setChapeau(a.chapo);
    setContenu(versTexte(a.contenu));
    setPhotos(photosDe(a.contenu).map((p) => ({ ...p, legende: p.legende ?? "", credit: p.credit ?? "" })));
    const meta = metaDe(a.contenu);
    setSignatureNom(meta.signature?.nom ?? "");
    setSignatureFonction(meta.signature?.fonction ?? "");
    setLieu(meta.lieu ?? "");
    setRubrique(a.rubrique_slug);
    setType(a.type);
    setMeta(a.meta_description ?? "");
    setImageUrl(a.image_url ?? "");
    setImageAlt(a.image_alt ?? (a.image_url ? a.titre : ""));
    setImageLegende(a.legende ?? "");
    setImageCredit(a.credit ?? "");
    setUrgence(a.urgent);
    setStatutLocal(a.statut);
    setCharge(true);
  }, [params.id]);

  useEffect(() => {
    setSessionState(getSession());
    void charger();
  }, [charger]);

  /** Envoie le fichier choisi à /api/media. Renvoie la photo enregistrée, ou null en cas d'échec
   *  (le message d'erreur est déjà affiché). Appelée par le bouton « Téléverser », et
   *  automatiquement avant d'enregistrer ou de publier : un fichier choisi n'est plus jamais perdu. */
  const televerserImage = async (): Promise<{ url: string; alt: string; legende: string; credit: string } | null> => {
    if (!fichierImage) {
      toast.show("Choisissez d’abord un fichier image");
      return null;
    }
    if (imageAlt.trim().length < 3) {
      toast.show("Le texte alternatif de l’image est obligatoire (3 caractères minimum)");
      return null;
    }
    setUploadEnCours(true);
    try {
      const form = new FormData();
      form.append("fichier", fichierImage);
      form.append("alt", imageAlt.trim());
      if (imageLegende.trim()) form.append("legende", imageLegende.trim());
      if (imageCredit.trim()) form.append("credit", imageCredit.trim());
      const token = getToken();
      const reponse = await fetch("/api/media", {
        method: "POST",
        headers: token ? { authorization: `Bearer ${token}` } : {},
        body: form,
      });
      const corps = await reponse.json().catch(() => ({}));
      if (!reponse.ok) {
        toast.show(typeof corps.erreur === "string" ? corps.erreur : `Échec du téléversement (${reponse.status})`);
        return null;
      }
      const photo = {
        url: corps.media.url as string,
        alt: corps.media.alt as string,
        legende: (corps.media.legende ?? imageLegende) as string,
        credit: (corps.media.credit ?? imageCredit) as string,
      };
      setImageUrl(photo.url);
      setImageAlt(photo.alt);
      setImageLegende(photo.legende);
      setImageCredit(photo.credit);
      setFichierImage(null);
      toast.show("Image téléversée — enregistrez l’article pour conserver la photo");
      return photo;
    } catch {
      toast.show("Réseau indisponible pendant le téléversement");
      return null;
    } finally {
      setUploadEnCours(false);
    }
  };

  const donneesImage = async () => {
    // Fichier choisi mais pas encore envoyé : on l'envoie maintenant, puis on utilise son adresse
    if (fichierImage) {
      const photo = await televerserImage();
      if (!photo) return null; // échec : rien n'est enregistré, le message est affiché
      return { image_url: photo.url, image_alt: photo.alt, legende: photo.legende.trim() || null, credit: photo.credit.trim() || null };
    }
    if (imageUrl.trim() && imageAlt.trim().length < 3) {
      toast.show("Ajoutez un texte alternatif d’au moins 3 caractères pour l’image");
      return null;
    }
    // Même règle que l'API : URL HTTP(S) ou chemin du site (« /Assets/… »)
    if (imageUrl.trim() && !imageAcceptee(imageUrl.trim())) {
      toast.show("L’image doit être une adresse http(s):// ou un chemin du site commençant par /");
      return null;
    }
    return {
      image_url: imageUrl.trim() || null,
      image_alt: imageAlt.trim() || null,
      legende: imageLegende.trim() || null,
      credit: imageCredit.trim() || null,
    };
  };

  /**
   * Insère un bloc (citation, repère de photo) à la position du curseur dans le
   * corps, séparé du texte voisin par une ligne vide (= un paragraphe à part).
   * Si le curseur n'a jamais été placé dans la zone, le bloc est ajouté à la fin.
   */
  const insererDansCorps = (bloc: string) => {
    const pos = curseur.current;
    setContenu((t) => {
      const i = pos === null ? t.length : Math.min(pos, t.length);
      const avant = t.slice(0, i).replace(/\s+$/, "");
      const apres = t.slice(i).replace(/^\s+/, "");
      // Curseur replacé juste après le bloc inséré (insertions successives dans l'ordre)
      curseur.current = (avant ? avant.length + 2 : 0) + bloc.length;
      return [avant, bloc, apres].filter(Boolean).join("\n\n");
    });
  };

  /** Photos 2 à 4 prêtes à enregistrer, ou null si l'une est incomplète (message affiché). */
  const photosValides = (): PhotoArticle[] | null => {
    const remplies = photos.filter((p) => p.url.trim());
    for (const [i, p] of photos.entries()) {
      const n = i + 2;
      if (!p.url.trim()) {
        if (p.alt.trim() || p.legende?.trim() || p.credit?.trim()) {
          toast.show(`Photo ${n} : téléversez le fichier ou indiquez son adresse (ou retirez-la)`);
          return null;
        }
        continue;
      }
      if (!imageAcceptee(p.url.trim())) {
        toast.show(`Photo ${n} : l’image doit être une adresse http(s):// ou un chemin du site commençant par /`);
        return null;
      }
      if (p.alt.trim().length < 3) {
        toast.show(`Photo ${n} : ajoutez un texte alternatif d’au moins 3 caractères`);
        return null;
      }
    }
    // Un emplacement vide au milieu décalerait les numéros : on refuse plutôt que de deviner
    const premierVide = photos.findIndex((p) => !p.url.trim());
    if (premierVide !== -1 && photos.slice(premierVide).some((p) => p.url.trim())) {
      toast.show("Retirez l’emplacement photo vide avant d’enregistrer");
      return null;
    }
    return remplies;
  };

  /** Mêmes limites que le formulaire de création et que l'API (titre 3-200, chapô 10-500). */
  const champsValides = (): boolean => {
    if (titre.trim().length < 3) {
      toast.show("Le titre doit contenir au moins 3 caractères");
      return false;
    }
    if (chapeau.trim().length < 10) {
      toast.show("Le chapô doit contenir au moins 10 caractères");
      return false;
    }
    return true;
  };

  /** Données envoyées à l'API à chaque enregistrement (brouillon, relecture ou publication). */
  const corpsArticle = (
    image: NonNullable<Awaited<ReturnType<typeof donneesImage>>>,
    supplementaires: PhotoArticle[],
  ) => ({
    titre: titre.trim(),
    chapo: chapeau.trim(),
    contenu: versDoc(contenu, supplementaires, {
      signature: signatureNom.trim() ? { nom: signatureNom.trim(), fonction: signatureFonction.trim() || undefined } : undefined,
      lieu: lieu.trim() || undefined,
    }),
    rubrique,
    type,
    urgent: urgence,
    meta_description: meta.trim() || undefined,
    ...image,
  });

  const enregistrer = async (soumettre = false) => {
    if (!champsValides()) return;
    const supplementaires = photosValides();
    if (!supplementaires) return;
    const image = await donneesImage();
    if (!image) return;
    setEnCours(true);
    try {
      const maj = await appelAPI(`/api/articles/${params.id}`, {
        method: "PATCH",
        corps: corpsArticle(image, supplementaires),
      }, false);
      if (!maj.ok) return toast.show(maj.message);

      if (soumettre) {
        const wf = await appelAPI(`/api/articles/${params.id}/workflow`, {
          method: "POST",
          corps: { action: "soumettre" },
        }, false);
        if (!wf.ok) return toast.show(wf.message);
        toast.show("Enregistré — soumis en relecture");
      } else {
        toast.show("Enregistré — brouillon à jour");
      }
      await charger();
    } finally {
      setEnCours(false);
    }
  };

  const publier = async () => {
    if (!champsValides()) return;
    // Pas de publication à vide
    if (!contenu.trim()) {
      toast.show("Rédigez le corps de l’article avant de le publier");
      return;
    }
    // Publication définitive + notification aux abonnés : confirmation explicite (avant tout envoi)
    if (!window.confirm("Publier cet article ? Il sera visible de tous et les abonnés seront notifiés.")) return;
    const supplementaires = photosValides();
    if (!supplementaires) return;
    const image = await donneesImage();
    if (!image) return;
    setEnCours(true);
    try {
      //1. enregistrer l'état courant
      const maj = await appelAPI(`/api/articles/${params.id}`, {
        method: "PATCH",
        corps: corpsArticle(image, supplementaires),
      }, false);
      if (!maj.ok) return toast.show(maj.message);

      //2. si brouillon → soumettre d'abord (règle de la base)
      if (statut === "brouillon") {
        const wf = await appelAPI(`/api/articles/${params.id}/workflow`, {
          method: "POST",
          corps: { action: "soumettre" },
        }, false);
        if (!wf.ok) return toast.show(wf.message);
      }
      //3. publier (direction — le serveur re-vérifie le rôle)
      const pub = await appelAPI(`/api/articles/${params.id}/workflow`, {
        method: "POST",
        corps: { action: "publier" },
      }, false);
      if (!pub.ok) return toast.show(pub.message);
      toast.show("Article publié 🎉");
      await charger();
    } finally {
      setEnCours(false);
    }
  };

  if (introuvable) {
    return (
      <div className="bg-white border border-line rounded-lg p-8 text-center">
        <p className="display text-lg mb-2">Article introuvable</p>
        <p className="text-muted text-[14px] mb-4">
          Il a peut-être été supprimé ou n&apos;est pas visible avec votre rôle.
        </p>
        <Link href="/admin/articles" className="btn-sm bg-brand text-white font-bold px-5 py-2.5">
          ← Retour à la liste
        </Link>
      </div>
    );
  }

  if (!charge) return <p className="text-muted">Chargement…</p>;

  const autorisePublier = peutPublier(session?.role);
  const autoriseSupprimer = estDirecteur(session?.role);

  /** Suppression définitive (directeur général) puis retour à la liste */
  const supprimer = async () => {
    setEnCours(true);
    try {
      if (await supprimerArticle({ slug: params.id, titre: titre || params.id, statut }, toast.show)) {
        router.push("/admin/articles");
      }
    } finally {
      setEnCours(false);
    }
  };
  const champ = "w-full border border-line rounded-lg px-3.5 py-2.5 text-sm outline-none focus:border-brand-blue focus:shadow-[0_0_0_3px_rgba(1,81,210,.15)] transition bg-white";

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <div>
          <h1 className="display text-2xl">Éditeur d&apos;article</h1>
          <p className="text-muted text-[14px]">
            Statut actuel : <strong>{STATUT_LABEL[statut]}</strong>
          </p>
        </div>
        <Link href="/admin/articles" className="text-[14px] text-brand font-semibold hover:underline">
          ← Retour à la liste
        </Link>
      </div>

      <div className="grid lg:grid-cols-[minmax(0,1fr)_260px] gap-5">
        <div className="space-y-4">
          <div>
            <label htmlFor="titre" className="block text-[13.5px] font-semibold mb-1.5">Titre *</label>
            <input id="titre" maxLength={200} value={titre} onChange={(e) => setTitre(e.target.value)} className={champ} placeholder="Titre de l'article" />
          </div>
          <div>
            <label htmlFor="chapo" className="block text-[13.5px] font-semibold mb-1.5">Chapô (résumé affiché) *</label>
            <textarea id="chapo" maxLength={500} value={chapeau} onChange={(e) => setChapeau(e.target.value)} rows={3} className={champ} placeholder="Une ou deux phrases d'accroche (10 à 500 caractères)" />
            <p className="mt-1 text-right text-[11px] text-muted">{chapeau.length}/500</p>
          </div>
          <div>
            <label htmlFor="contenu" className="block text-[13.5px] font-semibold mb-1.5">Corps de l&apos;article (obligatoire pour publier)</label>
            <div className="mb-2">
              <InsertionCitation inserer={insererDansCorps} champ={champ} />
            </div>
            <textarea
              id="contenu"
              ref={zoneCorps}
              value={contenu}
              onSelect={(e) => { curseur.current = e.currentTarget.selectionStart; }}
              onChange={(e) => setContenu(e.target.value)}
              rows={14}
              className={`${champ} leading-6`}
              placeholder={"Paragraphes séparés par une ligne vide…\n\nPremier paragraphe.\n\nSecond paragraphe."}
            />
            <p className="text-[12px] text-muted mt-1">
              {contenu.split(/\s+/).filter(Boolean).length} mots · Citation encadrée : bouton « Insérer une citation », ou paragraphe dont chaque ligne commence par « &gt; » (dernière ligne facultative « &gt; — Nom, fonction »). « [photo 2] » place la photo 2 à cet endroit. « ## Texte » : intertitre · lignes « - … » : liste à puces · « --- » : séparation entre deux parties · « **Texte** » : texte en exergue.
            </p>
          </div>
          <section className="rounded-xl border border-line bg-white p-4 space-y-3">
            <div>
              <h2 className="font-bold text-[15px]">Photo à la une</h2>
              <p className="mt-1 text-xs text-muted">Choisissez un fichier local (JPEG, PNG, WebP ou AVIF, 10 Mo max) ou collez une URL publique HTTP/HTTPS.</p>
            </div>
            {imageUrl && (
              <div className="overflow-hidden rounded-lg border border-line bg-soft">
                {/* Preview saisie par l’éditeur ; l’image finale est servie via SafeImage côté public. */}
                <img src={imageUrl} alt={imageAlt || titre || "Aperçu de la photo"} className="max-h-64 w-full object-contain" />
              </div>
            )}
            <div>
              <label htmlFor="image-url" className="block text-[13px] font-semibold mb-1">Adresse de l’image (URL ou chemin du site)</label>
              <input id="image-url" type="text" inputMode="url" maxLength={2048} value={imageUrl} onChange={(e) => setImageUrl(e.target.value)} className={champ} placeholder="https://exemple.com/photo.jpg" />
            </div>
            <div className="grid sm:grid-cols-[minmax(0,1fr)_auto] gap-2 items-end">
              <div>
                <label htmlFor="image-fichier" className="block text-[13px] font-semibold mb-1">Fichier local</label>
                <input id="image-fichier" type="file" accept="image/jpeg,image/png,image/webp,image/avif" onChange={(e) => setFichierImage(e.target.files?.[0] ?? null)} className="block w-full text-xs text-muted file:mr-3 file:rounded-lg file:border-0 file:bg-[#f1f3f5] file:px-3 file:py-2 file:font-semibold" />
              </div>
              <button type="button" onClick={() => void televerserImage()} disabled={!fichierImage || uploadEnCours || enCours} className="rounded-lg bg-marine px-4 py-2.5 text-xs font-bold text-white disabled:opacity-50">
                {uploadEnCours ? "Téléversement…" : "Téléverser"}
              </button>
            </div>
            {imageUrl && <button type="button" onClick={() => { setImageUrl(""); setImageAlt(""); setImageLegende(""); setImageCredit(""); }} className="text-xs font-semibold text-red-700 hover:underline">Retirer la photo</button>}
            <div>
              <label htmlFor="image-alt" className="block text-[13px] font-semibold mb-1">Texte alternatif * (3 caractères minimum)</label>
              <input id="image-alt" maxLength={300} value={imageAlt} onChange={(e) => setImageAlt(e.target.value)} className={champ} placeholder="Décrivez l’image pour l’accessibilité" />
            </div>
            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="image-legende" className="block text-[13px] font-semibold mb-1">Légende (facultatif)</label>
                <input id="image-legende" maxLength={500} value={imageLegende} onChange={(e) => setImageLegende(e.target.value)} className={champ} placeholder="Légende sous la photo" />
              </div>
              <div>
                <label htmlFor="image-credit" className="block text-[13px] font-semibold mb-1">Crédit / source photo</label>
                <input id="image-credit" maxLength={200} value={imageCredit} onChange={(e) => setImageCredit(e.target.value)} className={champ} placeholder="Photographe, agence ou source autorisée" />
              </div>
            </div>
            <p className="text-[11px] leading-5 text-muted">Utilisez une image dont vous avez le droit de publication et indiquez son crédit ou sa source.</p>
          </section>
          <section className="rounded-[10px] border border-line bg-white p-5 space-y-3" aria-labelledby="titre-signature">
            <div>
              <h2 id="titre-signature" className="font-bold text-[15px]">Signature (tribune, opinion)</h2>
              <p className="text-[12.5px] text-muted mt-1">
                Tout article est signé « By Rédaction ». Le nom saisi ici n’apparaît que pour une tribune (type « Opinion ») : il remplace alors « Rédaction » et la signature s’affiche à la fin du texte.
              </p>
            </div>
            <div className="grid sm:grid-cols-3 gap-2">
              <div>
                <label htmlFor="signature-nom" className="block text-[12.5px] font-semibold mb-1">Nom de l’auteur</label>
                <input id="signature-nom" maxLength={120} value={signatureNom} onChange={(e) => setSignatureNom(e.target.value)} className={champ} placeholder="Ex. Prince Kinana" />
              </div>
              <div>
                <label htmlFor="signature-fonction" className="block text-[12.5px] font-semibold mb-1">Fonction</label>
                <input id="signature-fonction" maxLength={160} value={signatureFonction} onChange={(e) => setSignatureFonction(e.target.value)} className={champ} placeholder="Ex. Président du MND" />
              </div>
              <div>
                <label htmlFor="lieu" className="block text-[12.5px] font-semibold mb-1">Lieu (localisation)</label>
                <input id="lieu" maxLength={80} value={lieu} onChange={(e) => setLieu(e.target.value)} className={champ} placeholder="Ex. Kinshasa" />
              </div>
            </div>
          </section>
          <PhotosSupplementaires
            photos={photos}
            setPhotos={setPhotos}
            setTexte={setContenu}
            inserer={insererDansCorps}
            une={{ url: imageUrl, alt: imageAlt, legende: imageLegende, credit: imageCredit }}
            setUne={(p) => { setImageUrl(p.url); setImageAlt(p.alt); setImageLegende(p.legende); setImageCredit(p.credit); }}
            champ={champ}
            toast={toast.show}
          />
          <div>
            <label htmlFor="meta" className="block text-[13.5px] font-semibold mb-1.5">Méta-description (référencement)</label>
            <input id="meta" maxLength={300} value={meta} onChange={(e) => setMeta(e.target.value)} className={champ} placeholder="Description pour les moteurs de recherche" />
            <p className="mt-1 text-right text-[11px] text-muted">{meta.length}/300</p>
          </div>
        </div>

        {/* Panneau latéral */}
        <aside className="space-y-4 h-fit">
          <div className="bg-soft border border-line rounded-lg p-4">
            <h3 className="display text-[13.5px] uppercase mb-3">Publication</h3>
            <div className="flex flex-col gap-2">
              <button
                onClick={() => void enregistrer(false)}
                disabled={enCours || uploadEnCours}
                className="btn-sm justify-center bg-white border border-line text-ink font-semibold py-2.5 disabled:opacity-60"
              >
                💾 Enregistrer (brouillon)
              </button>
              <button
                onClick={() => void enregistrer(true)}
                disabled={enCours || uploadEnCours}
                className="btn-sm justify-center bg-white border border-brand text-brand font-semibold py-2.5 disabled:opacity-60"
              >
                👁 Soumettre en relecture
              </button>
              <button
                onClick={() => void publier()}
                disabled={!autorisePublier || enCours || uploadEnCours}
                className="btn-sm justify-center bg-brand text-white font-bold py-2.5 disabled:opacity-40 disabled:cursor-not-allowed"
                title={autorisePublier ? "" : "Réservé au DG / rédacteur en chef"}
              >
                🚀 Publier
              </button>
            </div>
            {autoriseSupprimer && (
              <button
                type="button"
                onClick={() => void supprimer()}
                disabled={enCours || uploadEnCours}
                className="btn-sm mt-3 w-full justify-center border border-red-700 bg-white py-2.5 font-semibold text-red-700 hover:bg-red-50 disabled:opacity-60"
              >
                Supprimer définitivement
              </button>
            )}
            {!autorisePublier && (
              <p className="text-[12px] text-muted mt-2.5 italic">
                Publication réservée au Directeur général et au rédacteur en chef.
              </p>
            )}
          </div>

          <div className="bg-soft border border-line rounded-lg p-4">
            <label htmlFor="rubrique" className="display block text-[13.5px] uppercase mb-3">Rubrique (article 2)</label>
            <select id="rubrique" value={rubrique} onChange={(e) => setRubrique(e.target.value)} className={champ}>
              {rubriques.map((r) => (
                <option key={r.slug} value={r.slug}>
                  {r.nom}
                </option>
              ))}
            </select>
          </div>

          <div className="bg-soft border border-line rounded-lg p-4">
            <label htmlFor="type" className="display block text-[13.5px] uppercase mb-3">Type de contenu (article 4)</label>
            <select id="type" value={type} onChange={(e) => setType(e.target.value)} className={champ}>
              <option value="fait">Fait — information vérifiée</option>
              <option value="opinion">Opinion — tribune</option>
              <option value="analyse">Analyse — décryptage</option>
            </select>
            <p className="text-[12px] text-muted mt-2">
              Le badge affiché au lecteur distingue toujours faits et opinions.
            </p>
          </div>

          <label className="flex items-start gap-2.5 rounded-lg border border-line bg-soft p-4 text-sm">
            <input type="checkbox" checked={urgence} onChange={(e) => setUrgence(e.target.checked)} className="mt-0.5 accent-brand" />
            <span><strong>Signaler comme urgent</strong><span className="block text-xs text-muted">Affiche le badge « Urgent » à la place de la rubrique.</span></span>
          </label>

          <div className="rounded-lg border border-[#cdd7f0] bg-[#f4f7ff] p-4">
            <h3 className="text-[13px] font-bold text-marine">Repères éditoriaux — Article 4</h3>
            <ul className="mt-2 list-disc space-y-1 pl-4 text-[11.5px] leading-5 text-[#44516b]">
              <li>Information vérifiée, responsable et équilibrée.</li>
              <li>Faits distincts des commentaires et opinions.</li>
              <li>Dignité humaine et vie privée respectées.</li>
              <li>Droit de réponse et de rectification préservés.</li>
              <li>Règles professionnelles et légales appliquées.</li>
            </ul>
          </div>
        </aside>
      </div>
    </div>
  );
}
