// Geldsystem – Behavior Pack für Minecraft Bedrock (Script API @minecraft/server 2.1.0, server-ui 2.0.0)
//
// Spieler:   /bank  /geldanzeige  /geld  /pay <spieler> <betrag>  /shop  /swap <spieler> <preis>  /code <code>  /kasse  /geldhilfe
// Bank:      /bankverwaltung (Verwaltung, für Admins, Bankdirektor und Bankbeauftragte)  /antraege (auch Bürgermeister)
// Gericht:   /gericht [eröffnen|beenden]   Operator: /job <spieler> <beruf>  /gefaengnis
// Operator:  /automat  /bankbeauftragter <spieler> <ja|nein>  /sperre|/entsperre <spieler> <teleport|geld|alles>
//            /geben <spieler> <betrag>  /kristall <spieler> <anzahl>  /steuer <0-10000>  /auszahlen <spieler> <betrag>
// Alle Befehle gehen auch mit Namensraum, z. B. /geld:pay.

import {
  world,
  system,
  Player,
  CommandPermissionLevel,
  CustomCommandParamType,
  CustomCommandStatus,
} from "@minecraft/server";
import { START_GELD, KRISTALL_WERT, STEUER_MAX } from "./config.js";
import { CODES } from "./codes.js";
import { NAMEN } from "./namen.js";
import {
  initKonto,
  merkeSpieler,
  ref,
  stand,
  buchen,
  abbuchen,
  abbuchenBis,
  fmt,
  fehler,
  gibItems,
  inventar,
  offeneGutschriftenAuszahlen,
  setze,
  ladeJson,
  speichereJson,
  speichereZahl,
  geldGesperrt,
  zeige,
  TAG_SPERRE_GELD,
  TAG_SPERRE_TP,
} from "./konto.js";
import { pruefeSortiment, oeffneShop } from "./shop.js";
import { initTruhen } from "./truhen.js";
import { initSteuern, steuersatz, kasse, setzeKasse, K_STEUER } from "./steuern.js";
import { swap } from "./handel.js";
import { initHud, schalteHud } from "./hud.js";
import { initBank, bankMenue, bankLogin, verwaltung, TAG_BEAUFTRAGT } from "./bank.js";
import { initAutomat, AUTOMAT } from "./automat.js";
import { istGutschein, einloesenInHand } from "./gutscheine.js";
import { antraegeLogin, antraegeVerwaltung } from "./antraege.js";
import { setzeBeruf } from "./berufe.js";
import { initAusstattung, pruefeAusstattung, pruefeGeldbeutel, KREDITKARTE, SHOP_ITEM } from "./ausstattung.js";
import { befehlGericht, gerichtLogin } from "./gericht.js";
import { gefaengnisMenue, initGefaengnis } from "./gefaengnis.js";
import { abstimmungLogin, abstimmungMenue, initAbstimmung } from "./abstimmung.js";
import { initAbbau } from "./abbau.js";
import { initGruppentruhe } from "./gruppentruhe.js";
import { initKuscheltier } from "./kuscheltier.js";
import { initEssen } from "./essen.js";
import { initWeihnachten } from "./weihnachten.js";
import { karteBenutzen } from "./kreditkarte.js";
import { selbsttest } from "./selbsttest.js";
import { ActionFormData } from "@minecraft/server-ui";

const KRISTALL = "geld:kristall";

// ---------- Spieler ----------

function spielerKommt(p) {
  if (p.getDynamicProperty("geld:dabei") !== true) {
    p.setDynamicProperty("geld:dabei", true);
    buchen(p, START_GELD);
    p.sendMessage(
      `§6Willkommen im Geldsystem!§f Du bekommst §a${fmt(START_GELD)}§f Startgeld.\n` +
        "§fShop: den §6Geldbeutel§f benutzen oder §e/shop§f. Alle Befehle: §e/geldhilfe"
    );
    gibHandbuch(p);
  } else {
    setze(p, stand(p)); // sorgt dafür, dass der Kontostand angezeigt wird
  }
  merkeSpieler(ref(p)); // erst jetzt: die Scoreboard-Kennung gibt es ab der ersten Buchung
  offeneGutschriftenAuszahlen(p);
  bankLogin(p);
  antraegeLogin(p);
  gerichtLogin(p);
  abstimmungLogin(p);
  pruefeAusstattung(p);
}

/** Beschriebenes Buch für neue Spieler. Der Text steht in loot_tables/geld/handbuch.json. */
function gibHandbuch(p) {
  if (inventar(p).emptySlotsCount === 0) return fehler(p, "Mach einen Platz im Inventar frei, dann bekommst du das Buch mit §e/geldbuch§c.");
  try {
    p.runCommand('loot give @s loot "geld/handbuch"');
  } catch (e) {
    console.warn(`[Geldsystem] Handbuch für ${p.name}: ${e}`);
  }
}

// ---------- Befehle ----------

function befehlHilfe(p) {
  p.sendMessage(
    [
      "§6--- Geldsystem ---",
      "§e/geld §f– dein Kontostand",
      "§e/pay <spieler> <betrag> §f– Geld überweisen (auch /pay Staatskasse <betrag>)",
      "§e/shop §f– Shop öffnen (oder Geldbeutel benutzen)",
      "§e/swap <spieler> <preis> §f– Item in der Hand verkaufen",
      "§e/code <code> §f– Code einlösen",
      "§e/kasse §f– Staatskasse und Steuersatz",
      "§e/geldanzeige §f– Kontoanzeige rechts ein/aus",
      `§2/bank §f– ${NAMEN.bank}: Konten, Einzahlen, Kredit (Abheben am Geldautomaten)`,
      "§fGeldbündel, Kristall, Geldbörse, Geldsack, Geldkoffer: benutzen = einlösen (schleichen = ganzer Stapel; am Geldautomaten alle auf einmal)",
      "§e/abstimmen §f– bei einer Abstimmung mitmachen",
      "§fBerufe: Shop → Kaufen → §2Berufe",
      "§fAnträge (z. B. eigener Geldautomat): Shop → Kaufen → §9Beantragen",
      "§fAnklage: Shop → Kaufen → §cAnklage§f. Deine Fälle: §e/gericht",
      "§fTruhen-Shop: Schild an deine Truhe, §ePreis: 10§f draufschreiben",
      "§fAnkauf-Truhe: Rahmen mit Muster an die Truhe, aufs Schild §eAnkauf: 5",
      "§fGruppentruhe: Endertruhe §eschleichen + anklicken",
      "§e/geldbuch §f– das Buch mit der Kurzanleitung",
      "§7Operatoren: /geben, /kristall, /steuer, /auszahlen, /automat, /bankbeauftragter, /job, /gefaengnis, /sperre, /entsperre",
      "§7Richter: /gericht eröffnen, /gericht beenden · Bürgermeister: /antraege",
      `§7Admins und Bankbeauftragte: /${NAMEN.verwaltung}`,
    ].join("\n")
  );
}

function befehlGeld(p) {
  p.sendMessage(`§fDein Kontostand: §a${fmt(stand(p))}`);
}

function befehlCode(p, roh) {
  const code = String(roh ?? "").trim().toLowerCase();
  const eintrag = Object.hasOwn(CODES, code) ? CODES[code] : undefined;
  if (eintrag === undefined) return fehler(p, "Diesen Code gibt es nicht.");
  const { betrag, einmalig } = typeof eintrag === "number" ? { betrag: eintrag, einmalig: false } : eintrag;
  const benutzt = ladeJson(p, "geld:codes", []);
  if (benutzt.includes(code)) return fehler(p, "Diesen Code hast du schon eingelöst.");
  if (einmalig) {
    const verbraucht = ladeJson(world, "geld:codesVerbraucht");
    if (verbraucht[code]) return fehler(p, "Diesen Code hat schon jemand eingelöst.");
    verbraucht[code] = p.name;
    speichereJson(world, "geld:codesVerbraucht", verbraucht);
  }
  benutzt.push(code);
  speichereJson(p, "geld:codes", benutzt);
  buchen(p, betrag);
  p.sendMessage(`§aCode eingelöst: §e+${fmt(betrag)}§a! Kontostand: ${fmt(stand(p))}`);
}

function einSpieler(p, ziele) {
  if (!Array.isArray(ziele) || ziele.length === 0) {
    fehler(p, "Spieler nicht gefunden (muss online sein).");
    return undefined;
  }
  if (ziele.length > 1) {
    fehler(p, "Bitte genau einen Spieler angeben.");
    return undefined;
  }
  return ziele[0];
}

/** /pay Staatskasse 500: Der Befehl liefert nur Spieler, nicht den getippten Namen – deshalb nachfragen. */
async function anStaatskasse(p, betrag) {
  if (!(betrag > 0)) return fehler(p, "Der Betrag muss mindestens 1 $ sein.");
  const f = new ActionFormData()
    .title("Staatskasse")
    .body(`Es ist kein Spieler mit diesem Namen online.\n\nWillst du §e${fmt(betrag)}§r an die §6Staatskasse§r zahlen?`)
    .button("§2Ja, an die Staatskasse zahlen")
    .button("Abbrechen");
  const r = await zeige(f, p);
  if (!r || r.canceled || r.selection !== 0) return;
  if (!abbuchen(p, betrag)) return fehler(p, `Zu wenig Geld: du hast ${fmt(stand(p))}.`);
  setzeKasse(kasse() + betrag);
  p.sendMessage(`§aDu hast §e${fmt(betrag)}§a an die Staatskasse gezahlt. Danke! Kontostand: ${fmt(stand(p))}`);
}

function befehlPay(p, ziele, betrag) {
  if (!Array.isArray(ziele) || ziele.length === 0) return anStaatskasse(p, betrag);
  const z = einSpieler(p, ziele);
  if (!z) return;
  if (z.id === p.id) return fehler(p, "An dich selbst kannst du nichts überweisen.");
  if (!(betrag > 0)) return fehler(p, "Der Betrag muss mindestens 1 $ sein.");
  if (!abbuchen(p, betrag)) return fehler(p, `Zu wenig Geld: du hast ${fmt(stand(p))}.`);
  buchen(z, betrag);
  p.sendMessage(`§aDu hast ${z.name} §e${fmt(betrag)}§a überwiesen. Kontostand: ${fmt(stand(p))}`);
  z.sendMessage(`§a${p.name} hat dir §e${fmt(betrag)}§a überwiesen. Kontostand: ${fmt(stand(z))}`);
}

function befehlGeben(p, ziele, betrag) {
  if (!Array.isArray(ziele) || ziele.length === 0) return fehler(p, "Spieler nicht gefunden.");
  if (!betrag) return fehler(p, "Betrag darf nicht 0 sein (negativ = abziehen).");
  for (const z of ziele) {
    if (betrag > 0) buchen(z, betrag);
    else abbuchenBis({ id: z.id, sb: z.scoreboardIdentity?.id }, -betrag);
    z.sendMessage(`§a${betrag > 0 ? "Du hast" : "Dir wurden"} §e${fmt(Math.abs(betrag))}§a ${betrag > 0 ? "von einem Operator bekommen" : "von einem Operator abgezogen"}. Kontostand: ${fmt(stand(z))}`);
  }
  p.sendMessage(`§7${ziele.map((z) => `${z.name}: ${fmt(stand(z))}`).join(", ")}`);
}

function befehlKristall(p, ziele, anzahl) {
  if (!Array.isArray(ziele) || ziele.length === 0) return fehler(p, "Spieler nicht gefunden.");
  if (!(anzahl >= 1 && anzahl <= 640)) return fehler(p, "Anzahl 1–640.");
  for (const z of ziele) {
    gibItems(z, KRISTALL, anzahl);
    z.sendMessage(`§bDu hast ${anzahl} Kristall-Gutschein${anzahl > 1 ? "e" : ""} bekommen! §fBenutzen = §a${fmt(KRISTALL_WERT)}§f pro Kristall.`);
  }
  p.sendMessage(`§7${anzahl} Kristall(e) an ${ziele.map((z) => z.name).join(", ")} vergeben.`);
}

function befehlSteuer(p, betrag) {
  if (!(betrag >= 0 && betrag <= STEUER_MAX)) return fehler(p, `Steuer muss zwischen 0 und ${STEUER_MAX} $ liegen (0 = aus).`);
  speichereZahl(K_STEUER, betrag);
  const text = betrag === 0 ? "§eSteuern abgeschafft." : `§eNeue Steuer: ${fmt(betrag)} pro Minecraft-Tag an die Staatskasse.`;
  for (const s of world.getAllPlayers()) s.sendMessage(text);
}

function befehlKasse(p) {
  const satz = steuersatz();
  p.sendMessage(`§6Staatskasse: §a${fmt(kasse())}§6 · Steuer: §f${satz > 0 ? fmt(satz) + " pro Tag" : "keine"}`);
}

function befehlAuszahlen(p, ziele, betrag) {
  const z = einSpieler(p, ziele);
  if (!z) return;
  if (!(betrag > 0)) return fehler(p, "Betrag muss mindestens 1 $ sein.");
  if (kasse() < betrag) return fehler(p, `In der Staatskasse sind nur ${fmt(kasse())}.`);
  setzeKasse(kasse() - betrag);
  buchen(z, betrag);
  z.sendMessage(`§aDu hast §e${fmt(betrag)}§a aus der Staatskasse bekommen. Kontostand: ${fmt(stand(z))}`);
  if (z.id !== p.id) p.sendMessage(`§7${fmt(betrag)} an ${z.name} ausgezahlt. Kasse: ${fmt(kasse())}`);
}

function befehlShop(p) {
  pruefeGeldbeutel(p);
  oeffneShop(p);
}

function befehlBeauftragter(p, ziele, jaNein) {
  if (!Array.isArray(ziele) || ziele.length === 0) return fehler(p, "Spieler nicht gefunden.");
  const ja = /^(ja|j|an|1)$/i.test(String(jaNein).trim());
  const nein = /^(nein|n|aus|0)$/i.test(String(jaNein).trim());
  if (!ja && !nein) return fehler(p, "Zweite Angabe: ja oder nein.");
  for (const z of ziele) {
    if (ja) z.addTag(TAG_BEAUFTRAGT);
    else z.removeTag(TAG_BEAUFTRAGT);
    z.sendMessage(ja ? `§2${NAMEN.kurz}§f: Du bist jetzt §6Bankbeauftragter§f. Verwaltung mit §e/${NAMEN.verwaltung}` : `§2${NAMEN.kurz}§f: Du bist kein Bankbeauftragter mehr.`);
  }
  p.sendMessage(`§7${ziele.map((z) => z.name).join(", ")}: Bankbeauftragter ${ja ? "ja" : "nein"}.`);
}

function befehlSperre(p, ziele, was, sperren) {
  if (!Array.isArray(ziele) || ziele.length === 0) return fehler(p, "Spieler nicht gefunden.");
  const w = String(was).trim().toLowerCase();
  const tags = w === "teleport" || w === "tp" ? [TAG_SPERRE_TP] : w === "geld" ? [TAG_SPERRE_GELD] : w === "alles" ? [TAG_SPERRE_TP, TAG_SPERRE_GELD] : [];
  if (tags.length === 0) return fehler(p, "Was sperren? teleport, geld oder alles.");
  const text = tags.map((t) => (t === TAG_SPERRE_TP ? "Teleportieren" : "Geldsystem")).join(" und ");
  for (const z of ziele) {
    for (const t of tags) sperren ? z.addTag(t) : z.removeTag(t);
    z.sendMessage(sperren ? `§cEin Operator hat dir gesperrt: ${text}.` : `§aEin Operator hat dir wieder erlaubt: ${text}.`);
  }
  p.sendMessage(`§7${ziele.map((z) => z.name).join(", ")}: ${text} ${sperren ? "gesperrt" : "entsperrt"}.`);
}

// Gehen auch, wenn einem Spieler das Geldsystem gesperrt ist
const OHNE_SPERRE = ["geldhilfe", "geldanzeige", "gericht", "antraege", "abstimmen"];

// Befehls-Callbacks laufen eingeschränkt → eigentliche Arbeit im nächsten Tick.
function alsSpieler(aktion, gesperrtPruefen = false) {
  return (origin, ...args) => {
    const p = origin.sourceEntity;
    if (!(p instanceof Player)) {
      return { status: CustomCommandStatus.Failure, message: "Dieser Befehl ist nur für Spieler." };
    }
    system.run(() => {
      try {
        if (gesperrtPruefen && geldGesperrt(p)) return;
        aktion(p, ...args);
      } catch (e) {
        fehler(p, `Fehler: ${e}`);
      }
    });
    return { status: CustomCommandStatus.Success };
  };
}

system.beforeEvents.startup.subscribe(({ customCommandRegistry: reg }) => {
  const jeder = { permissionLevel: CommandPermissionLevel.Any, cheatsRequired: false };
  const op = { permissionLevel: CommandPermissionLevel.GameDirectors, cheatsRequired: false };
  const T = CustomCommandParamType;
  const spieler = { name: "spieler", type: T.PlayerSelector };
  const betrag = { name: "betrag", type: T.Integer };

  const befehle = [
    [jeder, "geldhilfe", "Alle Befehle des Geldsystems", [], befehlHilfe],
    [jeder, "geldbuch", "Das Buch mit der Kurzanleitung bekommen", [], gibHandbuch],
    [jeder, "geld", "Deinen Kontostand anzeigen", [], befehlGeld],
    [jeder, "pay", "Einem Spieler Geld überweisen", [spieler, betrag], befehlPay],
    [jeder, "shop", "Den Shop öffnen", [], befehlShop],
    [jeder, "swap", "Item in der Hand an einen Spieler verkaufen", [spieler, { name: "preis", type: T.Integer }], (p, z, preis) => {
      const k = einSpieler(p, z);
      if (k) swap(p, k, preis);
    }],
    [jeder, "code", "Einen Code einlösen", [{ name: "code", type: T.String }], befehlCode],
    [jeder, "kasse", "Staatskasse und Steuersatz anzeigen", [], befehlKasse],
    [jeder, "geldanzeige", "Kontoanzeige rechts am Bildschirm ein- oder ausschalten", [], (p) => {
      p.sendMessage(schalteHud(p) ? "§aKontoanzeige eingeschaltet." : "§7Kontoanzeige ausgeschaltet. Wieder an mit §e/geldanzeige");
    }],
    [jeder, "bank", `${NAMEN.bank}: Konten, Einzahlen, Kredit`, [], (p) => bankMenue(p, false)],
    [jeder, NAMEN.verwaltung, "Bank-Verwaltung (Admins und Bankbeauftragte)", [], verwaltung],
    [op, "automat", "Operator: Geldautomat zum Aufstellen bekommen", [], (p) => {
      gibItems(p, AUTOMAT, 1);
      p.sendMessage(`§2${NAMEN.kurz}§f: Geldautomat bekommen – aufstellen, darüber muss 1 Block frei sein.`);
    }],
    [op, "bankbeauftragter", "Operator: Bankbeauftragten ernennen (ja) oder abberufen (nein)", [spieler, { name: "ja_nein", type: T.String }], befehlBeauftragter],
    [jeder, "antraege", "Anträge bearbeiten (Admins, Bürgermeister, Bank)", [], (p) => antraegeVerwaltung(p)],
    [jeder, "gericht", "Gericht: Fälle ansehen, Verhandlung eröffnen oder beenden", [], befehlGericht, [{ name: "aktion", type: T.String }]],
    [jeder, "abstimmen", "Bei der laufenden Abstimmung mitmachen", [], abstimmungMenue],
    [op, "job", "Operator: Beruf vergeben (Bankdirektor, Richter, Bürgermeister, Weihnachtsmann, Spieler)", [spieler, { name: "beruf", type: T.String }], setzeBeruf],
    [op, "gefaengnis", "Operator: Gefängnis festlegen, Gefangene freilassen", [], gefaengnisMenue],
    [op, "sperre", "Operator: Spieler sperren (teleport, geld oder alles)", [spieler, { name: "was", type: T.String }], (p, z, was) => befehlSperre(p, z, was, true)],
    [op, "entsperre", "Operator: Sperre aufheben (teleport, geld oder alles)", [spieler, { name: "was", type: T.String }], (p, z, was) => befehlSperre(p, z, was, false)],
    [op, "geben", "Operator: Geld geben (negativ = abziehen)", [spieler, betrag], befehlGeben],
    [op, "kristall", "Operator: Kristall-Gutscheine vergeben", [spieler, { name: "anzahl", type: T.Integer }], befehlKristall],
    [op, "steuer", "Operator: Steuer pro Minecraft-Tag festlegen (0-10000, 0 = aus)", [betrag], befehlSteuer],
    [op, "auszahlen", "Operator: Geld aus der Staatskasse auszahlen", [spieler, betrag], befehlAuszahlen],
  ];

  reg.registerCommand(
    { name: "geld:selbsttest", description: "Nur Serverkonsole: Packfunktionen prüfen", permissionLevel: CommandPermissionLevel.Admin, cheatsRequired: false },
    (origin) => {
      if (origin.sourceEntity) return { status: CustomCommandStatus.Failure, message: "Nur in der Serverkonsole." };
      system.run(() => void selbsttest().catch((e) => console.warn(`[Selbsttest] FEHLER ${e}`)));
      return { status: CustomCommandStatus.Success };
    }
  );

  for (const b of befehle) {
    const recht = /** @type {{permissionLevel: CommandPermissionLevel, cheatsRequired: boolean}} */ (b[0]);
    reg.registerCommand(
      {
        permissionLevel: recht.permissionLevel,
        cheatsRequired: recht.cheatsRequired,
        name: `geld:${b[1]}`,
        description: String(b[2]),
        mandatoryParameters: /** @type {any} */ (b[3]),
        optionalParameters: /** @type {any} */ (b[5] ?? []),
      },
      alsSpieler(/** @type {any} */ (b[4]), recht === jeder && !OHNE_SPERRE.includes(String(b[1])))
    );
  }
});

// ---------- Start ----------

system.run(() => {
  initKonto();
  pruefeSortiment();
  initTruhen();
  initSteuern();
  initHud();
  initBank();
  initAutomat();
  initGefaengnis();
  initAbstimmung();
  initAbbau();
  initAusstattung();
  initGruppentruhe();
  initKuscheltier();
  initEssen();
  initWeihnachten();

  world.afterEvents.playerSpawn.subscribe(({ player, initialSpawn }) => {
    if (initialSpawn) spielerKommt(player);
  });

  world.afterEvents.itemUse.subscribe(({ source: p, itemStack }) => {
    if (!(p instanceof Player)) return;
    if ((istGutschein(itemStack.typeId) || itemStack.typeId === SHOP_ITEM) && geldGesperrt(p)) return;
    if (istGutschein(itemStack.typeId)) einloesenInHand(p);
    else if (itemStack.typeId === SHOP_ITEM) oeffneShop(p);
    else if (itemStack.typeId === KREDITKARTE) karteBenutzen(p);
  });

  // Spieler, die beim Laden des Packs schon online sind (z. B. nach /reload)
  for (const p of world.getAllPlayers()) spielerKommt(p);
});
