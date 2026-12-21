// /swap <spieler> <preis>: Item in der Hand gegen Geld an einen anderen Spieler.
// Der Käufer bekommt ein Fenster „Annehmen / Ablehnen“; erst dann wechseln Item und Geld gleichzeitig.

import { ActionFormData } from "@minecraft/server-ui";
import { stand, abbuchen, buchen, fmt, fehler, inventar, gibStack, itemName, zeige } from "./konto.js";

const offen = new Set(); // Käufer mit offenem Angebot

export async function swap(v, k, preis) {
  if (k.id === v.id) return fehler(v, "Mit dir selbst kannst du nicht handeln.");
  if (!(preis > 0)) return fehler(v, "Der Preis muss mindestens 1 $ sein.");
  const inv = inventar(v);
  const slot = v.selectedSlotIndex;
  const stack = inv.getItem(slot);
  if (!stack) return fehler(v, "Nimm das Item, das du verkaufen willst, in die Hand.");
  if (stack.lockMode !== "none") return fehler(v, "Dieses Item kann nicht gehandelt werden.");
  if (offen.has(k.id)) return fehler(v, `${k.name} hat gerade schon ein anderes Angebot offen.`);

  const typ = stack.typeId;
  const menge = stack.amount;
  const name = itemName(stack);
  offen.add(k.id);
  v.sendMessage({ rawtext: [{ text: `§7Angebot an ${k.name}: ${menge}× ` }, name, { text: ` für ${fmt(preis)} – warte auf Antwort …` }] });

  try {
    const f = new ActionFormData()
      .title("Handel")
      .body({
        rawtext: [
          { text: `§e${v.name}§r bietet dir §e${menge}× ` },
          name,
          { text: `§r für §a${fmt(preis)}§r an.\n\nDein Kontostand: ${fmt(stand(k))}` },
        ],
      })
      .button("§2Annehmen")
      .button("§cAblehnen");
    const r = await zeige(f, k);

    if (!r || r.canceled || r.selection !== 0) {
      if (v.isValid) fehler(v, `${k.name} hat den Handel abgelehnt.`);
      return;
    }
    if (!v.isValid) return fehler(k, "Der Verkäufer ist nicht mehr online.");
    const jetzt = inv.getItem(slot);
    if (!jetzt || jetzt.typeId !== typ || jetzt.amount !== menge) {
      fehler(k, "Das Angebot gilt nicht mehr – das Item wurde bewegt.");
      fehler(v, "Handel abgebrochen: Das Item muss bis zur Antwort im selben Platz bleiben.");
      return;
    }
    if (!abbuchen(k, preis)) {
      fehler(k, `Zu wenig Geld: ${fmt(preis)} nötig, du hast ${fmt(stand(k))}.`);
      fehler(v, `${k.name} hat nicht genug Geld.`);
      return;
    }
    inv.setItem(slot, undefined);
    gibStack(k, jetzt);
    buchen(v, preis);
    k.sendMessage({ rawtext: [{ text: `§aHandel fertig: §e${menge}× ` }, name, { text: `§a für §e${fmt(preis)}§a von ${v.name}.` }] });
    v.sendMessage({ rawtext: [{ text: `§aHandel fertig: §e${menge}× ` }, name, { text: `§a an ${k.name} für §e+${fmt(preis)}§a.` }] });
  } finally {
    offen.delete(k.id);
  }
}
