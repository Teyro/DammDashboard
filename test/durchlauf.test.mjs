// Ganzer Server gegen die nachgebaute Nextcloud: Anmelden, Daten, Sperren, Benutzer, Schutz.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { attrappe, beispielDateien } from "./attrappe.mjs";

const dateien = beispielDateien();
const nc = attrappe(dateien);
await new Promise((r) => nc.listen(0, r));
const PORT = 18000 + Math.floor(Math.random() * 1000);
const srv = spawn(process.execPath, ["server.mjs"], {
  env: { ...process.env, PORT: String(PORT), DATEN: mkdtempSync(join(tmpdir(), "dd-")), ERSTES_PASSWORT: "startpasswort", NEXTCLOUD_SERVER: `http://127.0.0.1:${nc.address().port}`, NEXTCLOUD_BENUTZER: "clevertouch", NEXTCLOUD_PASSWORT: "geheim" },
  stdio: "pipe",
});
after(() => { srv.kill(); nc.close(); });
await new Promise((r) => srv.stdout.on("data", (d) => String(d).includes("läuft") && r()));

const basis = `http://127.0.0.1:${PORT}`;
let keks = "";
async function api(pfad, { methode = "GET", body, ohneKopf } = {}) {
  const r = await fetch(basis + pfad, { method: methode, headers: { ...(ohneKopf ? {} : { "X-Dashboard": "1" }), "Content-Type": "application/json", Cookie: keks }, body: body && JSON.stringify(body) });
  const s = r.headers.get("set-cookie"); if (s) keks = s.split(";")[0];
  return { status: r.status, j: await r.json().catch(() => null), r };
}

test("Seite und Sicherheitsköpfe", async () => {
  const r = await fetch(basis + "/");
  assert.equal(r.status, 200);
  assert.match(r.headers.get("content-security-policy"), /script-src 'self'/);
  assert.match(await r.text(), /app\.js/);
  for (const p of ["/../server.mjs", "/%2e%2e/server.mjs", "/lib/konten.mjs"]) assert.doesNotMatch(await (await fetch(basis + p)).text(), /createServer|scrypt/, p);
});

test("ohne Anmeldung gesperrt, ohne Kopf kein Login", async () => {
  assert.equal((await api("/api/daten")).status, 401);
  assert.equal((await api("/api/login", { methode: "POST", body: { benutzer: "admin", passwort: "startpasswort" }, ohneKopf: true })).status, 403);
  assert.equal((await api("/api/login", { methode: "POST", body: { benutzer: "admin", passwort: "falsch" } })).status, 401);
});

test("anmelden, Daten, Symbol-Ersatz, Sperren, Benutzer", async () => {
  assert.equal((await api("/api/login", { methode: "POST", body: { benutzer: "admin", passwort: "startpasswort" } })).status, 200);
  const d = (await api("/api/daten")).j;
  assert.equal(d.fehler, "");
  assert.equal(d.boards.length, 7);
  assert.ok(d.tage.length >= 7 * 9);
  assert.ok(d.apps.some((a) => a.name === "ANTON"));
  assert.equal((await api("/api/symbol/..%2Fetc")).status, 404);
  const eigen = await api("/api/symbol/de.oejendorferdamm.dammzeit"); // Damm-Apps: eingebautes Symbol statt Play Store
  assert.equal(eigen.status, 200);
  assert.equal(eigen.r.headers.get("content-type"), "image/svg+xml");

  const s = (await api("/api/sperren")).j;
  assert.equal(s[0].ordner, "Alle");
  const neu = await api("/api/sperren", { methode: "POST", body: { ordner: "Klasse 2b", regeln: [{ paket: "com.android.chrome", name: "Chrome", tage: [1, 3, 9], von: "08:00", bis: "12:00" }, { paket: "x y", tage: [1], von: "1", bis: "2" }] } });
  assert.equal(neu.status, 200);
  const gespeichert = JSON.parse(dateien.get("DammLauncher/Klasse 2b/sperren.json"));
  assert.deepEqual(gespeichert.regeln, [{ paket: "com.android.chrome", name: "Chrome", tage: [1, 3], von: "08:00", bis: "12:00" }]);
  assert.equal((await api("/api/sperren", { methode: "POST", body: { ordner: "../Statistik", regeln: [] } })).status, 400);

  assert.equal((await api("/api/benutzer", { methode: "POST", body: { benutzer: "bea", name: "Bea", passwort: "12345678" } })).status, 200);
  assert.equal((await api("/api/benutzer")).j.length, 2);
  const e = (await api("/api/einstellungen")).j;
  assert.equal(e.passwort, "");
  assert.equal(e.passwortGesetzt, true);
  assert.match((await api("/api/einstellungen/test", { methode: "POST", body: {} })).j.text, /4 Häuser, 7 Boards/);
  assert.equal((await api("/api/passkey/neu/start", { methode: "POST", body: {} })).j.rp.id, "127.0.0.1");

  // Mitteilungen: gesäubert in DammLauncher/meldungen.json
  const jetzt = Date.now();
  const m = await api("/api/meldungen", { methode: "POST", body: { titel: "Test", html: '<b>Pause</b><script>x</script>', von: jetzt, bis: jetzt + 600e3, ziele: ["haus:Haus 1"] } });
  assert.equal(m.status, 200);
  const md = JSON.parse(dateien.get("DammLauncher/meldungen.json"));
  assert.equal(md.meldungen[0].html, "<b>Pause</b>");
  assert.equal(md.meldungen[0].autor, "Verwaltung");
  assert.equal((await api("/api/meldungen", { methode: "POST", body: { html: "x", von: jetzt, bis: jetzt - 1, ziele: ["alle"] } })).status, 400);
  await api(`/api/meldungen/${md.meldungen[0].id}/beenden`, { methode: "POST", body: {} });
  assert.ok(JSON.parse(dateien.get("DammLauncher/meldungen.json")).meldungen[0].bis <= Date.now());

  // Aufteilung: DammLauncher/aufteilung.json für DammTable
  const heute = new Date().toISOString().slice(0, 10);
  const a = await api("/api/aufteilung", { methode: "POST", body: { datum: heute, klassen: { "2A": { stunden: [3, 4] }, "VSK a": { stunden: [1] } } } });
  assert.equal(a.status, 200);
  assert.deepEqual(JSON.parse(dateien.get("DammLauncher/aufteilung.json")).tage[heute], { "2a": { stunden: [3, 4], jahrgang: false } });
  assert.ok(a.j.klassen.some((k) => k.klasse === "2a" && k.haus === "Haus 2"));
  assert.equal((await api("/api/aufteilung", { methode: "POST", body: { datum: "../x", klassen: {} } })).status, 400);

  // Versionen der Damm-Apps aus der Statistik
  const dv = (await api("/api/daten")).j;
  assert.ok(dv.boards.every((b) => b.apps.some((x) => x.paket === "de.oejendorferdamm.dammboard")));

  // Rolle „Vertretungsplan“: nur Aufteilung und eigenes Konto
  assert.equal((await api("/api/benutzer", { methode: "POST", body: { benutzer: "vp", name: "VPlan", passwort: "12345678", rolle: "vplan" } })).status, 200);
  const adminKeks = keks;
  assert.equal((await api("/api/login", { methode: "POST", body: { benutzer: "vp", passwort: "12345678" } })).status, 200);
  assert.equal((await api("/api/ich")).j.rolle, "vplan");
  assert.equal((await api("/api/aufteilung")).status, 200);
  for (const [pfad, methode] of [["/api/daten", "GET"], ["/api/meldungen", "GET"], ["/api/benutzer", "GET"], ["/api/einstellungen", "GET"], ["/api/sperren", "GET"]]) assert.equal((await api(pfad, { methode })).status, 403, pfad);
  assert.equal((await api("/api/benutzer", { methode: "POST", body: { benutzer: "boese", passwort: "12345678" } })).status, 403);
  assert.equal((await api("/api/konto", { methode: "POST", body: { rolle: "verwaltung" } })).status, 200);
  assert.equal((await api("/api/ich")).j.rolle, "vplan", "eigene Rolle nicht änderbar");
  keks = adminKeks;

  assert.equal((await api("/api/abmelden", { methode: "POST", body: {} })).status, 200);
  assert.equal((await api("/api/daten")).status, 401);
  assert.equal((await api("/api/login", { methode: "POST", body: { benutzer: "BEA", passwort: "12345678" } })).status, 200);
});

test("Test-Board entfernen löscht es auch in der Nextcloud – es kommt nicht wieder", async () => {
  dateien.set("Statistik/Test/Test/nutzung.json", JSON.stringify({ format: 2, board: "Test", kennung: "test", erstellt: Date.now(), tage: [] }));
  assert.ok((await api("/api/daten?neu=1")).j.boards.some((b) => b.id === "test"));
  assert.equal((await api("/api/daten/board/test", { methode: "DELETE" })).j.ok, true);
  assert.ok(![...dateien.keys()].some((k) => k.startsWith("Statistik/Test")), "Ordner Test (samt leerem Haus) gelöscht");
  const d = (await api("/api/daten?neu=1")).j;
  assert.ok(!d.boards.some((b) => b.id === "test"));
  assert.equal(d.boards.length, 7);
});

test("Schnellmodus steht in meldungen.json und lässt Mitteilungen in Ruhe", async () => {
  assert.equal((await api("/api/login", { methode: "POST", body: { benutzer: "admin", passwort: "startpasswort" } })).status, 200);
  assert.equal((await api("/api/schnell", { methode: "POST", body: { ziel: "haus:Haus 1", minuten: 60 } })).status, 200);
  assert.equal((await api("/api/schnell", { methode: "POST", body: { ziel: "../x", minuten: 60 } })).status >= 400, true);
  const j = JSON.parse(dateien.get("DammLauncher/meldungen.json"));
  assert.equal(j.schnell.length, 1);
  assert.equal(j.schnell[0].ziel, "haus:Haus 1");
  assert.ok(j.schnell[0].bis > Date.now() + 59 * 60_000);
  assert.ok(Array.isArray(j.meldungen));
  assert.equal((await api("/api/schnell", { methode: "POST", body: { ziel: "haus:Haus 1", minuten: 0 } })).j.length, 0);
});
