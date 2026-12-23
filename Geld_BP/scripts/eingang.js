// „Klagen und Beantragungen“ im Shop-Menü: Jeder sieht nur seinen Bereich.
//   Klagen          Operatoren, Richter
//   Beantragungen   Operatoren, Bürgermeister, Bankdirektor, Bankbeauftragte

import { ActionFormData } from "@minecraft/server-ui";
import { zeige } from "./konto.js";
import { antraegeVerwaltung, darfAntraege, anzahlAntraege } from "./antraege.js";
import { darfKlagen, gerichtMenue, offeneKlagen } from "./gericht.js";

export const hatEingang = (p) => darfKlagen(p) || darfAntraege(p);
export const anzahlEingang = (p) => (darfKlagen(p) ? offeneKlagen(p) : 0) + (darfAntraege(p) ? anzahlAntraege() : 0);

export async function eingangMenue(p, zurueck) {
  const f = new ActionFormData().title("Klagen und Beantragungen").body("Was möchtest du bearbeiten?");
  const knoepfe = [];
  const knopf = (text, tun) => {
    f.button(text);
    knoepfe.push(tun);
  };
  const wieder = (q) => eingangMenue(q, zurueck);
  if (darfKlagen(p)) knopf(`§5Klagen\n§8${offeneKlagen(p)} offen`, () => gerichtMenue(p));
  if (darfAntraege(p)) knopf(`§9Beantragungen\n§8${anzahlAntraege()} offen`, () => antraegeVerwaltung(p, wieder));
  knopf("§7« Zurück", () => zurueck?.(p));
  const r = await zeige(f, p);
  if (!r || r.canceled || r.selection === undefined) return;
  return knoepfe[r.selection]?.();
}
