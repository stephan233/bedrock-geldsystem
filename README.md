# Geldsystem für Minecraft Bedrock

Add-on (Behavior Pack + Resource Pack) mit Dollar-Konto, Shop, Truhen-Shops, Bank und Geldautomaten.
**Keine Experimente und keine Cheats nötig.** Ab Minecraft Bedrock 1.21.90. Alle Texte im Spiel sind auf Deutsch.

<!-- Screenshots folgen: Shop, Geldautomat, Kontoanzeige -->

## Was es kann

- **Konto:** Jeder neue Spieler bekommt 100 $. Der Kontostand steht unter dem Namen und rechts am Bildschirmrand.
- **Shop:** rund 150 Items kaufen und verkaufen, im Menü mit Bildern, über den Geldbeutel oder `/shop`.
- **Truhen-Shops:** Ein Schild mit `Preis: 10` an der eigenen Truhe macht daraus einen Laden.
- **Ankauf-Truhen:** Rahmen mit Muster an der Truhe und ein Schild mit `Ankauf: 5`, dann verkaufen andere dieses Item an den Besitzer.
- **Gruppentruhe:** Schleichen + Klick auf eine Endertruhe öffnet eine zweite Truhe, die man mit ausgewählten Spielern teilt.
- **Handel:** Geld überweisen mit `/pay`, das Item in der Hand anbieten mit `/swap`.
- **Bank:** bis zu 10 Konten pro Spieler, Zinsen, Kredite mit einstellbaren Zinsen, Frist und Pfändung.
- **Geldautomaten:** 2 Blöcke hohe Automaten zum Einzahlen, Abheben und Einlösen von Gutscheinen.
- **Geld als Gegenstand:** Geldbündel (100 $), Kristall (500 $), Geldbörse (10.000 $), Geldsack (50.000 $) und Geldkoffer (100.000 $).
- **Essen bestellen:** 14 Menüs von Döner bis Eisbecher und einzelne Zutaten. Gerichte füllen 10 Hungerkeulen und heilen, dazu gibt es ein Getränk mit Wirkung: Kohla (schnell), Rote Kuh (schweben) oder Wasser (entfernt schlechte Effekte).
- **Weihnachten:** Der Weihnachtsmann verschenkt Items aus dem Shop. Das Paket läuft dem Beschenkten hinterher, bis er es anklickt, dann regnet es Konfetti. Dazu Weihnachtsbäume mit Kerzen und Stern, 3 oder 6 Blöcke hoch.
- **Abstimmungen:** geheime Wahl mit bis zu 5 Antworten, von Operatoren gestartet.
- **Anträge:** Spieler beantragen im Shop z. B. einen eigenen Geldautomaten, Admins, Bank und Bürgermeister entscheiden mit `/antraege`.
- **Ämter:** Bankdirektor (mit Schnurrbart und Kreditkarte), Richter (mit Perücke und Hammer), Bürgermeister (mit Zylinder) und Weihnachtsmann (mit Kostüm).
- **Kaufbare Berufe:** Holzfäller, Minengräber und Winterdienst (mit Wintermütze) bekommen beim Abbauen einen Bonus. Der Rang steht farbig neben dem Namen über dem Kopf.
- **Gericht:** Anklage im Shop, Termin, Verhandlung und Urteil, dem ein Operator zustimmen muss: Entschädigung, Verwarnung, Geldstrafe, Pfändung oder Gefängnis.
- **Lichtschwert:** Das Netheritschwert sieht aus wie ein blaues Lichtschwert, die Klinge fährt beim In-die-Hand-Nehmen aus.
- **Creeper-Kuscheltier:** zum Hinstellen oder ins Bett legen.
- **Kurzanleitung als Buch** für neue Spieler, später mit `/geldbuch`.
- **Steuern, Staatskasse und Einmal-Codes** für Admins.

Ausführlich und zum Weitergeben an Mitspieler: [Anleitung-Geldsystem.pdf](Anleitung-Geldsystem.pdf).
Für Operatoren und Ämter: [Anleitung-Amtstraeger.pdf](Anleitung-Amtstraeger.pdf).

## Installation

Vorher die Welt sichern.

**Einzelspieler oder eigene Welt:** `Geldsystem.mcaddon` unter „Releases“ herunterladen und öffnen. Dann in den Welteinstellungen
das Verhaltenspaket **und** das Ressourcenpaket „Geldsystem“ aktivieren.

**Bedrock Dedicated Server:**

1. `Geld_BP` nach `behavior_packs/Geldsystem/` und `Geld_RP` nach `resource_packs/Geldsystem/` kopieren.
2. In `worlds/<Weltname>/world_behavior_packs.json` eintragen (vorhandene Einträge behalten):
   ```json
   [ { "pack_id": "95f7436a-da1d-4132-aafd-8580ff76512a", "version": [1, 7, 0] } ]
   ```
3. In `worlds/<Weltname>/world_resource_packs.json` eintragen:
   ```json
   [ { "pack_id": "cd474672-a59a-427a-a1fc-dbc31a3cb601", "version": [1, 7, 0] } ]
   ```
4. In `server.properties` am besten `texturepack-required=true` setzen, damit alle die Kontoanzeige und den Geldautomaten richtig sehen.
5. Server neu starten.

## Befehle

| Befehl | Wirkung |
|---|---|
| `/geld` | Kontostand |
| `/shop` | Shop öffnen |
| `/pay <spieler> <betrag>` | Geld überweisen; `/pay Staatskasse <betrag>` zahlt an den Staat |
| `/swap <spieler> <preis>` | Item in der Hand verkaufen |
| `/bank` | Konten, Einzahlen, Kredit (Abheben nur am Geldautomaten) |
| `/gericht` | eigene Fälle ansehen, Anklage erheben |
| `/abstimmen` | bei der laufenden Abstimmung mitmachen |
| `/code <code>` | Code einlösen |
| `/kasse` | Staatskasse und Steuersatz |
| `/geldanzeige` | Anzeige rechts ein- oder ausblenden |
| `/geldbuch` | Buch mit der Kurzanleitung |
| `/geldhilfe` | Übersicht im Spiel |

**Für Operatoren:**

| Befehl | Wirkung |
|---|---|
| `/geben <spieler> <betrag>` | Geld geben, negativ = abziehen |
| `/kristall <spieler> <anzahl>` | Kristalle vergeben |
| `/steuer <0-10000>` | Steuer pro Minecraft-Tag, 0 = aus |
| `/auszahlen <spieler> <betrag>` | aus der Staatskasse zahlen |
| `/automat` | Geldautomat bekommen; schleichen + anklicken dreht ihn |
| `/bankbeauftragter <spieler> <ja\|nein>` | Bankbeauftragte ernennen oder abberufen |
| `/bankverwaltung` | Bank-Verwaltung und Anträge (auch für Bankdirektor und Bankbeauftragte) |
| `/job <spieler> <beruf>` | Beruf vergeben: `Bankdirektor`, `Richter`, `Bürgermeister`, `Weihnachtsmann`, `Spieler` (oder im Shop-Menü: Ämter vergeben, auch für Offline-Spieler) |
| `/gefaengnis` | Gefängnis am eigenen Standort festlegen, Gefangene freilassen |
| `/sperre <spieler> <teleport\|geld\|alles>` | Spieler sperren, `/entsperre` hebt es auf |

**Für Richter und Bürgermeister:**

| Befehl | Wirkung |
|---|---|
| `/gericht eröffnen` | Verhandlung beginnen (auch `eroeffnen`) |
| `/gericht beenden` | Urteil fällen, ein Operator stimmt zu |
| `/antraege` | Anträge bearbeiten (auch Admins und Bank) |

Belegt ein anderes Pack denselben Kurznamen, geht immer die lange Form, z. B. `/geld:pay`.

`/sperre … teleport` wirkt zusammen mit
[bedrock-teleport-punkte](https://github.com/stephan233/bedrock-teleport-punkte). Beide Packs funktionieren auch einzeln.

## Anpassen

- **Preise, Startgeld, Zinsen, Kreditrahmen, Gerichtskosten:** [`Geld_BP/scripts/config.js`](Geld_BP/scripts/config.js)
- **Verkaufspreise:** Items, die man aus anderen Shop-Items billiger herstellen kann, haben in `config.js` einen niedrigeren Verkaufspreis `vk`. Nach Preisänderungen prüfen, sonst lässt sich endlos Geld machen.
- **Codes:** [`Geld_BP/scripts/codes.js`](Geld_BP/scripts/codes.js). Ab Werk ist keiner eingetragen. Eigene Codes nicht öffentlich hochladen.

`./bauen.sh` erzeugt danach das Paket in `dist/` und die Anleitung mit den neuen Preisen (macOS, Python 3 und Google Chrome).
Steht in `anleitung/servername.txt` ein Name, erscheint er in der Anleitung.

Bei Änderungen am Pack die `version` in beiden Manifesten, in der Abhängigkeit im BP-Manifest und in den `world_*_packs.json` hochzählen.

Nach einem Minecraft-Update prüft `geld:selbsttest` in der Serverkonsole die Teile, die von der Version abhängen.

## Bekannte Grenzen

- Für den Abbau-Bonus gelten Blöcke, die vor Version 1.5.0 gesetzt wurden, als natürlich. Ebenso gesetzte Blöcke, die ein Kolben verschoben hat.
- Die Gruppentruhe läuft über Menüs, weil ein Pack das Fenster der Endertruhe nicht erweitern kann. Der Inhalt liegt als Struktur in der Welt.
- Für die Ankauf-Truhe muss der Besitzer selbst ein Muster in den Rahmen legen.
- Weihnachtsbäume sind Wesen, keine Blöcke: Man kann hindurchlaufen, und `/kill @e` entfernt sie.
- Der Rang steht nur über dem Kopf, nicht im Chat.
- Die Kontoanzeige ändert `ui/hud_screen.json`. Andere Packs, die dieselbe Datei ändern, können damit kollidieren.
- Trichter, die schon vor dem Anlegen unter einer Shop-Truhe standen, und Trichter-Loren werden nicht blockiert.
- Wem eine Truhe gehört, merkt sich das Pack erst ab der Installation.

## Lizenz

[MIT](LICENSE). Kein offizielles Minecraft-Produkt, nicht von Mojang oder Microsoft genehmigt oder mit ihnen verbunden.
