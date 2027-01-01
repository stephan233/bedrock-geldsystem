// Server-Shop: Menü zum Kaufen und Verkaufen, dazu die Knöpfe für Essen, Klagen/Beantragungen, Ämter und Abstimmungen.

import { ItemTypes } from "@minecraft/server";
import { ActionFormData, ModalFormData } from "@minecraft/server-ui";
import { MODULE, SHOP, verkaufspreis } from "./config.js";
import { beantragenMenue } from "./antraege.js";
import { anklageErheben } from "./gericht.js";
import { darfRegieren, regierungMenue } from "./praesident.js";
import { NAMEN } from "./namen.js";
import { aemterMenue, berufKaufen, istGesundheitsamt, istWeihnachtsmann } from "./berufe.js";
import { essenMenue } from "./essen.js";
import { geschenkMenue } from "./weihnachten.js";
import { zugriffMenue } from "./zugriff.js";
import { amtMenue, gibtLokale, hatRestaurant, lokaleMenue, restaurantMenue } from "./restaurant.js";
import { clanMenue } from "./clans.js";
import { bereichMenue } from "./bereiche.js";
import { maklerMenue } from "./makler.js";
import { zeitungMenue } from "./zeitung.js";
import { gibtStrukturen, strukturenMenue } from "./strukturen.js";
import { verschenkeKuscheltier } from "./kuscheltier.js";
import { anzahlEingang, eingangMenue, hatEingang } from "./eingang.js";
import { abstimmungMenue, darfAbstimmen } from "./abstimmung.js";
import { stand, abbuchen, buchen, fmt, fehler, gibItems, istOperator, zaehle, entferne, zeige } from "./konto.js";

let kategorien = SHOP;
const bildVon = (it) => (it.bild ? `textures/${it.bild}` : undefined);

/** Unbekannte Item-IDs (z. B. nach Minecraft-Updates umbenannt) aussortieren statt abzustürzen. */
export function pruefeSortiment() {
  kategorien = SHOP.map((k) => ({
    name: k.name,
    items: k.items.filter((it) => {
      const ok = ItemTypes.get(it.id) !== undefined;
      if (!ok) console.warn(`[Geldsystem] Unbekanntes Item im Shop ausgelassen: ${it.id}`);
      return ok;
    }),
  })).filter((k) => k.items.length > 0);
}

export async function oeffneShop(p) {
  const f = new ActionFormData().title("§lShop").body(`Dein Kontostand: §a${fmt(stand(p))}`);
  const knoepfe = [];
  const knopf = (text, tun) => {
    f.button(text);
    knoepfe.push(tun);
  };
  knopf("§2Kaufen", () => kaufMenue(p));
  knopf("§6Verkaufen", () => verkaufMenue(p));
  knopf("§4Essen bestellen", () => essenMenue(p, oeffneShop));
  if (MODULE.bereiche || MODULE.makler) knopf("§6Grundstücke und Makler\n§8Gebiet sichern, Angebote ansehen", () => grundstueckMenue(p));
  if (MODULE.restaurant && gibtLokale(p)) knopf("§6Lokale\n§8Restaurants, Speisekarten, Teleport", () => lokaleMenue(p, oeffneShop));
  knopf("§9Beantragen und Anklage", () => antragMenue(p));
  if (istWeihnachtsmann(p)) knopf("§cGeschenk verschicken\n§8Ho ho ho!", () => geschenkMenue(p, kategorien, oeffneShop));
  if (hatEingang(p)) knopf(`§5Klagen und Beantragungen\n§8${anzahlEingang(p)} offen`, () => eingangMenue(p, oeffneShop));
  if (MODULE.clans) knopf("§3Clans", () => clanMenue(p, oeffneShop));
  if (MODULE.zeitung) knopf("§5Zeitung", () => zeitungMenue(p, oeffneShop));
  if (MODULE.restaurant && hatRestaurant(p)) knopf("§6Mein Restaurant", () => restaurantMenue(p, oeffneShop));
  if (darfRegieren(p)) knopf("§bRegierung\n§8Staatskasse, Steuer, Bankkredit", () => regierungMenue(p, oeffneShop));
  if (istGesundheitsamt(p)) knopf("§cGesundheitsamt", () => amtMenue(p, oeffneShop));
  if (istOperator(p)) knopf(`§6Ämter vergeben\n§8Bankdirektor, Richter, Bürgermeister, ${NAMEN.praesident}, Weihnachtsmann, Journalist, Gesundheitsamt`, () => aemterMenue(p, oeffneShop));
  if (istOperator(p)) knopf("§3Spieler-Zugriff\n§8Konten, Inventar, Endertruhe", () => zugriffMenue(p, oeffneShop));
  if (istOperator(p)) knopf("§6Verschenken\n§8Kuscheltiere, Sprenkel-Werkzeuge", () => verschenkeKuscheltier(p, oeffneShop));
  if (istOperator(p)) knopf("§3Abstimmungen", () => abstimmungMenue(p));
  else if (darfAbstimmen(p)) knopf("§3Jetzt abstimmen", () => abstimmungMenue(p));
  const r = await zeige(f, p);
  if (!r || r.canceled || r.selection === undefined) return;
  return knoepfe[r.selection]?.();
}

async function untermenue(p, titel, eintraege) {
  const f = new ActionFormData().title(titel).body("Was möchtest du tun?");
  for (const [text] of eintraege) f.button(text);
  f.button("§7« Zurück");
  const r = await zeige(f, p);
  if (!r || r.canceled || r.selection === undefined) return;
  return (eintraege[r.selection]?.[1] ?? (() => oeffneShop(p)))();
}

const grundstueckMenue = (p) =>
  untermenue(p, "Grundstücke und Makler", [
    ...(MODULE.bereiche ? [["§6Bereiche und Grundstücke\n§8Gebiet sichern, Grundstücke kaufen", () => bereichMenue(p, grundstueckMenue)]] : []),
    ...(MODULE.makler ? [["§3Makler\n§8Angebote ansehen, verkaufen lassen", () => maklerMenue(p, grundstueckMenue)]] : []),
  ]);

const antragMenue = (p) =>
  untermenue(p, "Beantragen und Anklage", [
    ["§9Beantragen\n§8Geldautomat, Gefängnisbesuch, Sonstiges", () => beantragenMenue(p, antragMenue)],
    ["§cAnklage\n§8Einen Spieler vor Gericht bringen", () => anklageErheben(p)],
  ]);

async function kaufMenue(p) {
  const f = new ActionFormData().title("Kaufen").body(`Kontostand: §a${fmt(stand(p))}`);
  const extras = [
    ["§2Berufe\n§8Holzfäller, Minengräber, Winterdienst, Fischer, Restaurant, Makler", () => berufKaufen(p, kaufMenue)],
    ...(gibtStrukturen() ? [["§3Strukturen\n§8Koordinaten von Dorf, Tempel, Endstadt …", () => strukturenMenue(p, kaufMenue)]] : []),
    ["§7« Zurück", () => oeffneShop(p)],
  ];
  for (const k of kategorien) f.button(k.name);
  for (const [text] of extras) f.button(String(text));
  const r = await zeige(f, p);
  if (!r || r.canceled || r.selection === undefined) return;
  if (r.selection < kategorien.length) return kaufKategorie(p, kategorien[r.selection]);
  const tun = extras[r.selection - kategorien.length]?.[1];
  if (typeof tun === "function") return tun();
}

async function kaufKategorie(p, kat) {
  const f = new ActionFormData().title(`Kaufen – ${kat.name}`).body(`Kontostand: §a${fmt(stand(p))}`);
  for (const it of kat.items) f.button(`${it.name}\n§2${fmt(it.preis)}${verkaufspreis(it) < it.preis ? ` §8(Verkauf ${fmt(verkaufspreis(it))})` : ""}`, bildVon(it));
  f.button("§7« Zurück");
  const r = await zeige(f, p);
  if (!r || r.canceled) return;
  if (r.selection === kat.items.length) return kaufMenue(p);
  return kaufen(p, kat.items[r.selection], kat);
}

async function kaufen(p, it, kat) {
  const leistbar = Math.min(64, Math.floor(stand(p) / it.preis));
  if (leistbar < 1) {
    fehler(p, `Zu wenig Geld: ${it.name} kostet ${fmt(it.preis)}, du hast ${fmt(stand(p))}.`);
    return kaufKategorie(p, kat);
  }
  const f = new ModalFormData()
    .title(`${it.name} kaufen`)
    .slider(`Anzahl (je ${fmt(it.preis)}, du hast ${fmt(stand(p))})`, 1, Math.max(2, leistbar), {
      defaultValue: 1,
      valueStep: 1,
    })
    .submitButton("Kaufen");
  const r = await zeige(f, p);
  if (!r || r.canceled) return;
  const anzahl = Math.floor(Number(r.formValues?.[0] ?? 1));
  const kosten = anzahl * it.preis;
  if (anzahl < 1 || !abbuchen(p, kosten)) {
    return fehler(p, `Zu wenig Geld für ${anzahl}× ${it.name} (${fmt(kosten)}).`);
  }
  gibItems(p, it.id, anzahl);
  p.sendMessage(`§aGekauft: §e${anzahl}× ${it.name}§a für §e${fmt(kosten)}§a. Kontostand: ${fmt(stand(p))}`);
}

async function verkaufMenue(p) {
  const angebot = [];
  for (const k of kategorien) {
    for (const it of k.items) {
      const n = zaehle(p, it.id);
      if (n > 0) angebot.push({ ...it, hast: n, vp: verkaufspreis(it) });
    }
  }
  if (angebot.length === 0) {
    fehler(p, "Du hast nichts dabei, was der Shop ankauft.");
    return oeffneShop(p);
  }
  const f = new ActionFormData().title("Verkaufen").body("Was möchtest du verkaufen?");
  for (const it of angebot) f.button(`${it.name} §8(${it.hast}×)\n§6${fmt(it.vp)} pro Stück`, bildVon(it));
  f.button("§7« Zurück");
  const r = await zeige(f, p);
  if (!r || r.canceled) return;
  if (r.selection === angebot.length) return oeffneShop(p);
  return verkaufen(p, angebot[r.selection]);
}

async function verkaufen(p, it) {
  const preis = it.vp;
  let anzahl = 1;
  if (it.hast > 1) {
    const f = new ModalFormData()
      .title(`${it.name} verkaufen`)
      .slider(`Anzahl (je ${fmt(preis)})`, 1, it.hast, { defaultValue: it.hast, valueStep: 1 })
      .submitButton("Verkaufen");
    const r = await zeige(f, p);
    if (!r || r.canceled) return;
    anzahl = Math.floor(Number(r.formValues?.[0] ?? 1));
  }
  // Inventar kann sich inzwischen geändert haben → neu zählen
  anzahl = Math.min(anzahl, zaehle(p, it.id));
  if (anzahl < 1) return fehler(p, `Du hast kein(e) ${it.name} mehr.`);
  entferne(p, it.id, anzahl);
  buchen(p, anzahl * preis);
  p.sendMessage(`§aVerkauft: §e${anzahl}× ${it.name}§a für §e${fmt(anzahl * preis)}§a. Kontostand: ${fmt(stand(p))}`);
}
