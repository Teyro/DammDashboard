// Benutzer (alle mit denselben Rechten), Passwörter (scrypt), Sitzungen und Anmelde-Bremse.
import { randomBytes, scryptSync, timingSafeEqual, randomUUID, createHash } from "node:crypto";

const SITZUNG_TAGE = 30;

export function passwortHash(pw) {
  const salz = randomBytes(16);
  return `scrypt$${salz.toString("base64")}$${scryptSync(pw, salz, 32).toString("base64")}`;
}

export function passwortPruefen(pw, hash) {
  const [art, salz, wert] = String(hash || "").split("$");
  if (art !== "scrypt" || !salz || !wert) return false;
  const a = scryptSync(String(pw), Buffer.from(salz, "base64"), 32), b = Buffer.from(wert, "base64");
  return a.length === b.length && timingSafeEqual(a, b);
}

const ATTRAPPE = passwortHash(randomBytes(12).toString("hex"));
const sha = (t) => createHash("sha256").update(t).digest("hex");

export function pruefeBenutzername(b) {
  if (!/^[a-zA-Z0-9._-]{2,32}$/.test(b || "")) throw new Fehler("Benutzername: 2–32 Zeichen, nur Buchstaben, Ziffern, Punkt, Strich.");
}
export function pruefePasswort(pw) {
  if (typeof pw !== "string" || pw.length < 8) throw new Fehler("Das Passwort braucht mindestens 8 Zeichen.");
  if (pw.length > 200) throw new Fehler("Das Passwort ist zu lang.");
}

export class Fehler extends Error {
  constructor(text, status = 400) { super(text); this.status = status; }
}

export class Konten {
  constructor(speicher) {
    this.sp = speicher;
    this.daten = speicher.lies("benutzer.json", { benutzer: [] });
    this.sitzungen = speicher.lies("sitzungen.json", {});
    this.bremse = new Map();
  }

  speichern() { this.sp.schreib("benutzer.json", this.daten); }
  sitzungenSpeichern() { this.sp.schreib("sitzungen.json", this.sitzungen); }

  get alle() { return this.daten.benutzer; }
  nachId(id) { return this.alle.find((b) => b.id === id); }
  nachName(name) { return this.alle.find((b) => b.benutzer.toLowerCase() === String(name || "").trim().toLowerCase()); }

  /** Beim ersten Start: einen Benutzer anlegen, damit man überhaupt hineinkommt. Liefert das Passwort, falls erzeugt. */
  ersterStart(benutzer = "admin", passwort = "") {
    if (this.alle.length) return null;
    const pw = passwort || randomBytes(9).toString("base64url");
    this.anlegen({ benutzer, name: "Verwaltung", passwort: pw });
    return passwort ? null : pw;
  }

  /** Verwaltung darf alles; „vplan“ (Vertretungsplan) sieht nur die Aufteilung */
  verwaltungUebrig(ohne) { return this.alle.some((b) => b.id !== ohne && b.rolle !== "vplan"); }

  anlegen({ benutzer, name, passwort, rolle }) {
    benutzer = String(benutzer || "").trim();
    pruefeBenutzername(benutzer);
    pruefePasswort(passwort);
    if (this.nachName(benutzer)) throw new Fehler("Diesen Benutzernamen gibt es schon.");
    const b = { id: randomUUID(), benutzer, name: String(name || benutzer).trim().slice(0, 60) || benutzer, hash: passwortHash(passwort), rolle: rolle === "vplan" ? "vplan" : "verwaltung", passkeys: [], erstellt: Date.now(), zuletzt: 0 };
    this.alle.push(b);
    this.speichern();
    return b;
  }

  aendern(id, { name, benutzer, rolle }) {
    const b = this.nachId(id);
    if (!b) throw new Fehler("Benutzer nicht gefunden.", 404);
    if (rolle !== undefined) {
      const neu = rolle === "vplan" ? "vplan" : "verwaltung";
      if (neu === "vplan" && !this.verwaltungUebrig(id)) throw new Fehler("Mindestens ein Benutzer muss zur Verwaltung gehören.");
      b.rolle = neu;
    }
    if (benutzer !== undefined && benutzer.trim() !== b.benutzer) {
      pruefeBenutzername(benutzer.trim());
      if (this.nachName(benutzer)) throw new Fehler("Diesen Benutzernamen gibt es schon.");
      b.benutzer = benutzer.trim();
    }
    if (name !== undefined) b.name = String(name).trim().slice(0, 60) || b.benutzer;
    this.speichern();
    return b;
  }

  passwortSetzen(id, neu) {
    const b = this.nachId(id);
    if (!b) throw new Fehler("Benutzer nicht gefunden.", 404);
    pruefePasswort(neu);
    b.hash = passwortHash(neu);
    this.speichern();
    this.abmeldenAlle(id);
  }

  loeschen(id) {
    if (this.alle.length <= 1) throw new Fehler("Der letzte Benutzer kann nicht gelöscht werden.");
    if (this.nachId(id)?.rolle !== "vplan" && !this.verwaltungUebrig(id)) throw new Fehler("Mindestens ein Benutzer muss zur Verwaltung gehören.");
    const i = this.alle.findIndex((b) => b.id === id);
    if (i < 0) throw new Fehler("Benutzer nicht gefunden.", 404);
    this.alle.splice(i, 1);
    this.speichern();
    this.abmeldenAlle(id);
  }

  /** Anmeldung mit Benutzername + Passwort; null bei falschen Daten (gleiche Laufzeit wie bei Treffer) */
  anmelden(name, pw) {
    const b = this.nachName(name);
    const ok = passwortPruefen(pw, b ? b.hash : ATTRAPPE);
    return ok && b ? b : null;
  }

  // ------------------------------------------------------------ Bremse gegen Passwort-Raten
  gebremst(schluessel) {
    const e = this.bremse.get(schluessel);
    return e && e.n >= 8 && Date.now() - e.ab < 15 * 60_000;
  }
  fehlversuch(schluessel) {
    const e = this.bremse.get(schluessel);
    if (!e || Date.now() - e.ab > 15 * 60_000) this.bremse.set(schluessel, { n: 1, ab: Date.now() });
    else e.n++;
  }
  erfolg(schluessel) { this.bremse.delete(schluessel); }

  // ------------------------------------------------------------ Sitzungen (gespeichert wird nur der Hash des Tokens)
  sitzungStarten(b) {
    const token = randomBytes(32).toString("base64url");
    this.sitzungen[sha(token)] = { id: b.id, bis: Date.now() + SITZUNG_TAGE * 864e5 };
    b.zuletzt = Date.now();
    this.speichern();
    this.aufraeumen();
    this.sitzungenSpeichern();
    return token;
  }

  sitzung(token) {
    if (!token) return null;
    const s = this.sitzungen[sha(token)];
    if (!s || s.bis < Date.now()) return null;
    const b = this.nachId(s.id);
    if (!b) return null;
    // verlängern, aber höchstens einmal am Tag schreiben
    if (s.bis - Date.now() < (SITZUNG_TAGE - 1) * 864e5) { s.bis = Date.now() + SITZUNG_TAGE * 864e5; this.sitzungenSpeichern(); }
    return b;
  }

  abmelden(token) {
    if (token && delete this.sitzungen[sha(token)]) this.sitzungenSpeichern();
  }

  abmeldenAlle(id) {
    for (const [k, s] of Object.entries(this.sitzungen)) if (s.id === id) delete this.sitzungen[k];
    this.sitzungenSpeichern();
  }

  aufraeumen() {
    for (const [k, s] of Object.entries(this.sitzungen)) if (s.bis < Date.now()) delete this.sitzungen[k];
  }

  /** Für die Oberfläche: nie Hash oder Schlüssel herausgeben */
  oeffentlich(b) {
    return { id: b.id, benutzer: b.benutzer, name: b.name, rolle: b.rolle === "vplan" ? "vplan" : "verwaltung", erstellt: b.erstellt, zuletzt: b.zuletzt,
      passkeys: b.passkeys.map((p) => ({ id: p.id, name: p.name, erstellt: p.erstellt, zuletzt: p.zuletzt })) };
  }
}
