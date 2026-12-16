import Ticker from "./Ticker";
import HeroSlider from "./HeroSlider";
import { titresTicker } from "@/lib/server/contenu";
import { PHOTOS_HERO } from "@/lib/hero";

/** Haut de la colonne principale (disposition du site de référence) :
 *  fil « A la une » puis slider en fondu. */
export default async function BandeUne() {
  const titres = await titresTicker(6).catch(() => []);
  return (
    <div className="mb-1">
      <Ticker items={titres} />
      <HeroSlider slides={PHOTOS_HERO} />
    </div>
  );
}
