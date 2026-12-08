// Mitteilungen an die Boards, Aufteilungen für DammTable und App-Versionen der Damm-Apps – reine Logik (getestet).

// ------------------------------------------------------------ Mitteilungen (DammLauncher/meldungen.json)

const ERLAUBT = new Set(["b", "strong", "i", "em", "u", "br", "p", "div", "ul", "ol", "li", "h2", "h3", "span", "font"]);
const FARBE = /^#[0-9a-fA-F]{6}$/;

/**
 * Rich-Text aus dem Editor auf das beschränken, was Android (Html.fromHtml) zeigt und was ungefährlich ist:
 * fett, kursiv, unterstrichen, Überschriften, Listen, Absätze und Textfarbe. Alles andere fällt weg (Inhalt bleibt).
 */
export function htmlSaeubern(html) {
  let s = String(html || "").slice(0, 40_000);
  s = s.replace(/<(script|style|iframe|object|template)\b[\s\S]*?<\/\1\s*>/gi, "").replace(/<!--[\s\S]*?-->/g, "");
  let aus = "", i = 0;
  const offen = [];
  const text = (t) => t.replace(/[<>"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]).replace(/&(?!(?:[a-zA-Z]{2,8}|#\d{1,6}|#x[0-9a-fA-F]{1,6});)/g, "&amp;");
  for (const m of s.matchAll(/<(\/?)([a-zA-Z][a-zA-Z0-9]*)([^>]*)>/g)) {
    aus += text(s.slice(i, m.index));
    i = m.index + m[0].length;
    const zu = !!m[1], tag = m[2].toLowerCase(), attr = m[3];
    if (!ERLAUBT.has(tag)) continue;
    if (tag === "br") { aus += "<br>"; continue; }
    const name = { strong: "b", em: "i", span: "font" }[tag] || tag;
    if (zu) {
      const pos = offen.lastIndexOf(name);
      if (pos < 0) continue;
      while (offen.length > pos) aus += `</${offen.pop()}>`;
      continue;
    }
    let farbe = "";
    if (tag === "font") farbe = (attr.match(/color\s*=\s*["']?(#[0-9a-fA-F]{6})/i) || [])[1] || "";
    if (tag === "span") farbe = (attr.match(/(?:^|[\s;"'])color\s*:\s*(#[0-9a-fA-F]{6})/i) || [])[1] || (attr.match(/(?:^|[\s;"'])color\s*:\s*rgb\((\d+),\s*(\d+),\s*(\d+)\)/i) || []).slice(1).reduce((h, x) => h + Number(x).toString(16).padStart(2, "0"), "#").replace(/^#$/, "");
    if (farbe && !FARBE.test(farbe)) farbe = "";
    // Farbe immer als <font color> – das versteht Android in jeder Version
    if (tag === "span" || tag === "font") { offen.push("font"); aus += farbe ? `<font color="${farbe.toLowerCase()}">` : "<font>"; continue; }
    offen.push(name);
    aus += `<${name}>`;
  }
  aus += text(s.slice(i));
  while (offen.length) aus += `</${offen.pop()}>`;
  return aus.replace(/<font>([\s\S]*?)<\/font>/g, "$1").trim();
}

/** Ziel einer Mitteilung: alle Boards, ein Haus oder ein Board („Haus 1/Board 1a“ = Ordner der Statistik) */
export function zielGueltig(z) {
  return z === "alle" || /^haus:[^/\n]{1,40}$/.test(z) || /^board:[^/.\n][^/\n]{0,39}\/[^/.\n][^/\n]{0,39}$/.test(z);
}

/** Eine Mitteilung aus dem Formular prüfen; wirft mit verständlicher Meldung */
export function meldungPruefen(m, jetzt = Date.now()) {
  const html = htmlSaeubern(m.html);
  const nurText = html.replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").trim();
  if (!nurText) throw new Error("Bitte einen Text eingeben.");
  const von = Math.round(Number(m.von) || jetzt), bis = Math.round(Number(m.bis));
  if (!(bis > von)) throw new Error("Das Ende muss nach dem Beginn liegen.");
  if (bis < jetzt) throw new Error("Diese Mitteilung wäre schon vorbei.");
  if (bis - von > 14 * 864e5) throw new Error("Höchstens 14 Tage am Stück.");
  const ziele = [...new Set((Array.isArray(m.ziele) ? m.ziele : []).map(String))].filter(zielGueltig).slice(0, 100);
  if (!ziele.length) throw new Error("Bitte wählen, wo die Mitteilung erscheinen soll.");
  // art: Systembenachrichtigung (Standard; ohne Benachrichtigungen zeigt das Board das Fenster) oder gleich das große Fenster
  return { titel: String(m.titel || "").trim().slice(0, 80), html, von, bis, ziele: ziele.includes("alle") ? ["alle"] : ziele, wichtig: m.wichtig !== false, art: m.art === "fenster" ? "fenster" : "benachrichtigung" };
}

/** Abgelaufene Mitteilungen nach einem Tag aus der Datei werfen */
export function meldungenKuerzen(liste, jetzt = Date.now()) {
  return liste.filter((m) => m.bis > jetzt - 864e5).sort((a, b) => a.von - b.von).slice(-200);
}

// ------------------------------------------------------------ Aufteilungen (DammLauncher/aufteilung.json → DammTable)

/** „3 A“ → „3a“, „VSK b“ → „vskb“ (wie Aufteilung.schluessel in DammTable) */
export const klassenSchluessel = (k) => String(k || "").replace(/\s+/g, "").toLowerCase();
export const KLASSE = /^[1-4][a-z]$/;   // die Vorschule wird nie aufgeteilt

/** Aufteilung eines Tages prüfen: { "3a": { stunden: [1, 2], jahrgang: false } } */
export function aufteilungPruefen(klassen) {
  const aus = {};
  for (const [k, w] of Object.entries(klassen || {})) {
    const s = klassenSchluessel(k);
    if (!KLASSE.test(s)) continue;
    const stunden = [...new Set((w?.stunden || []).map(Number).filter((x) => Number.isInteger(x) && x >= 1 && x <= 6))].sort((a, b) => a - b);
    if (stunden.length) aus[s] = { stunden, jahrgang: !!w.jahrgang };
  }
  return aus;
}

/** Tage älter als 14 Tage fallen weg */
export function aufteilungKuerzen(tage, heute) {
  const grenze = new Date(Date.parse(heute + "T12:00:00Z") - 14 * 864e5).toISOString().slice(0, 10);
  return Object.fromEntries(Object.entries(tage || {}).filter(([d, v]) => /^\d{4}-\d{2}-\d{2}$/.test(d) && d >= grenze && v && Object.keys(v).length));
}

/** Klassen für die Aufteilung: die der Boards plus 1a–4c (wie der Aufteilungsplan der Schule), nach Haus gruppiert */
export function aufteilungKlassen(boards) {
  const haus = new Map();
  for (const b of boards) { const k = klassenSchluessel(b.klasse); if (KLASSE.test(k) && !haus.has(k)) haus.set(k, b.haus || ""); }
  for (let j = 1; j <= 4; j++) for (const z of "abc") if (!haus.has(`${j}${z}`)) haus.set(`${j}${z}`, "");
  return [...haus].map(([klasse, h]) => ({ klasse, haus: h })).sort((a, b) => a.klasse.localeCompare(b.klasse, "de", { numeric: true }));
}

// ------------------------------------------------------------ App-Versionen

export const DAMM_PAKET = /^de\.oejendorferdamm\.[a-z]+$/;

/** „dammApps“ aus der nutzung.json: [{ paket, name, version, code }] – nur Damm-Apps */
export function dammAppsAus(liste) {
  return (Array.isArray(liste) ? liste : []).filter((a) => a && DAMM_PAKET.test(a.paket))
    .map((a) => ({ paket: a.paket, name: String(a.name || a.paket).slice(0, 40), version: String(a.version || "").slice(0, 30), code: Number(a.code) || 0 })).slice(0, 30);
}

/** Neueste Versionen laut Damm-F-Droid (index-v1.json): paket → versionName */
export function fdroidVersionen(index) {
  const aus = {};
  for (const [paket, l] of Object.entries(index?.packages || {})) {
    if (!DAMM_PAKET.test(paket) || !Array.isArray(l) || !l.length) continue;
    const neu = l.reduce((m, p) => ((p.versionCode || 0) > (m.versionCode || 0) ? p : m), l[0]);
    if (neu.versionName) aus[paket] = String(neu.versionName);
  }
  return aus;
}
