import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Speicher } from "../lib/speicher.mjs";
import { Konten } from "../lib/konten.mjs";
import { einarbeiten, kompakt, kuerzen, minuteDesTages, ziel } from "../lib/daten.mjs";

const ordner = () => mkdtempSync(join(tmpdir(), "dd-"));

test("Konten: erster Start, anmelden, Passwort ändern, letzter Benutzer bleibt", () => {
  const k = new Konten(new Speicher(ordner()));
  const pw = k.ersterStart("admin");
  assert.ok(pw.length >= 10);
  assert.equal(k.ersterStart("admin"), null);
  const a = k.anmelden("ADMIN", pw);
  assert.ok(a);
  assert.equal(k.anmelden("admin", "falsch"), null);
  assert.equal(k.anmelden("niemand", pw), null);
  const t = k.sitzungStarten(a);
  assert.equal(k.sitzung(t).id, a.id);
  k.passwortSetzen(a.id, "neuesPasswort1");
  assert.equal(k.sitzung(t), null, "Passwortwechsel meldet ab");
  assert.ok(k.anmelden("admin", "neuesPasswort1"));
  assert.throws(() => k.loeschen(a.id), /letzte/);
  assert.throws(() => k.anlegen({ benutzer: "Admin", passwort: "12345678" }), /gibt es schon/);
  assert.throws(() => k.anlegen({ benutzer: "b", passwort: "12345678" }), /Benutzername/);
  assert.throws(() => k.anlegen({ benutzer: "bea", passwort: "kurz" }), /8 Zeichen/);
  const b = k.anlegen({ benutzer: "bea", name: "Bea", passwort: "12345678" });
  k.loeschen(a.id);
  assert.equal(k.alle.length, 1);
  // gespeichert und wieder gelesen
  const k2 = new Konten(new Speicher(k.sp.ordner));
  assert.equal(k2.nachName("bea").id, b.id);
  assert.equal(JSON.stringify(k2.oeffentlich(b)).includes("scrypt"), false);
});

test("Speicher: kaputte Datei wird nicht still überschrieben", () => {
  const o = ordner();
  writeFileSync(join(o, "benutzer.json"), "{kaputt");
  assert.throws(() => new Konten(new Speicher(o)));
});

test("Konten: Bremse nach 8 Fehlversuchen", () => {
  const k = new Konten(new Speicher(ordner()));
  for (let i = 0; i < 8; i++) k.fehlversuch("1.2.3.4");
  assert.ok(k.gebremst("1.2.3.4"));
  k.erfolg("1.2.3.4");
  assert.ok(!k.gebremst("1.2.3.4"));
});

const datei = (erstellt, tage, extra = {}) => ({ format: 2, board: "2b", kennung: "k1", version: "26.12.10", erstellt, haus: "Haus 2", klasse: "2b", tage, ...extra });

test("Verlauf: neuere Datei gewinnt, ältere überschreibt nicht, Kennung entdoppelt", () => {
  const v = { boards: {}, tage: {} };
  const tag = (datum, min) => ({ datum, anMinuten: 300, appMinuten: min, erstesAn: Date.parse(datum + "T06:45:00Z"), letztesAus: Date.parse(datum + "T13:10:00Z"),
    appListe: [{ name: "Anton", paket: "com.antonapp.android", minuten: min, starts: 3 }] });
  einarbeiten(v, datei(2000, [tag("2026-12-07", 100), tag("2026-12-08", 50)]), "Haus 2/2b");
  einarbeiten(v, datei(1000, [tag("2026-12-08", 999)]), "Haus 2/2b");
  einarbeiten(v, datei(3000, [tag("2026-12-08", 60)], { board: "Board 2b" }), "Haus 2/Board 2b");
  const k = kompakt(v);
  assert.equal(k.boards.length, 1);
  assert.equal(k.boards[0].board, "Board 2b");
  assert.equal(k.tage.length, 2);
  assert.equal(k.tage[1][3], 60);
  assert.equal(k.tage[0][4], 7 * 60 + 45, "06:45 UTC = 07:45 in Hamburg (Winter)");
  assert.deepEqual(k.apps, [{ name: "Anton", paket: "com.antonapp.android" }]);
  kuerzen(v, Date.parse("2029-01-01"));
  assert.equal(Object.keys(v.tage).length, 0);
});

test("Verlauf: altes Format (apps statt appListe) und ohne Kennung", () => {
  const v = { boards: {}, tage: {} };
  einarbeiten(v, { board: "X", erstellt: 1, tage: [{ datum: "2026-12-01", anMinuten: 10, appMinuten: 5, apps: { DammBoard: 5, Leer: 0 } }] }, "Test/X");
  const k = kompakt(v);
  assert.equal(k.boards[0].id, "Test/X");
  assert.deepEqual(k.tage[0][6], [[0, 5, 0]]);
  assert.equal(minuteDesTages(0), null);
});

test("Ziele der App-Sperren wie im DammLauncher", () => {
  for (const z of ["Alle", "Vorschule", "Jahrgang 3", "Klasse 2b", "Klasse VSK a"]) assert.ok(ziel(z), z);
  for (const z of ["../x", "Klasse ", "Haus 1", "Alle/x"]) assert.ok(!ziel(z), z);
});
