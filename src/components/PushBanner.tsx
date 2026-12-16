"use client";

import { useEffect, useState } from "react";
import type { Rubrique } from "@/lib/types";
import { useToast } from "./Toast";

const KEY = "d30_push_abonne";

/** Convertit la clé publique VAPID (base64url) en Uint8Array. */
function vapidEnOctets(cle: string): Uint8Array {
  const pad = "=".repeat((4 - (cle.length % 4)) % 4);
  const base64 = (cle + pad).replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(base64);
  const octets = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) octets[i] = bin.charCodeAt(i);
  return octets;
}

/**
 * Bandeau d'abonnement aux notifications push — ABONNEMENT RÉEL :
 * Service Worker + PushManager + POST /api/push/subscribe.
 */
export default function PushBanner() {
  const [phase, setPhase] = useState<"hidden" | "choose" | "done">("hidden");
  const [topics, setTopics] = useState<string[]>([]);
  const [rubriques, setRubriques] = useState<Rubrique[]>([]);
  const [envoi, setEnvoi] = useState(false);
  const toast = useToast();

  useEffect(() => {
    if (localStorage.getItem(KEY)) return;
    if (typeof window === "undefined" || !("serviceWorker" in navigator) || !("PushManager" in window)) {
      return; // navigateur sans push : pas de bandeau promis
    }
    const t = setTimeout(() => setPhase("choose"), 3500);
    fetch("/api/rubriques")
      .then((r) => r.json())
      .then((d: { rubriques?: Rubrique[] }) => setRubriques((d.rubriques ?? []).slice(0, 7)))
      .catch(() => setRubriques([]));
    return () => clearTimeout(t);
  }, []);

  const toggle = (slug: string) =>
    setTopics((prev) => (prev.includes(slug) ? prev.filter((s) => s !== slug) : [...prev, slug]));

  const subscribe = async () => {
    if (topics.length === 0) {
      toast.show("Choisissez au moins une rubrique");
      return;
    }
    const cle = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
    if (!cle) {
      toast.show("Notifications non configurées sur ce site");
      return;
    }
    setEnvoi(true);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        toast.show("Autorisation des notifications refusée");
        return;
      }
      const reg = await navigator.serviceWorker.register("/sw.js");
      const abonnement = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: vapidEnOctets(cle) as BufferSource,
      });
      const json = abonnement.toJSON();
      const urgent = topics.includes("urgent");
      const rubriquesChoisies = topics.filter((t) => t !== "urgent");
      const r = await fetch("/api/push/subscribe", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          endpoint: json.endpoint ?? "",
          p256dh: json.keys?.p256dh ?? "",
          auth: json.keys?.auth ?? "",
          rubriques: rubriquesChoisies,
          urgent,
          appareil: navigator.userAgent.slice(0, 100),
        }),
      });
      if (!r.ok) {
        const d = await r.json().catch(() => ({}));
        throw new Error((d as { erreur?: string }).erreur ?? "abonnement refusé");
      }
      localStorage.setItem(KEY, JSON.stringify({ topics, date: new Date().toISOString() }));
      setPhase("done");
      toast.show("Abonnement enregistré — vous recevrez les alertes importantes");
      setTimeout(() => setPhase("hidden"), 2500);
    } catch (e) {
      toast.show(e instanceof Error ? e.message : "Abonnement impossible");
    } finally {
      setEnvoi(false);
    }
  };

  if (phase === "hidden") return null;

  return (
    <div className="fixed left-0 right-0 bottom-0 z-[1045] bg-brand-blue text-white shadow-[0_-6px_24px_rgba(0,0,0,.25)] animate-fade-up">
      <div className="max-w-[1180px] mx-auto px-4 py-3.5 flex flex-wrap items-center gap-3 justify-between">
        {phase === "choose" ? (
          <>
            <div className="min-w-0">
              <p className="font-bold text-[15px]">🔔 Suivez l&apos;actualité en direct</p>
              <p className="text-[13px] text-white/80">Choisissez les rubriques qui vous intéressent :</p>
            </div>
            <div className="flex flex-wrap gap-1.5 max-md:justify-center">
              {rubriques.map((r) => (
                <button
                  key={r.slug}
                  onClick={() => toggle(r.slug)}
                  className={`text-[12.5px] px-2.5 py-1 rounded-full border transition ${
                    topics.includes(r.slug)
                      ? "bg-brand border-brand font-bold"
                      : "border-white/50 hover:border-white"
                  }`}
                >
                  {r.nom.replace("Actualité ", "")}
                </button>
              ))}
              <button
                onClick={() => toggle("urgent")}
                className={`text-[12.5px] px-2.5 py-1 rounded-full border transition ${
                  topics.includes("urgent") ? "bg-brand border-brand font-bold" : "border-white/50 hover:border-white"
                }`}
              >
                🚨 Urgent
              </button>
            </div>
            <div className="flex gap-2">
              <button onClick={subscribe} disabled={envoi} className="btn-sm bg-brand text-white font-bold disabled:opacity-60">
                {envoi ? "…" : "M'abonner"}
              </button>
              <button
                onClick={() => {
                  localStorage.setItem(KEY, JSON.stringify({ topics: [], date: new Date().toISOString() }));
                  setPhase("hidden");
                }}
                className="btn-sm bg-white/10 text-white border border-white/40"
              >
                Plus tard
              </button>
            </div>
          </>
        ) : (
          <p className="font-semibold py-1">✅ Abonnement confirmé — bienvenue dans le fil DESTINÉES30 !</p>
        )}
      </div>
    </div>
  );
}
