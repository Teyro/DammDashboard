// WebDAV-Zugriff auf die Nextcloud (Lesen der Statistik, Lesen/Schreiben der App-Sperren).
export function davAdresse(server, benutzer) {
  let s = String(server || "").trim().replace(/\/+$/, "");
  if (!s) throw new Error("Kein Nextcloud-Server eingetragen.");
  if (!/^https?:\/\//.test(s)) s = "https://" + s;
  if (s.includes("/remote.php/")) return s;
  return s.replace(/\/index\.php.*$/, "") + "/remote.php/dav/files/" + encodeURIComponent(benutzer);
}

const enc = (p) => p.split("/").filter(Boolean).map(encodeURIComponent).join("/");

export class Nextcloud {
  /** benutzerId = Benutzer im WebDAV-Pfad, falls anders als der Anmeldename (Schuldock); wurzel = gemeinsamer Datenordner, unter dem alle Pfade liegen */
  constructor({ server, benutzer, passwort, benutzerId = "", wurzel = "" }) {
    if (!benutzer || !passwort) throw new Error("Nextcloud-Benutzer oder -Passwort fehlt.");
    this.basis = [davAdresse(server, benutzerId || benutzer), enc(wurzel)].filter(Boolean).join("/");
    this.auth = "Basic " + Buffer.from(`${benutzer}:${passwort}`).toString("base64");
  }

  async anfrage(methode, pfad, { kopf = {}, body } = {}) {
    const a = await fetch(`${this.basis}/${enc(pfad)}`, { method: methode, headers: { Authorization: this.auth, ...kopf }, body, signal: AbortSignal.timeout(20_000) });
    if (a.status === 401) throw new Error("Nextcloud lehnt die Anmeldung ab – Benutzer/App-Passwort prüfen.");
    return a;
  }

  /** Inhalt eines Ordners → [{ name, ordner, geaendert }] oder null, wenn es ihn nicht gibt */
  async liste(pfad) {
    const a = await this.anfrage("PROPFIND", pfad.replace(/\/?$/, "/"), { kopf: { Depth: "1", "Content-Type": "application/xml" },
      body: '<?xml version="1.0"?><d:propfind xmlns:d="DAV:"><d:prop><d:resourcetype/><d:getlastmodified/></d:prop></d:propfind>' });
    if (a.status === 404) return null;
    if (a.status !== 207) throw new Error(`Ordner „${pfad}“: HTTP ${a.status}`);
    const xml = await a.text();
    const eintraege = [...xml.matchAll(/<d:response>([\s\S]*?)<\/d:response>/gi)].map((m) => {
      const href = decodeURIComponent((m[1].match(/<d:href>([^<]*)<\/d:href>/i) || [])[1] || "");
      const zeit = (m[1].match(/<d:getlastmodified>([^<]*)</i) || [])[1];
      return { name: href.replace(/\/$/, "").split("/").pop(), ordner: /<d:collection\s*\/>/i.test(m[1]), geaendert: zeit ? Date.parse(zeit) : 0 };
    });
    return eintraege.slice(1);
  }

  async lies(pfad) {
    const a = await this.anfrage("GET", pfad);
    if (a.status === 404) return null;
    if (!a.ok) throw new Error(`„${pfad}“: HTTP ${a.status}`);
    return a.text();
  }

  /** Datei oder Ordner löschen; fehlt er schon, ist das auch recht */
  async loesche(pfad) {
    const a = await this.anfrage("DELETE", pfad);
    if (![200, 204, 404].includes(a.status)) throw new Error(`Löschen „${pfad}“: HTTP ${a.status}`);
  }

  async schreib(pfad, text, typ = "application/json") {
    const teile = pfad.split("/").filter(Boolean);
    for (let i = 1; i < teile.length; i++) {
      const m = await this.anfrage("MKCOL", teile.slice(0, i).join("/") + "/");
      if (![201, 405].includes(m.status)) throw new Error(`Ordner „${teile.slice(0, i).join("/")}“: HTTP ${m.status}`);
    }
    const a = await this.anfrage("PUT", pfad, { kopf: { "Content-Type": typ }, body: text });
    if (![200, 201, 204].includes(a.status)) throw new Error(`Speichern „${pfad}“: HTTP ${a.status}`);
  }
}
