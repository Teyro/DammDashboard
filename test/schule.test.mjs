import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { htmlSaeubern, meldungPruefen, meldungenKuerzen, aufteilungPruefen, aufteilungKuerzen, aufteilungKlassen, dammAppsAus, fdroidVersionen } from "../lib/schule.mjs";
import { Speicher } from "../lib/speicher.mjs";
import { Konten } from "../lib/konten.mjs";

test("Rich-Text: nur erlaubte Tags, keine Attribute außer Farbe, Skripte weg", () => {
  assert.equal(htmlSaeubern('<b>Hallo</b> <script>alert(1)</script><img src=x onerror=alert(1)>Welt'), "<b>Hallo</b> Welt");
  assert.equal(htmlSaeubern('<p onclick="x()">a<strong>b</strong><em>c</em></p>'), "<p>a<b>b</b><i>c</i></p>");
  assert.equal(htmlSaeubern('<font color="#E01E3C">rot</font><font color="red">kein hex</font>'), '<font color="#e01e3c">rot</font>kein hex');
  assert.equal(htmlSaeubern('<span style="color: rgb(30, 111, 217)">blau</span>'), '<font color="#1e6fd9">blau</font>');
  assert.equal(htmlSaeubern("<ul><li>eins<li>zwei</ul>"), "<ul><li>eins<li>zwei</li></li></ul>");
  assert.equal(htmlSaeubern("<h2>offen"), "<h2>offen</h2>");
  assert.equal(htmlSaeubern("a < b & c &amp; d"), "a &lt; b &amp; c &amp; d");
  assert.equal(htmlSaeubern('<a href="javascript:x">Link</a><iframe src="x">y</iframe>'), "Link");
  assert.equal(htmlSaeubern("x<br/>y<BR>z"), "x<br>y<br>z");
});

test("Mitteilung prüfen", () => {
  const jetzt = Date.parse("2026-12-09T08:00:00Z");
  const m = meldungPruefen({ titel: " Hitzefrei ", html: "<b>Heute</b> früher Schluss", von: jetzt, bis: jetzt + 3600e3, ziele: ["haus:Haus 1", "board:Haus 2/Board 2a", "quatsch", "board:../x"] }, jetzt);
  assert.deepEqual(m.ziele, ["haus:Haus 1", "board:Haus 2/Board 2a"]);
  assert.equal(m.titel, "Hitzefrei");
  assert.equal(m.wichtig, true, "Standard: wichtig");
  assert.equal(m.art, "benachrichtigung", "Standard: Systembenachrichtigung");
  const f = meldungPruefen({ html: "x", von: jetzt, bis: jetzt + 1, ziele: ["alle"], wichtig: false, art: "fenster" }, jetzt);
  assert.deepEqual([f.wichtig, f.art], [false, "fenster"]);
  assert.deepEqual(meldungPruefen({ html: "x", von: jetzt, bis: jetzt + 1, ziele: ["alle", "haus:Haus 1"] }, jetzt).ziele, ["alle"]);
  assert.throws(() => meldungPruefen({ html: "<b> </b>", von: jetzt, bis: jetzt + 1, ziele: ["alle"] }, jetzt), /Text/);
  assert.throws(() => meldungPruefen({ html: "x", von: jetzt, bis: jetzt, ziele: ["alle"] }, jetzt), /Ende/);
  assert.throws(() => meldungPruefen({ html: "x", von: jetzt - 7200e3, bis: jetzt - 3600e3, ziele: ["alle"] }, jetzt), /vorbei/);
  assert.throws(() => meldungPruefen({ html: "x", von: jetzt, bis: jetzt + 1, ziele: [] }, jetzt), /wählen/);
  assert.equal(meldungenKuerzen([{ von: 1, bis: jetzt - 2 * 864e5 }, { von: 2, bis: jetzt }], jetzt).length, 1);
});

test("Aufteilung prüfen, kürzen, Klassen", () => {
  assert.deepEqual(aufteilungPruefen({ "3 A": { stunden: [2, 1, 1, 9, "3"], jahrgang: 1 }, "VSK a": { stunden: [1] }, "4b": { stunden: [] }, "x": { stunden: [1] } }),
    { "3a": { stunden: [1, 2, 3], jahrgang: true } });
  assert.deepEqual(Object.keys(aufteilungKuerzen({ "2026-11-01": { "1a": {} }, "2026-12-08": { "1a": { stunden: [1] } }, "2026-12-09": {}, "kaputt": { a: 1 } }, "2026-12-09")), ["2026-12-08"]);
  const k = aufteilungKlassen([{ klasse: "4D", haus: "Haus 4" }, { klasse: "VSK a", haus: "Haus 1" }, { klasse: "1a", haus: "Haus 1" }]);
  assert.equal(k.length, 13);
  assert.deepEqual(k.find((x) => x.klasse === "4d"), { klasse: "4d", haus: "Haus 4" });
  assert.equal(k.find((x) => x.klasse === "1a").haus, "Haus 1");
  assert.ok(!k.some((x) => x.klasse.startsWith("vs")));
});

test("Versionen: nur Damm-Apps, F-Droid nimmt die höchste versionCode", () => {
  assert.deepEqual(dammAppsAus([{ paket: "de.oejendorferdamm.dammzeit", name: "DammZeit", version: "26.12.7", code: 26120700 }, { paket: "com.android.chrome", version: "1" }, null]),
    [{ paket: "de.oejendorferdamm.dammzeit", name: "DammZeit", version: "26.12.7", code: 26120700 }]);
  assert.deepEqual(fdroidVersionen({ packages: { "de.oejendorferdamm.dammzeit": [{ versionCode: 1, versionName: "1" }, { versionCode: 3, versionName: "3" }, { versionCode: 2, versionName: "2" }], "org.fremd": [{ versionCode: 1, versionName: "x" }] } }),
    { "de.oejendorferdamm.dammzeit": "3" });
});

test("Rollen: Vertretungsplan, mindestens eine Verwaltung", () => {
  const k = new Konten(new Speicher(mkdtempSync(join(tmpdir(), "dd-"))));
  k.ersterStart("admin", "startpasswort");
  const admin = k.alle[0];
  assert.equal(k.oeffentlich(admin).rolle, "verwaltung");
  const v = k.anlegen({ benutzer: "vplan", passwort: "12345678", rolle: "vplan" });
  assert.equal(v.rolle, "vplan");
  assert.throws(() => k.aendern(admin.id, { rolle: "vplan" }), /Verwaltung/);
  assert.throws(() => k.loeschen(admin.id), /Verwaltung/);
  k.loeschen(v.id);
  assert.equal(k.anlegen({ benutzer: "x1", passwort: "12345678", rolle: "chef" }).rolle, "verwaltung");
});
