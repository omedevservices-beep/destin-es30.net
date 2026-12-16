"use client";

import { useState } from "react";
import type { Article } from "@/lib/types";
import ArticleCard from "@/components/ArticleCard";
import Pagination from "@/components/Pagination";

const PAR_PAGE = 12; // 4 rangées de 3 cartes

/** Grille d'articles paginée : 3 colonnes sur grand écran, 2 sur tablette ; sur mobile, liste compacte (vignette + titre) */
export default function RubriqueListe({ articles }: { articles: Article[] }) {
  const [page, setPage] = useState(1);
  const totalPages = Math.ceil(articles.length / PAR_PAGE);
  const visibles = articles.slice((page - 1) * PAR_PAGE, page * PAR_PAGE);

  return (
    <>
      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-x-6 gap-y-5 sm:gap-y-9">
        {visibles.map((a) => (
          <ArticleCard key={a.id} article={a} variant="grid" />
        ))}
      </div>
      <Pagination page={page} totalPages={totalPages} onChange={setPage} />
    </>
  );
}
