// Werbetafeln: Operatoren markieren mit /werbeplatz Orte, Makler mieten dort eine Tafel mit Bild und Text (makler.js).
// Tafel und Text sind Wesen ohne Leben. Ein Klick zeigt den ganzen Text und das Angebot dazu.
//
// Speicher (Welt): geld:werbeplaetze { nr, liste: [{ nr, name, dim, x, y, z, r, weg?, tafel?: { v, von, gross, bild, text, auftrag? } }] }
// pflege() gleicht die Wesen mit dieser Liste ab, sobald ihr Gebiet geladen ist: Fehlende kommen dazu, überzählige verschwinden.

import { Player, system, world } from "@minecraft/server";
import { ActionFormData, ModalFormData } from "@minecraft/server-ui";
import { MAKLER } from "./config.js";
import { hinweis } from "./bank.js";
import { angebot, angebotText, angeboteVon, istMakler } from "./makler.js";
import { kasse, setzeKasse } from "./steuern.js";
import { abbuchen, fehler, fmt, istOperator, ladeJson, ref, saubererText, speichereJson, stand, zeige } from "./konto.js";

const K_PLAETZE = "geld:werbeplaetze";
export const TAFEL = "geld:werbetafel";
export const TAFELTEXT = "geld:tafeltext";
const B = "§3[Werbung]§f";
// Reihenfolge wie im Resource Pack (render_controllers/geld_werbetafel)
export const BILDER = ["Haus", "Schloss", "Insel", "Wald", "Berge", "Diamant", "Schwerter", "Essen", "Tiere", "Geld", "Schiff", "Herz"];

let daten;
const laden = () => (daten ??= ladeJson(world, K_PLAETZE, { nr: 0, liste: [] }));
const sichern = () => speichereJson(world, K_PLAETZE, laden());
const plaetze = () => laden().liste.filter((x) => !x.weg);
const platz = (nr) => plaetze().find((x) => x.nr === nr);

async function menue(p, titel, body, eintraege) {
  const f = new ActionFormData().title(titel).body(body);
  for (const [t] of eintraege) f.button(t);
  const r = await zeige(f, p);
  if (!r || r.canceled || r.selection === undefined) return undefined;
  return eintraege[r.selection]?.[1]();
}

function abnehmen(x) {
  x.tafel = undefined;
  sichern();
}
/** Alle Tafeln eines Maklers abnehmen (Berufswechsel). */
export function tafelnAbnehmen(id) {
  for (const x of plaetze()) if (x.tafel?.von.id === id) x.tafel = undefined;
  sichern();
}

// ---------- Operatoren: Plätze ----------

export function platzMenue(p) {
  if (!istOperator(p)) return fehler(p, "Nur für Operatoren.");
  /** @type {[string, () => any][]} */
  const e = [["§2Hier einen Platz festlegen\n§8Die Tafel zeigt dorthin, wohin du schaust", () => neuerPlatz(p)]];
  for (const x of plaetze()) e.push([`${x.name}\n§8${x.tafel ? `Tafel von ${x.tafel.von.name}` : "frei"}, bei ${x.x} ${x.y} ${x.z}`, () => platzEinzeln(p, x.nr)]);
  return menue(p, "Werbeplätze", "Hier dürfen Makler Werbetafeln aufstellen. Eine Tafel ist bis zu 4 Blöcke breit und 3 hoch. Stell dich dorthin, wo ihre Mitte stehen soll.", e);
}

async function neuerPlatz(p) {
  const o = { dim: p.dimension.id, x: Math.floor(p.location.x), y: Math.floor(p.location.y), z: Math.floor(p.location.z), r: ((Math.round(p.getRotation().y / 90) % 4) + 4) % 4 };
  if (plaetze().some((x) => x.dim === o.dim && Math.hypot(x.x - o.x, x.y - o.y, x.z - o.z) < 4)) return fehler(p, "Hier ist schon ein Werbeplatz in der Nähe (4 Blöcke Abstand).");
  const r = await zeige(new ModalFormData().title("Werbeplatz").textField("Name des Platzes", "z. B. Marktplatz").submitButton("Festlegen"), p);
  if (!r || r.canceled || !r.formValues || !istOperator(p)) return undefined;
  const d = laden();
  const nr = ++d.nr;
  const name = saubererText(r.formValues[0], 30) || `Platz ${nr}`;
  d.liste.push({ nr, name, ...o });
  sichern();
  p.sendMessage(`${B} §aWerbeplatz „${name}“ festgelegt. Makler können dort jetzt eine Tafel aufstellen.`);
  return undefined;
}

function platzEinzeln(p, nr) {
  const x = platz(nr);
  if (!x) return undefined;
  /** @type {[string, () => any][]} */
  const e = [];
  if (x.tafel) e.push(["§cTafel abnehmen", () => tafelWeg(p, nr, x.tafel.v)]);
  e.push(["§cPlatz entfernen", () => {
    if (!istOperator(p)) return;
    if (x.tafel) hinweis(x.tafel.von.id, `Ein Operator hat den Werbeplatz „${x.name}“ mit deiner Tafel entfernt.`, B);
    x.tafel = undefined;
    x.weg = true; // pflege() räumt die Wesen auf, sobald das Gebiet geladen ist
    sichern();
    p.sendMessage(`${B} Werbeplatz „${x.name}“ entfernt.`);
  }]);
  e.push(["§7« Zurück", () => platzMenue(p)]);
  return menue(p, x.name, x.tafel ? `Tafel von ${x.tafel.von.name}:\n${x.tafel.text || "(ohne Text)"}` : "Der Platz ist frei.", e);
}

function tafelWeg(p, nr, v) {
  const x = platz(nr);
  if (x?.tafel?.v !== v) return undefined;
  const von = x.tafel.von;
  if (von.id !== p.id && !istOperator(p)) return fehler(p, "Das ist nicht deine Werbetafel.");
  abnehmen(x);
  p.sendMessage(`${B} Tafel bei „${x.name}“ abgenommen.`);
  if (von.id !== p.id) hinweis(von.id, `Ein Operator hat deine Werbetafel bei „${x.name}“ abgenommen.`, B);
  return undefined;
}

// ---------- Makler: Tafeln ----------

export function tafelnMenue(p, zurueck) {
  if (!istMakler(p)) return fehler(p, "Nur für Makler.");
  const wieder = () => tafelnMenue(p, zurueck);
  /** @type {[string, () => any][]} */
  const e = plaetze().map((x) => {
    const meine = x.tafel?.von.id === p.id;
    const stand_ = !x.tafel ? "§2frei" : meine ? "deine Tafel" : `belegt von ${x.tafel.von.name}`;
    return [`${x.name}\n§8${stand_}`, () => {
      if (!x.tafel) return aufstellen(p, x.nr);
      if (!meine) return fehler(p, "Dieser Platz ist belegt."), wieder();
      return menue(p, x.name, x.tafel.text || "(ohne Text)", [["§cAbnehmen", () => tafelWeg(p, x.nr, x.tafel?.v)], ["§7« Zurück", wieder]]);
    }];
  });
  const leer = e.length === 0;
  e.push(["§7« Zurück", zurueck]);
  return menue(p, "§3Werbetafeln", leer ? "Es gibt noch keine Werbeplätze. Ein Operator legt sie mit /werbeplatz fest." : `Klein (3 breit, 2 hoch): ${fmt(MAKLER.tafelKlein)}\nGroß (4 breit, 3 hoch): ${fmt(MAKLER.tafelGross)}\n§7Die Tafel bleibt stehen, bis du sie abnimmst.`, e);
}

async function aufstellen(p, nr) {
  const meine = angeboteVon(p);
  const f = new ModalFormData()
    .title("Werbetafel")
    .dropdown("Größe", [`Klein, 3 × 2: ${fmt(MAKLER.tafelKlein)}`, `Groß, 4 × 3: ${fmt(MAKLER.tafelGross)}`], { defaultValueIndex: 0 })
    .dropdown("Bild", BILDER, { defaultValueIndex: 0 })
    .textField(`Text (höchstens ${MAKLER.tafelText} Zeichen)`, "z. B. Traumhaus am See!")
    .dropdown("Angebot dazu (Klick auf die Tafel)", ["keins", ...meine.map(([n]) => angebotText(n) ?? "?")], { defaultValueIndex: 0 })
    .submitButton("Aufstellen");
  const r = await zeige(f, p);
  if (!r || r.canceled || !r.formValues) return undefined;
  const x = platz(nr);
  if (!x || x.tafel) return fehler(p, "Dieser Platz ist nicht mehr frei.");
  if (!istMakler(p)) return undefined;
  const gross = Number(r.formValues[0]) === 1;
  const kosten = gross ? MAKLER.tafelGross : MAKLER.tafelKlein;
  if (!abbuchen(p, kosten)) return fehler(p, `Zu wenig Geld: Die Tafel kostet ${fmt(kosten)}, du hast ${fmt(stand(p))}.`);
  setzeKasse(kasse() + kosten);
  const d = laden();
  x.tafel = { v: ++d.nr, von: ref(p), gross, bild: Number(r.formValues[1]) || 0, text: saubererText(r.formValues[2], MAKLER.tafelText), auftrag: meine[Number(r.formValues[3]) - 1]?.[0] };
  sichern();
  p.sendMessage(`${B} §aDeine Tafel steht gleich bei „${x.name}“. §7Abnehmen: /makler → Werbetafeln`);
  return undefined;
}

// ---------- Wesen ----------

/** Text in Zeilen mit höchstens `max` Zeichen umbrechen. */
export function umbruch(text, max) {
  const zeilen = [""];
  for (const wort of text.split(" ")) {
    const z = zeilen[zeilen.length - 1];
    if (z && z.length + wort.length + 1 > max) zeilen.push(wort);
    else zeilen[zeilen.length - 1] = z ? `${z} ${wort}` : wort;
  }
  return zeilen.join("\n");
}

const BLICK = [[0, 1], [-1, 0], [0, -1], [1, 0]]; // r × 90° → Richtung x, z
export function baueTafel(dim, x) {
  const t = x.tafel;
  const mitte = { x: x.x + 0.5, y: x.y, z: x.z + 0.5 };
  const e = dim.spawnEntity(/** @type {any} */ (TAFEL), mitte);
  e.setRotation({ x: 0, y: x.r * 90 });
  e.setProperty("geld:bild", t.bild);
  e.setProperty("geld:gross", t.gross ? 1 : 0);
  const [vx, vz] = BLICK[x.r];
  const s = dim.spawnEntity(/** @type {any} */ (TAFELTEXT), { x: mitte.x + vx * 0.45, y: x.y + 0.1, z: mitte.z + vz * 0.45 });
  s.nameTag = t.text ? `§f${umbruch(t.text, t.gross ? 32 : 24)}` : "§7Klick mich";
  for (const w of [e, s]) w.setDynamicProperty("geld:tafel", `${x.nr}:${t.v}`);
  return [e, s];
}

const geladen = new Map(); // Platz-Nr → so oft hintereinander geladen gesehen; Wesen erscheinen etwas später als das Gebiet
function pflege() {
  const d = laden();
  for (const x of [...d.liste]) {
    let dim;
    let da = false;
    try {
      dim = world.getDimension(x.dim);
      da = dim.getBlock(x) !== undefined;
    } catch {
      // nicht geladen
    }
    geladen.set(x.nr, da ? (geladen.get(x.nr) ?? 0) + 1 : 0);
    if (!da || (geladen.get(x.nr) ?? 0) < 3) continue;
    const wesen = [TAFEL, TAFELTEXT].flatMap((type) => dim.getEntities({ type, location: { x: x.x + 0.5, y: x.y, z: x.z + 0.5 }, maxDistance: 2 }));
    const soll = x.tafel ? `${x.nr}:${x.tafel.v}` : undefined;
    const richtig = wesen.filter((e) => e.getDynamicProperty("geld:tafel") === soll);
    if (soll && wesen.length === 2 && richtig.length === 2 && richtig[0].typeId !== richtig[1].typeId) continue;
    wesen.forEach((e) => e.remove());
    if (x.tafel) baueTafel(dim, x);
    else if (x.weg) {
      d.liste.splice(d.liste.indexOf(x), 1);
      geladen.delete(x.nr);
      sichern();
    }
  }
}

function klick(p, e) {
  if (!e.isValid) return undefined;
  const nr = Number(String(e.getDynamicProperty("geld:tafel") ?? "").split(":")[0]);
  const x = platz(nr);
  const t = x?.tafel;
  if (!t) return undefined;
  /** @type {[string, () => any][]} */
  const a = [];
  const ang = t.auftrag ? angebotText(t.auftrag) : undefined;
  if (ang) a.push([`§2Zum Angebot\n§8${ang}`, () => angebot(p, t.auftrag)]);
  if (t.von.id === p.id || istOperator(p)) a.push(["§cTafel abnehmen", () => tafelWeg(p, nr, t.v)]);
  a.push(["Schließen", () => undefined]);
  return menue(p, "Werbung", `${t.text || "§7(ohne Text)"}§r\n\n§7Makler: ${t.von.name}`, a);
}

export function initWerbetafeln() {
  const letzter = new Map(); // Spieler-ID → Tick: Ein Klick kann zwei Ereignisse auslösen
  const einmal = (p, e) => {
    if (system.currentTick - (letzter.get(p.id) ?? -99) < 5) return;
    letzter.set(p.id, system.currentTick);
    void klick(p, e);
  };
  world.beforeEvents.playerInteractWithEntity.subscribe((ev) => {
    if (ev.target.typeId !== TAFEL) return;
    ev.cancel = true;
    const { player: p, target: e } = ev;
    system.run(() => einmal(p, e));
  });
  world.afterEvents.entityHitEntity.subscribe(({ damagingEntity: p, hitEntity: e }) => {
    if (p instanceof Player && e.isValid && e.typeId === TAFEL) einmal(p, e);
  });
  world.afterEvents.playerLeave.subscribe(({ playerId }) => letzter.delete(playerId));
  system.runInterval(pflege, 40);
}
