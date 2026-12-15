// Gemeinsamer Datenordner (wurzel) und Benutzer-ID im WebDAV-Pfad
import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { Nextcloud } from "../lib/nextcloud.mjs";
import { Daten, einarbeiten } from "../lib/daten.mjs";
import { Speicher } from "../lib/speicher.mjs";

test("Adresse mit und ohne Datenordner", () => {
  const z = { server: "https://nc.example/", benutzer: "a@b.de", passwort: "x" };
  assert.equal(new Nextcloud(z).basis, "https://nc.example/remote.php/dav/files/a%40b.de");
  assert.equal(new Nextcloud({ ...z, benutzerId: "12-ab", wurzel: "/NAS/cleverTouch/App Daten/" }).basis, "https://nc.example/remote.php/dav/files/12-ab/NAS/cleverTouch/App%20Daten");
});

test("Sperren landen im Datenordner, NAS selbst wird nicht angelegt", async () => {
  const log = [], anmeldung = new Set();
  const s = createServer((req, res) => { log.push(req.method + " " + decodeURIComponent(req.url)); anmeldung.add(req.headers.authorization); req.resume(); res.writeHead(201); res.end(); });
  await new Promise((r) => s.listen(0, "127.0.0.1", r));
  try {
    const d = new Daten(new Speicher(mkdtempSync(join(tmpdir(), "dash-"))));
    d.einstellungenSetzen({ server: `http://127.0.0.1:${s.address().port}`, benutzer: "a@b.de", benutzerId: "12-ab", wurzel: "NAS/cleverTouch/App Daten", passwort: "platzhalter" });
    await d.sperrenSchreiben("Alle", []);
    const p = "/remote.php/dav/files/12-ab/NAS/cleverTouch/App Daten/DammLauncher";
    assert.deepEqual(log, [`MKCOL ${p}`, `MKCOL ${p}/Alle`, `PUT ${p}/Alle/sperren.json`]);
    assert.deepEqual([...anmeldung], ["Basic " + Buffer.from("a@b.de:platzhalter").toString("base64")]);
    d.einstellungenSetzen({ wurzel: "" });
    assert.equal(d.einstellungen().wurzel, "");
  } finally { s.close(); }
});

test("Ordner nach Kennung: dasselbe Board bleibt eins, ohne Namen zählt die Klasse", () => {
  const v = { boards: {}, tage: {} };
  einarbeiten(v, { kennung: "c37", board: "Board 4a", klasse: "4a", erstellt: 1 }, "Haus 1/Board 4a");
  einarbeiten(v, { kennung: "c37", board: "", klasse: "4a", erstellt: 2 }, "Haus 1/c37");
  assert.deepEqual(Object.keys(v.boards), ["c37"]);
  assert.equal(v.boards.c37.board, "Klasse 4a");
  assert.equal(v.boards.c37.ordner, "Haus 1/c37");
});
