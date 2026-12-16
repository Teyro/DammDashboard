// Statistik der Boards aus der Nextcloud einsammeln, als Verlauf behalten (die Boards schicken nur die letzten 14 Tage),
// App-Sperren lesen/schreiben und App-Symbole aus dem Play Store zwischenspeichern.
import { existsSync, readFileSync, writeFileSync, mkdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Nextcloud } from "./nextcloud.mjs";
import { dammAppsAus, fdroidVersionen, htmlSaeubern, meldungPruefen, meldungenKuerzen, aufteilungPruefen, aufteilungKuerzen, aufteilungKlassen } from "./schule.mjs";
import { randomUUID } from "node:crypto";

const VERLAUF_TAGE = 400;
const FDROID = "https://teyro.github.io/damm-fdroid/repo/index-v1.json";
const ZEITZONE = "Europe/Berlin";

/** Uhrzeit (ms) → Minute des Tages in Hamburg */
export function minuteDesTages(ms) {
  if (!ms) return null;
  const t = new Intl.DateTimeFormat("de-DE", { timeZone: ZEITZONE, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(ms));
  return Number(t.find((x) => x.type === "hour").value) * 60 + Number(t.find((x) => x.type === "minute").value);
}

export function heute(jetzt = Date.now()) {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: ZEITZONE }).format(new Date(jetzt));
}

/** Eine nutzung.json in den Verlauf einarbeiten; neuere Dateien gewinnen je Board und Tag */
export function einarbeiten(verlauf, n, ordner) {
  const schluessel = n.kennung || ordner;
  const alt = verlauf.boards[schluessel];
  if (!alt || (n.erstellt || 0) >= (alt.erstellt || 0))
    verlauf.boards[schluessel] = { board: n.board || (n.klasse ? `Klasse ${n.klasse}` : ordner.split("/").pop()), haus: ordner.split("/")[0], klasse: n.klasse || "", version: n.version || "", erstellt: n.erstellt || 0, ordner, apps: dammAppsAus(n.dammApps) };
  for (const t of n.tage || []) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(t.datum || "")) continue;
    const k = `${schluessel}|${t.datum}`, vorher = verlauf.tage[k];
    if (vorher && vorher.q > (n.erstellt || 0)) continue;
    const apps = (t.appListe || Object.entries(t.apps || {}).map(([name, minuten]) => ({ name, minuten })))
      .filter((a) => a && a.name && a.minuten > 0)
      .map((a) => [String(a.name).slice(0, 80), String(a.paket || "").slice(0, 120), Math.round(a.minuten), Math.round(a.starts || 0)]);
    verlauf.tage[k] = { an: Math.round(t.anMinuten || 0), app: Math.round(t.appMinuten || 0), ea: minuteDesTages(t.erstesAn), la: minuteDesTages(t.letztesAus), apps, q: n.erstellt || 0 };
  }
}

export function kuerzen(verlauf, jetzt = Date.now()) {
  const grenze = heute(jetzt - VERLAUF_TAGE * 864e5);
  for (const k of Object.keys(verlauf.tage)) if (k.split("|")[1] < grenze) delete verlauf.tage[k];
}

/** Verlauf → kompakte Antwort für die Oberfläche */
export function kompakt(verlauf) {
  const ids = Object.keys(verlauf.boards);
  const index = new Map(ids.map((id, i) => [id, i]));
  const apps = [], appIndex = new Map();
  const app = (name, paket) => {
    const k = paket || name;
    if (!appIndex.has(k)) { appIndex.set(k, apps.length); apps.push({ name, paket }); }
    else if (name && apps[appIndex.get(k)].name === apps[appIndex.get(k)].paket) apps[appIndex.get(k)].name = name;
    return appIndex.get(k);
  };
  const tage = [];
  for (const [k, t] of Object.entries(verlauf.tage)) {
    const [id, datum] = k.split("|");
    if (!index.has(id)) continue;
    tage.push([index.get(id), datum, t.an, t.app, t.ea, t.la, t.apps.map(([name, paket, min, starts]) => [app(name, paket), min, starts])]);
  }
  tage.sort((a, b) => a[1].localeCompare(b[1]) || a[0] - b[0]);
  return { boards: ids.map((id) => ({ id, ...verlauf.boards[id] })), apps, tage };
}

export class Daten {
  constructor(speicher) {
    this.sp = speicher;
    this.verlauf = speicher.lies("verlauf.json", { boards: {}, tage: {} });
    this.stand = 0;
    this.fehler = "";
    this.laeuft = null;
    this.symbolOrdner = join(speicher.ordner, "symbole");
    mkdirSync(this.symbolOrdner, { recursive: true });
    this.symbolLaeuft = new Map();
    this.fdroid = { stand: 0, werte: {} };
  }

  einstellungen() {
    const e = this.sp.lies("einstellungen.json", {});
    const env = process.env;
    return {
      server: e.server ?? env.NEXTCLOUD_SERVER ?? "",
      benutzer: e.benutzer ?? env.NEXTCLOUD_BENUTZER ?? "",
      passwort: e.passwort ?? env.NEXTCLOUD_PASSWORT ?? "",
      benutzerId: e.benutzerId ?? env.NEXTCLOUD_BENUTZER_ID ?? "",
      wurzel: e.wurzel ?? env.NEXTCLOUD_WURZEL ?? "",
      statistik: e.statistik || env.NEXTCLOUD_STATISTIK || "Statistik",
      launcher: e.launcher || env.NEXTCLOUD_LAUNCHER || "DammLauncher",
    };
  }

  einstellungenSetzen(neu) {
    const e = { ...this.einstellungen() };
    for (const k of ["server", "benutzer", "benutzerId", "wurzel", "statistik", "launcher"]) if (typeof neu[k] === "string") e[k] = neu[k].trim();
    if (typeof neu.passwort === "string" && neu.passwort) e.passwort = neu.passwort;
    this.sp.schreib("einstellungen.json", e);
    this.stand = 0;
  }

  nc(e = this.einstellungen()) { return new Nextcloud(e); }

  /** Höchstens alle 5 Minuten neu einsammeln (oder sofort mit neu=true) */
  async aktuell(neu = false) {
    if (!neu && Date.now() - this.stand < 5 * 60_000) return;
    this.laeuft ??= this.einsammeln().finally(() => { this.laeuft = null; });
    await this.laeuft;
  }

  async einsammeln() {
    try {
      const e = this.einstellungen(), nc = this.nc(e);
      const haeuser = await nc.liste(e.statistik);
      if (!haeuser) throw new Error(`Ordner „${e.statistik}“ gibt es in diesem Nextcloud-Konto nicht.`);
      let n = 0;
      for (const haus of haeuser.filter((h) => h.ordner)) {
        const boards = (await nc.liste(`${e.statistik}/${haus.name}`)) || [];
        await Promise.all(boards.filter((b) => b.ordner).map(async (b) => {
          const text = await nc.lies(`${e.statistik}/${haus.name}/${b.name}/nutzung.json`).catch(() => null);
          if (!text) return;
          try { einarbeiten(this.verlauf, JSON.parse(text), `${haus.name}/${b.name}`); n++; } catch { /* kaputte Datei überspringen */ }
        }));
      }
      kuerzen(this.verlauf);
      this.sp.schreib("verlauf.json", this.verlauf);
      this.fehler = n ? "" : `Im Ordner „${e.statistik}“ liegt noch keine nutzung.json.`;
    } catch (err) {
      this.fehler = err.message;
    }
    this.stand = Date.now();
  }

  antwort() {
    return { stand: this.stand, fehler: this.fehler, neueste: this.fdroid.werte, ...kompakt(this.verlauf) };
  }

  /** Neueste Versionen der Damm-Apps laut F-Droid-Repo (stündlich; Fehler → alte Werte behalten) */
  async neuesteVersionen() {
    if (Date.now() - this.fdroid.stand < 60 * 60_000) return this.fdroid.werte;
    this.fdroid.stand = Date.now();
    try {
      const r = await fetch(FDROID, { signal: AbortSignal.timeout(10_000) });
      if (r.ok) this.fdroid.werte = fdroidVersionen(await r.json());
    } catch { /* offline: dann zählt die neueste gemeldete Version */ }
    return this.fdroid.werte;
  }

  // ------------------------------------------------------------ Mitteilungen an die Boards (DammLauncher/meldungen.json)
  async meldungenLesen() {
    const e = this.einstellungen();
    const t = await this.nc(e).lies(`${e.launcher}/meldungen.json`).catch((err) => { if (/404/.test(err.message)) return null; throw err; });
    if (!t) return [];
    // auch beim Lesen säubern: die Datei liegt in der Nextcloud und könnte von Hand geändert sein
    try { const j = JSON.parse(t); return Array.isArray(j.meldungen) ? j.meldungen.filter((m) => m && m.id).map((m) => ({ ...m, html: htmlSaeubern(m.html), ziele: Array.isArray(m.ziele) ? m.ziele.map(String) : [] })) : []; } catch { return []; }
  }
  async meldungenSchreiben(liste, schnell) {
    const e = this.einstellungen();
    const sauber = meldungenKuerzen(liste);
    schnell ??= await this.schnellLesen();
    await this.nc(e).schreib(`${e.launcher}/meldungen.json`, JSON.stringify({ format: 1, stand: Date.now(), meldungen: sauber, schnell }, null, 1));
    return sauber;
  }

  /** Schnellmodus (steht mit in meldungen.json): [{ ziel: "alle" | "haus:…" | "board:…", bis }] – nur noch laufende */
  async schnellLesen() {
    const e = this.einstellungen();
    const t = await this.nc(e).lies(`${e.launcher}/meldungen.json`).catch(() => null);
    try { return (JSON.parse(t || "{}").schnell || []).filter((s) => s && typeof s.ziel === "string" && s.bis > Date.now()).slice(0, 100); } catch { return []; }
  }
  /** Boards [ziel] für [minuten] (höchstens 3 h, 0 = aus) alle 5 Minuten melden lassen */
  async schnellSetzen(ziel, minuten) {
    if (!/^(alle|haus:.{1,60}|board:.{1,120})$/.test(String(ziel))) throw new Error("Ungültiges Ziel.");
    const min = Math.max(0, Math.min(180, Number(minuten) || 0));
    const liste = (await this.schnellLesen()).filter((s) => s.ziel !== ziel);
    if (min) liste.push({ ziel, bis: Date.now() + min * 60_000 });
    await this.meldungenSchreiben(await this.meldungenLesen(), liste);
    return liste;
  }
  async meldungNeu(m, autor) {
    const neu = { id: randomUUID(), ...meldungPruefen(m), autor: String(autor || "").slice(0, 60), erstellt: Date.now() };
    return this.meldungenSchreiben([...(await this.meldungenLesen()), neu]);
  }
  /** Beenden = sofort ausblenden (bleibt einen Tag als „beendet“ in der Liste) */
  async meldungBeenden(id) {
    const jetzt = Date.now();
    return this.meldungenSchreiben((await this.meldungenLesen()).map((m) => (m.id === id ? { ...m, bis: Math.min(m.bis, jetzt), von: Math.min(m.von, jetzt) } : m)));
  }

  // ------------------------------------------------------------ Aufteilungen (DammLauncher/aufteilung.json → DammTable)
  async aufteilungLesen() {
    const e = this.einstellungen();
    const t = await this.nc(e).lies(`${e.launcher}/aufteilung.json`).catch((err) => { if (/404/.test(err.message)) return null; throw err; });
    let tage = {};
    try { tage = t ? JSON.parse(t).tage || {} : {}; } catch { /* kaputt → leer */ }
    return { tage: aufteilungKuerzen(tage, heute()), klassen: aufteilungKlassen(Object.values(this.verlauf.boards)) };
  }
  async aufteilungSchreiben(datum, klassen, autor) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(datum))) throw new Error("Ungültiges Datum.");
    const e = this.einstellungen();
    const { tage } = await this.aufteilungLesen();
    const tag = aufteilungPruefen(klassen);
    if (Object.keys(tag).length) tage[datum] = tag; else delete tage[datum];
    const sauber = aufteilungKuerzen(tage, heute());
    await this.nc(e).schreib(`${e.launcher}/aufteilung.json`, JSON.stringify({ format: 1, stand: Date.now(), von: String(autor || "").slice(0, 60), tage: sauber }, null, 1));
    return { tage: sauber, klassen: aufteilungKlassen(Object.values(this.verlauf.boards)) };
  }

  /** Board aus dem Verlauf werfen (z. B. Test-Board) – samt Ordner „Statistik/<Haus>/<Board>“ in der Nextcloud,
   *  sonst liest das nächste Einsammeln die nutzung.json wieder ein. Ein leerer Haus-Ordner geht mit. */
  async boardVergessen(id) {
    const b = this.verlauf.boards[id];
    if (!b) return false;
    if (b.ordner) {
      const e = this.einstellungen(), nc = this.nc(e);
      await nc.loesche(`${e.statistik}/${b.ordner}`);
      const haus = b.ordner.split("/")[0];
      if (haus && !((await nc.liste(`${e.statistik}/${haus}`)) || []).length) await nc.loesche(`${e.statistik}/${haus}`);
    }
    delete this.verlauf.boards[id];
    for (const k of Object.keys(this.verlauf.tage)) if (k.startsWith(id + "|")) delete this.verlauf.tage[k];
    this.sp.schreib("verlauf.json", this.verlauf);
    return true;
  }

  // ------------------------------------------------------------ App-Sperren (DammLauncher/<Alle|Jahrgang n|Klasse x>/sperren.json)
  async sperrenLesen() {
    const e = this.einstellungen(), nc = this.nc(e);
    const ordner = ((await nc.liste(e.launcher)) || []).filter((o) => o.ordner && ziel(o.name));
    const listen = await Promise.all(ordner.map(async (o) => {
      const t = await nc.lies(`${e.launcher}/${o.name}/sperren.json`).catch(() => null);
      if (!t) return null;
      try { const j = JSON.parse(t); return { ordner: o.name, stand: j.stand || 0, regeln: Array.isArray(j.regeln) ? j.regeln : [] }; } catch { return null; }
    }));
    return listen.filter(Boolean);
  }

  async sperrenSchreiben(ordner, regeln) {
    if (!ziel(ordner)) throw new Error("Ungültiges Ziel.");
    const sauber = (Array.isArray(regeln) ? regeln : []).slice(0, 200).map((r) => ({
      paket: String(r.paket || "").trim().slice(0, 120), name: String(r.name || r.paket || "").trim().slice(0, 80),
      tage: [...new Set((r.tage || []).map(Number).filter((t) => t >= 1 && t <= 7))].sort(), von: String(r.von || ""), bis: String(r.bis || ""),
    })).filter((r) => /^[\w.]+$/.test(r.paket) && r.tage.length && /^\d{2}:\d{2}$/.test(r.von) && /^\d{2}:\d{2}$/.test(r.bis) && r.von < r.bis);
    const e = this.einstellungen();
    const datei = { format: 1, stand: Date.now(), regeln: sauber };
    await this.nc(e).schreib(`${e.launcher}/${ordner}/sperren.json`, JSON.stringify(datei, null, 1));
    return datei;
  }

  // ------------------------------------------------------------ App-Symbole aus dem Play Store
  /** Pfad zur PNG/WebP-Datei oder null (dann zeigt die Oberfläche eine Buchstaben-Kachel) */
  async symbol(paket) {
    if (!/^[a-zA-Z][\w]*(\.[\w]+)+$/.test(paket)) return null;
    const eigen = fileURLToPath(new URL(`../public/damm/${paket}.svg`, import.meta.url)); // Damm-Apps gibt es nicht im Play Store
    if (existsSync(eigen)) return eigen;
    const datei = join(this.symbolOrdner, paket + ".bild"), fehlt = join(this.symbolOrdner, paket + ".fehlt");
    if (existsSync(datei)) return datei;
    if (existsSync(fehlt) && Date.now() - statSync(fehlt).mtimeMs < 7 * 864e5) return null;
    if (!this.symbolLaeuft.has(paket)) this.symbolLaeuft.set(paket, symbolLaden(paket, datei, fehlt).finally(() => this.symbolLaeuft.delete(paket)));
    return this.symbolLaeuft.get(paket);
  }
}

const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15";

async function symbolLaden(paket, datei, fehlt) {
  try {
    const s = await fetch(`https://play.google.com/store/apps/details?id=${paket}&hl=de`, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(10_000) });
    const url = s.ok ? ((await s.text()).match(/<meta property="og:image" content="(https:\/\/play-lh\.googleusercontent\.com\/[^"]+)"/) || [])[1] : null;
    if (!url) throw new Error("kein Symbol");
    const b = await fetch(url.replace(/=[^=/]*$/, "") + "=s128", { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(10_000) });
    const bild = Buffer.from(await b.arrayBuffer());
    if (!b.ok || !/^image\//.test(b.headers.get("content-type") || "") || bild.length > 512 * 1024) throw new Error("kein Bild");
    writeFileSync(datei, bild);
    return datei;
  } catch {
    writeFileSync(fehlt, "");
    return null;
  }
}

/** Erlaubte Ziele wie im DammLauncher */
export function ziel(name) {
  return /^(Alle|Vorschule|Jahrgang [0-9]|Klasse [A-Za-z0-9ÄÖÜäöüß _-]{1,20})$/.test(String(name || ""));
}

export function bildTyp(datei) {
  const b = readFileSync(datei).subarray(0, 12);
  if (b.toString("ascii", 0, 4) === "<svg") return "image/svg+xml";
  if (b[0] === 0x89 && b[1] === 0x50) return "image/png";
  if (b.toString("ascii", 8, 12) === "WEBP") return "image/webp";
  return "image/jpeg";
}
