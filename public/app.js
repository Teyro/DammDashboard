// DammDashboard – Oberfläche. Ohne Fremdpakete; alles wird als DOM gebaut (CSP ohne Inline-Stile).
"use strict";

// ================================================================ Grundlagen
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
/** replaceChildren macht aus null den Text „null“ – darum vorher flach machen und Leeres weglassen */
const kinderListe = (...k) => k.flat(Infinity).filter((x) => x != null && x !== false);
function h(tag, attrs, ...kinder) {
  const el = document.createElement(tag);
  setze(el, attrs);
  for (const k of kinder.flat(Infinity)) if (k != null && k !== false) el.append(k instanceof Node ? k : String(k));
  return el;
}
const SVGNS = "http://www.w3.org/2000/svg";
function s(tag, attrs, ...kinder) {
  const el = document.createElementNS(SVGNS, tag);
  setze(el, attrs);
  for (const k of kinder.flat(Infinity)) if (k != null && k !== false) el.append(k instanceof Node ? k : String(k));
  return el;
}
function setze(el, attrs) {
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === "class") el.setAttribute("class", v);
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "style") Object.assign(el.style, v);
    else if (k === "tip") { el.addEventListener("pointermove", (e) => tipZeigen(e, v)); el.addEventListener("pointerleave", tipWeg); }
    else el.setAttribute(k, v === true ? "" : v);
  }
}

async function api(pfad, { methode = "GET", body } = {}) {
  const r = await fetch(pfad, {
    method: methode, credentials: "same-origin",
    headers: { "X-Dashboard": "1", ...(body !== undefined ? { "Content-Type": "application/json" } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && !/login|passkey\/anmelden|konto\/passwort/.test(pfad)) { Z.ich = null; anmeldungZeigen(); throw new Error(j.fehler || "Bitte anmelden."); }
  if (!r.ok) throw new Error(j.fehler || `Fehler ${r.status}`);
  return j;
}

const lokal = {
  lies(k, v) { try { const x = localStorage.getItem("dd." + k); return x == null ? v : JSON.parse(x); } catch { return v; } },
  schreib(k, v) { try { localStorage.setItem("dd." + k, JSON.stringify(v)); } catch { /* privat */ } },
};

let meldungUhr;
function melden(text, krit = false) {
  const m = $("#meldung");
  m.textContent = text;
  m.className = "meldung" + (krit ? " krit" : "");
  m.hidden = false;
  clearTimeout(meldungUhr);
  meldungUhr = setTimeout(() => { m.hidden = true; }, krit ? 6000 : 3200);
}

function tipZeigen(e, inhalt) {
  const t = $("#tip");
  t.replaceChildren(...(typeof inhalt === "function" ? inhalt() : inhalt).map((z, i) => i === 0 ? h("b", null, z) : h("div", null, z)));
  t.hidden = false;
  const r = t.getBoundingClientRect();
  t.style.left = Math.min(window.innerWidth - r.width - 8, Math.max(8, e.clientX - r.width / 2)) + "px";
  t.style.top = (e.clientY - r.height - 14 < 8 ? e.clientY + 18 : e.clientY - r.height - 14) + "px";
}
function tipWeg() { $("#tip").hidden = true; }

// ================================================================ Formate
const dauer = (min) => {
  min = Math.round(min || 0);
  if (min < 60) return `${min} min`;
  const st = Math.floor(min / 60), m = min % 60;
  return st >= 100 || !m ? `${st.toLocaleString("de-DE")} h` : `${st} h ${String(m).padStart(2, "0")} min`;
};
const uhr = (m) => (m == null ? "–" : `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(Math.round(m % 60)).padStart(2, "0")}`);
const zahl = (n) => Math.round(n || 0).toLocaleString("de-DE");
const prozent = (a, b) => (b ? Math.round((a / b) * 100) : 0) + " %";
const WT = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"];
const alsDatum = (d) => new Date(d + "T12:00:00");
const datumKurz = (d) => `${WT[alsDatum(d).getDay()]} ${d.slice(8, 10)}.${d.slice(5, 7)}.`;
const datumLang = (d) => alsDatum(d).toLocaleDateString("de-DE", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
const zeitpunkt = (ms) => (ms ? new Date(ms).toLocaleString("de-DE", { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit" }) : "–");
const iso = (dt) => `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
const plusTage = (d, n) => { const x = alsDatum(d); x.setDate(x.getDate() + n); return iso(x); };
const tageZwischen = (a, b) => Math.round((alsDatum(b) - alsDatum(a)) / 864e5);
const versionWert = (v) => String(v || "0").split(".").reduce((s, t) => s * 1000 + (parseInt(t, 10) || 0), 0);
const vergleich = (a, b) => String(a).localeCompare(String(b), "de", { numeric: true });

// ================================================================ Zustand
const Z = {
  ich: null, D: null, sperren: null, einst: null, benutzer: null,
  filter: lokal.lies("filter", { zeitraum: "7", haus: "", board: "" }),
  sort: lokal.lies("sort", { boards: ["board", 1], apps: ["min", -1] }),
  appSuche: "",
};

const ZEITRAEUME = [["heute", "Heute"], ["7", "Letzte 7 Tage"], ["14", "Letzte 14 Tage"], ["30", "Letzte 30 Tage"], ["90", "Letzte 90 Tage"], ["schuljahr", "Dieses Schuljahr"], ["alles", "Gesamter Verlauf"]];

function zeitraum() {
  const bis = iso(new Date()), z = Z.filter.zeitraum;
  let von;
  if (z === "heute") von = bis;
  else if (z === "schuljahr") { const d = new Date(); von = `${d.getMonth() >= 7 ? d.getFullYear() : d.getFullYear() - 1}-08-01`; }
  else if (z === "alles") von = Z.D?.tage[0]?.datum || bis;
  else von = plusTage(bis, -(Number(z) - 1));
  const laenge = tageZwischen(von, bis) + 1;
  return { von, bis, laenge, vorVon: plusTage(von, -laenge), vorBis: plusTage(von, -1), text: (ZEITRAEUME.find(([k]) => k === z) || [, ""])[1] };
}

function vorbereiten(roh) {
  const D = roh;
  D.tage = roh.tage.map(([b, datum, an, app, ea, la, apps]) => ({ b, datum, an, app, ea, la, apps }));
  D.boards.forEach((b, i) => { b.i = i; });
  D.apps.forEach((a, i) => { a.i = i; a.farbe = "f" + (Math.abs([...(a.paket || a.name)].reduce((x, c) => (x * 31 + c.charCodeAt(0)) | 0, 7)) % 8); });
  D.haeuser = [...new Set(D.boards.map((b) => b.haus))].sort(vergleich);
  D.neuesteVersion = D.boards.reduce((m, b) => (versionWert(b.version) > versionWert(m) ? b.version : m), "");
  return D;
}

const passtBoard = (bi) => {
  const b = Z.D.boards[bi];
  return (!Z.filter.haus || b.haus === Z.filter.haus) && (!Z.filter.board || b.id === Z.filter.board);
};
const auswahl = (von, bis, extra = () => true) => Z.D.tage.filter((t) => t.datum >= von && t.datum <= bis && passtBoard(t.b) && extra(t));

/** Kennzahlen einer Menge von Board-Tagen */
function kennzahlen(liste) {
  const k = { an: 0, app: 0, starts: 0, boardTage: 0, boards: new Set(), apps: new Map(), proTag: new Map(), proBoard: new Map(), proHaus: new Map(), proWT: new Map(), ea: [], la: [] };
  for (const t of liste) {
    k.an += t.an; k.app += t.app;
    if (t.an > 0) { k.boardTage++; k.boards.add(t.b); }
    if (t.ea != null && t.an > 0) k.ea.push(t.ea);
    if (t.la != null && t.an > 0) k.la.push(t.la);
    const tag = k.proTag.get(t.datum) || { datum: t.datum, an: 0, app: 0, boards: 0 };
    tag.an += t.an; tag.app += t.app; if (t.an > 0) tag.boards++;
    k.proTag.set(t.datum, tag);
    const b = k.proBoard.get(t.b) || { b: t.b, an: 0, app: 0, tage: 0, starts: 0, apps: new Map(), ea: [], la: [] };
    b.an += t.an; b.app += t.app; if (t.an > 0) b.tage++;
    if (t.ea != null && t.an > 0) b.ea.push(t.ea);
    if (t.la != null && t.an > 0) b.la.push(t.la);
    k.proBoard.set(t.b, b);
    const haus = Z.D.boards[t.b].haus, hs = k.proHaus.get(haus) || { haus, an: 0, app: 0, tage: 0, boards: new Set() };
    hs.an += t.an; hs.app += t.app; if (t.an > 0) { hs.tage++; hs.boards.add(t.b); }
    k.proHaus.set(haus, hs);
    if (t.an > 0) {
      const wt = alsDatum(t.datum).getDay(), w = k.proWT.get(wt) || { wt, app: 0, an: 0, tage: 0 };
      w.app += t.app; w.an += t.an; w.tage++;
      k.proWT.set(wt, w);
    }
    for (const [ai, min, st] of t.apps) {
      k.starts += st; b.starts += st;
      const a = k.apps.get(ai) || { ai, min: 0, starts: 0, boards: new Set(), tage: 0 };
      a.min += min; a.starts += st; a.boards.add(t.b); a.tage++;
      k.apps.set(ai, a);
      b.apps.set(ai, (b.apps.get(ai) || 0) + min);
    }
  }
  k.appListe = [...k.apps.values()].sort((a, b) => b.min - a.min);
  return k;
}
const mittel = (l) => (l.length ? l.reduce((a, b) => a + b, 0) / l.length : null);

// ================================================================ App-Symbole
const DAMM_SYMBOLE = new Set(["dammboard", "dammzeit", "dammlauncher", "dammzahlen", "dammkeyboard", "dammblitz", "dammapp", "dammtable"].map((n) => "de.oejendorferdamm." + n));
function appSymbol(ai, gross = false) {
  const a = Z.D.apps[ai] || { name: "?", farbe: "f7" };
  const ersatz = () => h("span", { class: `symbol ${a.farbe}${gross ? " gross" : ""}`, "aria-hidden": "true" }, (a.name || "?").trim().charAt(0).toUpperCase());
  if (!a.paket || a.ohneSymbol) return ersatz();
  // Damm-Apps: fest eingebaut, eigene Adresse (eine alte, im Browser gemerkte 404 von /api/symbol greift so nicht)
  const src = DAMM_SYMBOLE.has(a.paket) ? `/damm/${a.paket}.svg` : `/api/symbol/${encodeURIComponent(a.paket)}`;
  const img = h("img", { class: "symbol" + (gross ? " gross" : ""), src, alt: "", loading: "lazy", decoding: "async" });
  img.addEventListener("error", () => { a.ohneSymbol = true; img.replaceWith(ersatz()); });
  return img;
}
const appName = (ai) => Z.D.apps[ai]?.name || "?";

// ================================================================ Diagramme
/** Waagrechte Balken: [{ label, wert, text, icon, tip, klick }] */
function balken(zeilen, leer = "Keine Daten im Zeitraum.") {
  if (!zeilen.length) return h("div", { class: "leer" }, leer);
  const max = Math.max(1, ...zeilen.map((z) => z.wert));
  return h("div", { class: "balken" }, zeilen.map((z) => h("div", { class: "bz" + (z.klick ? " link" : ""), onclick: z.klick, tip: z.tip, role: z.klick ? "link" : null, tabindex: z.klick ? "0" : null, onkeydown: z.klick ? (e) => e.key === "Enter" && z.klick() : null },
    h("span", { class: "lab" }, z.icon || null, h("span", null, z.label)),
    h("span", { class: "spur" }, h("span", { class: "mark", style: { width: `${Math.max(0.6, (z.wert / max) * 100)}%` } })),
    h("span", { class: "w" }, z.text))));
}

/** Säulen je Tag; serien: [{ wert, klasse }] – überlagert (hinten die größere) */
function saeulen(tage, serien, tipText, { hoehe = 220 } = {}) {
  const box = h("div");
  if (!tage.length) return h("div", { class: "leer" }, "Noch keine Daten im Zeitraum.");
  const zeichnen = () => {
    const breite = Math.max(280, box.clientWidth || 600);
    const links = 46, unten = 24, oben = 8, ih = hoehe - unten - oben, iw = breite - links - 4;
    const max = Math.max(60, ...tage.flatMap((t) => serien.map((se) => se.wert(t))));
    const schritt = [60, 120, 240, 480, 600, 1200, 2400, 6000, 12000, 30000, 60000].find((x) => max / x <= 4) || Math.ceil(max / 4);
    const y = (v) => oben + ih - (v / (Math.ceil(max / schritt) * schritt)) * ih;
    const w = iw / tage.length, bw = Math.max(2, Math.min(36, w * 0.68));
    const g = s("svg", { class: "diagramm", width: breite, height: hoehe, viewBox: `0 0 ${breite} ${hoehe}`, role: "img", "aria-label": "Säulendiagramm" });
    for (let v = 0; v <= Math.ceil(max / schritt) * schritt; v += schritt) {
      g.append(s("line", { class: "gitter", x1: links, x2: breite, y1: y(v), y2: y(v) }), s("text", { x: links - 8, y: y(v) + 4, "text-anchor": "end" }, v >= 60 ? `${v / 60} h` : `${v}`));
    }
    const jede = Math.ceil(tage.length / Math.floor(iw / 52));
    tage.forEach((t, i) => {
      const x = links + i * w + (w - bw) / 2;
      const gruppe = s("g", { class: "saeule" });
      for (const se of serien) {
        const v = se.wert(t), hh = Math.max(v > 0 ? 2 : 0, oben + ih - y(v));
        gruppe.append(s("rect", { class: se.klasse, x, y: oben + ih - hh, width: bw, height: hh, rx: Math.min(4, bw / 2) }));
      }
      gruppe.append(s("rect", { class: "treffer", x: links + i * w, y: oben, width: w, height: ih, tip: () => tipText(t) }));
      g.append(gruppe);
      if (i % jede === 0) g.append(s("text", { x: links + i * w + w / 2, y: hoehe - 6, "text-anchor": "middle" }, tage.length > 20 ? `${t.datum.slice(8, 10)}.${t.datum.slice(5, 7)}.` : datumKurz(t.datum).replace(/\.$/, "")));
    });
    box.replaceChildren(g);
  };
  requestAnimationFrame(zeichnen);
  beimGroessewechsel.add(zeichnen);
  return box;
}
const beimGroessewechsel = new Set();
let groesseUhr;
window.addEventListener("resize", () => { clearTimeout(groesseUhr); groesseUhr = setTimeout(() => beimGroessewechsel.forEach((f) => f()), 120); });

/** Wärmekarte Boards × Tage (App-Zeit) */
function waermekarte(boardListe, tageListe, wert, tipText) {
  if (!boardListe.length || !tageListe.length) return h("div", { class: "leer" }, "Noch keine Daten im Zeitraum.");
  const max = Math.max(1, ...boardListe.flatMap((b) => tageListe.map((d) => wert(b, d) || 0)));
  const stufe = (v) => (!v ? 0 : Math.min(5, 1 + Math.floor((v / max) * 4.999)));
  return h("div", null,
    h("div", { class: "waerme" }, h("table", null,
      h("thead", null, h("tr", null, h("th"), tageListe.map((d, i) => h("th", null, tageListe.length <= 21 || i % 7 === 0 ? d.slice(8, 10) : "")))),
      h("tbody", null, boardListe.map((b) => h("tr", null,
        h("th", null, `${Z.D.boards[b].board}`),
        tageListe.map((d) => { const v = wert(b, d); return h("td", { class: "q" + stufe(v), tip: () => tipText(b, d, v) }); })))))),
    h("div", { class: "skala" }, "wenig", [1, 2, 3, 4, 5].map((q) => h("i", { class: "q" + q })), "viel", h("span", { class: "leise" }, ` · grau = aus/keine Meldung`)));
}

function kachel(titel, wert, fuss, delta) {
  return h("div", { class: "kachel" }, h("div", { class: "titel" }, titel), h("div", { class: "wert" }, wert), fuss || delta ? h("div", { class: "fuss" }, fuss || "", delta || "") : null);
}
function deltaText(jetzt, vorher) {
  if (!vorher || !jetzt) return null;
  const p = Math.round(((jetzt - vorher) / vorher) * 100);
  return h("span", { class: "delta", title: "Veränderung zum vorherigen Zeitraum gleicher Länge" }, `${p > 0 ? "▲" : p < 0 ? "▼" : "="} ${Math.abs(p)} %`);
}
function statusBoard(b) {
  const std = (Date.now() - (b.erstellt || 0)) / 36e5;
  if (!b.erstellt) return h("span", { class: "st krit" }, "✕ nie");
  if (std < 3) return h("span", { class: "st gut" }, "● aktuell");
  if (std < 72) return h("span", { class: "st warn" }, `▲ vor ${std < 24 ? Math.round(std) + " h" : Math.round(std / 24) + " T."}`);
  return h("span", { class: "st krit" }, `✕ seit ${Math.round(std / 24)} Tagen`);
}

// ================================================================ Rahmen
function rahmen(aktiv, ...inhalt) {
  const nav = istVplan() ? [["aufteilung", "Aufteilung"], ["einstellungen", "Einstellungen"]]
    : [["uebersicht", "Übersicht"], ["haeuser", "Häuser"], ["boards", "Boards"], ["apps", "Apps"], ["versionen", "Versionen"], ["meldungen", "Mitteilungen"], ["aufteilung", "Aufteilung"], ["sperren", "App-Sperren"], ["einstellungen", "Einstellungen"]];
  beimGroessewechsel.clear();
  tipWeg();
  $("#wurzel").replaceChildren(
    h("header", { class: "kopf" }, h("div", { class: "kopf-innen" },
      h("a", { class: "marke", href: "#uebersicht" }, h("img", { src: "/symbol.svg", alt: "" }), "DammDashboard"),
      h("nav", { class: "nav", "aria-label": "Bereiche" }, nav.map(([k, t]) => h("a", { href: "#" + k, class: aktiv === k ? "aktiv" : null, "aria-current": aktiv === k ? "page" : null }, t))),
      h("div", { class: "kopf-rechts" },
        h("span", { class: "stand" }, Z.D?.stand ? `Stand ${new Date(Z.D.stand).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })}` : ""),
        h("button", { class: "knopf klein", onclick: neuLaden, title: "Jetzt neu aus der Nextcloud holen" }, "↻ Aktualisieren")))),
    h("main", null, inhalt));
}

function filterLeiste(mitBoard = true, ...rechts) {
  const sel = (wert, optionen, f, label) => h("label", null, label, h("select", { onchange: (e) => f(e.target.value) }, optionen.map(([k, t]) => h("option", { value: k, selected: k === wert ? true : null }, t))));
  const boards = Z.D.boards.filter((b) => !Z.filter.haus || b.haus === Z.filter.haus).sort((a, b) => vergleich(a.board, b.board));
  return h("div", { class: "leiste" },
    sel(Z.filter.zeitraum, ZEITRAEUME, (v) => filterSetzen({ zeitraum: v }), "Zeitraum"),
    sel(Z.filter.haus, [["", "Alle Häuser"], ...Z.D.haeuser.map((x) => [x, x])], (v) => filterSetzen({ haus: v, board: "" }), "Haus"),
    mitBoard ? sel(Z.filter.board, [["", "Alle Boards"], ...boards.map((b) => [b.id, `${b.board}${b.klasse ? " · " + b.klasse : ""}`])], (v) => filterSetzen({ board: v }), "Board") : null,
    h("div", { class: "rechts" }, rechts));
}
function filterSetzen(neu) { Object.assign(Z.filter, neu); lokal.schreib("filter", Z.filter); zeigen(); }

function fehlerHinweis() {
  if (!Z.D?.fehler) return null;
  return h("div", { class: "hinweis krit" }, h("span", null, "⚠️"), h("div", null, h("b", null, "Nextcloud: "), Z.D.fehler, " ", h("a", { href: "#einstellungen/nextcloud" }, "Verbindung einstellen")));
}

// ================================================================ Übersicht
function uebersicht() {
  const zr = zeitraum(), liste = auswahl(zr.von, zr.bis), k = kennzahlen(liste), v = kennzahlen(auswahl(zr.vorVon, zr.vorBis));
  const gefiltert = Z.D.boards.filter((b) => passtBoard(b.i));
  const heuteGemeldet = gefiltert.filter((b) => Date.now() - b.erstellt < 3 * 36e5).length;
  const tage = [];
  for (let d = zr.von; d <= zr.bis; d = plusTage(d, 1)) { const t = k.proTag.get(d); if (t || zr.laenge <= 31) tage.push(t || { datum: d, an: 0, app: 0, boards: 0 }); }
  const top = k.appListe[0];
  const leerlauf = Math.max(0, k.an - k.app);

  // Hinweise, nach Art gruppiert: [Symbol, Klasse, Überschrift, Einträge [Text, Board]]
  const gruppen = [["✕", "krit", "Melden sich nicht", []], ["▲", "warn", "Veraltete Damm-Apps", []], ["▲", "warn", "Viel Leerlauf", []], ["☾", "warn", "Nach 17 Uhr an", []]];
  for (const b of gefiltert) {
    const std = (Date.now() - b.erstellt) / 36e5;
    if (std > 72) gruppen[0][3].push([`${b.board} (${b.haus}) meldet sich seit ${Math.round(std / 24)} Tagen nicht.`, b]);
    else if (veraltet(b).length) gruppen[1][3].push([`${b.board}: ${veraltet(b).map((a) => `${a.name} ${a.version} (neu: ${a.neu})`).join(", ")}.`, b]);
    else if (D_alt(b)) gruppen[1][3].push([`${b.board} hat noch DammLauncher ${b.version} (neu: ${Z.D.neuesteVersion}).`, b]);
  }
  for (const [bi, x] of k.proBoard) {
    if (x.an > 120 && x.app / x.an < 0.2) gruppen[2][3].push([`${Z.D.boards[bi].board} war ${dauer(x.an - x.app)} an, ohne dass eine App offen war (${prozent(x.an - x.app, x.an)} Leerlauf).`, Z.D.boards[bi]]);
    const spaet = x.la.filter((m) => m >= 17 * 60).length;
    if (spaet) gruppen[3][3].push([`${Z.D.boards[bi].board} lief an ${spaet} Tag${spaet > 1 ? "en" : ""} nach 17 Uhr.`, Z.D.boards[bi]]);
  }
  const hinweise = gruppen.filter((g) => g[3].length);

  const wochentage = [1, 2, 3, 4, 5, 6, 0].map((wt) => k.proWT.get(wt)).filter(Boolean);
  const haeuser = [...k.proHaus.values()].sort((a, b) => vergleich(a.haus, b.haus));

  rahmen("uebersicht",
    h("div", { class: "drucktitel" }, h("h1", null, "DammDashboard – Übersicht"), h("div", null, `${zr.text} (${datumKurz(zr.von)} – ${datumKurz(zr.bis)})${Z.filter.haus ? " · " + Z.filter.haus : ""}`)),
    filterLeiste(true, exportMenue()),
    fehlerHinweis(),
    h("div", { class: "kacheln" },
      kachel("Boards", `${k.boards.size} / ${gefiltert.length}`, `${heuteGemeldet} haben heute gemeldet`),
      kachel(`Eingeschaltet`, dauer(k.an), [k.boardTage ? `Ø ${dauer(k.an / k.boardTage)} je Board und Tag ` : "", deltaText(k.an, v.an), h("div", null, `davon ${dauer(leerlauf)} Leerlauf (keine App offen)`)]),
      kachel("App-Zeit", dauer(k.app), `${prozent(k.app, k.an)} der Einschaltzeit `, deltaText(k.app, v.app)),
      kachel("App-Starts", zahl(k.starts), k.boardTage ? `Ø ${zahl(k.starts / k.boardTage)} je Board und Tag ` : "", deltaText(k.starts, v.starts)),
      kachel("Meistgenutzte App", top ? [appSymbol(top.ai), appName(top.ai)] : "–", top ? `${dauer(top.min)} · ${prozent(top.min, k.app)} der App-Zeit` : ""),
      kachel("Ø Tagesablauf", k.ea.length ? `${uhr(mittel(k.ea))} – ${uhr(mittel(k.la))}` : "–", k.ea.length ? `frühestens ${uhr(Math.min(...k.ea))} · spätestens ${uhr(Math.max(...k.la, 0))}` : "noch keine Uhrzeiten")),
    h("section", { class: "karte" }, h("h2", null, "Hinweise"), h("div", { class: "unter" }, "Was auffällt – antippen zum Aufklappen"),
      hinweise.length ? h("div", { class: "hinweisgruppen" }, hinweise.map(([ic, kl, titel, l]) => h("details", { open: kl === "krit" ? true : null },
        h("summary", null, h("span", { class: "st " + kl }, ic), " ", h("b", null, titel), h("span", { class: "anzahl" }, String(l.length))),
        h("div", { class: "hinweisliste" }, l.map(([text, b]) => h("div", { class: "eintrag" }, h("a", { href: "#board/" + b.i }, text)))))))
        : h("div", { class: "leer" }, "✓ Alles unauffällig.")),
    h("div", { class: "raster r21" },
      h("section", { class: "karte" }, h("h2", null, "Nutzung pro Tag"), h("div", { class: "unter" }, "Summe der gewählten Boards"),
        h("div", { class: "legende" }, h("span", null, h("i", { class: "l-hell" }), "eingeschaltet"), h("span", null, h("i", { class: "l-blau" }), "davon App-Zeit")),
        saeulen(tage, [{ wert: (t) => t.an, klasse: "s-hell" }, { wert: (t) => t.app, klasse: "s-blau" }],
          (t) => [datumLang(t.datum), `Eingeschaltet: ${dauer(t.an)}`, `App-Zeit: ${dauer(t.app)}`, `${t.boards} Board${t.boards === 1 ? "" : "s"} an`])),
      h("section", { class: "karte" }, h("h2", null, "Meistgenutzte Apps"), h("div", { class: "unter" }, "nach Minuten"),
        balken(k.appListe.slice(0, 8).map((a) => ({ label: appName(a.ai), icon: appSymbol(a.ai), wert: a.min, text: dauer(a.min), klick: () => { location.hash = "app/" + a.ai; },
          tip: [appName(a.ai), `${dauer(a.min)} · ${zahl(a.starts)}× gestartet`, `auf ${a.boards.size} Board${a.boards.size === 1 ? "" : "s"}`] }))))),
    h("div", { class: "raster r2" },
      h("section", { class: "karte" }, h("h2", null, "Wochentage"), h("div", { class: "unter" }, "Ø App-Zeit je Board, wenn es an war"),
        balken(wochentage.map((w) => ({ label: ["Sonntag", "Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag"][w.wt], wert: w.app / w.tage, text: dauer(w.app / w.tage),
          tip: [["Sonntag", "Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag"][w.wt], `Ø App-Zeit ${dauer(w.app / w.tage)}`, `Ø eingeschaltet ${dauer(w.an / w.tage)}`, `${w.tage} Board-Tage`] })))),
      h("section", { class: "karte" }, h("h2", null, "Häuser im Vergleich"), h("div", { class: "unter" }, "Ø App-Zeit je Board und Tag"),
        balken(haeuser.filter((x) => x.tage).map((x) => ({ label: x.haus, wert: x.app / x.tage, text: dauer(x.app / x.tage), klick: () => filterSetzen({ haus: x.haus, board: "" }),
          tip: [x.haus, `${x.boards.size} Boards aktiv`, `App-Zeit gesamt ${dauer(x.app)}`, `Eingeschaltet gesamt ${dauer(x.an)}`] }))))),
    h("div", { class: "raster" }, h("section", { class: "karte" }, h("h2", null, "Boards × Tage"), h("div", { class: "unter" }, "App-Zeit je Board und Tag"),
      waermekarte(gefiltert.map((b) => b.i).sort((a, b) => vergleich(Z.D.boards[a].haus + Z.D.boards[a].board, Z.D.boards[b].haus + Z.D.boards[b].board)),
        tageReihe(zr, 42), (b, d) => tagVon(b, d)?.app,
        (b, d, v) => [`${Z.D.boards[b].board} · ${datumKurz(d)}`, v == null ? "keine Meldung" : `App-Zeit ${dauer(v)} · an ${dauer(tagVon(b, d).an)}`]))));
}
const D_alt = (b) => Z.D.neuesteVersion && b.version && versionWert(b.version) < versionWert(Z.D.neuesteVersion);
function tageReihe(zr, max) { const l = []; for (let d = zr.laenge > max ? plusTage(zr.bis, -(max - 1)) : zr.von; d <= zr.bis; d = plusTage(d, 1)) l.push(d); return l; }
let tagIndex = null;
function tagVon(b, d) {
  if (!tagIndex || tagIndex.D !== Z.D) { tagIndex = new Map(); tagIndex.D = Z.D; for (const t of Z.D.tage) tagIndex.set(t.b + "|" + t.datum, t); }
  return tagIndex.get(b + "|" + d);
}

// ================================================================ Häuser: jede Klasse als Kachel mit Ampel-Punkt
/** grün = meldet sich gerade (Board ist an), gelb = heute/letzte Tage, rot = länger still */
function punkt(b) {
  const min = (Date.now() - (b.erstellt || 0)) / 6e4;
  if (b.erstellt && min < 90) return ["gut", "gerade an"];
  if (b.erstellt && min < 72 * 60) return ["warn", `zuletzt vor ${min < 1440 ? Math.round(min / 60) + " h" : Math.round(min / 1440) + " T."}`];
  return ["krit", b.erstellt ? `seit ${Math.round(min / 1440)} Tagen still` : "nie gemeldet"];
}
/** Schnellmodus: Boards melden sich eine Stunde lang alle 5 statt alle 30–45 Minuten (Ziel wie bei Mitteilungen) */
function schnellKnopf(ziel, text = "⚡ 1 Stunde schnell") {
  return h("button", { class: "knopf klein", title: "Eine Stunde lang alle 5 Minuten melden (sonst alle 30–45). Die Boards merken es bei ihrer nächsten Meldung.",
    onclick: async () => {
      try {
        await api("/api/schnell", { methode: "POST", body: { ziel, minuten: 60 } });
        melden(`Schnellmodus für „${zielText(ziel)}“ bis ${new Date(Date.now() + 36e5).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })} – greift bei der nächsten Meldung der Boards (spätestens 45 min).`);
      } catch (e) { melden(e.message, true); }
    } }, text);
}

function haeuserSeite() {
  const heute = iso(new Date());
  const boards = Z.D.boards.filter((b) => !Z.filter.haus || b.haus === Z.filter.haus);
  const haeuser = [...new Set(boards.map((b) => b.haus))].sort(vergleich);
  const an = boards.filter((b) => punkt(b)[0] === "gut").length;
  const apps = dammApps();
  const klasseKachel = (b) => {
    const [st, text] = punkt(b), t = tagVon(b.i, heute);
    const top = t ? [...t.apps].sort((x, y) => y[1] - x[1])[0] : null;
    return h("a", { class: "klassen-kachel", href: "#board/" + b.i, title: b.board },
      h("div", { class: "kk-kopf" }, h("i", { class: "punkt " + st, "aria-hidden": "true" }), h("b", null, b.klasse || b.board), h("span", { class: "klein" }, b.klasse ? b.board : "")),
      h("div", { class: `klein st ${st}` }, text),
      t ? h("div", { class: "kk-werte" },
        h("span", null, h("span", { class: "leise" }, "an "), dauer(t.an)),
        h("span", null, h("span", { class: "leise" }, "Apps "), dauer(t.app)),
        h("span", null, h("span", { class: "leise" }, "seit "), uhr(t.ea)))
        : h("div", { class: "kk-werte leise" }, "heute noch nicht an"),
      top ? h("div", { class: "kk-app" }, appSymbol(top[0]), h("span", null, appName(top[0])), h("span", { class: "leise" }, dauer(top[1]))) : null,
      (() => { const alt = veraltet(b, apps); return alt.length ? h("div", { class: "klein st warn", title: alt.map((a) => `${a.name} ${a.version} → ${a.neu}`).join("\n") }, `▲ ${alt.length === 1 ? alt[0].name + " veraltet" : alt.length + " Apps veraltet"}`) : D_alt(b) ? h("div", { class: "klein st warn" }, `▲ Launcher ${b.version}`) : null; })());
  };
  const leiste = filterLeiste(false);
  leiste.firstChild.remove(); // Zeitraum gilt hier nicht – die Seite zeigt immer heute
  rahmen("haeuser",
    leiste,
    fehlerHinweis(),
    h("div", { class: "kacheln" },
      kachel("Gerade an", `${an} / ${boards.length}`, "Boards, die sich in den letzten 90 Minuten gemeldet haben"),
      kachel("Heute an", String(boards.filter((b) => tagVon(b.i, heute)).length), datumLang(heute))),
    h("p", { class: "klein" }, "Die Boards melden sich nach dem Start und dann alle 30–45 Minuten. Zum Beobachten: ", schnellKnopf("alle", "⚡ ganze Schule 1 Stunde schnell")),
    h("div", { class: "legende" }, h("span", null, h("i", { class: "punkt gut" }), "gerade an"), h("span", null, h("i", { class: "punkt warn" }), "letzte 3 Tage"), h("span", null, h("i", { class: "punkt krit" }), "länger still")),
    h("div", { class: "haeuser" }, haeuser.map((haus) => {
      const liste = boards.filter((b) => b.haus === haus).sort((a, b) => vergleich(a.klasse || a.board, b.klasse || b.board));
      return h("section", { class: "karte" },
        h("div", { class: "karte-kopf" }, h("h2", null, haus), schnellKnopf("haus:" + haus)), h("div", { class: "unter" }, `${liste.filter((b) => punkt(b)[0] === "gut").length} von ${liste.length} gerade an`),
        h("div", { class: "klassen" }, liste.map(klasseKachel)));
    })));
}

// ================================================================ Versionen der Damm-Apps
const DAMM_REIHE = ["dammlauncher", "dammboard", "dammtable", "dammzeit", "dammzahlen", "dammblitz", "dammkeyboard", "dammapp"].map((n) => "de.oejendorferdamm." + n);
/** Alle gemeldeten Damm-Apps mit neuester Version (F-Droid, sonst die höchste gemeldete) */
function dammApps() {
  const m = new Map();
  for (const b of Z.D.boards) for (const a of b.apps || []) {
    const x = m.get(a.paket) || { paket: a.paket, name: a.name, neu: Z.D.neueste?.[a.paket] || "", hoechste: "" };
    if (versionWert(a.version) > versionWert(x.hoechste)) x.hoechste = a.version;
    m.set(a.paket, x);
  }
  for (const x of m.values()) if (!x.neu || versionWert(x.hoechste) > versionWert(x.neu)) x.neu = x.hoechste;
  return [...m.values()].sort((a, b) => ((DAMM_REIHE.indexOf(a.paket) + 99) % 99) - ((DAMM_REIHE.indexOf(b.paket) + 99) % 99) || vergleich(a.name, b.name));
}
/** Damm-Apps dieses Boards, die älter als die neueste sind */
function veraltet(b, liste = dammApps()) {
  const neu = new Map(liste.map((x) => [x.paket, x.neu]));
  return (b.apps || []).filter((a) => neu.get(a.paket) && versionWert(a.version) < versionWert(neu.get(a.paket))).map((a) => ({ ...a, neu: neu.get(a.paket) }));
}
const dammSymbol = (paket, name) => { const ai = Z.D.apps.findIndex((a) => a.paket === paket); return ai >= 0 ? appSymbol(ai) : h("img", { class: "symbol", src: `/damm/${paket}.svg`, alt: "" }); };

function versionenSeite() {
  const liste = dammApps();
  const boards = Z.D.boards.filter((b) => !Z.filter.haus || b.haus === Z.filter.haus).sort((a, b) => vergleich(a.haus + a.board, b.haus + b.board));
  const mit = boards.filter((b) => b.apps?.length), ohne = boards.filter((b) => !b.apps?.length);
  const leiste = filterLeiste(false);
  leiste.firstChild.remove();
  rahmen("versionen",
    leiste,
    fehlerHinweis(),
    h("div", { class: "kacheln" }, liste.map((x) => {
      const da = mit.filter((b) => b.apps.some((a) => a.paket === x.paket)), aktuell = da.filter((b) => !veraltet(b, liste).some((a) => a.paket === x.paket));
      return h("div", { class: "kachel" }, h("div", { class: "titel" }, x.name), h("div", { class: "wert" }, dammSymbol(x.paket), x.neu || "–"),
        h("div", { class: "fuss" }, h("span", { class: `st ${aktuell.length === da.length ? "gut" : "warn"}` }, `${aktuell.length} / ${da.length}`), " Boards aktuell"));
    })),
    liste.length ? null : h("div", { class: "hinweis" }, h("span", null, "ℹ️"), h("div", null, "Noch kein Board meldet die Versionen seiner Apps. Das macht der DammLauncher ab Version 26.12.11 bei jeder Statistik-Meldung (stündlich).")),
    mit.length ? h("section", { class: "karte" }, h("h2", null, "Versionen je Board"), h("div", { class: "unter" }, "grün = aktuell · gelb = es gibt eine neuere Version · – = nicht installiert · neueste laut Damm-F-Droid"),
      h("div", { class: "tabelle" }, h("table", { class: "daten versionen" },
        h("thead", null, h("tr", null, h("th", null, "Board"), h("th", null, "Haus"), h("th", null, "Gemeldet"), liste.map((x) => h("th", { class: "app-kopf", title: `${x.name} – neueste: ${x.neu}` }, dammSymbol(x.paket), h("span", null, x.name))))),
        h("tbody", null, mit.map((b) => {
          const alt = new Set(veraltet(b, liste).map((a) => a.paket));
          return h("tr", { class: "link", onclick: () => { location.hash = "board/" + b.i; } },
            h("td", null, h("b", null, b.klasse || b.board), b.klasse ? h("span", { class: "klein" }, " " + b.board) : null), h("td", null, b.haus), h("td", null, statusBoard(b)),
            liste.map((x) => { const a = b.apps.find((y) => y.paket === x.paket); return h("td", { class: "v " + (!a ? "fehlt" : alt.has(x.paket) ? "warn" : "gut"), title: a ? `${x.name} ${a.version}${alt.has(x.paket) ? " – neu: " + x.neu : ""}` : `${x.name} nicht installiert` }, a ? a.version : "–"); }));
        }))))) : null,
    ohne.length ? h("p", { class: "klein" }, `Ohne Versionsmeldung (DammLauncher vor 26.12.11): ${ohne.map((b) => b.board).join(", ")}`) : null);
}

// ================================================================ Mitteilungen an die Boards
const FARBEN_TEXT = [["#1f2124", "Schwarz"], ["#e01e3c", "Rot"], ["#1e6fd9", "Blau"], ["#1f7f35", "Grün"], ["#d9730d", "Orange"]];
const DAUERN = [[5, "5 Minuten"], [10, "10 Minuten"], [15, "15 Minuten"], [30, "30 Minuten"], [45, "45 Minuten"], [60, "1 Stunde"], [90, "1½ Stunden"], [120, "2 Stunden"], ["schluss", "bis Schulschluss (15:30)"], ["tag", "bis heute Abend (18:00)"], ["eigen", "bis …"]];
const zielText = (z) => z === "alle" ? "Ganze Schule" : z.startsWith("haus:") ? z.slice(5) : (Z.D.boards.find((b) => b.ordner === z.slice(6))?.klasse || z.slice(6).split("/")[1]);
const lokalZeit = (ms) => { const d = new Date(ms); return `${iso(d)}T${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };

async function meldungenSeite() {
  rahmen("meldungen", h("div", { class: "leer" }, "Lade Mitteilungen aus der Nextcloud …"));
  let meldungen;
  try { meldungen = await api("/api/meldungen"); } catch (e) { rahmen("meldungen", h("div", { class: "hinweis krit" }, "⚠️ ", e.message)); return; }
  const z = Z.meldungEntwurf ||= { titel: "", html: "", art: "alle", haeuser: [], boards: [], start: "sofort", von: "", dauer: 15, bis: "", wichtig: true, art: "benachrichtigung" };

  // Editor
  const editor = h("div", { class: "editor", contenteditable: "true", role: "textbox", "aria-multiline": "true", "aria-label": "Text der Mitteilung", "data-leer": "Text der Mitteilung …" });
  editor.innerHTML = z.html;
  const vorschauText = h("div", { class: "mv-text" });
  const vorschauTitel = h("div", { class: "mv-titel" });
  const vorschau = h("div", { class: "meldung-vorschau" }, h("div", { class: "mv-kopf" }, "📣 Mitteilung", h("span", null, Z.ich.name)), vorschauTitel, vorschauText, h("div", { class: "mv-fuss" }, h("span", { class: "mv-ok" }, "OK")));
  const aktualisieren = () => {
    z.html = editor.innerHTML;
    vorschauText.innerHTML = editor.innerHTML; // nur Vorschau des eigenen Textes – gespeichert wird nach dem Säubern auf dem Server
    vorschauTitel.textContent = z.titel; vorschauTitel.hidden = !z.titel;
    vorschau.classList.toggle("wichtig", z.wichtig);
    $(".mv-ok", vorschau).hidden = z.wichtig;
  };
  editor.addEventListener("input", aktualisieren);
  const befehl = (cmd, wert) => (e) => { e.preventDefault(); editor.focus(); document.execCommand("styleWithCSS", false, false); document.execCommand(cmd, false, wert); aktualisieren(); };
  const werkzeug = h("div", { class: "werkzeug", role: "toolbar", "aria-label": "Textformat" },
    h("button", { type: "button", title: "Fett", onmousedown: befehl("bold") }, h("b", null, "F")),
    h("button", { type: "button", title: "Kursiv", onmousedown: befehl("italic") }, h("i", null, "K")),
    h("button", { type: "button", title: "Unterstrichen", onmousedown: befehl("underline") }, h("u", null, "U")),
    h("button", { type: "button", title: "Groß (Überschrift)", onmousedown: befehl("formatBlock", "h2") }, "Groß"),
    h("button", { type: "button", title: "Normaler Text", onmousedown: befehl("formatBlock", "p") }, "Normal"),
    h("button", { type: "button", title: "Aufzählung", onmousedown: befehl("insertUnorderedList") }, "• Liste"),
    h("span", { class: "trenner" }),
    FARBEN_TEXT.map(([f, n]) => h("button", { type: "button", class: "farbe", title: n, "aria-label": "Farbe " + n, style: { background: f }, onmousedown: befehl("foreColor", f) })),
    h("button", { type: "button", title: "Format entfernen", onmousedown: befehl("removeFormat") }, "⌫"));

  // Ziel
  const zielBereich = h("div");
  const zielZeichnen = () => {
    const chip = (an, text, f) => h("button", { type: "button", class: an ? "an" : null, "aria-pressed": an ? "true" : "false", onclick: () => { f(); zielZeichnen(); } }, text);
    zielBereich.replaceChildren(...kinderListe(
      h("div", { class: "ziele" }, [["alle", "Ganze Schule"], ["haeuser", "Häuser"], ["boards", "Einzelne Boards"]].map(([k, t]) => chip(z.art === k, t, () => { z.art = k; }))),
      z.art === "haeuser" ? h("div", { class: "ziele" }, Z.D.haeuser.map((x) => chip(z.haeuser.includes(x), x, () => { z.haeuser = z.haeuser.includes(x) ? z.haeuser.filter((y) => y !== x) : [...z.haeuser, x]; }))) : null,
      z.art === "boards" ? Z.D.haeuser.map((haus) => h("div", { class: "ziel-haus" }, h("span", { class: "klein" }, haus), h("div", { class: "ziele" },
        Z.D.boards.filter((b) => b.haus === haus).sort((a, b) => vergleich(a.klasse || a.board, b.klasse || b.board))
          .map((b) => chip(z.boards.includes(b.ordner), b.klasse || b.board, () => { z.boards = z.boards.includes(b.ordner) ? z.boards.filter((y) => y !== b.ordner) : [...z.boards, b.ordner]; }))))) : null));
  };
  zielZeichnen();

  // Zeit
  const zeitBereich = h("div", { class: "zeitwahl" });
  const zeitZeichnen = () => {
    zeitBereich.replaceChildren(...kinderListe(
      h("label", null, "Beginn", h("select", { onchange: (e) => { z.start = e.target.value; if (z.start === "zeit" && !z.von) z.von = lokalZeit(Date.now() + 10 * 60_000); zeitZeichnen(); } },
        h("option", { value: "sofort", selected: z.start === "sofort" ? true : null }, "sofort"), h("option", { value: "zeit", selected: z.start === "zeit" ? true : null }, "um …"))),
      z.start === "zeit" ? h("input", { type: "datetime-local", value: z.von, "aria-label": "Beginn", onchange: (e) => { z.von = e.target.value; } }) : null,
      h("label", null, "Dauer", h("select", { onchange: (e) => { z.dauer = /^\d+$/.test(e.target.value) ? Number(e.target.value) : e.target.value; if (z.dauer === "eigen" && !z.bis) z.bis = lokalZeit(Date.now() + 60 * 60_000); zeitZeichnen(); } },
        DAUERN.map(([k, t]) => h("option", { value: k, selected: String(z.dauer) === String(k) ? true : null }, t)))),
      z.dauer === "eigen" ? h("input", { type: "datetime-local", value: z.bis, "aria-label": "Ende", onchange: (e) => { z.bis = e.target.value; } }) : null,
      h("label", null, "Anzeige", h("select", { onchange: (e) => { z.art = e.target.value; aktualisieren(); } },
        h("option", { value: "benachrichtigung", selected: z.art !== "fenster" ? true : null }, "Systembenachrichtigung"),
        h("option", { value: "fenster", selected: z.art === "fenster" ? true : null }, "Großes Fenster über allem"))),
      h("label", { class: "haken" }, h("input", { type: "checkbox", checked: z.wichtig ? true : null, onchange: (e) => { z.wichtig = e.target.checked; aktualisieren(); } }), "Wichtig – mit Ton, nicht wegklickbar")));
  };
  zeitZeichnen();

  const zeiten = () => {
    const von = z.start === "zeit" ? new Date(z.von).getTime() : Date.now();
    const amTag = (hh, mm) => { const d = new Date(von); d.setHours(hh, mm, 0, 0); return d.getTime(); };
    const bis = z.dauer === "eigen" ? new Date(z.bis).getTime() : z.dauer === "schluss" ? amTag(15, 30) : z.dauer === "tag" ? amTag(18, 0) : von + z.dauer * 60_000;
    return { von, bis };
  };
  const senden = async (e) => {
    const { von, bis } = zeiten();
    if (!(bis > von)) return melden("Das Ende muss nach dem Beginn liegen.", true);
    const ziele = z.art === "alle" ? ["alle"] : z.art === "haeuser" ? z.haeuser.map((x) => "haus:" + x) : z.boards.map((x) => "board:" + x);
    if (!ziele.length) return melden("Bitte wählen, wo die Mitteilung erscheinen soll.", true);
    e.target.disabled = true;
    try {
      await api("/api/meldungen", { methode: "POST", body: { titel: z.titel, html: editor.innerHTML, von, bis, ziele, wichtig: z.wichtig, art: z.art } });
      Z.meldungEntwurf = null;
      melden(von > Date.now() + 60_000 ? `Geplant für ${zeitpunkt(von)}.` : "Gesendet – die Boards zeigen sie innerhalb von 2 Minuten.");
      meldungenSeite();
    } catch (err) { melden(err.message, true); e.target.disabled = false; }
  };

  const jetzt = Date.now();
  const gruppen = [["Läuft gerade", meldungen.filter((m) => m.von <= jetzt && m.bis > jetzt)], ["Geplant", meldungen.filter((m) => m.von > jetzt)], ["Vorbei (letzte 24 Stunden)", meldungen.filter((m) => m.bis <= jetzt)]];
  const eintrag = (m) => {
    const text = h("div", { class: "m-text" }); text.innerHTML = m.html; // vom Server gesäubert (nur b/i/u/h2/h3/Listen/Farbe)
    return h("div", { class: "meldung" + (m.wichtig ? " wichtig" : "") },
      h("div", { class: "m-kopf" }, m.titel ? h("b", null, m.titel) : null, h("span", { class: "klein" }, `${zeitpunkt(m.von)} – ${new Date(m.bis).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })} · ${m.ziele.map(zielText).join(", ")} · ${m.art === "fenster" ? "Fenster" : "Benachrichtigung"}${m.wichtig ? " · wichtig" : ""} · von ${m.autor || "?"}`)),
      text,
      m.bis > jetzt ? h("button", { class: "knopf klein gefahr", onclick: async () => {
        if (!confirm("Diese Mitteilung jetzt beenden? Sie verschwindet von den Boards (innerhalb von 2 Minuten).")) return;
        try { await api(`/api/meldungen/${m.id}/beenden`, { methode: "POST" }); melden("Beendet."); meldungenSeite(); } catch (err) { melden(err.message, true); }
      } }, m.von > jetzt ? "Löschen" : "Beenden") : null);
  };

  rahmen("meldungen",
    h("div", { class: "titelzeile" }, h("h1", null, "Mitteilungen an die Boards")),
    h("p", { class: "leise" }, "Erscheint auf den Boards zur gewählten Zeit und so lange wie eingestellt – als Systembenachrichtigung oder als großes Fenster über allem. Erlaubt ein Board keine Benachrichtigungen, zeigt es automatisch das Fenster. Die Boards schauen alle 2 Minuten nach (DammLauncher ab 26.12.12)."),
    h("div", { class: "raster r21" },
      h("section", { class: "karte" }, h("h2", null, "Neue Mitteilung"),
        h("label", { class: "feld" }, h("span", null, "Überschrift (optional)"), h("input", { value: z.titel, maxlength: "80", oninput: (e) => { z.titel = e.target.value; aktualisieren(); } })),
        werkzeug, editor,
        h("div", { class: "gruppe-titel abstand" }, "Wo?"), zielBereich,
        h("div", { class: "gruppe-titel abstand" }, "Wann und wie lange?"), zeitBereich,
        h("div", { class: "knopfreihe abstand" }, h("button", { class: "knopf haupt", onclick: senden }, "Senden"))),
      h("section", { class: "karte" }, h("h2", null, "Vorschau"), h("div", { class: "unter" }, "So ungefähr sieht das große Fenster am Board aus (auch der Rückfall, wenn Benachrichtigungen nicht gehen)"), vorschau)),
    gruppen.map(([titel, l]) => l.length ? h("section", { class: "karte" }, h("h2", null, titel), h("div", { class: "meldungen" }, l.map(eintrag))) : null));
  aktualisieren();
}

// ================================================================ Aufteilung (für DammTable auf den Boards)
const STUNDEN = [1, 2, 3, 4, 5, 6];
function schultage(n) {
  const l = []; const d = new Date();
  if (d.getHours() >= 15) d.setDate(d.getDate() + 1);
  while (l.length < n) { if (d.getDay() !== 0 && d.getDay() !== 6) l.push(iso(d)); d.setDate(d.getDate() + 1); }
  return l;
}
const stundenText = (st) => { const s = [...st].sort((a, b) => a - b); return s.length > 1 && s.every((x, i) => !i || x === s[i - 1] + 1) ? `${s[0]}.–${s.at(-1)}. Std.` : s.map((x) => x + ".").join(", ") + " Std."; };

async function aufteilungSeite() {
  rahmen("aufteilung", h("div", { class: "leer" }, "Lade Aufteilung aus der Nextcloud …"));
  let a;
  try { a = await api("/api/aufteilung"); } catch (e) { rahmen("aufteilung", h("div", { class: "hinweis krit" }, "⚠️ ", e.message)); return; }
  const tage = schultage(5);
  Z.aufteilungTag = Z.aufteilungTag && Z.aufteilungTag >= tage[0] ? Z.aufteilungTag : tage[0];
  const datum = Z.aufteilungTag;
  const tag = structuredClone(a.tage[datum] || {});
  const geaendert = () => JSON.stringify(tag) !== JSON.stringify(a.tage[datum] || {});
  const zusammenfassung = h("div", { class: "auft-summe" });
  const speichernKnopf = h("button", { class: "knopf haupt", onclick: async (e) => {
    e.target.disabled = true;
    try { await api("/api/aufteilung", { methode: "POST", body: { datum, klassen: tag } }); melden("Gespeichert – die Boards übernehmen es innerhalb von 15 Minuten."); aufteilungSeite(); }
    catch (err) { melden(err.message, true); e.target.disabled = false; }
  } }, "Speichern");
  const zeichnenSumme = () => {
    const l = Object.entries(tag).sort((x, y) => vergleich(x[0], y[0]));
    zusammenfassung.replaceChildren(l.length ? h("div", null, h("b", null, "Aufgeteilt: "), l.map(([k, w], i) => [i ? " · " : "", h("b", null, k), ` ${stundenText(w.stunden)}${w.jahrgang ? " im Jahrgang" : ""}`])) : h("span", { class: "leise" }, "An diesem Tag ist keine Klasse aufgeteilt."));
    speichernKnopf.textContent = geaendert() ? "Speichern ●" : "Speichern";
  };
  const karte = (k) => {
    const el = h("div", { class: "auft-klasse" });
    const zeichnen = () => {
      const w = tag[k.klasse] || { stunden: [], jahrgang: false };
      el.classList.toggle("aktiv", w.stunden.length > 0);
      el.replaceChildren(
        h("div", { class: "kk-kopf" }, h("i", { class: "punkt " + (w.stunden.length ? "krit" : "gut"), "aria-hidden": "true" }), h("b", null, k.klasse), k.haus ? h("span", { class: "klein" }, k.haus) : null),
        h("div", { class: "tage stunden", role: "group", "aria-label": "Stunden " + k.klasse }, STUNDEN.map((s) => h("button", { class: w.stunden.includes(s) ? "an" : null, "aria-pressed": w.stunden.includes(s) ? "true" : "false", title: `${s}. Stunde`,
          onclick: () => { const st = w.stunden.includes(s) ? w.stunden.filter((x) => x !== s) : [...w.stunden, s].sort((x, y) => x - y); if (st.length) tag[k.klasse] = { ...w, stunden: st }; else delete tag[k.klasse]; zeichnen(); zeichnenSumme(); } }, s))),
        h("div", { class: "auft-unten" },
          h("button", { class: "knopf klein", onclick: () => { tag[k.klasse] = { ...w, stunden: STUNDEN.slice() }; zeichnen(); zeichnenSumme(); } }, "ganzer Tag"),
          w.stunden.length ? h("label", { class: "haken klein" }, h("input", { type: "checkbox", checked: w.jahrgang ? true : null, onchange: (e) => { tag[k.klasse] = { ...w, jahrgang: e.target.checked }; zeichnenSumme(); } }), "im Jahrgang") : null));
    };
    zeichnen();
    el.neu = zeichnen;
    return el;
  };
  const jahrgaenge = [1, 2, 3, 4].map((j) => [j, a.klassen.filter((k) => k.klasse.startsWith(String(j)))]).filter(([, l]) => l.length);
  rahmen("aufteilung",
    h("div", { class: "titelzeile" }, h("h1", null, "Aufteilung")),
    h("p", { class: "leise" }, "Welche Klasse ist in welcher Stunde aufgeteilt? Die Boards (DammTable) zeigen es im Stundenplan – mit „A“-Zettel und „+ 4a“ in den Klassen, die Kinder bekommen. Was hier steht, gilt für den Tag statt der Aufteilung aus dem Vertretungsplan. Die Vorschule wird nie aufgeteilt."),
    h("div", { class: "ziele" }, tage.map((d) => h("button", { class: d === datum ? "an" : null, onclick: () => { Z.aufteilungTag = d; aufteilungSeite(); } }, datumKurz(d), a.tage[d] ? h("span", { class: "punkt", "aria-label": "hat Aufteilungen" }) : null)),
      h("input", { type: "date", value: datum, min: tage[0], "aria-label": "anderer Tag", onchange: (e) => { if (e.target.value) { Z.aufteilungTag = e.target.value; aufteilungSeite(); } } })),
    h("section", { class: "karte" }, h("h2", null, datumLang(datum)), zusammenfassung,
      jahrgaenge.map(([j, l]) => h("div", { class: "auft-jahrgang" }, h("div", { class: "gruppe-titel" }, `Jahrgang ${j}`), h("div", { class: "klassen" }, l.map(karte)))),
      h("div", { class: "knopfreihe abstand" }, speichernKnopf,
        h("button", { class: "knopf", onclick: () => { for (const k of Object.keys(tag)) delete tag[k]; $$(".auft-klasse").forEach((x) => x.neu()); zeichnenSumme(); } }, "Tag leeren"))));
  zeichnenSumme();
}

// ================================================================ Boards
function boardsSeite() {
  const zr = zeitraum(), k = kennzahlen(auswahl(zr.von, zr.bis));
  const zeilen = Z.D.boards.filter((b) => passtBoard(b.i)).map((b) => {
    const x = k.proBoard.get(b.i) || { an: 0, app: 0, tage: 0, starts: 0, apps: new Map(), ea: [], la: [] };
    const top = [...x.apps.entries()].sort((a, c) => c[1] - a[1]).slice(0, 3).map(([ai]) => ai);
    return { b, board: b.board, haus: b.haus, klasse: b.klasse, version: b.version, erstellt: b.erstellt, tage: x.tage, an: x.tage ? x.an / x.tage : 0, app: x.tage ? x.app / x.tage : 0, leer: x.an ? Math.max(0, x.an - x.app) / x.an : 0, starts: x.starts, ea: mittel(x.ea), la: mittel(x.la), top };
  });
  const spalten = [["board", "Board"], ["haus", "Haus"], ["klasse", "Klasse"], ["erstellt", "Gemeldet"], ["version", "Launcher"], ["tage", "Tage an", 1], ["an", "Ø an", 1], ["app", "Ø App-Zeit", 1], ["leer", "Leerlauf", 1], ["ea", "Ø ein", 1], ["la", "Ø aus", 1], ["top", "Top-Apps"]];
  sortieren(zeilen, "boards");
  rahmen("boards",
    filterLeiste(false, h("button", { class: "knopf klein", onclick: () => csvBoards(zeilen) }, "⇩ Tabelle (CSV)")),
    fehlerHinweis(),
    h("section", { class: "karte" }, h("h2", null, `${zeilen.length} Boards`), h("div", { class: "unter" }, `${zr.text} · Ø-Werte je Tag, an dem das Board an war · Zeile antippen für Details`),
      h("div", { class: "tabelle" }, h("table", { class: "daten" },
        h("thead", null, h("tr", null, spalten.map(([key, t, z]) => kopfZelle("boards", key, t, z)))),
        h("tbody", null, zeilen.map((r) => h("tr", { class: "link", onclick: () => { location.hash = "board/" + r.b.i; } },
          h("td", null, h("b", null, r.board)), h("td", null, r.haus), h("td", null, r.klasse || "–"),
          h("td", null, statusBoard(r.b)), h("td", null, r.version || "–", D_alt(r.b) ? h("span", { class: "marke-klein warn" }, " alt") : null),
          h("td", { class: "z" }, r.tage), h("td", { class: "z" }, dauer(r.an)), h("td", { class: "z" }, dauer(r.app)), h("td", { class: "z" }, r.tage ? prozent(r.leer, 1) : "–"),
          h("td", { class: "z" }, uhr(r.ea)), h("td", { class: "z" }, uhr(r.la)),
          h("td", null, h("div", { class: "symbolreihe" }, r.top.map((ai) => h("span", { tip: [appName(ai)] }, appSymbol(ai))))))))))));
}

function kopfZelle(art, key, text, rechts) {
  const [k, r] = Z.sort[art];
  return h("th", { class: "sort" + (rechts ? " z" : ""), onclick: () => { Z.sort[art] = [key, k === key ? -r : (rechts ? -1 : 1)]; lokal.schreib("sort", Z.sort); zeigen(); }, "aria-sort": k === key ? (r > 0 ? "ascending" : "descending") : null },
    text, k === key ? (r > 0 ? " ▲" : " ▼") : "");
}
function sortieren(zeilen, art) {
  const [k, r] = Z.sort[art];
  zeilen.sort((a, b) => {
    const x = a[k], y = b[k];
    if (k === "version") return r * (versionWert(x) - versionWert(y));
    return r * (typeof x === "number" || x == null ? (x ?? -1) - (y ?? -1) : vergleich(x, y));
  });
}

function boardSeite(bi) {
  const b = Z.D.boards[bi];
  if (!b) { location.hash = "boards"; return; }
  const zr = zeitraum(), liste = Z.D.tage.filter((t) => t.b === bi && t.datum >= zr.von && t.datum <= zr.bis), k = kennzahlen(liste);
  const tage = [];
  for (let d = zr.von; d <= zr.bis; d = plusTage(d, 1)) { const t = liste.find((x) => x.datum === d); if (t || zr.laenge <= 31) tage.push(t || { datum: d, an: 0, app: 0, apps: [] }); }
  rahmen("boards",
    h("a", { class: "zurueck", href: "#boards" }, "‹ Alle Boards"),
    h("div", { class: "titelzeile" }, h("h1", null, b.board), h("span", { class: "marke-klein" }, b.haus), b.klasse ? h("span", { class: "marke-klein" }, "Klasse " + b.klasse) : null, statusBoard(b)),
    h("div", { class: "leiste" }, h("label", null, "Zeitraum", h("select", { onchange: (e) => filterSetzen({ zeitraum: e.target.value }) }, ZEITRAEUME.map(([z, t]) => h("option", { value: z, selected: z === Z.filter.zeitraum ? true : null }, t))))),
    h("div", { class: "kacheln" },
      kachel("Tage an", zahl(k.boardTage), `im Zeitraum (${zr.laenge} Tage)`),
      kachel("Ø eingeschaltet", dauer(k.boardTage ? k.an / k.boardTage : 0), `${uhr(mittel(k.ea))} – ${uhr(mittel(k.la))} Uhr`),
      kachel("Ø App-Zeit", dauer(k.boardTage ? k.app / k.boardTage : 0), `${prozent(k.app, k.an)} der Einschaltzeit`),
      kachel("App-Starts", zahl(k.starts), ""),
      kachel("Launcher", b.version || "–", D_alt(b) ? `veraltet – neu: ${Z.D.neuesteVersion}` : "aktuell")),
    h("div", { class: "raster r21" },
      h("section", { class: "karte" }, h("h2", null, "Nutzung pro Tag"),
        h("div", { class: "legende" }, h("span", null, h("i", { class: "l-hell" }), "eingeschaltet"), h("span", null, h("i", { class: "l-blau" }), "davon App-Zeit")),
        saeulen(tage, [{ wert: (t) => t.an, klasse: "s-hell" }, { wert: (t) => t.app, klasse: "s-blau" }],
          (t) => [datumLang(t.datum), `Eingeschaltet: ${dauer(t.an)}${t.ea != null ? ` (${uhr(t.ea)}–${uhr(t.la)})` : ""}`, `App-Zeit: ${dauer(t.app)}`])),
      h("section", { class: "karte" }, h("h2", null, "Apps auf diesem Board"),
        balken(k.appListe.slice(0, 12).map((a) => ({ label: appName(a.ai), icon: appSymbol(a.ai), wert: a.min, text: dauer(a.min), klick: () => { location.hash = "app/" + a.ai; }, tip: [appName(a.ai), `${dauer(a.min)} · ${zahl(a.starts)}× gestartet`] }))))),
    b.apps?.length ? h("section", { class: "karte" }, h("h2", null, "Damm-Apps auf diesem Board"), h("div", { class: "unter" }, "Versionen laut letzter Meldung"),
      h("div", { class: "app-versionen" }, (() => { const alt = new Map(veraltet(b).map((a) => [a.paket, a.neu])); return b.apps.map((a) => h("div", { class: "av" + (alt.has(a.paket) ? " warn" : "") },
        dammSymbol(a.paket), h("div", null, h("b", null, a.name), h("div", { class: "klein" }, a.version, alt.has(a.paket) ? h("span", { class: "st warn" }, ` ▲ neu: ${alt.get(a.paket)}`) : h("span", { class: "st gut" }, " ✓"))))); })())) : null,
    h("section", { class: "karte" }, h("h2", null, "Tag für Tag"),
      h("div", { class: "tabelle" }, h("table", { class: "daten" },
        h("thead", null, h("tr", null, h("th", null, "Datum"), h("th", { class: "z" }, "An"), h("th", { class: "z" }, "Aus"), h("th", { class: "z" }, "Eingeschaltet"), h("th", { class: "z" }, "App-Zeit"), h("th", null, "Apps"))),
        h("tbody", null, [...liste].reverse().map((t) => h("tr", null, h("td", null, datumKurz(t.datum)), h("td", { class: "z" }, uhr(t.ea)), h("td", { class: "z" }, uhr(t.la)), h("td", { class: "z" }, dauer(t.an)), h("td", { class: "z" }, dauer(t.app)),
          h("td", null, h("div", { class: "symbolreihe" }, [...t.apps].sort((a, c) => c[1] - a[1]).slice(0, 8).map(([ai, min]) => h("span", { tip: [appName(ai), dauer(min)] }, appSymbol(ai))))))))))),
    h("p", { class: "klein" }, `Ordner in der Nextcloud: ${b.ordner} · letzte Meldung ${zeitpunkt(b.erstellt)} `, schnellKnopf("board:" + b.ordner), " ",
      h("button", { class: "knopf klein gefahr", onclick: async () => {
        if (!confirm(`„${b.board}“ aus dem Verlauf des Dashboards entfernen? (Sein Ordner „Statistik/${b.ordner}“ in der Nextcloud wird mit gelöscht. Meldet sich das Board wieder, taucht es wieder auf.)`)) return;
        await api("/api/daten/board/" + encodeURIComponent(b.id), { methode: "DELETE" }); await laden(); location.hash = "boards";
      } }, "Aus dem Dashboard entfernen")));
}

// ================================================================ Apps
function appsSeite() {
  const zr = zeitraum(), k = kennzahlen(auswahl(zr.von, zr.bis)), v = kennzahlen(auswahl(zr.vorVon, zr.vorBis));
  const such = Z.appSuche.trim().toLowerCase();
  const zeilen = k.appListe.map((a) => ({ ai: a.ai, name: appName(a.ai), paket: Z.D.apps[a.ai].paket, min: a.min, anteil: k.app ? a.min / k.app : 0, starts: a.starts, proStart: a.starts ? a.min / a.starts : 0, boards: a.boards.size, vorher: v.apps.get(a.ai)?.min || 0 }))
    .filter((r) => !such || r.name.toLowerCase().includes(such) || (r.paket || "").toLowerCase().includes(such));
  zeilen.forEach((r) => { r.trend = r.vorher ? (r.min - r.vorher) / r.vorher : null; });
  sortieren(zeilen, "apps");
  const suche = h("input", { type: "search", placeholder: "App suchen …", value: Z.appSuche, "aria-label": "App suchen" });
  suche.addEventListener("input", () => { Z.appSuche = suche.value; const pos = suche.selectionStart; zeigen(); const n = $("input[type=search]"); n.focus(); n.setSelectionRange(pos, pos); });
  rahmen("apps",
    filterLeiste(true, suche, h("button", { class: "knopf klein", onclick: () => csvApps(zeilen) }, "⇩ Tabelle (CSV)")),
    fehlerHinweis(),
    h("section", { class: "karte" }, h("h2", null, `${zeilen.length} Apps`), h("div", { class: "unter" }, `${zr.text} · Trend = Veränderung zum vorherigen Zeitraum gleicher Länge`),
      zeilen.length ? h("div", { class: "tabelle" }, h("table", { class: "daten" },
        h("thead", null, h("tr", null, kopfZelle("apps", "name", "App"), kopfZelle("apps", "min", "App-Zeit", 1), kopfZelle("apps", "anteil", "Anteil", 1), kopfZelle("apps", "starts", "Starts", 1), kopfZelle("apps", "proStart", "Ø je Start", 1), kopfZelle("apps", "boards", "Boards", 1), kopfZelle("apps", "trend", "Trend", 1))),
        h("tbody", null, zeilen.map((r) => h("tr", { class: "link", onclick: () => { location.hash = "app/" + r.ai; } },
          h("td", null, h("div", { class: "app-zelle" }, appSymbol(r.ai), h("div", null, h("b", null, r.name), h("div", { class: "unter" }, r.paket || "")))),
          h("td", { class: "z" }, dauer(r.min)), h("td", { class: "z" }, prozent(r.anteil, 1)), h("td", { class: "z" }, zahl(r.starts)), h("td", { class: "z" }, r.starts ? dauer(r.proStart) : "–"),
          h("td", { class: "z" }, r.boards), h("td", { class: "z" }, r.trend == null ? h("span", { class: "marke-klein" }, "neu") : `${r.trend > 0 ? "▲" : r.trend < 0 ? "▼" : "="} ${Math.abs(Math.round(r.trend * 100))} %`))))))
        : h("div", { class: "leer" }, "Keine App-Nutzung im Zeitraum.")));
}

function appSeite(ai) {
  const a = Z.D.apps[ai];
  if (!a) { location.hash = "apps"; return; }
  const zr = zeitraum(), liste = auswahl(zr.von, zr.bis), k = kennzahlen(liste);
  const tage = [], proBoard = new Map(), proHaus = new Map();
  let min = 0, starts = 0, boardTage = 0;
  const imTag = new Map();
  for (const t of liste) {
    const e = t.apps.find((x) => x[0] === ai);
    if (!e) continue;
    min += e[1]; starts += e[2]; boardTage++;
    imTag.set(t.datum, (imTag.get(t.datum) || 0) + e[1]);
    proBoard.set(t.b, (proBoard.get(t.b) || 0) + e[1]);
    const haus = Z.D.boards[t.b].haus;
    proHaus.set(haus, (proHaus.get(haus) || 0) + e[1]);
  }
  for (let d = zr.von; d <= zr.bis; d = plusTage(d, 1)) if (imTag.has(d) || zr.laenge <= 31) tage.push({ datum: d, min: imTag.get(d) || 0, alle: k.proTag.get(d)?.app || 0 });
  const rang = k.appListe.findIndex((x) => x.ai === ai) + 1;
  rahmen("apps",
    h("a", { class: "zurueck", href: "#apps" }, "‹ Alle Apps"),
    h("div", { class: "titelzeile" }, appSymbol(ai, true), h("div", null, h("h1", null, a.name), h("div", { class: "klein" }, a.paket || ""))),
    filterLeiste(true),
    h("div", { class: "kacheln" },
      kachel("App-Zeit", dauer(min), rang ? `Platz ${rang} von ${k.appListe.length}` : ""),
      kachel("Anteil", prozent(min, k.app), "an der gesamten App-Zeit"),
      kachel("Starts", zahl(starts), starts ? `Ø ${dauer(min / starts)} je Start` : ""),
      kachel("Boards", zahl(proBoard.size), `Ø ${dauer(boardTage ? min / boardTage : 0)} je Board und Tag`)),
    h("section", { class: "karte raster" }, h("h2", null, "Pro Tag"),
      saeulen(tage, [{ wert: (t) => t.min, klasse: "s-blau" }], (t) => [datumLang(t.datum), `${a.name}: ${dauer(t.min)}`, `${prozent(t.min, t.alle)} der App-Zeit an dem Tag`])),
    h("div", { class: "raster r2" },
      h("section", { class: "karte" }, h("h2", null, "Nach Haus"),
        balken([...proHaus].sort((x, y) => y[1] - x[1]).map(([haus, m]) => ({ label: haus, wert: m, text: dauer(m) })))),
      h("section", { class: "karte" }, h("h2", null, "Nach Board"),
        balken([...proBoard].sort((x, y) => y[1] - x[1]).slice(0, 15).map(([bi, m]) => ({ label: `${Z.D.boards[bi].board} · ${Z.D.boards[bi].haus}`, wert: m, text: dauer(m), klick: () => { location.hash = "board/" + bi; } }))))));
}

// ================================================================ Export
function exportMenue() {
  const liste = h("div", { class: "menue-liste", hidden: true });
  const punkt = (ic, t, u, f) => h("button", { onclick: () => { liste.hidden = true; f(); } }, h("span", null, ic), h("span", null, t, h("small", null, u)));
  liste.append(
    punkt("📄", "Bericht (.odt)", "OpenDocument für Writer/Word", odtBericht),
    punkt("📊", "Board-Tage (.csv)", "Rohdaten für Calc/Excel", csvBoardTage),
    punkt("🧩", "Apps (.csv)", "App-Zeit, Starts, Boards", () => csvApps(kennzahlen(auswahl(zeitraum().von, zeitraum().bis)).appListe.map((a) => ({ name: appName(a.ai), paket: Z.D.apps[a.ai].paket, min: a.min, starts: a.starts, boards: a.boards.size })))),
    punkt("🖨️", "Drucken / PDF", "über den Druckdialog", () => window.print()));
  const knopf = h("button", { class: "knopf klein", "aria-haspopup": "true", onclick: (e) => { e.stopPropagation(); liste.hidden = !liste.hidden; } }, "⇩ Export");
  document.addEventListener("click", () => { liste.hidden = true; }, { once: true });
  return h("div", { class: "menue" }, knopf, liste);
}

function herunterladen(name, daten, typ) {
  const url = URL.createObjectURL(new Blob([daten], { type: typ }));
  const a = h("a", { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
const csvZelle = (v) => { const t = String(v ?? ""); return /[;"\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
const csv = (kopf, zeilen) => "﻿" + [kopf, ...zeilen].map((z) => z.map(csvZelle).join(";")).join("\r\n");
const dateiZeit = () => iso(new Date());

function csvBoardTage() {
  const zr = zeitraum();
  const zeilen = auswahl(zr.von, zr.bis).map((t) => { const b = Z.D.boards[t.b]; const top = [...t.apps].sort((a, c) => c[1] - a[1])[0];
    return [t.datum, b.haus, b.board, b.klasse, t.an, t.app, uhr(t.ea), uhr(t.la), t.apps.reduce((s2, x) => s2 + x[2], 0), top ? appName(top[0]) : ""]; });
  herunterladen(`DammDashboard-Board-Tage-${dateiZeit()}.csv`, csv(["Datum", "Haus", "Board", "Klasse", "Eingeschaltet (min)", "App-Zeit (min)", "Erstes An", "Letztes Aus", "App-Starts", "Meistgenutzte App"], zeilen), "text/csv;charset=utf-8");
}
function csvBoards(zeilen) {
  herunterladen(`DammDashboard-Boards-${dateiZeit()}.csv`, csv(["Board", "Haus", "Klasse", "Launcher", "Letzte Meldung", "Tage an", "Ø eingeschaltet (min)", "Ø App-Zeit (min)", "Leerlauf (%)", "Ø ein", "Ø aus", "Top-Apps"],
    zeilen.map((r) => [r.board, r.haus, r.klasse, r.version, zeitpunkt(r.erstellt), r.tage, Math.round(r.an), Math.round(r.app), Math.round(r.leer * 100), uhr(r.ea), uhr(r.la), r.top.map(appName).join(", ")])), "text/csv;charset=utf-8");
}
function csvApps(zeilen) {
  herunterladen(`DammDashboard-Apps-${dateiZeit()}.csv`, csv(["App", "Paket", "App-Zeit (min)", "Starts", "Boards"], zeilen.map((r) => [r.name, r.paket, r.min, r.starts, r.boards])), "text/csv;charset=utf-8");
}

// ---- OpenDocument-Bericht (ZIP ohne Kompression, im Browser gebaut)
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(b) { let c = 0xFFFFFFFF; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
function zip(dateien) {
  const enc = new TextEncoder(), teile = [], zentral = [];
  let pos = 0;
  for (const [name, text] of dateien) {
    const d = enc.encode(text), n = enc.encode(name), crc = crc32(d);
    const k = new DataView(new ArrayBuffer(30));
    k.setUint32(0, 0x04034b50, true); k.setUint16(4, 20, true); k.setUint16(6, 0x0800, true); k.setUint32(14, crc, true); k.setUint32(18, d.length, true); k.setUint32(22, d.length, true); k.setUint16(26, n.length, true);
    teile.push(k, n, d);
    const z = new DataView(new ArrayBuffer(46));
    z.setUint32(0, 0x02014b50, true); z.setUint16(4, 20, true); z.setUint16(6, 20, true); z.setUint16(8, 0x0800, true); z.setUint32(16, crc, true); z.setUint32(20, d.length, true); z.setUint32(24, d.length, true); z.setUint16(28, n.length, true); z.setUint32(42, pos, true);
    zentral.push(z, n);
    pos += 30 + n.length + d.length;
  }
  const groesse = zentral.reduce((s2, x) => s2 + x.byteLength, 0);
  const e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, dateien.length, true); e.setUint16(10, dateien.length, true); e.setUint32(12, groesse, true); e.setUint32(16, pos, true);
  return new Blob([...teile, ...zentral, e]);
}
const x = (t) => String(t ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
function odtTabelle(kopf, zeilen) {
  const zelle = (t, st = "Zelle") => `<table:table-cell table:style-name="${st}" office:value-type="string"><text:p>${x(t)}</text:p></table:table-cell>`;
  return `<table:table table:style-name="Tabelle"><table:table-column table:number-columns-repeated="${kopf.length}"/>` +
    `<table:table-row>${kopf.map((k) => zelle(k, "Kopf")).join("")}</table:table-row>` + zeilen.map((z) => `<table:table-row>${z.map((t) => zelle(t)).join("")}</table:table-row>`).join("") + `</table:table>`;
}
function odtBericht() {
  const zr = zeitraum(), k = kennzahlen(auswahl(zr.von, zr.bis));
  const filter = [Z.filter.haus || "alle Häuser", Z.filter.board ? Z.D.boards.find((b) => b.id === Z.filter.board)?.board : "alle Boards"].join(" · ");
  let t = `<text:h text:style-name="Titel" text:outline-level="1">Board-Statistik</text:h>`;
  t += `<text:p text:style-name="Leise">${x(zr.text)}: ${x(datumLang(zr.von))} bis ${x(datumLang(zr.bis))} · ${x(filter)} · erstellt ${x(zeitpunkt(Date.now()))} von ${x(Z.ich?.name)}</text:p>`;
  t += `<text:h text:style-name="Ueber" text:outline-level="2">Kennzahlen</text:h>`;
  t += odtTabelle(["Kennzahl", "Wert"], [["Aktive Boards", k.boards.size], ["Eingeschaltet", dauer(k.an)], ["App-Zeit", `${dauer(k.app)} (${prozent(k.app, k.an)})`], ["Leerlauf", dauer(Math.max(0, k.an - k.app))], ["App-Starts", zahl(k.starts)],
    ["Ø eingeschaltet je Board und Tag", dauer(k.boardTage ? k.an / k.boardTage : 0)], ["Ø Einschalten / Ausschalten", `${uhr(mittel(k.ea))} / ${uhr(mittel(k.la))}`]]);
  t += `<text:h text:style-name="Ueber" text:outline-level="2">Meistgenutzte Apps</text:h>`;
  t += odtTabelle(["App", "App-Zeit", "Anteil", "Starts", "Boards"], k.appListe.slice(0, 25).map((a) => [appName(a.ai), dauer(a.min), prozent(a.min, k.app), zahl(a.starts), a.boards.size]));
  t += `<text:h text:style-name="Ueber" text:outline-level="2">Häuser</text:h>`;
  t += odtTabelle(["Haus", "Aktive Boards", "Eingeschaltet", "App-Zeit", "Ø App-Zeit je Board und Tag"], [...k.proHaus.values()].sort((a, b) => vergleich(a.haus, b.haus)).map((hs) => [hs.haus, hs.boards.size, dauer(hs.an), dauer(hs.app), dauer(hs.tage ? hs.app / hs.tage : 0)]));
  t += `<text:h text:style-name="Ueber" text:outline-level="2">Boards</text:h>`;
  t += odtTabelle(["Board", "Haus", "Klasse", "Tage an", "Ø an", "Ø App-Zeit", "Top-App", "Letzte Meldung"], [...k.proBoard.values()].map((b) => ({ b, d: Z.D.boards[b.b] })).sort((a, c) => vergleich(a.d.haus + a.d.board, c.d.haus + c.d.board))
    .map(({ b, d }) => { const top = [...b.apps].sort((a, c) => c[1] - a[1])[0]; return [d.board, d.haus, d.klasse || "–", b.tage, dauer(b.tage ? b.an / b.tage : 0), dauer(b.tage ? b.app / b.tage : 0), top ? appName(top[0]) : "–", zeitpunkt(d.erstellt)]; }));
  t += `<text:p text:style-name="Leise">Erfasst werden nur App-Namen und Zeiten der Boards, keine Inhalte und keine Personen. Quelle: DammLauncher-Statistik in der Schul-Nextcloud.</text:p>`;
  const ns = `xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0"`;
  const inhalt = `<?xml version="1.0" encoding="UTF-8"?><office:document-content ${ns} office:version="1.3"><office:automatic-styles>
<style:style style:name="Tabelle" style:family="table"><style:table-properties style:width="17cm" table:align="left" fo:margin-bottom="0.3cm"/></style:style>
<style:style style:name="Zelle" style:family="table-cell"><style:table-cell-properties fo:border-bottom="0.5pt solid #D0D4DA" fo:padding="0.1cm"/></style:style>
<style:style style:name="Kopf" style:family="table-cell"><style:table-cell-properties fo:background-color="#ECEEF1" fo:border-bottom="0.75pt solid #9097A0" fo:padding="0.1cm"/></style:style>
<style:style style:name="Titel" style:family="paragraph"><style:text-properties fo:font-size="22pt" fo:font-weight="bold" fo:color="#E01E3C"/></style:style>
<style:style style:name="Ueber" style:family="paragraph"><style:paragraph-properties fo:margin-top="0.45cm" fo:margin-bottom="0.15cm"/><style:text-properties fo:font-size="14pt" fo:font-weight="bold"/></style:style>
<style:style style:name="Leise" style:family="paragraph"><style:paragraph-properties fo:margin-bottom="0.2cm"/><style:text-properties fo:font-size="9pt" fo:color="#6B7078"/></style:style>
</office:automatic-styles><office:body><office:text>${t}</office:text></office:body></office:document-content>`;
  const stile = `<?xml version="1.0" encoding="UTF-8"?><office:document-styles ${ns} office:version="1.3"><office:styles><style:default-style style:family="paragraph"><style:text-properties style:font-name="Liberation Sans" fo:font-family="'Liberation Sans', Arial, sans-serif" fo:font-size="10pt"/></style:default-style></office:styles>
<office:automatic-styles><style:page-layout style:name="Seite"><style:page-layout-properties fo:page-width="21cm" fo:page-height="29.7cm" fo:margin="2cm"/></style:page-layout></office:automatic-styles>
<office:master-styles><style:master-page style:name="Standard" style:page-layout-name="Seite"/></office:master-styles></office:document-styles>`;
  const manifest = `<?xml version="1.0" encoding="UTF-8"?><manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.3"><manifest:file-entry manifest:full-path="/" manifest:media-type="application/vnd.oasis.opendocument.text"/><manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/><manifest:file-entry manifest:full-path="styles.xml" manifest:media-type="text/xml"/></manifest:manifest>`;
  herunterladen(`Board-Statistik-${dateiZeit()}.odt`, zip([["mimetype", "application/vnd.oasis.opendocument.text"], ["META-INF/manifest.xml", manifest], ["content.xml", inhalt], ["styles.xml", stile]]), "application/vnd.oasis.opendocument.text");
}

// ================================================================ App-Sperren
const TAGNAMEN = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
async function sperrenSeite() {
  rahmen("sperren", h("div", { class: "leer" }, "Lade Sperren aus der Nextcloud …"));
  try { Z.sperren = await api("/api/sperren"); } catch (e) { rahmen("sperren", h("div", { class: "hinweis krit" }, "⚠️ ", e.message, " ", h("a", { href: "#einstellungen/nextcloud" }, "Verbindung einstellen"))); return; }
  const klassen = [...new Set(Z.D.boards.map((b) => b.klasse).filter(Boolean))].sort(vergleich);
  const jahrgaenge = [...new Set(klassen.map((k) => (/^vs/i.test(k) ? "Vorschule" : /\d/.test(k) ? "Jahrgang " + k.match(/\d/)[0] : null)).filter(Boolean))].sort(vergleich);
  const ziele = [...new Set(["Alle", ...jahrgaenge, ...klassen.map((k) => "Klasse " + k.replace(/\//g, "-")), ...Z.sperren.map((x) => x.ordner)])];
  Z.sperrenZiel = ziele.includes(Z.sperrenZiel) ? Z.sperrenZiel : "Alle";
  const datei = Z.sperren.find((x) => x.ordner === Z.sperrenZiel);
  let regeln = (datei?.regeln || []).map((r) => ({ ...r }));
  const apps = new Map();
  for (const a of Z.D.apps) if (a.paket) apps.set(a.paket, a.name);
  for (const r of regeln) if (!apps.has(r.paket)) apps.set(r.paket, r.name || r.paket);
  const appListe = [...apps].sort((a, b) => vergleich(a[1], b[1]));

  const liste = h("div");
  const zeichnen = () => {
    liste.replaceChildren(...(regeln.length ? regeln.map((r, i) => {
      const tage = new Set(r.tage || []);
      return h("div", { class: "regel" },
        h("select", { class: "app-wahl", "aria-label": "App", onchange: (e) => { r.paket = e.target.value; r.name = apps.get(r.paket) || r.paket; } },
          h("option", { value: "" }, "App wählen …"), appListe.map(([p, n]) => h("option", { value: p, selected: p === r.paket ? true : null }, `${n}`))),
        h("div", { class: "tage", role: "group", "aria-label": "Tage" }, TAGNAMEN.map((t, ti) => h("button", { class: tage.has(ti + 1) ? "an" : null, "aria-pressed": tage.has(ti + 1) ? "true" : "false",
          onclick: () => { tage.has(ti + 1) ? tage.delete(ti + 1) : tage.add(ti + 1); r.tage = [...tage].sort(); zeichnen(); } }, t))),
        h("input", { type: "time", value: r.von || "13:30", "aria-label": "von", onchange: (e) => { r.von = e.target.value; } }),
        h("input", { type: "time", value: r.bis || "18:00", "aria-label": "bis", onchange: (e) => { r.bis = e.target.value; } }),
        h("button", { class: "knopf rund gefahr", title: "Regel löschen", "aria-label": "Regel löschen", onclick: () => { regeln.splice(i, 1); zeichnen(); } }, "✕"));
    }) : [h("div", { class: "leer" }, "Für dieses Ziel sind keine Apps gesperrt.")]));
  };
  zeichnen();

  rahmen("sperren",
    h("div", { class: "titelzeile" }, h("h1", null, "App-Sperren")),
    h("p", { class: "leise" }, "Apps zu festen Zeiten auf den Boards sperren, z. B. Spiele Mo–Fr 13:30–18:00. Jedes Board nimmt die neueste Liste aus seiner Klasse, seinem Jahrgang oder „Alle“ und holt sie stündlich."),
    h("div", { class: "ziele" }, ziele.map((z) => h("button", { class: z === Z.sperrenZiel ? "an" : null, onclick: () => { Z.sperrenZiel = z; sperrenSeite(); } }, z, Z.sperren.some((x) => x.ordner === z && x.regeln.length) ? h("span", { class: "punkt", "aria-label": "hat Sperren" }) : null))),
    h("section", { class: "karte" },
      h("h2", null, Z.sperrenZiel), h("div", { class: "unter" }, datei ? `Stand ${zeitpunkt(datei.stand)}` : "Noch keine Liste für dieses Ziel."),
      liste,
      h("div", { class: "knopfreihe", style: { marginTop: "14px" } },
        h("button", { class: "knopf", onclick: () => { regeln.push({ paket: "", name: "", tage: [1, 2, 3, 4, 5], von: "13:30", bis: "18:00" }); zeichnen(); } }, "+ App sperren"),
        h("button", { class: "knopf haupt", onclick: async (e) => {
          const fehlt = regeln.find((r) => !r.paket || !r.tage?.length || !(r.von < r.bis));
          if (fehlt) return melden("Bitte bei jeder Regel App, Tage und eine gültige Zeit wählen.", true);
          e.target.disabled = true;
          try { await api("/api/sperren", { methode: "POST", body: { ordner: Z.sperrenZiel, regeln } }); melden("Gespeichert – die Boards holen die Liste innerhalb einer Stunde."); sperrenSeite(); }
          catch (err) { melden(err.message, true); e.target.disabled = false; }
        } }, "Speichern"))));
}

// ================================================================ Einstellungen
const ROLLEN = [["verwaltung", "Verwaltung"], ["vplan", "Vertretungsplan (nur Aufteilung)"]];
const BEREICHE = [
  ["konto", "👤", "#1E6FD9", "Mein Konto", () => `${Z.ich.name} · ${Z.ich.benutzer}`],
  ["passkeys", "🔑", "#2EA043", "Passkeys", () => Z.ich.passkeys.length ? `${Z.ich.passkeys.length} eingerichtet` : "Ohne Passwort anmelden mit Face ID, Touch ID oder Windows Hello"],
  ["benutzer", "👥", "#7C3AED", "Benutzer", () => "Zugänge anlegen, Rollen, Passwörter zurücksetzen"],
  ["nextcloud", "☁️", "#0F8B8D", "Nextcloud", () => Z.D?.fehler ? "⚠️ " + Z.D.fehler : "Verbindung zur Statistik und den App-Sperren"],
  ["darstellung", "🎨", "#D9730D", "Darstellung", () => ({ hell: "Hell", dunkel: "Dunkel" })[lokal.lies("thema", "")] || "Wie das System"],
  ["info", "ℹ️", "#5B6470", "Über DammDashboard", () => `Version ${Z.ich.version}`],
];

function einstellungen(seite) {
  if (!seite) {
    rahmen("einstellungen", h("div", { class: "einst" },
      h("div", { class: "titelzeile" }, h("h1", null, "Einstellungen")),
      h("div", { class: "gruppe" }, BEREICHE.filter(([k]) => !istVplan() || !["benutzer", "nextcloud"].includes(k)).map(([k, ic, farbe, titel, unter]) => h("a", { class: "bereich", href: "#einstellungen/" + k },
        h("span", { class: "ic", style: { background: farbe } }, ic), h("span", { class: "tx" }, h("b", null, titel), h("small", null, unter())), h("span", { class: "pf" }, "›")))),
      h("div", { class: "gruppe" }, h("button", { class: "bereich", onclick: abmelden }, h("span", { class: "ic", style: { background: "#E01E3C" } }, "⎋"), h("span", { class: "tx" }, h("b", null, "Abmelden"), h("small", null, `Angemeldet als ${Z.ich.name}`))))));
    return;
  }
  const b = BEREICHE.find(([k]) => k === seite);
  if (!b || (istVplan() && ["benutzer", "nextcloud"].includes(seite))) { location.hash = "einstellungen"; return; }
  const inhalt = h("div", { class: "einst" }, h("a", { class: "zurueck", href: "#einstellungen" }, "‹ Einstellungen"), h("div", { class: "titelzeile" }, h("h1", null, b[3])));
  rahmen("einstellungen", inhalt);
  ({ konto: seiteKonto, passkeys: seitePasskeys, benutzer: seiteBenutzer, nextcloud: seiteNextcloud, darstellung: seiteDarstellung, info: seiteInfo })[seite](inhalt);
}

const feld = (titel, attrs) => { const i = h("input", attrs); return [h("label", { class: "feld" }, h("span", null, titel), i), i]; };
function formular(onsubmit, ...kinder) {
  return h("form", { onsubmit: async (e) => { e.preventDefault(); const k = e.submitter || $("button[type=submit]", e.target); if (k) k.disabled = true; try { await onsubmit(e); } catch (err) { melden(err.message, true); } finally { if (k) k.disabled = false; } } }, kinder);
}

function seiteKonto(el) {
  const [fName, iName] = feld("Anzeigename", { value: Z.ich.name, autocomplete: "name", required: true });
  const [fBen, iBen] = feld("Benutzername (zum Anmelden)", { value: Z.ich.benutzer, autocomplete: "username", required: true });
  const [fAlt, iAlt] = feld("Bisheriges Passwort", { type: "password", autocomplete: "current-password", required: true });
  const [fNeu, iNeu] = feld("Neues Passwort (mind. 8 Zeichen)", { type: "password", autocomplete: "new-password", minlength: "8", required: true });
  const [fWdh, iWdh] = feld("Neues Passwort wiederholen", { type: "password", autocomplete: "new-password", required: true });
  el.append(
    h("div", { class: "gruppe-titel" }, "Name"),
    h("div", { class: "gruppe" }, h("div", { class: "inhalt" }, formular(async () => {
      const ich = await api("/api/konto", { methode: "POST", body: { name: iName.value, benutzer: iBen.value } });
      Object.assign(Z.ich, ich); melden("Gespeichert.");
    }, fName, fBen, h("button", { class: "knopf haupt", type: "submit" }, "Speichern")))),
    h("div", { class: "gruppe-titel" }, "Passwort ändern"),
    h("div", { class: "gruppe" }, h("div", { class: "inhalt" }, formular(async (e) => {
      if (iNeu.value !== iWdh.value) throw new Error("Die neuen Passwörter stimmen nicht überein.");
      await api("/api/konto/passwort", { methode: "POST", body: { alt: iAlt.value, neu: iNeu.value } });
      e.target.reset(); melden("Passwort geändert. Andere Geräte sind abgemeldet.");
    }, h("input", { type: "text", autocomplete: "username", value: Z.ich.benutzer, hidden: true, readonly: true }), fAlt, fNeu, fWdh, h("button", { class: "knopf haupt", type: "submit" }, "Passwort ändern")))));
}

// ---- Passkeys (WebAuthn)
const zuBuf = (t) => Uint8Array.from(atob(t.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(t.length / 4) * 4, "=")), (c) => c.charCodeAt(0)).buffer;
const zuB64u = (b) => { let t = ""; for (const x of new Uint8Array(b)) t += String.fromCharCode(x); return btoa(t).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); };
const geraetName = () => { const u = navigator.userAgent; return /iPhone/.test(u) ? "iPhone" : /iPad/.test(u) ? "iPad" : /Android/.test(u) ? "Android" : /Mac/.test(u) ? "Mac" : /Windows/.test(u) ? "Windows" : "Passkey"; };
const passkeyFehler = (e) => (e?.name === "NotAllowedError" ? "Abgebrochen oder keine Bestätigung." : e?.name === "InvalidStateError" ? "Dieser Passkey ist schon eingetragen." : e?.message || "Passkey hat nicht geklappt.");

async function passkeyHinzufuegen() {
  if (!window.PublicKeyCredential) throw new Error("Dieser Browser kann keine Passkeys.");
  const o = await api("/api/passkey/neu/start", { methode: "POST", body: {} });
  o.challenge = zuBuf(o.challenge); o.user.id = zuBuf(o.user.id);
  o.excludeCredentials = o.excludeCredentials.map((c) => ({ ...c, id: zuBuf(c.id) }));
  let c;
  try { c = await navigator.credentials.create({ publicKey: o }); } catch (e) { throw new Error(passkeyFehler(e)); }
  const ich = await api("/api/passkey/neu", { methode: "POST", body: { id: c.id, clientDataJSON: zuB64u(c.response.clientDataJSON), attestationObject: zuB64u(c.response.attestationObject), name: geraetName() } });
  Object.assign(Z.ich, ich);
}

async function passkeyAnmelden() {
  const o = await api("/api/passkey/anmelden/start", { methode: "POST", body: {} });
  let c;
  try { c = await navigator.credentials.get({ publicKey: { challenge: zuBuf(o.challenge), rpId: o.rpId, userVerification: o.userVerification, timeout: o.timeout, allowCredentials: [] } }); }
  catch (e) { throw new Error(passkeyFehler(e)); }
  await api("/api/passkey/anmelden", { methode: "POST", body: { id: c.id, clientDataJSON: zuB64u(c.response.clientDataJSON), authenticatorData: zuB64u(c.response.authenticatorData), signature: zuB64u(c.response.signature) } });
}

function seitePasskeys(el) {
  const liste = h("div", { class: "gruppe" });
  const zeichnen = () => liste.replaceChildren(...(Z.ich.passkeys.length ? Z.ich.passkeys.map((p) => h("div", { class: "zeile" },
    h("span", null, "🔑"), h("div", { class: "tx" }, h("b", null, p.name), h("small", null, `eingerichtet ${zeitpunkt(p.erstellt)} · zuletzt benutzt ${p.zuletzt ? zeitpunkt(p.zuletzt) : "noch nie"}`)),
    h("button", { class: "knopf klein", onclick: async () => { const n = prompt("Name für diesen Passkey:", p.name); if (!n) return; Object.assign(Z.ich, await api(`/api/passkey/${p.id}/name`, { methode: "POST", body: { name: n } })); zeichnen(); } }, "Umbenennen"),
    h("button", { class: "knopf klein gefahr", onclick: async () => { if (!confirm(`Passkey „${p.name}“ löschen?`)) return; Object.assign(Z.ich, await api(`/api/passkey/${p.id}`, { methode: "DELETE" })); zeichnen(); melden("Passkey gelöscht."); } }, "Löschen")))
    : [h("div", { class: "leer" }, "Noch kein Passkey eingerichtet.")]));
  zeichnen();
  el.append(
    h("p", { class: "leise" }, "Mit einem Passkey meldest du dich ohne Passwort an – per Face ID, Touch ID, Windows Hello oder einem Passwort-Manager wie Bitwarden. Der Passkey gilt nur für ", h("b", null, new URL(Z.ich.passkeyAdresse).hostname), "."),
    liste,
    h("button", { class: "knopf haupt", onclick: async (e) => { e.target.disabled = true; try { await passkeyHinzufuegen(); zeichnen(); melden("Passkey eingerichtet."); } catch (err) { melden(err.message, true); } e.target.disabled = false; } }, "+ Passkey hinzufügen"));
}

async function seiteBenutzer(el) {
  const liste = h("div", { class: "gruppe" }, h("div", { class: "leer" }, "Lade …"));
  const zeichnen = async () => {
    Z.benutzer = await api("/api/benutzer");
    liste.replaceChildren(...Z.benutzer.map((b) => h("div", { class: "zeile" },
      h("span", { class: "symbol f" + (b.benutzer.length % 8) }, b.name.charAt(0).toUpperCase()),
      h("div", { class: "tx" }, h("b", null, b.name, b.id === Z.ich.id ? h("span", { class: "marke-klein" }, " du") : "", b.rolle === "vplan" ? h("span", { class: "marke-klein warn" }, " nur Aufteilung") : ""), h("small", null, `${b.benutzer} · zuletzt angemeldet ${b.zuletzt ? zeitpunkt(b.zuletzt) : "noch nie"} · ${b.passkeys.length} Passkey${b.passkeys.length === 1 ? "" : "s"}`)),
      h("select", { class: "klein-wahl", "aria-label": "Rolle", onchange: async (e) => {
        try { await api(`/api/benutzer/${b.id}`, { methode: "POST", body: { rolle: e.target.value } }); melden("Rolle geändert."); if (b.id === Z.ich.id) location.reload(); else zeichnen(); }
        catch (err) { melden(err.message, true); zeichnen(); }
      } }, ROLLEN.map(([k, t]) => h("option", { value: k, selected: (b.rolle || "verwaltung") === k ? true : null }, t))),
      h("button", { class: "knopf klein", onclick: async () => {
        const pw = prompt(`Neues Passwort für ${b.name} (mind. 8 Zeichen):`); if (!pw) return;
        try { await api(`/api/benutzer/${b.id}/passwort`, { methode: "POST", body: { neu: pw } }); melden(`Passwort für ${b.name} gesetzt.`); } catch (err) { melden(err.message, true); }
      } }, "Passwort setzen"),
      h("button", { class: "knopf klein gefahr", onclick: async () => {
        if (!confirm(`${b.name} (${b.benutzer}) löschen? Der Zugang und seine Passkeys sind dann weg.`)) return;
        try { await api(`/api/benutzer/${b.id}`, { methode: "DELETE" }); if (b.id === Z.ich.id) return anmeldungZeigen(); melden("Gelöscht."); zeichnen(); } catch (err) { melden(err.message, true); }
      } }, "Löschen"))));
  };
  const [fName, iName] = feld("Name", { required: true, autocomplete: "off" });
  const [fBen, iBen] = feld("Benutzername", { required: true, autocomplete: "off", pattern: "[A-Za-z0-9._\\-]{2,32}" });
  const [fPw, iPw] = feld("Erstes Passwort (mind. 8 Zeichen)", { type: "text", required: true, minlength: "8", autocomplete: "off" });
  const iRolle = h("select", null, ROLLEN.map(([k, t]) => h("option", { value: k }, t)));
  const fRolle = h("label", { class: "feld" }, h("span", null, "Rolle"), iRolle);
  el.append(h("p", { class: "leise" }, "Verwaltung: alles (Statistik, Mitteilungen, Aufteilung, App-Sperren, Benutzer). Vertretungsplan: nur die Aufteilung – eine abgespeckte Ansicht für die Vertretungsplanung. Jeder kann sein Passwort und seine Passkeys selbst ändern."),
    liste,
    h("div", { class: "gruppe-titel" }, "Neuer Benutzer"),
    h("div", { class: "gruppe" }, h("div", { class: "inhalt" }, formular(async (e) => {
      await api("/api/benutzer", { methode: "POST", body: { name: iName.value, benutzer: iBen.value, passwort: iPw.value, rolle: iRolle.value } });
      e.target.reset(); melden("Benutzer angelegt."); zeichnen();
    }, fName, fBen, fPw, fRolle, h("button", { class: "knopf haupt", type: "submit" }, "Anlegen")))));
  try { await zeichnen(); } catch (err) { melden(err.message, true); }
}

async function seiteNextcloud(el) {
  const e = await api("/api/einstellungen");
  const [fS, iS] = feld("Server", { value: e.server, placeholder: "https://cloudfiles.s5586.schuldock.de", required: true, inputmode: "url", autocomplete: "off" });
  const [fB, iB] = feld("Benutzer", { value: e.benutzer, placeholder: "clevertouch", required: true, autocomplete: "off" });
  const [fP, iP] = feld("App-Passwort", { type: "password", placeholder: e.passwortGesetzt ? "•••••••• (unverändert)" : "App-Passwort aus der Nextcloud", autocomplete: "new-password" });
  const [fId, iId] = feld("Benutzer-ID (nur falls anders als der Benutzer, z. B. Schuldock)", { value: e.benutzerId, placeholder: "steht in der WebDAV-Adresse hinter /files/", autocomplete: "off" });
  const [fW, iW] = feld("Datenordner (leer = Hauptordner)", { value: e.wurzel, placeholder: "NAS/cleverTouch/App Daten", autocomplete: "off" });
  const [fSt, iSt] = feld("Ordner der Statistik", { value: e.statistik, required: true });
  const [fL, iL] = feld("Ordner der App-Sperren", { value: e.launcher, required: true });
  const ergebnis = h("div", { class: "klein", role: "status" });
  const werte = () => ({ server: iS.value, benutzer: iB.value, benutzerId: iId.value, wurzel: iW.value, passwort: iP.value, statistik: iSt.value, launcher: iL.value });
  el.append(
    h("p", { class: "leise" }, "Die Boards laden ihre Statistik in das Nextcloud-Konto aus DammTable (Ordner „Statistik/<Haus>/<Board>“). Hier dasselbe Konto eintragen. Am besten ein App-Passwort (Nextcloud → Einstellungen → Sicherheit)."),
    h("div", { class: "gruppe" }, h("div", { class: "inhalt" }, formular(async () => {
      await api("/api/einstellungen", { methode: "POST", body: werte() });
      melden("Gespeichert – Daten werden neu geholt."); iP.value = ""; await neuLaden(false);
    }, fS, fB, fId, fP, fW, fSt, fL, ergebnis,
    h("div", { class: "knopfreihe" },
      h("button", { class: "knopf", type: "button", onclick: async (ev) => { ev.target.disabled = true; ergebnis.textContent = "Prüfe …"; try { const r = await api("/api/einstellungen/test", { methode: "POST", body: werte() }); ergebnis.textContent = (r.ok ? "✓ " : "✕ ") + r.text; ergebnis.className = "klein st " + (r.ok ? "gut" : "krit"); } catch (err) { ergebnis.textContent = err.message; } ev.target.disabled = false; } }, "Verbindung testen"),
      h("button", { class: "knopf haupt", type: "submit" }, "Speichern"))))));
}

function seiteDarstellung(el) {
  const jetzt = lokal.lies("thema", "");
  el.append(h("div", { class: "gruppe" }, h("div", { class: "inhalt" },
    h("div", { class: "segment", role: "group" }, [["", "System"], ["hell", "Hell"], ["dunkel", "Dunkel"]].map(([k, t]) => h("button", { class: k === jetzt ? "an" : null, "aria-pressed": k === jetzt ? "true" : "false", onclick: () => { lokal.schreib("thema", k); thema(); einstellungen("darstellung"); } }, t))),
    h("p", { class: "klein" }, "Gilt nur für diesen Browser."))));
}

function seiteInfo(el) {
  el.append(h("div", { class: "gruppe" }, [
    ["Version", Z.ich.version], ["Datenstand", zeitpunkt(Z.D?.stand)], ["Boards im Verlauf", zahl(Z.D?.boards.length)], ["Board-Tage im Verlauf", zahl(Z.D?.tage.length)],
    ["Ältester Tag", Z.D?.tage[0] ? datumLang(Z.D.tage[0].datum) : "–"], ["Passkey-Adresse", Z.ich.passkeyAdresse], ["Nextcloud", Z.D?.fehler ? "⚠️ " + Z.D.fehler : "verbunden"],
  ].map(([k, v]) => h("div", { class: "zeile" }, h("div", { class: "tx" }, h("small", null, k), h("b", null, v))))),
  h("p", { class: "klein" }, "Die Boards schicken immer die letzten 14 Tage. Das Dashboard hebt alles auf (bis zu 400 Tage), daher wächst der Verlauf mit der Zeit. Quellcode: github.com/Teyro/DammDashboard (GPL-3.0)."));
}

function thema() {
  const t = lokal.lies("thema", "");
  if (t === "hell") document.documentElement.dataset.theme = "light";
  else if (t === "dunkel") document.documentElement.dataset.theme = "dark";
  else delete document.documentElement.dataset.theme;
}

// ================================================================ Anmeldung
function anmeldungZeigen(fehler = "") {
  $("#start").hidden = true;
  const [fB, iB] = feld("Benutzername", { autocomplete: "username webauthn", required: true, autocapitalize: "none", spellcheck: "false" });
  const [fP, iP] = feld("Passwort", { type: "password", autocomplete: "current-password", required: true });
  const meldung = h("div", { class: "fehler", role: "alert" }, fehler);
  const fertig = async () => { Z.ich = await api("/api/ich"); await laden(); if (!location.hash || location.hash === "#") location.hash = "uebersicht"; else zeigen(); };
  $("#wurzel").replaceChildren(h("div", { class: "anmeldung" }, h("div", { class: "karte" },
    h("div", { class: "kopfzeile" }, h("img", { src: "/symbol.svg", alt: "" }), h("div", null, h("h1", null, "DammDashboard"), h("div", { class: "klein" }, "Statistik und App-Sperren der Boards"))),
    window.PublicKeyCredential ? [h("button", { class: "knopf haupt", type: "button", onclick: async (e) => {
      e.target.disabled = true; meldung.textContent = "";
      try { await passkeyAnmelden(); await fertig(); } catch (err) { meldung.textContent = err.message; }
      e.target.disabled = false;
    } }, "🔑 Mit Passkey anmelden"), h("div", { class: "oder" }, "oder")] : null,
    formular(async () => {
      meldung.textContent = "";
      try { await api("/api/login", { methode: "POST", body: { benutzer: iB.value, passwort: iP.value } }); await fertig(); }
      catch (err) { meldung.textContent = err.message; iP.select(); }
    }, fB, fP, meldung, h("button", { class: "knopf", type: "submit" }, "Anmelden")))));
  iB.focus();
}

async function abmelden() {
  await api("/api/abmelden", { methode: "POST", body: {} }).catch(() => {});
  Z.ich = null; Z.D = null;
  anmeldungZeigen();
}

// ================================================================ Laden und Router
const istVplan = () => Z.ich?.rolle === "vplan";
async function laden(neu = false) {
  // Rolle „Vertretungsplan“ darf keine Statistik sehen – leerer Datenstand reicht für Rahmen und Aufteilung
  Z.D = vorbereiten(istVplan() ? { stand: Date.now(), fehler: "", neueste: {}, boards: [], apps: [], tage: [] } : await api("/api/daten" + (neu ? "?neu=1" : "")));
}
async function neuLaden(zeigenDanach = true) {
  try { await laden(true); if (zeigenDanach) zeigen(); melden(Z.D.fehler ? "Nextcloud: " + Z.D.fehler : "Aktualisiert.", !!Z.D.fehler); }
  catch (e) { melden(e.message, true); }
}

function zeigen() {
  if (!Z.ich || !Z.D) return;
  const [seite, teil] = decodeURIComponent(location.hash.slice(1)).split("/");
  try {
    if (istVplan() && seite !== "einstellungen") return aufteilungSeite();
    switch (seite) {
      case "versionen": return versionenSeite();
      case "meldungen": return meldungenSeite();
      case "aufteilung": return aufteilungSeite();
      case "haeuser": return haeuserSeite();
      case "boards": return boardsSeite();
      case "board": return boardSeite(Number(teil));
      case "apps": return appsSeite();
      case "app": return appSeite(Number(teil));
      case "sperren": return sperrenSeite();
      case "einstellungen": return einstellungen(teil);
      default: return uebersicht();
    }
  } finally { window.scrollTo?.(0, seite === Z.letzteSeite ? window.scrollY : 0); Z.letzteSeite = seite; }
}

window.addEventListener("hashchange", zeigen);
document.addEventListener("visibilitychange", () => { if (!document.hidden && Z.ich && Z.D && Date.now() - Z.D.stand > 10 * 60_000) laden().then(zeigen).catch(() => {}); });

(async function start() {
  thema();
  try {
    Z.ich = await api("/api/ich");
    await laden();
    $("#start").hidden = true;
    zeigen();
  } catch {
    if (!Z.ich) anmeldungZeigen();
    else { $("#start").hidden = true; melden("Daten konnten nicht geladen werden.", true); }
  }
})();
