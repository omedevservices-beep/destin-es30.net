"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { getSession, clearSession, verifierSession } from "@/lib/client-api";
import { ROLE_LABEL } from "@/lib/store";
import type { Session } from "@/lib/types";
import ClocheCommentaires from "./ClocheCommentaires";

/** Rôles qui modèrent les commentaires (cloche de notifications). */
const ROLES_MODERATION = ["directeur_general", "redacteur_en_chef", "journaliste", "moderateur"];

const NAV = [
  { href: "/admin", label: "Vue d’ensemble", icon: "▦", roles: ["directeur_general", "redacteur_en_chef", "journaliste", "moderateur"] },
  { href: "/admin/articles", label: "Articles", icon: "▤", roles: ["directeur_general", "redacteur_en_chef", "journaliste"] },
  { href: "/admin/commentaires", label: "Gestion des commentaires", icon: "◌", roles: ["directeur_general", "redacteur_en_chef", "journaliste", "moderateur"] },
  { href: "/admin/messages", label: "Messagerie", icon: "✉", roles: ["directeur_general", "redacteur_en_chef"] },
  { href: "/admin/push", label: "Notifications", icon: "⌁", roles: ["directeur_general", "redacteur_en_chef"] },
  { href: "/admin/audit", label: "Journal d’audit", icon: "≡", roles: ["directeur_general", "redacteur_en_chef"] },
  { href: "/admin/utilisateurs", label: "Utilisateurs", icon: "♙", roles: ["directeur_general"] },
];

function titreDePage(pathname: string): string {
  if (pathname === "/admin") return "Vue d’ensemble";
  if (pathname.startsWith("/admin/articles")) return "Articles";
  if (pathname.startsWith("/admin/commentaires")) return "Gestion des commentaires";
  if (pathname.startsWith("/admin/messages")) return "Messagerie";
  if (pathname.startsWith("/admin/push")) return "Notifications";
  if (pathname.startsWith("/admin/audit")) return "Journal d’audit";
  if (pathname.startsWith("/admin/utilisateurs")) return "Utilisateurs";
  return "Administration";
}

/** Espace rédaction plein écran, chrome public masqué, navigation dans un tiroir droit. */
export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [session, setSessionState] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);
  const [menuOuvert, setMenuOuvert] = useState(false);
  // Nombre de commentaires à traiter (fourni par la cloche) : badge du menu
  const [aModerer, setAModerer] = useState(0);
  const isConnexion = pathname === "/admin/connexion";

  useEffect(() => {
    const s = getSession();
    setSessionState(s);
    setReady(true);
    if (!isConnexion && !s) router.replace("/admin/connexion");
    if (isConnexion && s) router.replace("/admin");
    void (async () => {
      const verifiee = await verifierSession();
      if (verifiee) {
        setSessionState(verifiee);
        if (isConnexion) router.replace("/admin");
      } else if (s) {
        clearSession();
        setSessionState(null);
        if (!isConnexion) router.replace("/admin/connexion");
      }
    })();
  }, [pathname, isConnexion, router]);

  useEffect(() => {
    if (!menuOuvert) return;
    const fermerAvecEchap = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOuvert(false);
    };
    document.addEventListener("keydown", fermerAvecEchap);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", fermerAvecEchap);
      document.body.style.overflow = "";
    };
  }, [menuOuvert]);

  if (!ready) return null;
  if (isConnexion) return <>{children}</>;
  if (!session) return null;

  const deconnexion = () => {
    clearSession();
    router.replace("/admin/connexion");
  };
  const navAutorisee = NAV.filter((n) => n.roles.includes(session.role));

  return (
    <div className="admin-shell min-h-screen w-full bg-[#f5f7f8] text-ink">
      <header className="sticky top-0 z-40 flex min-h-[68px] items-center justify-between gap-4 border-b border-[#e8ebef] bg-white/95 px-4 shadow-[0_2px_10px_rgba(20,34,50,.04)] backdrop-blur md:px-8">
        <div className="flex min-w-0 items-center gap-4">
          <button
            type="button"
            onClick={() => setMenuOuvert(true)}
            aria-label="Ouvrir le menu d’administration"
            aria-expanded={menuOuvert}
            className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-[#e6e9ed] bg-white text-xl transition hover:border-brand hover:text-brand focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand"
          >
            <span aria-hidden="true">☰</span>
          </button>
          <div className="min-w-0">
            <p className="truncate text-[11px] font-semibold uppercase tracking-[.16em] text-[#89919b]">Administration</p>
            <h1 className="truncate text-[15px] font-bold text-[#20242a]">{titreDePage(pathname)}</h1>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2 sm:gap-3">
          {ROLES_MODERATION.includes(session.role) && <ClocheCommentaires utilisateurId={session.id} surCompte={setAModerer} />}
          <span className="hidden rounded-full bg-[#f2f4f6] px-3 py-2 text-xs font-semibold text-[#59616b] sm:inline-flex">
            {ROLE_LABEL[session.role]}
          </span>
          <Link
            href="/"
            className="hidden rounded-xl border border-[#e6e9ed] px-3.5 py-2.5 text-sm font-semibold text-[#313943] transition hover:border-brand hover:text-brand sm:inline-flex"
          >
            Site public
          </Link>
          <span className="grid h-10 w-10 place-items-center rounded-full bg-marine text-sm font-bold text-white" title={session.nom_complet}>
            {session.nom_complet.trim().slice(0, 1).toLocaleUpperCase("fr-FR")}
          </span>
        </div>
      </header>

      <div className="mx-auto min-h-[calc(100vh-68px)] w-full max-w-[1600px] px-4 py-7 md:px-8 md:py-9">
        {children}
      </div>

      {menuOuvert && (
        <>
          <button
            type="button"
            aria-label="Fermer le menu"
            onClick={() => setMenuOuvert(false)}
            className="fixed inset-0 z-50 cursor-default bg-[#111827]/45 backdrop-blur-[2px]"
          />
          <aside
            aria-label="Navigation d’administration"
            className="fixed inset-y-0 right-0 z-[60] flex w-[min(88vw,360px)] flex-col border-l border-[#e8ebef] bg-white shadow-[-18px_0_50px_rgba(15,23,42,.16)] animate-[admin-drawer-in_.24s_ease-out]"
          >
            <div className="flex items-center justify-between border-b border-[#edf0f2] px-5 py-5">
              <div>
                <p className="text-[17px] font-extrabold tracking-tight text-[#172033]">DESTINÉES30<span className="text-brand">.NET</span></p>
                <p className="mt-1 text-[10px] font-semibold uppercase tracking-[.2em] text-[#8b929c]">Espace rédaction</p>
              </div>
              <button
                type="button"
                onClick={() => setMenuOuvert(false)}
                aria-label="Fermer le menu"
                className="grid h-10 w-10 place-items-center rounded-xl text-2xl text-[#66707c] transition hover:bg-[#f2f4f6] hover:text-brand"
              >
                ×
              </button>
            </div>
            <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-5">
              <p className="px-3 pb-2 text-[10px] font-bold uppercase tracking-[.18em] text-[#9aa1aa]">Navigation</p>
              {navAutorisee.map((n) => {
                const actif = n.href === "/admin" ? pathname === n.href : pathname.startsWith(n.href);
                return (
                  <Link
                    key={n.href}
                    href={n.href}
                    onClick={() => setMenuOuvert(false)}
                    aria-current={actif ? "page" : undefined}
                    className={`flex items-center gap-3 rounded-xl px-3.5 py-3 text-[14px] font-semibold transition ${
                      actif ? "bg-[#fff0f1] text-brand" : "text-[#48515d] hover:bg-[#f5f7f8] hover:text-[#20242a]"
                    }`}
                  >
                    <span className={`grid h-9 w-9 place-items-center rounded-lg text-lg ${actif ? "bg-white text-brand shadow-sm" : "bg-[#f2f4f6] text-[#65707d]"}`} aria-hidden="true">{n.icon}</span>
                    {n.label}
                    {n.href === "/admin/commentaires" && aModerer > 0 && (
                      <span className="ml-auto rounded-full bg-brand px-2 py-0.5 text-[11px] font-bold text-white" aria-label={`${aModerer} à traiter`}>
                        {aModerer > 99 ? "99+" : aModerer}
                      </span>
                    )}
                    {actif && !(n.href === "/admin/commentaires" && aModerer > 0) && <span className="ml-auto h-2 w-2 rounded-full bg-brand" />}
                  </Link>
                );
              })}
            </nav>
            <div className="border-t border-[#edf0f2] p-4">
              <div className="mb-3 flex items-center gap-3 rounded-xl bg-[#f6f7f8] p-3">
                <span className="grid h-10 w-10 place-items-center rounded-full bg-marine text-sm font-bold text-white">
                  {session.nom_complet.trim().slice(0, 1).toLocaleUpperCase("fr-FR")}
                </span>
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold text-[#20242a]">{session.nom_complet}</p>
                  <p className="truncate text-xs text-[#78818c]">{ROLE_LABEL[session.role]}</p>
                </div>
              </div>
              <div className="flex gap-2">
                <Link href="/" onClick={() => setMenuOuvert(false)} className="flex-1 rounded-xl border border-[#e2e6ea] px-3 py-2.5 text-center text-sm font-semibold text-[#46505b] hover:bg-[#f5f7f8]">Site public</Link>
                <button onClick={deconnexion} className="flex-1 rounded-xl bg-brand px-3 py-2.5 text-sm font-bold text-white transition hover:bg-brand-dark">Déconnexion</button>
              </div>
            </div>
          </aside>
        </>
      )}
    </div>
  );
}
