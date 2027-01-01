// Ämter: Operatoren vergeben sie im Shop-Menü (Ämter vergeben) oder mit /job <spieler> <beruf>. Jeder hat höchstens eins, ohne ist man „Spieler“.
//   Bankdirektor   Bank-Verwaltung, kann Spielern die Banknutzung verweigern (bank.js)
//   Richter        Anklagen bearbeiten, Verhandlungen führen (gericht.js), trägt Perücke und Hammer
//   Bürgermeister  Anträge bearbeiten (antraege.js), trägt den Zylinder (ausstattung.js)
//   Präsident      wie der Bürgermeister, dazu Staatskasse, Steuer und Staatskredit (praesident.js), trägt Anzug und graue Haare
//   Weihnachtsmann verschenkt Items aus dem Shop (weihnachten.js), trägt das Kostüm
//   Journalist     schreibt Zeitungen und verkauft sie (zeitung.js)
//   Gesundheitsamt schließt Restaurants, stellt Absperrband auf (restaurant.js)
// Dazu kann jeder im Shop einen Beruf kaufen (Holzfäller, Minengräber, Winterdienst: abbau.js, Fischer: fischer.js, Restaurantbetreiber: restaurant.js, Makler: makler.js).
// Der Rang steht farbig neben dem Namen über dem Kopf.
//
// Speicher (Welt): geld:berufe { <id>: Amt }, geld:gewerbe { <id>: gekaufter Beruf }

import { world } from "@minecraft/server";
import { ActionFormData } from "@minecraft/server-ui";
import { ADMIN_SCHERZ, GEWERBE, MAKLER, MODULE } from "./config.js";
import { abbuchen, bekannteSpieler, fehler, fmt, geldGesperrt, istOperator, ladeJson, onlineSpieler, speichereJson, stand, zeige } from "./konto.js";
import { NAMEN } from "./namen.js";
import { clanKuerzel } from "./clans.js";
import { maklerAufgeben } from "./makler.js";
import { restaurantAufgeben } from "./restaurant.js";
import { kasse, setzeKasse } from "./steuern.js";

const K_BERUFE = "geld:berufe";
const K_GEWERBE = "geld:gewerbe";
export const BERUFE = {
  bankdirektor: { name: "Bankdirektor", farbe: "§2" },
  richter: { name: "Richter", farbe: "§d" },
  buergermeister: { name: "Bürgermeister", farbe: "§6" },
  praesident: { name: NAMEN.praesident, farbe: "§b" },
  weihnachtsmann: { name: "Weihnachtsmann", farbe: "§c" },
  journalist: { name: "Journalist", farbe: "§5" },
  gesundheitsamt: { name: "Gesundheitsamt", farbe: "§4" },
  spieler: { name: "Spieler", farbe: "§7" },
};
const OPERATOR = "§cOperator";

let berufe;
const alle = () => (berufe ??= ladeJson(world, K_BERUFE));

export const berufVon = (p) => alle()[p.id] ?? "spieler";
export const istRichter = (p) => berufVon(p) === "richter";
export const istPraesident = (p) => berufVon(p) === "praesident";
/** Der Präsident darf alles, was der Bürgermeister darf. */
export const istBuergermeister = (p) => berufVon(p) === "buergermeister" || istPraesident(p);
export const istBankdirektor = (p) => berufVon(p) === "bankdirektor";
export const istGesundheitsamt = (p) => berufVon(p) === "gesundheitsamt";
export const istJournalist = (p) => berufVon(p) === "journalist";
export const istWeihnachtsmann = (p) => berufVon(p) === "weihnachtsmann";

let gewerbe;
const alleGewerbe = () => (gewerbe ??= ladeJson(world, K_GEWERBE));
export const gewerbeVon = (p) => alleGewerbe()[p.id];

/** Farbiger Rang, z. B. „§cOperator §7| §dRichter“. */
export function rang(p) {
  const b = berufVon(p);
  const teile = istOperator(p) ? [OPERATOR] : [];
  const g = GEWERBE[gewerbeVon(p)];
  if (b !== "spieler" || (teile.length === 0 && !g)) teile.push(BERUFE[b].farbe + BERUFE[b].name);
  if (g) teile.push(g.farbe + g.name);
  return teile.join(" §7| ");
}

export function zeigeRang(p) {
  const neu = `§f${p.name}${clanKuerzel(p)} §7| ${rang(p)}`;
  if (p.nameTag !== neu) p.nameTag = neu;
}

/** /job – gibt true zurück, wenn sich etwas geändert hat. */
export function setzeBeruf(p, ziele, eingabe) {
  if (!Array.isArray(ziele) || ziele.length === 0) return fehler(p, "Spieler nicht gefunden (muss online sein).");
  const text = String(eingabe).trim().toLowerCase().replace(/ü/g, "ue").replace(/ä/g, "ae");
  const key = text.startsWith("prae") ? "praesident" : text;
  const b = Object.hasOwn(BERUFE, key) ? BERUFE[key] : undefined;
  if (!b) return fehler(p, `Diesen Beruf gibt es nicht. Möglich: ${Object.values(BERUFE).map((x) => x.name).join(", ")}.`);
  for (const z of ziele) vergebeAmt(z, key);
}

/** Amt eintragen und melden. z: Spieler oder { id, name }, wenn er offline ist. */
function vergebeAmt(z, key) {
  const b = BERUFE[key];
  if (key === "spieler") delete alle()[z.id];
  else alle()[z.id] = key;
  speichereJson(world, K_BERUFE, alle());
  for (const s of world.getAllPlayers()) {
    s.sendMessage(key === "spieler" ? `§e${z.name} hat jetzt kein Amt mehr.` : `§e${z.name} ist jetzt ${b.farbe}${b.name}§e!`);
  }
  const da = onlineSpieler(z.id);
  if (!da) return;
  da.sendMessage(AUFGABE[key]);
  zeigeRang(da);
}

const AUFGABE = {
  bankdirektor: "§fDu leitest die Bank: Kredite, Anträge und Banknutzung verweigern. Alles unter §e/bank§f → Bank-Verwaltung. Du bekommst einen Schnurrbart und die Kreditkarte: Automat anklicken = drehen, in der Luft benutzen = zur Bank.",
  richter: "§fDu bearbeitest Anklagen und führst Verhandlungen: §e/gericht§f, §e/gericht eröffnen§f, §e/gericht beenden§f. Du bekommst Perücke und Hammer.",
  buergermeister: "§fDu bearbeitest Anträge mit §e/antraege§f. Für deine Amtszeit bekommst du einen Zylinder.",
  praesident: "§fDu darfst alles, was der Bürgermeister darf (§e/antraege§f). Dazu mit §e/praesident§f: Geld aus der Staatskasse auszahlen, die Steuer festlegen und der Bank das Leihen beim Staat verbieten. Auszahlungen sehen die Operatoren. Du bekommst Anzug, Krawatte und graue Haare.",
  weihnachtsmann: "§fDu verschenkst Items an andere Spieler: §e/shop§f → Geschenk verschicken. Du bekommst das Kostüm. Trägst du eine Rüstung, liegt es im Inventar.",
  journalist: "§fDu schreibst die Zeitung: §e/zeitung§f → Redaktion. Verkaufspreis und Trinkgeld gehören dir.",
  gesundheitsamt: "§fDu prüfst Restaurants: §e/shop§f → Gesundheitsamt. Du kannst sie mit Grund und Dauer schließen und bekommst dort Absperrband.",
  spieler: "§fDu bist wieder normaler Spieler.",
};

// ---------- Ämter vergeben (Shop-Menü, nur Operatoren) ----------

export async function aemterMenue(p, zurueck) {
  if (!istOperator(p)) return fehler(p, "Nur für Operatoren.");
  const da = (x) => onlineSpieler(x.id) !== undefined;
  const liste = bekannteSpieler().sort((a, b) => Number(da(b)) - Number(da(a)));
  const f = new ActionFormData().title("Ämter vergeben").body("Wem möchtest du ein Amt geben oder wegnehmen?");
  for (const x of liste) {
    const b = BERUFE[berufVon(x)];
    f.button(`${x.name}${da(x) ? "" : " §8(offline)"}\n${berufVon(x) === "spieler" ? "§8kein Amt" : b.farbe + b.name}`);
  }
  f.button("§7« Zurück");
  const r = await zeige(f, p);
  if (!r || r.canceled || r.selection === undefined) return;
  const x = liste[r.selection];
  if (!x) return zurueck?.(p);

  const jetzt = berufVon(x);
  const q = new ActionFormData()
    .title(x.name)
    .body(`Amt: ${jetzt === "spieler" ? "§7keins" : BERUFE[jetzt].farbe + BERUFE[jetzt].name}\n§7Jeder kann nur ein Amt haben. Ein neues ersetzt das alte.`);
  const wahl = Object.keys(BERUFE).filter((key) => key !== jetzt);
  for (const key of wahl) q.button(key === "spieler" ? "§cAmt wegnehmen" : BERUFE[key].farbe + BERUFE[key].name);
  q.button("§7« Zurück");
  const rq = await zeige(q, p);
  if (!rq || rq.canceled || rq.selection === undefined) return;
  const key = wahl[rq.selection];
  if (key) {
    if (!istOperator(p)) return fehler(p, "Nur für Operatoren.");
    vergebeAmt(x, key);
  }
  return aemterMenue(p, zurueck);
}

// ---------- Berufe kaufen (Shop → Kaufen → Berufe) ----------

const nutzen = (g) => {
  if (g.stamm) return `+${fmt(g.stamm)} pro Holzstamm`;
  if (g.schnee) return `+${fmt(g.schnee)} pro Schnee und Eis, Wintermütze`;
  if (g.fisch) return `+${fmt(g.fisch)} pro geangeltem Fisch, Fischerhut`;
  if (g === GEWERBE.makler) return `${MAKLER.anteil} % von jedem Verkauf, Hemd und Krawatte`;
  if (g.erz === undefined) return "eigenes Restaurant, Kochmütze und Kochlöffel";
  return `+${fmt(g.erz)} pro Erz, +${fmt(g.stein)} pro Stein, Grubenhelm`;
};

export async function berufKaufen(p, zurueck) {
  if (geldGesperrt(p)) return;
  const jetzt = gewerbeVon(p);
  const liste = Object.entries(GEWERBE).filter(([key]) => MODULE[key] !== false);
  const f = new ActionFormData()
    .title("Berufe")
    .body(
      [
        `Kontostand: §a${fmt(stand(p))}`,
        `§fDein Beruf: ${jetzt ? GEWERBE[jetzt].farbe + GEWERBE[jetzt].name : "§7keiner"}`,
        "§7Den Bonus bekommst du sofort. Von Spielern gesetzte Blöcke zählen nicht. Du kannst nur einen Beruf haben, ein Wechsel kostet den vollen Preis.",
      ].join("\n")
    );
  for (const [key, g] of liste) f.button(`${g.name} – ${key === jetzt ? "§2hast du" : `§2${fmt(g.preis)}`}\n§8${nutzen(g)}`);
  f.button(`§cAdmin§r – §2${fmt(ADMIN_SCHERZ)}\n§8Sonderangebot!`);
  f.button("§7« Zurück");
  const r = await zeige(f, p);
  if (!r || r.canceled || r.selection === undefined) return;
  if (r.selection === liste.length) {
    // Scherz: Das Geld ist weg, sonst passiert nichts
    if (!abbuchen(p, ADMIN_SCHERZ)) return fehler(p, `Admin kostet ${fmt(ADMIN_SCHERZ)}, du hast ${fmt(stand(p))} Bargeld.`);
    setzeKasse(kasse() + ADMIN_SCHERZ);
    return p.sendMessage("§cAusverkauft");
  }
  const wahl = liste[r.selection];
  if (!wahl) return zurueck?.(p);
  const [key, g] = wahl;
  if (key === jetzt) return fehler(p, `Du bist schon ${g.name}.`);
  if (jetzt) {
    const q = new ActionFormData()
      .title("Beruf wechseln?")
      .body(`Du bist dann nicht mehr ${GEWERBE[jetzt].name}. Der alte Preis wird nicht erstattet.${jetzt === "restaurant" ? " Dein Restaurant schließt, die Kasse bekommst du ausgezahlt, der Vorrat ist weg." : ""}${jetzt === "makler" ? " Deine Kunden bekommen ihre Aufträge zurück, deine Werbetafeln werden abgenommen." : ""}`)
      .button(`§2Wechseln für ${fmt(g.preis)}`)
      .button("Abbrechen");
    const rq = await zeige(q, p);
    if (!rq || rq.canceled || rq.selection !== 0) return;
  }
  if (!abbuchen(p, g.preis)) return fehler(p, `${g.name} kostet ${fmt(g.preis)}, du hast ${fmt(stand(p))} Bargeld.`);
  setzeKasse(kasse() + g.preis);
  if (jetzt === "restaurant") restaurantAufgeben(p);
  if (jetzt === "makler") maklerAufgeben(p);
  alleGewerbe()[p.id] = key;
  speichereJson(world, K_GEWERBE, alleGewerbe());
  zeigeRang(p);
  p.sendMessage(`§aDu bist jetzt ${g.farbe}${g.name}§a! ${nutzen(g)}.${key === "restaurant" ? " Los geht es mit §e/restaurant§a." : ""}${key === "makler" ? " Dein Büro: §e/makler§a." : ""}`);
}
