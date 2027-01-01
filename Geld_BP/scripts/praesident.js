// Amt des Präsidenten (Name in namen.js): darf alles, was der Bürgermeister darf, und dazu mit /praesident
//   Geld aus der Staatskasse auszahlen (jede Auszahlung wird den Operatoren gemeldet)
//   die Steuer festlegen
//   der Bank das Leihen beim Staat verbieten, Frist und Zinsen dafür festlegen
// Operatoren können dasselbe Menü benutzen.

import { ActionFormData, ModalFormData } from "@minecraft/server-ui";
import { BANK, STEUER_MAX } from "./config.js";
import { NAMEN } from "./namen.js";
import { bankStand, hinweis, melde, setzeStaatsregeln, staatsschulden } from "./bank.js";
import { istPraesident } from "./berufe.js";
import { bekannteSpieler, fehler, fmt, geldGesperrt, gutschreiben, istOperator, saubererText, zeige } from "./konto.js";
import { kasse, setzeKasse, setzeSteuer, steuersatz } from "./steuern.js";

export const darfRegieren = (p) => istPraesident(p) || istOperator(p);
const nein = (p) => fehler(p, `Nur für ${NAMEN.praesident} und Operatoren.`);
const S = "§b[Regierung]§f";
const zahl = (v) => {
  const t = String(v ?? "").replace(/[.\s$%]/g, "");
  return /^\d+$/.test(t) ? Number(t) : NaN;
};

export async function regierungMenue(p, zurueck) {
  if (!darfRegieren(p)) return nein(p);
  if (geldGesperrt(p)) return undefined;
  const s = staatsschulden();
  const wieder = (q) => regierungMenue(q, zurueck);
  const f = new ActionFormData()
    .title("§bRegierung")
    .body(
      [
        `Staatskasse: §a${fmt(kasse())}`,
        `§fSteuer: §e${steuersatz() > 0 ? `${fmt(steuersatz())} pro Minecraft-Tag` : "keine"}`,
        `§fBank: §a${fmt(bankStand())}`,
        `§fSchulden der Bank beim Staat: ${s.offen > 0 ? `§c${fmt(s.offen)}§f${s.rest === undefined ? ", ohne Frist" : `, noch ${s.rest} Tage`}` : "§7keine"}`,
        `§fNeues Leihen: ${s.gesperrt ? "§cverboten" : `§2erlaubt§f, ${s.zins} % Zinsen, ${s.frist > 0 ? `${s.frist} Tage Frist` : "ohne Frist"}`}`,
        "§7Auszahlungen werden den Operatoren gemeldet.",
      ].join("\n")
    )
    .button("§6Aus der Staatskasse auszahlen")
    .button("§eSteuer festlegen")
    .button(s.gesperrt ? "§2Bank darf wieder leihen" : "§cBank das Leihen verbieten")
    .button("Frist und Zinsen für die Bank")
    .button("§7« Zurück");
  const r = await zeige(f, p);
  if (!r || r.canceled) return undefined;
  if (r.selection === 0) return auszahlen(p);
  if (r.selection === 1) return steuer(p);
  if (r.selection === 2) {
    if (!darfRegieren(p)) return nein(p);
    setzeStaatsregeln({ gesperrt: !s.gesperrt });
    melde(s.gesperrt ? `${p.name} erlaubt der Bank wieder, Geld vom Staat zu leihen.` : `${p.name} verbietet der Bank, Geld vom Staat zu leihen.`, true);
    return wieder(p);
  }
  if (r.selection === 3) return regeln(p, wieder);
  return zurueck?.(p);
}

async function auszahlen(p) {
  const liste = bekannteSpieler();
  const r = await zeige(
    new ModalFormData()
      .title("Auszahlen")
      .dropdown(`Staatskasse: §a${fmt(kasse())}§r\n\nAn wen?`, liste.map((x) => x.name), { defaultValueIndex: 0 })
      .textField("Betrag in $", "z. B. 5000", { defaultValue: "" })
      .textField("Wofür? (Die Operatoren sehen das)", "z. B. Brücke gebaut", { defaultValue: "" })
      .submitButton("Auszahlen"),
    p
  );
  if (!r || r.canceled || !r.formValues) return undefined;
  const z = liste[Number(r.formValues[0])];
  const b = zahl(r.formValues[1]);
  const grund = saubererText(r.formValues[2], 100);
  if (!darfRegieren(p)) return nein(p);
  if (!z) return undefined;
  if (!(b > 0)) return fehler(p, "Bitte einen ganzen Betrag über 0 eingeben.");
  if (b > kasse()) return fehler(p, `In der Staatskasse sind nur ${fmt(kasse())}.`);
  setzeKasse(kasse() - b);
  gutschreiben(z, b);
  const wofuer = grund ? ` „${grund}“` : "";
  hinweis(z.id, `§aDu hast §e${fmt(b)}§a aus der Staatskasse bekommen.${wofuer}`, S);
  p.sendMessage(`${S} ${fmt(b)} an ${z.name} ausgezahlt. Staatskasse: ${fmt(kasse())}`);
  return melde(`${p.name} hat ${fmt(b)} aus der Staatskasse an ${z.name} ausgezahlt.${wofuer} Noch drin: ${fmt(kasse())}`);
}

async function steuer(p) {
  const r = await zeige(new ModalFormData().title("Steuer").textField(`Steuer pro Minecraft-Tag in $, 0 bis ${fmt(STEUER_MAX)} (0 = keine)`, "z. B. 20", { defaultValue: String(steuersatz()) }).submitButton("Festlegen"), p);
  if (!r || r.canceled || !r.formValues) return undefined;
  if (!darfRegieren(p)) return nein(p);
  return setzeSteuer(p, zahl(r.formValues[0]));
}

async function regeln(p, wieder) {
  const s = staatsschulden();
  const r = await zeige(
    new ModalFormData()
      .title("Bank leiht beim Staat")
      .textField(`Frist in Minecraft-Tagen, 0 bis ${BANK.staatFristMax} (0 = ohne)\n§7Danach wird das Geld von selbst vom Konto der Bank abgebucht.`, "z. B. 100", { defaultValue: String(s.frist) })
      .textField(`Zinsen in Prozent, 0 bis ${BANK.staatZinsMax}\n§7Einmalig beim Leihen, gilt nur für neues Geld.`, "z. B. 5", { defaultValue: String(s.zins) })
      .toggle(s.offen > 0 ? `Die Frist gilt auch für die jetzigen Schulden (${fmt(s.offen)}), gezählt ab heute` : "Die Frist gilt auch für alte Schulden (gerade keine)", { defaultValue: false })
      .submitButton("Speichern"),
    p
  );
  if (!r || r.canceled || !r.formValues) return undefined;
  const frist = zahl(r.formValues[0]);
  const zins = zahl(r.formValues[1]);
  if (!darfRegieren(p)) return nein(p);
  if (!(frist <= BANK.staatFristMax)) return fehler(p, `Frist: 0 bis ${BANK.staatFristMax} Tage.`);
  if (!(zins <= BANK.staatZinsMax)) return fehler(p, `Zinsen: 0 bis ${BANK.staatZinsMax} %.`);
  setzeStaatsregeln({ frist, zins }, r.formValues[2] === true);
  melde(`${p.name} hat festgelegt: Leiht die Bank beim Staat, kostet das ${zins} % Zinsen, ${frist > 0 ? `Frist ${frist} Tage` : "ohne Frist"}.`, true);
  return wieder(p);
}
