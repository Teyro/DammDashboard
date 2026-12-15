# DammDashboard

Statistik und App-Sperren der Schul-Boards (DammLauncher) – liest direkt aus der Nextcloud, in die die Boards hochladen
(`Statistik/<Haus>/<Board>/nutzung.json`), und schreibt App-Sperren nach `DammLauncher/<Alle|Jahrgang n|Klasse x>/sperren.json`.

- **Übersicht:** Kennzahlen mit Vergleich zum Vorzeitraum, Nutzung pro Tag, meistgenutzte Apps (mit Play-Store-Symbolen),
  Wochentage, Häuser-Vergleich, Tagesablauf, Hinweise (Board meldet sich nicht, alter Launcher, Leerlauf, nach 17 Uhr an),
  Wärmekarte Boards × Tage. Zeitraum bis „gesamter Verlauf“ – das Dashboard hebt bis zu 400 Tage auf.
- **Boards / Apps:** sortierbare Tabellen und Detailseiten.
- **Export:** Bericht als OpenDocument (.odt), Tabellen als CSV, Drucken/PDF.
- **App-Sperren** für alle Boards, einen Jahrgang oder eine Klasse.
- **Benutzer** mit eigenem Namen/Passwort (alle mit denselben Rechten), **Passkeys** (Face ID, Touch ID, Windows Hello, Bitwarden …).
- Keine Fremdpakete, nur Node.js 22. Optik wie DammZeit/DammLauncher, hell und dunkel.

## Auf der Synology einrichten

1. **Container Manager → Projekt → Erstellen**, Name `dammdashboard`, Quelle „docker-compose.yml erstellen“ und den Inhalt
   von [`docker-compose.yml`](docker-compose.yml) einfügen. Links beim Port den Port eintragen, auf den der Reverse-Proxy
   für `dashboard.sonnenfleckenentferner.de` zeigt (alten Container vorher stoppen).
2. Starten. Im **Protokoll** des Containers steht beim ersten Start das Passwort für den Benutzer `admin`.
3. Anmelden → **Einstellungen → Nextcloud**: Server `https://cloudfiles.s5586.schuldock.de`, Benutzer, Benutzer-ID, Datenordner `NAS/cleverTouch/App Daten`,
   App-Passwort, „Verbindung testen“, Speichern.
4. **Einstellungen → Mein Konto** Passwort ändern, **Passkeys** hinzufügen, unter **Benutzer** weitere Zugänge anlegen.

Aktualisieren: geht von selbst – der mitgelieferte Watchtower prüft jede Nacht um 4 Uhr auf eine neue Version und tauscht nur den Dashboard-Container aus (Benutzer, Passkeys und Verlauf bleiben im Volume). Von Hand: im Projekt „Erstellen“ erneut ausführen.
Die Daten liegen im Volume `daten` und bleiben erhalten.

## Umgebungsvariablen

| Name | Bedeutung |
|---|---|
| `DASHBOARD_URL` | öffentliche Adresse, z. B. `https://dashboard.sonnenfleckenentferner.de` – Passkeys gelten nur für diese Domain |
| `ERSTER_BENUTZER`, `ERSTES_PASSWORT` | nur beim allerersten Start; ohne Passwort wird eins erzeugt und ins Protokoll geschrieben |
| `NEXTCLOUD_SERVER`, `NEXTCLOUD_BENUTZER`, `NEXTCLOUD_PASSWORT` | Vorgabe, bis in der Oberfläche etwas gespeichert ist |
| `NEXTCLOUD_BENUTZER_ID` | Benutzer im WebDAV-Pfad, nur falls anders als der Anmeldename (Schuldock) |
| `NEXTCLOUD_WURZEL` | gemeinsamer Datenordner, z. B. `NAS/cleverTouch/App Daten`; leer = Hauptordner des Kontos |
| `PORT`, `DATEN` | Port (8080) und Datenordner (`/daten`) |

## Entwickeln

```
npm test                       # Passkeys, Konten, Verlauf, ganzer Server gegen eine nachgebaute Nextcloud
node test/vorschau.mjs google-chrome vorschau   # Bildschirmfotos mit Beispieldaten
```

GPL-3.0-or-later.
