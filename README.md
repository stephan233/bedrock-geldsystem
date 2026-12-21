# Geldsystem für Minecraft Bedrock

Add-on (Behavior Pack + Resource Pack) mit Dollar-Konto, Shop, Truhen-Shops, Bank und Geldautomaten.
**Keine Experimente und keine Cheats nötig.** Ab Minecraft Bedrock 1.21.90. Alle Texte im Spiel sind auf Deutsch.

<!-- Screenshots folgen: Shop, Geldautomat, Kontoanzeige -->

## Was es kann

- **Konto:** Jeder neue Spieler bekommt 100 $. Der Kontostand steht unter dem Namen und rechts am Bildschirmrand.
- **Shop:** Kaufen und Verkaufen im Menü, mit dem Geldbeutel oder `/shop`.
- **Truhen-Shops:** Ein Schild mit `Preis: 10` an der eigenen Truhe macht daraus einen Laden.
- **Handel:** Geld überweisen mit `/pay`, das Item in der Hand anbieten mit `/swap`.
- **Bank:** bis zu 10 Konten pro Spieler, Zinsen, Kredite mit Frist und Pfändung.
- **Geldautomaten:** 2 Blöcke hohe Automaten zum Einzahlen, Abheben und Einlösen von Gutscheinen.
- **Kristalle und Geldkoffer:** Geld als Gegenstand (500 $ und 100.000 $).
- **Anträge:** Spieler beantragen im Shop z. B. einen eigenen Geldautomaten, Admins entscheiden mit `/bankverwaltung`.
- **Steuern, Staatskasse und Einmal-Codes** für Admins.

Ausführlich und zum Weitergeben an Mitspieler: [Anleitung-Geldsystem.pdf](Anleitung-Geldsystem.pdf).

## Installation

Vorher die Welt sichern.

**Einzelspieler oder eigene Welt:** `Geldsystem.mcaddon` unter „Releases“ herunterladen und öffnen. Dann in den Welteinstellungen
das Verhaltenspaket **und** das Ressourcenpaket „Geldsystem“ aktivieren.

**Bedrock Dedicated Server:**

1. `Geld_BP` nach `behavior_packs/Geldsystem/` und `Geld_RP` nach `resource_packs/Geldsystem/` kopieren.
2. In `worlds/<Weltname>/world_behavior_packs.json` eintragen (vorhandene Einträge behalten):
   ```json
   [ { "pack_id": "95f7436a-da1d-4132-aafd-8580ff76512a", "version": [1, 2, 0] } ]
   ```
3. In `worlds/<Weltname>/world_resource_packs.json` eintragen:
   ```json
   [ { "pack_id": "cd474672-a59a-427a-a1fc-dbc31a3cb601", "version": [1, 2, 0] } ]
   ```
4. In `server.properties` am besten `texturepack-required=true` setzen, damit alle die Kontoanzeige und den Geldautomaten richtig sehen.
5. Server neu starten.

## Befehle

| Befehl | Wirkung |
|---|---|
| `/geld` | Kontostand |
| `/shop` | Shop öffnen |
| `/pay <spieler> <betrag>` | Geld überweisen |
| `/swap <spieler> <preis>` | Item in der Hand verkaufen |
| `/bank` | Konten, Einzahlen, Kredit (Abheben nur am Geldautomaten) |
| `/code <code>` | Code einlösen |
| `/kasse` | Staatskasse und Steuersatz |
| `/geldanzeige` | Anzeige rechts ein- oder ausblenden |
| `/geldhilfe` | Übersicht im Spiel |

**Für Operatoren:**

| Befehl | Wirkung |
|---|---|
| `/geben <spieler> <betrag>` | Geld geben, negativ = abziehen |
| `/kristall <spieler> <anzahl>` | Kristalle vergeben |
| `/steuer <0-100>` | Steuer pro Minecraft-Tag, 0 = aus |
| `/auszahlen <spieler> <betrag>` | aus der Staatskasse zahlen |
| `/automat` | Geldautomat bekommen; schleichen + anklicken dreht ihn |
| `/bankbeauftragter <spieler> <ja\|nein>` | Bankbeauftragte ernennen oder abberufen |
| `/bankverwaltung` | Bank-Verwaltung und Anträge (auch für Bankbeauftragte) |
| `/sperre <spieler> <teleport\|geld\|alles>` | Spieler sperren, `/entsperre` hebt es auf |

Belegt ein anderes Pack denselben Kurznamen, geht immer die lange Form, z. B. `/geld:pay`.

`/sperre … teleport` wirkt zusammen mit
[bedrock-teleport-punkte](https://github.com/stephan233/bedrock-teleport-punkte). Beide Packs funktionieren auch einzeln.

## Anpassen

- **Preise, Startgeld, Zinsen, Kreditrahmen:** [`Geld_BP/scripts/config.js`](Geld_BP/scripts/config.js)
- **Codes:** [`Geld_BP/scripts/codes.js`](Geld_BP/scripts/codes.js). Ab Werk ist keiner eingetragen. Eigene Codes nicht öffentlich hochladen.

`./bauen.sh` erzeugt danach das Paket in `dist/` und die Anleitung mit den neuen Preisen (macOS, Python 3 und Google Chrome).
Steht in `anleitung/servername.txt` ein Name, erscheint er in der Anleitung.

Bei Änderungen am Pack die `version` in beiden Manifesten, in der Abhängigkeit im BP-Manifest und in den `world_*_packs.json` hochzählen.

## Bekannte Grenzen

- Die Kontoanzeige ändert `ui/hud_screen.json`. Andere Packs, die dieselbe Datei ändern, können damit kollidieren.
- Trichter, die schon vor dem Anlegen unter einer Shop-Truhe standen, und Trichter-Loren werden nicht blockiert.
- Wem eine Truhe gehört, merkt sich das Pack erst ab der Installation.

## Lizenz

[MIT](LICENSE). Kein offizielles Minecraft-Produkt, nicht von Mojang oder Microsoft genehmigt oder mit ihnen verbunden.
