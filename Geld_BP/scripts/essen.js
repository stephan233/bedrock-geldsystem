// „Essen bestellen“ im Shop: fertige Menüs (je Bestellung mit Steinschwert als Messer) und einzelne Zutaten.
// Zu jedem Menü gehört ein Getränk nach Wahl. Die Wirkung von Gerichten und Getränken steht unten (initEssen).
// Bei Fleisch wählt der Spieler die Haltung. Sie ändert nur den Namen, nicht Preis oder Wirkung.

import { ItemStack, Player, system, world } from "@minecraft/server";
import { ActionFormData, ModalFormData } from "@minecraft/server-ui";
import { ESSEN } from "./config.js";
import { fliege, KEULE } from "./partikel.js";
import { abbuchen, fehler, fmt, gibItems, gibStack, stand, zeige } from "./konto.js";

const MAX = 16; // pro Bestellung

export async function essenMenue(p, zurueck) {
  const alle = [...ESSEN.menues, ...ESSEN.zutaten];
  const f = new ActionFormData()
    .title("Essen bestellen")
    .body(`Kontostand: §a${fmt(stand(p))}\n§7Zu jeder Menü-Bestellung gibt es ein Messer und ein Getränk nach Wahl. Essen kauft der Shop nicht zurück.`);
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
  const menue = ESSEN.menues.includes(x);
  if (menue) f.dropdown("Getränk dazu", ESSEN.getraenke.map((g) => `${g.name} (${g.wirkung})`), { defaultValueIndex: 0 });
  f.submitButton("Bestellen");
  const r = await zeige(f, p);
  if (!r || r.canceled) return;
  const anzahl = Math.floor(Number(r.formValues?.[0] ?? 1));
  const kosten = anzahl * x.preis;
  if (!(anzahl >= 1) || !abbuchen(p, kosten)) return fehler(p, `Zu wenig Geld für ${anzahl}× ${x.name} (${fmt(kosten)}).`);
  const haltung = x.fleisch ? ESSEN.haltung[Number(r.formValues?.[1] ?? 0)] : undefined;
  const name = haltung ? `${x.name} (${haltung})` : x.name;

  const getraenk = menue ? ESSEN.getraenke[Number(r.formValues?.[x.fleisch ? 2 : 1] ?? 0)] : undefined;
  gibGericht(p, x, anzahl, haltung ? name : undefined, getraenk);
  p.sendMessage(`§aGuten Appetit! §e${anzahl}× ${name}${getraenk ? ` mit ${getraenk.name}` : ""}§a für §e${fmt(kosten)}§a. Kontostand: ${fmt(stand(p))}`);
}

/** Essen ausgeben (auch im Restaurant): Gericht, Getränk, Kerze oder Messer. `name`: eigener Item-Name. */
export function gibGericht(p, x, anzahl, name, getraenk) {
  fliege(p, KEULE);
  let rest = anzahl;
  const max = new ItemStack(x.id).maxAmount;
  while (rest > 0) {
    const s = new ItemStack(x.id, Math.min(max, rest));
    rest -= s.amount;
    if (name) s.nameTag = `§r${name}`;
    gibStack(p, s);
  }
  if (getraenk) gibItems(p, getraenk.id, anzahl);
  if (x.dazu) gibItems(p, x.dazu, anzahl);
  if (x.id.startsWith("geld:menue_") && (x.gang ?? "hauptgericht") === "hauptgericht") {
    const messer = new ItemStack(ESSEN.besteck);
    messer.nameTag = "§rMesser";
    gibStack(p, messer);
  }
}

// ---------- Wirkung beim Essen und Trinken ----------

const SCHLECHT = new Set([
  "poison", "fatal_poison", "wither", "hunger", "nausea", "blindness", "darkness", "slowness", "mining_fatigue", "weakness",
  "levitation", "bad_omen", "trial_omen", "raid_omen", "infested", "oozing", "weaving", "wind_charged", "freezing",
]);

const WIRKUNG = {
  "geld:kohla": (p) => p.addEffect("speed", 200, { amplifier: 5 }),
  "geld:kohla_eis": (p) => p.addEffect("freezing", 200, { amplifier: 0 }),
  "geld:rote_kuh": (p) => {
    p.addEffect("levitation", 200, { amplifier: 0 }); // wie beim Shulker
    system.runTimeout(() => {
      if (p.isValid) p.addEffect("slow_falling", 200, { amplifier: 0 }); // sanfte Landung
    }, 190);
  },
  "geld:wasser": (p) => {
    for (const e of p.getEffects()) if (SCHLECHT.has(e.typeId.replace("minecraft:", ""))) p.removeEffect(e.typeId);
  },
};

export function initEssen() {
  world.afterEvents.itemCompleteUse.subscribe(({ source: p, itemStack }) => {
    if (!(p instanceof Player)) return;
    const id = itemStack.typeId;
    if (id.startsWith("geld:menue_")) p.addEffect("regeneration", ESSEN.heilung.sekunden * 20, { amplifier: ESSEN.heilung.stufe - 1 });
    else if (Object.hasOwn(WIRKUNG, id)) WIRKUNG[id](p);
  });
}
