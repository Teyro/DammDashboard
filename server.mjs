// DammDashboard – Statistik und App-Sperren der Boards (DammLauncher) aus der Nextcloud.
// Copyright (C) 2026 Teyro – GNU GPL v3 oder neuer, siehe LICENSE
import { createServer } from "node:http";
import { readFileSync, existsSync } from "node:fs";
import { join, extname } from "node:path";
import { fileURLToPath } from "node:url";
import { Speicher } from "./lib/speicher.mjs";
import { Konten, Fehler } from "./lib/konten.mjs";
import { Daten, bildTyp } from "./lib/daten.mjs";
import { Herausforderungen, registrierungPruefen, anmeldungPruefen, b64u } from "./lib/passkey.mjs";

const VERSION = JSON.parse(readFileSync(new URL("./package.json", import.meta.url))).version;
const OEFFENTLICH = join(fileURLToPath(new URL(".", import.meta.url)), "public");
const PORT = Number(process.env.PORT || 8080);
const ADRESSE = (process.env.DASHBOARD_URL || "").replace(/\/+$/, "");

const speicher = new Speicher(process.env.DATEN || "/daten");
const konten = new Konten(speicher);
const daten = new Daten(speicher);
const herausforderungen = new Herausforderungen();

const erstesPasswort = konten.ersterStart(process.env.ERSTER_BENUTZER || "admin", process.env.ERSTES_PASSWORT || "");
if (erstesPasswort) console.log(`\n=== Erster Start: Benutzer „${process.env.ERSTER_BENUTZER || "admin"}“, Passwort: ${erstesPasswort} ===\n=== Bitte nach dem Anmelden unter Einstellungen → Mein Konto ändern. ===\n`);

const TYPEN = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".webmanifest": "application/manifest+json" };
const KOPF = {
  "Content-Security-Policy": "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY", "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex, nofollow", "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
};

// ---------------------------------------------------------------- Hilfen
function ursprung(req) {
  if (ADRESSE) return ADRESSE;
  const proto = String(req.headers["x-forwarded-proto"] || (req.socket.encrypted ? "https" : "http")).split(",")[0].trim();
  return `${proto}://${String(req.headers["x-forwarded-host"] || req.headers.host || "localhost").split(",")[0].trim()}`;
}
const rpId = (req) => new URL(ursprung(req)).hostname;
const sicher = (req) => ursprung(req).startsWith("https:");

function keks(req, name) {
  for (const t of String(req.headers.cookie || "").split(";")) {
    const [k, ...v] = t.trim().split("=");
    if (k === name) return decodeURIComponent(v.join("="));
  }
  return "";
}
function keksSetzen(req, res, token, alter) {
  res.setHeader("Set-Cookie", `dd_sitzung=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${alter}${sicher(req) ? "; Secure" : ""}`);
}
function ip(req) {
  const f = String(req.headers["x-forwarded-for"] || "").split(",").map((s) => s.trim()).filter(Boolean);
  return f.at(-1) || req.socket.remoteAddress || "?";
}

function senden(res, status, wert, kopf = {}) {
  const body = Buffer.isBuffer(wert) ? wert : Buffer.from(typeof wert === "string" ? wert : JSON.stringify(wert));
  res.writeHead(status, { ...KOPF, "Cache-Control": "no-store", "Content-Type": typeof wert === "object" && !Buffer.isBuffer(wert) ? "application/json; charset=utf-8" : "text/plain; charset=utf-8", ...kopf });
  res.end(body);
}

async function koerper(req) {
  const teile = [];
  let n = 0;
  for await (const t of req) { n += t.length; if (n > 256 * 1024) throw new Fehler("Anfrage zu groß.", 413); teile.push(t); }
  if (!n) return {};
  try { return JSON.parse(Buffer.concat(teile).toString("utf8")); } catch { throw new Fehler("Ungültige Anfrage."); }
}

function dateiSenden(res, pfad) {
  const datei = join(OEFFENTLICH, pfad);
  if (!datei.startsWith(OEFFENTLICH) || !existsSync(datei)) return senden(res, 404, "Nicht gefunden");
  res.writeHead(200, { ...KOPF, "Content-Type": TYPEN[extname(datei)] || "application/octet-stream", "Cache-Control": pfad === "index.html" ? "no-store" : "no-cache" });
  res.end(readFileSync(datei));
}

// ---------------------------------------------------------------- Schnittstelle
const routen = [];
// vplan = auch für Benutzer mit der Rolle „Vertretungsplan“ (sehen nur die Aufteilung und ihr eigenes Konto)
const route = (methode, muster, frei, f, { vplan = false } = {}) => routen.push({ methode, muster: new RegExp(`^${muster}$`), frei, f, vplan });

route("POST", "/api/login", true, async (req, res, { body }) => {
  const k = ip(req);
  if (konten.gebremst(k)) throw new Fehler("Zu viele Fehlversuche – bitte 15 Minuten warten.", 429);
  const b = konten.anmelden(body.benutzer, body.passwort);
  if (!b) { konten.fehlversuch(k); throw new Fehler("Benutzername oder Passwort falsch.", 401); }
  konten.erfolg(k);
  keksSetzen(req, res, konten.sitzungStarten(b), 30 * 86400);
  return { ok: true };
});

route("POST", "/api/abmelden", true, async (req, res) => {
  konten.abmelden(keks(req, "dd_sitzung"));
  keksSetzen(req, res, "", 0);
  return { ok: true };
});

route("GET", "/api/ich", false, async (req, res, { ich }) => ({ ...konten.oeffentlich(ich), version: VERSION, passkeyAdresse: ursprung(req) }), { vplan: true });

// ---- Passkeys
route("POST", "/api/passkey/anmelden/start", true, async (req) => ({
  challenge: herausforderungen.neu({ zweck: "anmelden" }), rpId: rpId(req), userVerification: "preferred", timeout: 120000,
}));

route("POST", "/api/passkey/anmelden", true, async (req, res, { body }) => {
  const k = ip(req);
  if (konten.gebremst(k)) throw new Fehler("Zu viele Fehlversuche – bitte 15 Minuten warten.", 429);
  const h = herausforderungen.nimm(body);
  if (!h || h.zweck !== "anmelden") throw new Fehler("Anfrage abgelaufen – bitte noch einmal.");
  const b = konten.alle.find((x) => x.passkeys.some((p) => p.id === body.id));
  const p = b?.passkeys.find((x) => x.id === body.id);
  if (!p) { konten.fehlversuch(k); throw new Fehler("Diesen Passkey kennt das Dashboard nicht (gelöscht?).", 401); }
  try { p.zaehler = anmeldungPruefen(body, { challenge: h.challenge, origin: ursprung(req), rpId: rpId(req) }, p); }
  catch (e) { konten.fehlversuch(k); throw new Fehler(e.message, 401); }
  p.zuletzt = Date.now();
  konten.erfolg(k);
  keksSetzen(req, res, konten.sitzungStarten(b), 30 * 86400);
  return { ok: true };
});

route("POST", "/api/passkey/neu/start", false, async (req, res, { ich }) => ({
  challenge: herausforderungen.neu({ zweck: "neu", id: ich.id }),
  rp: { name: "DammDashboard", id: rpId(req) },
  user: { id: b64u(Buffer.from(ich.id)), name: ich.benutzer, displayName: ich.name },
  pubKeyCredParams: [{ type: "public-key", alg: -7 }, { type: "public-key", alg: -8 }, { type: "public-key", alg: -257 }],
  authenticatorSelection: { residentKey: "required", requireResidentKey: true, userVerification: "preferred" },
  excludeCredentials: ich.passkeys.map((p) => ({ type: "public-key", id: p.id })),
  attestation: "none", timeout: 120000,
}), { vplan: true });

route("POST", "/api/passkey/neu", false, async (req, res, { ich, body }) => {
  const h = herausforderungen.nimm(body);
  if (!h || h.zweck !== "neu" || h.id !== ich.id) throw new Fehler("Anfrage abgelaufen – bitte noch einmal.");
  let s;
  try { s = registrierungPruefen(body, { challenge: h.challenge, origin: ursprung(req), rpId: rpId(req) }); }
  catch (e) { throw new Fehler(e.message); }
  if (konten.alle.some((b) => b.passkeys.some((p) => p.id === s.id))) throw new Fehler("Dieser Passkey ist schon eingetragen.");
  ich.passkeys.push({ ...s, name: String(body.name || "Passkey").trim().slice(0, 40) || "Passkey", erstellt: Date.now(), zuletzt: 0 });
  konten.speichern();
  return konten.oeffentlich(ich);
}, { vplan: true });

route("POST", "/api/passkey/([\\w-]+)/name", false, async (req, res, { ich, body, m }) => {
  const p = ich.passkeys.find((x) => x.id === m[1]);
  if (!p) throw new Fehler("Passkey nicht gefunden.", 404);
  p.name = String(body.name || "").trim().slice(0, 40) || p.name;
  konten.speichern();
  return konten.oeffentlich(ich);
}, { vplan: true });

route("DELETE", "/api/passkey/([\\w-]+)", false, async (req, res, { ich, m }) => {
  ich.passkeys = ich.passkeys.filter((p) => p.id !== m[1]);
  konten.speichern();
  return konten.oeffentlich(ich);
}, { vplan: true });

// ---- eigenes Konto
route("POST", "/api/konto", false, async (req, res, { ich, body }) => konten.oeffentlich(konten.aendern(ich.id, { name: body.name, benutzer: body.benutzer })), { vplan: true });

route("POST", "/api/konto/passwort", false, async (req, res, { ich, body }) => {
  if (!konten.anmelden(ich.benutzer, body.alt)) throw new Fehler("Das bisherige Passwort stimmt nicht.");
  konten.passwortSetzen(ich.id, body.neu);
  keksSetzen(req, res, konten.sitzungStarten(ich), 30 * 86400);
  return { ok: true };
}, { vplan: true });

// ---- Benutzerverwaltung (nur Verwaltung; Rolle „vplan“ sieht nur die Aufteilung)
route("GET", "/api/benutzer", false, async () => konten.alle.map((b) => konten.oeffentlich(b)));
route("POST", "/api/benutzer", false, async (req, res, { body }) => konten.oeffentlich(konten.anlegen(body)));
route("POST", "/api/benutzer/([\\w-]+)", false, async (req, res, { body, m }) => konten.oeffentlich(konten.aendern(m[1], body)));
route("POST", "/api/benutzer/([\\w-]+)/passwort", false, async (req, res, { body, m }) => { konten.passwortSetzen(m[1], body.neu); return { ok: true }; });
route("DELETE", "/api/benutzer/([\\w-]+)", false, async (req, res, { ich, m }) => {
  konten.loeschen(m[1]);
  if (m[1] === ich.id) keksSetzen(req, res, "", 0);
  return { ok: true };
});

// ---- Nextcloud-Einstellungen
const einstellungenOhnePasswort = () => { const e = daten.einstellungen(); return { ...e, passwort: "", passwortGesetzt: !!e.passwort }; };
route("GET", "/api/einstellungen", false, async () => einstellungenOhnePasswort());
route("POST", "/api/einstellungen", false, async (req, res, { body }) => { daten.einstellungenSetzen(body); return einstellungenOhnePasswort(); });
route("POST", "/api/einstellungen/test", false, async (req, res, { body }) => {
  const e = { ...daten.einstellungen(), ...Object.fromEntries(Object.entries(body).filter(([k, v]) => typeof v === "string" && (v || k === "wurzel" || k === "benutzerId"))) };
  try {
    const nc = daten.nc(e);
    const s = await nc.liste(e.statistik), l = await nc.liste(e.launcher);
    const boards = s ? (await Promise.all(s.filter((h) => h.ordner).map((h) => nc.liste(`${e.statistik}/${h.name}`)))).flat().filter((b) => b?.ordner).length : 0;
    return { ok: true, text: `Verbunden. ${s ? `„${e.statistik}“: ${s.filter((h) => h.ordner).length} Häuser, ${boards} Boards.` : `Ordner „${e.statistik}“ fehlt noch.`} ${l ? `„${e.launcher}“ gefunden.` : `„${e.launcher}“ fehlt noch (wird beim ersten Speichern von Sperren angelegt).`}` };
  } catch (err) { return { ok: false, text: err.message }; }
});

// ---- Daten
route("GET", "/api/daten", false, async (req, res, { url }) => { await Promise.all([daten.aktuell(url.searchParams.get("neu") === "1"), daten.neuesteVersionen()]); return daten.antwort(); });
route("DELETE", "/api/daten/board/(.+)", false, async (req, res, { m }) => ({ ok: await daten.boardVergessen(decodeURIComponent(m[1])) }));
route("GET", "/api/symbol/([\\w.]+)", false, async (req, res, { m }) => {
  const d = await daten.symbol(m[1]);
  if (!d) return senden(res, 404, "kein Symbol", { "Cache-Control": "private, max-age=3600" });
  senden(res, 200, readFileSync(d), { "Content-Type": bildTyp(d), "Cache-Control": "private, max-age=604800" });
});

route("GET", "/api/sperren", false, async () => daten.sperrenLesen());
route("POST", "/api/sperren", false, async (req, res, { body }) => {
  try { return await daten.sperrenSchreiben(body.ordner, body.regeln); } catch (e) { throw new Fehler(e.message); }
});

// ---- Mitteilungen an die Boards
const nc = (f) => async (...a) => { try { return await f(...a); } catch (e) { throw e instanceof Fehler ? e : new Fehler(e.message); } };
route("GET", "/api/meldungen", false, nc(async () => daten.meldungenLesen()));
route("POST", "/api/meldungen", false, nc(async (req, res, { ich, body }) => daten.meldungNeu(body, ich.name)));
route("GET", "/api/schnell", false, nc(async () => daten.schnellLesen()));
route("POST", "/api/schnell", false, nc(async (req, res, { body }) => daten.schnellSetzen(body.ziel, body.minuten)));
route("POST", "/api/meldungen/([\\w-]+)/beenden", false, nc(async (req, res, { m }) => daten.meldungBeenden(m[1])));

// ---- Aufteilungen (auch Rolle „Vertretungsplan“)
route("GET", "/api/aufteilung", false, nc(async () => daten.aufteilungLesen()), { vplan: true });
route("POST", "/api/aufteilung", false, nc(async (req, res, { ich, body }) => daten.aufteilungSchreiben(body.datum, body.klassen, ich.name)), { vplan: true });

// ---------------------------------------------------------------- Server
const server = createServer(async (req, res) => {
  const url = new URL(req.url, "http://x");
  try {
    if (!url.pathname.startsWith("/api/")) {
      const pfad = url.pathname === "/" || !extname(url.pathname) ? "index.html" : url.pathname.slice(1);
      return dateiSenden(res, pfad);
    }
    const r = routen.find((x) => x.methode === req.method && x.muster.test(url.pathname));
    if (!r) return senden(res, 404, { fehler: "Unbekannte Anfrage." });
    // gegen Fremd-Formulare: jede ändernde Anfrage braucht diesen Kopf (geht nur per fetch von der eigenen Seite)
    if (req.method !== "GET" && req.headers["x-dashboard"] !== "1") return senden(res, 403, { fehler: "Nicht erlaubt." });
    const ich = konten.sitzung(keks(req, "dd_sitzung"));
    if (!r.frei && !ich) return senden(res, 401, { fehler: "Bitte anmelden." });
    if (!r.frei && ich.rolle === "vplan" && !r.vplan) return senden(res, 403, { fehler: "Das darf nur die Verwaltung." });
    const body = req.method === "GET" ? {} : await koerper(req);
    const wert = await r.f(req, res, { ich, body, url, m: url.pathname.match(r.muster) });
    if (!res.headersSent) senden(res, 200, wert ?? { ok: true });
  } catch (e) {
    if (!(e instanceof Fehler)) console.error(e);
    if (!res.headersSent) senden(res, e.status || 500, { fehler: e instanceof Fehler ? e.message : "Interner Fehler." });
  }
});

server.listen(PORT, () => console.log(`DammDashboard ${VERSION} läuft auf Port ${PORT}${ADRESSE ? ` (${ADRESSE})` : ""}`));
for (const s of ["SIGINT", "SIGTERM"]) process.on(s, () => server.close(() => process.exit(0)));
