// Kleine JSON-Ablage im Datenordner (Docker-Volume /daten). Schreiben atomar über .tmp + rename.
import { readFileSync, writeFileSync, renameSync, mkdirSync } from "node:fs";
import { join } from "node:path";

export class Speicher {
  constructor(ordner) {
    this.ordner = ordner;
    mkdirSync(ordner, { recursive: true });
  }

  pfad(name) { return join(this.ordner, name); }

  /** Fehlt die Datei → vorgabe. Ist sie kaputt → Fehler (nie still mit leeren Daten überschreiben). */
  lies(name, vorgabe) {
    let text;
    try { text = readFileSync(this.pfad(name), "utf8"); }
    catch (e) { if (e.code === "ENOENT") return vorgabe; throw e; }
    return JSON.parse(text);
  }

  schreib(name, wert) {
    const p = this.pfad(name), tmp = `${p}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify(wert), { mode: 0o600 });
    renameSync(tmp, p);
  }
}
