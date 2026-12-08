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

  assert.equal((await api("/api/abmelden", { methode: "POST", body: {} })).status, 200);
  assert.equal((await api("/api/daten")).status, 401);
  assert.equal((await api("/api/login", { methode: "POST", body: { benutzer: "BEA", passwort: "12345678" } })).status, 200);
});
