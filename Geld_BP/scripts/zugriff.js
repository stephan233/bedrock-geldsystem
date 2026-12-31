// Spieler-Zugriff für Operatoren (Shop → Spieler-Zugriff): Bargeld, Bankkonten, Inventar, Rüstung und Endertruhe ansehen und
// ändern. Jede Änderung steht im Protokoll und wird allen Operatoren gemeldet.
// An Inventar und Endertruhe kommt ein Pack nur, wenn der Spieler online ist. Dafür wird jede Minute der letzte Stand
// gemerkt, den Operatoren dann ansehen, aber nicht ändern können. Geld lässt sich auch offline ändern.
//
// Speicher (Welt): geld:stand:<Spieler-ID> { t, inv, ruest, ender } je [[Anzahl, Übersetzungsschlüssel, Name?]]
//                  geld:zugriffe { n, liste: [{ n, t }] } · Spieler: geld:zugriffeGelesen

import { EquipmentSlot, system, world } from "@minecraft/server";
import { ActionFormData, ModalFormData } from "@minecraft/server-ui";
import { bankkonten, setzeBankkonto } from "./bank.js";
import { bekannteSpieler, buchen, abbuchenBis, fehler, fmt, gibStack, gutschreiben, inventar, istOperator, itemName, ladeJson, onlineSpieler, speichereJson, standVon, zeige } from "./konto.js";

const K_STAND = "geld:stand:";
const K_LOG = "geld:zugriffe";
const K_GELESEN = "geld:zugriffeGelesen";
const MAX_GELD = 1000000000;
const PLAETZE = [
  [EquipmentSlot.Head, "Kopf"],
  [EquipmentSlot.Chest, "Brust"],
  [EquipmentSlot.Legs, "Beine"],
  [EquipmentSlot.Feet, "Füße"],
  [EquipmentSlot.Offhand, "Zweithand"],
];
const ORTE = { inv: "Inventar", ruest: "Rüstung und Zweithand", ender: "Endertruhe" };

// ---------- Protokoll ----------

function protokoll(text) {
  const l = ladeJson(world, K_LOG, { n: 0, liste: [] });
  l.n += 1;
  l.liste.push({ n: l.n, t: `§7[${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC]§f ${text}` });
  l.liste = l.liste.slice(-60);
  speichereJson(world, K_LOG, l);
  for (const p of world.getAllPlayers()) {
    if (!istOperator(p)) continue;
    p.sendMessage(`§3[Zugriff] §f${text}`);
    p.setDynamicProperty(K_GELESEN, l.n);
  }
}

export function zugriffLogin(p) {
  if (!istOperator(p)) return;
  const l = ladeJson(world, K_LOG, { n: 0, liste: [] });
  const neu = l.n - Number(p.getDynamicProperty(K_GELESEN) ?? 0);
  if (neu > 0) p.sendMessage(`§3[Zugriff] §f${neu} neue Eingriffe von Operatoren: Shop → Spieler-Zugriff → Protokoll`);
}

async function protokollMenue(p) {
  const l = ladeJson(world, K_LOG, { n: 0, liste: [] });
  p.setDynamicProperty(K_GELESEN, l.n);
  const f = new ActionFormData().title("Protokoll").body(l.liste.length ? l.liste.map((x) => x.t).reverse().join("\n") : "Noch keine Eingriffe.").button("§7« Zurück");
  const r = await zeige(f, p);
  if (r?.selection === 0) return zugriffMenue(p);
}

// ---------- Plätze eines Spielers ----------

const kennung = (s) => (s ? `${s.typeId}*${s.amount}*${s.nameTag ?? ""}` : "");
const enderkiste = (z) => /** @type {any} */ (z.getComponent("minecraft:ender_inventory"))?.container;

/** Alle belegten Plätze: [{ s, lies(), leere(), wo }] */
function plaetze(z, ort) {
  if (ort === "ruest") {
    const k = z.getComponent("minecraft:equippable");
    return PLAETZE.map(([slot, wo]) => ({ wo, lies: () => k?.getEquipment(slot), leere: () => k.setEquipment(slot, undefined) }))
      .map((x) => ({ ...x, s: x.lies() }))
      .filter((x) => x.s);
  }
  const c = ort === "ender" ? enderkiste(z) : inventar(z);
  const liste = [];
  for (let i = 0; c && i < c.size; i++) {
    const s = c.getItem(i);
    if (s) liste.push({ s, wo: "", lies: () => c.getItem(i), leere: () => c.setItem(i, undefined) });
  }
  return liste;
}

const text = (n, name, wo) => ({ rawtext: [{ text: `${wo ? `${wo}: ` : ""}${n}× ` }, name] });
const nameVon = (s) => (s.nameTag ? { text: s.nameTag } : itemName(s));

// ---------- Letzter Stand für offline ----------

const gemerkt = new Map(); // Spieler-ID → zuletzt gespeicherter Text
function merke(p) {
  const kurz = (ort) => plaetze(p, ort).map(({ s }) => (s.nameTag ? [s.amount, s.localizationKey, s.nameTag] : [s.amount, s.localizationKey]));
  const daten = { inv: kurz("inv"), ruest: kurz("ruest"), ender: kurz("ender") };
  const neu = JSON.stringify(daten);
  if (gemerkt.get(p.id) === neu) return;
  gemerkt.set(p.id, neu);
  speichereJson(world, K_STAND + p.id, { t: Date.now(), ...daten });
}

// ---------- Menüs ----------

export async function zugriffMenue(p, zurueck) {
  if (!istOperator(p)) return fehler(p, "Nur für Operatoren.");
  const da = (x) => onlineSpieler(x.id) !== undefined;
  const liste = bekannteSpieler().sort((a, b) => Number(da(b)) - Number(da(a)));
  const f = new ActionFormData().title("Spieler-Zugriff").body("Wessen Konten und Sachen willst du sehen? Jede Änderung wird allen Operatoren gemeldet.");
  f.button("§3Protokoll");
  for (const x of liste) f.button(`${x.name}\n${da(x) ? "§2online" : "§8offline – Items nur ansehen"}`);
  if (zurueck) f.button("§7« Zurück");
  const r = await zeige(f, p);
  if (!r || r.canceled || r.selection === undefined) return;
  if (r.selection === 0) return protokollMenue(p);
  const x = liste[r.selection - 1];
  return x ? spielerMenue(p, x) : zurueck?.(p);
}

async function spielerMenue(p, x) {
  if (!istOperator(p)) return;
  const f = new ActionFormData().title(x.name).body(onlineSpieler(x.id) ? "§2online" : "§eOffline: Items zeigen den letzten bekannten Stand und lassen sich nicht ändern.");
  const knoepfe = [];
  const knopf = (t, tun) => {
    f.button(t);
    knoepfe.push(tun);
  };
  knopf(`Bargeld\n§2${fmt(standVon(x))}`, () => bargeld(p, x));
  for (const kt of bankkonten(x.id)) knopf(`Bankkonto ${kt.nr}\n§2${fmt(kt.stand)}`, () => konto(p, x, kt.nr));
  for (const ort of Object.keys(ORTE)) knopf(ORTE[ort], () => itemMenue(p, x, ort));
  knopf("§7« Zurück", () => zugriffMenue(p));
  const r = await zeige(f, p);
  if (!r || r.canceled || r.selection === undefined) return;
  return knoepfe[r.selection]?.();
}

async function neuerBetrag(p, titel, alt) {
  const f = new ModalFormData().title(titel).textField(`Bisher ${fmt(alt)}. Neuer Stand in $:`, "0", { defaultValue: String(alt) }).submitButton("Speichern");
  const r = await zeige(f, p);
  if (!r || r.canceled || !r.formValues || !istOperator(p)) return undefined;
  const roh = String(r.formValues[0] ?? "").replace(/[.\s$]/g, "");
  const n = /^\d+$/.test(roh) ? Number(roh) : NaN;
  if (!(n <= MAX_GELD)) {
    fehler(p, `Bitte eine ganze Zahl von 0 bis ${fmt(MAX_GELD)}.`);
    return undefined;
  }
  return n;
}

async function bargeld(p, x) {
  const alt = standVon(x);
  const n = await neuerBetrag(p, `Bargeld von ${x.name}`, alt);
  if (n === undefined || n === alt) return spielerMenue(p, x);
  // Nur den Unterschied buchen: Was der Spieler inzwischen verdient hat, bleibt erhalten
  const online = onlineSpieler(x.id);
  if (n < alt) abbuchenBis(x, alt - n);
  else if (online) buchen(online, n - alt);
  else gutschreiben(x, n - alt);
  protokoll(`${p.name} hat das Bargeld von ${x.name} geändert: ${fmt(alt)} → ${fmt(n)}`);
  return spielerMenue(p, x);
}

async function konto(p, x, nr) {
  const alt = bankkonten(x.id).find((k) => k.nr === nr)?.stand;
  if (alt === undefined) return spielerMenue(p, x);
  const n = await neuerBetrag(p, `Bankkonto ${nr} von ${x.name}`, alt);
  if (n === undefined || n === alt) return spielerMenue(p, x);
  if (setzeBankkonto(x.id, nr, alt, n)) protokoll(`${p.name} hat Bankkonto ${nr} von ${x.name} geändert: ${fmt(alt)} → ${fmt(n)}`);
  else fehler(p, "Der Kontostand hat sich gerade geändert. Bitte noch einmal.");
  return spielerMenue(p, x);
}

async function itemMenue(p, x, ort) {
  if (!istOperator(p)) return;
  const z = onlineSpieler(x.id);
  const f = new ActionFormData().title(`${ORTE[ort]}: ${x.name}`);
  const alt = z ? undefined : ladeJson(world, K_STAND + x.id, null);
  const zeilen = z ? plaetze(z, ort).map(({ s, wo }) => text(s.amount, nameVon(s), wo)) : (alt?.[ort] ?? []).map(([n, key, name]) => text(n, name ? { text: name } : { translate: key }, ""));
  const kopf = z ? "" : alt ? `§eStand vom ${new Date(alt.t).toISOString().slice(0, 16).replace("T", " ")} UTC§r\n\n` : "§eNoch kein Stand bekannt.§r\n\n";
  f.body({ rawtext: [{ text: kopf }, ...(zeilen.length ? zeilen.flatMap((q) => [...q.rawtext, { text: "\n" }]) : [{ text: "Leer." }])] });
  const knoepfe = [];
  if (z && zeilen.length) {
    f.button("§6Wegnehmen");
    knoepfe.push(() => wegnehmen(p, x, ort));
  }
  if (z && ort !== "ruest") {
    f.button("§2Hineinlegen");
    knoepfe.push(() => hineinlegen(p, x, ort));
  }
  f.button("§7« Zurück");
  knoepfe.push(() => spielerMenue(p, x));
  const r = await zeige(f, p);
  if (!r || r.canceled || r.selection === undefined) return;
  return knoepfe[r.selection]?.();
}

/** Auswahl per Schalter; gibt die gewählten Einträge zurück. */
async function waehle(p, titel, liste) {
  const f = new ModalFormData().title(titel);
  for (const { s, wo } of liste) f.toggle(text(s.amount, nameVon(s), wo), { defaultValue: false });
  f.submitButton(titel);
  const r = await zeige(f, p);
  if (!r || r.canceled || !r.formValues || !istOperator(p)) return [];
  return liste.filter((_, i) => r.formValues[i] === true);
}

const aufzaehlung = (items) => items.map((s) => `${s.amount}× ${s.nameTag ?? s.typeId.replace(/^\w+:/, "")}`).join(", ");

async function wegnehmen(p, x, ort) {
  const z = onlineSpieler(x.id);
  if (!z) return itemMenue(p, x, ort);
  // Geldbeutel und Amtskleidung sind gesperrt und kämen sofort wieder
  const wahl = await waehle(p, "Wegnehmen", plaetze(z, ort).filter(({ s }) => s.lockMode === "none"));
  if (wahl.length === 0 || !z.isValid) return itemMenue(p, x, ort);
  if (z.id !== p.id && inventar(p).emptySlotsCount < wahl.length) {
    fehler(p, `Du brauchst ${wahl.length} freie Plätze im Inventar.`);
    return itemMenue(p, x, ort);
  }
  const weg = [];
  for (const w of wahl) {
    const s = w.lies();
    if (kennung(s) !== kennung(w.s)) continue; // hat der Spieler inzwischen bewegt
    w.leere();
    gibStack(p, s);
    weg.push(s);
  }
  if (weg.length < wahl.length) p.sendMessage("§eEin Teil war nicht mehr an seinem Platz.");
  if (weg.length) protokoll(`${p.name} hat ${x.name} weggenommen (${ORTE[ort]}): ${aufzaehlung(weg)}`);
  return itemMenue(p, x, ort);
}

async function hineinlegen(p, x, ort) {
  const z = onlineSpieler(x.id);
  if (!z) return itemMenue(p, x, ort);
  const meins = plaetze(p, "inv").filter(({ s }) => s.lockMode === "none");
  if (meins.length === 0) return fehler(p, "Du hast nichts dabei, was du hineinlegen kannst.");
  const wahl = await waehle(p, "Hineinlegen", meins);
  const c = z.isValid ? (ort === "ender" ? enderkiste(z) : inventar(z)) : undefined;
  if (wahl.length === 0 || !c) return itemMenue(p, x, ort);
  const rein = [];
  for (const w of wahl) {
    const s = w.lies();
    if (kennung(s) !== kennung(w.s)) continue;
    w.leere();
    const rest = c.addItem(s);
    const n = s.amount - (rest?.amount ?? 0);
    if (rest) {
      gibStack(p, rest);
      p.sendMessage("§eDort ist kein Platz mehr. Der Rest bleibt bei dir.");
    }
    if (n > 0) rein.push({ amount: n, nameTag: s.nameTag, typeId: s.typeId });
  }
  if (rein.length) protokoll(`${p.name} hat ${x.name} hineingelegt (${ORTE[ort]}): ${aufzaehlung(rein)}`);
  return itemMenue(p, x, ort);
}

export function initZugriff() {
  const alle = () => {
    for (const p of world.getAllPlayers()) {
      try {
        merke(p);
      } catch (e) {
        console.warn(`[Geldsystem] Stand ${p.name}: ${e}`);
      }
    }
  };
  system.runInterval(alle, 1200); // jede Minute
  world.afterEvents.playerLeave.subscribe(({ playerId }) => gemerkt.delete(playerId));
}
