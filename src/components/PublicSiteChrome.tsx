"use client";

import { usePathname } from "next/navigation";

/** Masque le chrome public sur toutes les routes du back-office. */
export default function PublicSiteChrome({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  if (pathname?.startsWith("/admin")) return null;
  return <>{children}</>;
}
