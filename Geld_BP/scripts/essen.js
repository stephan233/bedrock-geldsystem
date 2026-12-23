// „Essen bestellen“ im Shop: fertige Menüs (je Bestellung mit Steinschwert als Messer) und einzelne Zutaten.
// Bei Fleisch wählt der Spieler die Haltung. Sie ändert nur den Namen, nicht Preis oder Wirkung.

import { ItemStack } from "@minecraft/server";
import { ActionFormData, ModalFormData } from "@minecraft/server-ui";
import { ESSEN } from "./config.js";
import { abbuchen, fehler, fmt, gibItems, gibStack, stand, zeige } from "./konto.js";

const MAX = 16; // pro Bestellung

export async function essenMenue(p, zurueck) {
  const alle = [...ESSEN.menues, ...ESSEN.zutaten];
  const f = new ActionFormData()
    .title("Essen bestellen")
    .body(`Kontostand: §a${fmt(stand(p))}\n§7Zu jeder Menü-Bestellung gibt es ein Messer. Essen kauft der Shop nicht zurück.`);
  for (const x of alle) f.button(`${x.name}\n§2${fmt(x.preis)}`, `textures/${x.bild}`);
  f.button("§7« Zurück");
  const r = await zeige(f, p);
  if (!r || r.canceled || r.selection === undefined) return;
  const x = alle[r.selection];
  return x ? bestellen(p, x) : zurueck?.(p);
}

async function bestellen(p, x) {
  const leistbar = Math.min(MAX, Math.floor(stand(p) / x.preis));
  if (leistbar < 1) return fehler(p, `Zu wenig Geld: ${x.name} kostet ${fmt(x.preis)}, du hast ${fmt(stand(p))}.`);
  const f = new ModalFormData().title(x.name).slider(`Anzahl (je ${fmt(x.preis)})`, 1, Math.max(2, leistbar), { defaultValue: 1, valueStep: 1 });
  if (x.fleisch) f.dropdown("Haltung", ESSEN.haltung, { defaultValueIndex: 0 });
  f.submitButton("Bestellen");
  const r = await zeige(f, p);
  if (!r || r.canceled) return;
  const anzahl = Math.floor(Number(r.formValues?.[0] ?? 1));
  const kosten = anzahl * x.preis;
  if (!(anzahl >= 1) || !abbuchen(p, kosten)) return fehler(p, `Zu wenig Geld für ${anzahl}× ${x.name} (${fmt(kosten)}).`);
  const haltung = x.fleisch ? ESSEN.haltung[Number(r.formValues?.[1] ?? 0)] : undefined;
  const name = haltung ? `${x.name} (${haltung})` : x.name;

  let rest = anzahl;
  const max = new ItemStack(x.id).maxAmount;
  while (rest > 0) {
    const s = new ItemStack(x.id, Math.min(max, rest));
    rest -= s.amount;
    if (haltung) s.nameTag = `§r${name}`;
    gibStack(p, s);
  }
  if (x.dazu) gibItems(p, x.dazu, anzahl);
  if (ESSEN.menues.includes(x) && !x.dazu) {
    const messer = new ItemStack(ESSEN.besteck);
    messer.nameTag = "§rMesser";
    gibStack(p, messer);
  }
  p.sendMessage(`§aGuten Appetit! §e${anzahl}× ${name}§a für §e${fmt(kosten)}§a. Kontostand: ${fmt(stand(p))}`);
}
