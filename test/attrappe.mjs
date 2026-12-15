// Nachgebaute Nextcloud (WebDAV im Speicher) mit Beispiel-Boards – für den Durchlauf-Test und die Vorschau-Bilder.
import { createServer } from "node:http";

export function beispielDateien(jetzt = Date.now()) {
  const dateien = new Map();
  const tag = (i) => new Date(jetzt - i * 864e5).toISOString().slice(0, 10);
  const APPS = [["DammBoard", "de.oejendorferdamm.dammboard"], ["ANTON", "com.antonapp.android"], ["DammZeit", "de.oejendorferdamm.dammzeit"], ["YouTube", "com.google.android.youtube"],
    ["Chrome", "com.android.chrome"], ["Lesefuchs", "de.lesefuchs.app"], ["Scratch Jr", "org.scratchjr.android"], ["Zahlenzauberei", "de.zahlen.zauber"]];
  const boards = [["Haus 1", "Board 1a", "1a"], ["Haus 1", "Board 1b", "1b"], ["Haus 2", "Board 2a", "2a"], ["Haus 2", "Board 2b", "2b"], ["Haus 3", "Board 3c", "3c"], ["Haus 4", "Board 4a", "4a"], ["Haus 4", "Board 4b", "4b"]];
  boards.forEach(([haus, board, klasse], bi) => {
    const tage = [];
    for (let i = 13; i >= 0; i--) {
      const d = new Date(jetzt - i * 864e5), wt = d.getUTCDay();
      if (wt === 0 || wt === 6) continue;
      const an = 260 + ((bi * 37 + i * 11) % 140), faktor = 0.35 + ((bi * 13 + i * 7) % 50) / 100;
      const appListe = APPS.filter((_, ai) => (ai + bi + i) % 3 !== 0).map(([name, paket], ai) => ({ name, paket, minuten: Math.round((an * faktor) / (ai + 1.4) / 2.6), starts: 1 + ((ai + i) % 6) }));
      const ea = Date.parse(tag(i) + "T06:" + String(30 + bi * 3).padStart(2, "0") + ":00Z");
      tage.push({ datum: tag(i), anMinuten: an, appMinuten: appListe.reduce((s, a) => s + a.minuten, 0), erstesAn: ea, letztesAus: ea + an * 60_000, appListe });
    }
    dateien.set(`Statistik/${haus}/${board}/nutzung.json`, JSON.stringify({ format: 2, board, kennung: "k" + bi, version: bi === 5 ? "26.12.7" : "26.12.10", erstellt: jetzt - (bi === 6 ? 5 * 864e5 : bi * 40 * 60_000), haus, klasse, tage,
      dammApps: [["DammLauncher", "dammlauncher", bi === 5 ? "26.12.7" : "26.12.11"], ["DammBoard", "dammboard", bi === 2 ? "26.12.7" : "26.12.8"], ["DammTable", "dammtable", "26.12.7.4"], ["DammZeit", "dammzeit", "2.3.0"]]
        .concat(bi % 2 ? [["DammZahlen", "dammzahlen", "0.2.3"]] : []).map(([name, n, version]) => ({ paket: "de.oejendorferdamm." + n, name, version, code: 1 })) }));
  });
  dateien.set("DammLauncher/Alle/sperren.json", JSON.stringify({ format: 1, stand: jetzt - 864e5, regeln: [{ paket: "com.google.android.youtube", name: "YouTube", tage: [1, 2, 3, 4, 5], von: "13:30", bis: "18:00" }] }));
  return dateien;
}

export function attrappe(dateien = beispielDateien(), passwort = "geheim") {
  const ordner = (p) => [...dateien.keys()].some((k) => k.startsWith(p.replace(/\/?$/, "/")));
  return createServer(async (req, res) => {
    if (req.headers.authorization !== "Basic " + Buffer.from("clevertouch:" + passwort).toString("base64")) { res.writeHead(401); return res.end(); }
    const pfad = decodeURIComponent(new URL(req.url, "http://x").pathname).replace(/^\/remote\.php\/dav\/files\/clevertouch\/?/, "").replace(/\/$/, "");
    let body = ""; for await (const t of req) body += t;
    if (req.method === "PROPFIND") {
      if (!ordner(pfad)) { res.writeHead(404); return res.end(); }
      const kinder = new Map();
      for (const k of dateien.keys()) if (k.startsWith(pfad + "/")) { const rest = k.slice(pfad.length + 1).split("/"); kinder.set(rest[0], rest.length > 1); }
      const eintrag = (n, o) => `<d:response><d:href>/remote.php/dav/files/clevertouch/${encodeURIComponent(n)}${o ? "/" : ""}</d:href><d:propstat><d:prop><d:resourcetype>${o ? "<d:collection/>" : ""}</d:resourcetype><d:getlastmodified>Tue, 08 Dec 2026 10:00:00 GMT</d:getlastmodified></d:prop></d:propstat></d:response>`;
      res.writeHead(207, { "Content-Type": "application/xml" });
      return res.end(`<?xml version="1.0"?><d:multistatus xmlns:d="DAV:">${eintrag(pfad, true)}${[...kinder].map(([n, o]) => eintrag(pfad + "/" + n, o)).join("")}</d:multistatus>`);
    }
    if (req.method === "GET") { if (!dateien.has(pfad)) { res.writeHead(404); return res.end(); } res.writeHead(200); return res.end(dateien.get(pfad)); }
    if (req.method === "MKCOL") { res.writeHead(ordner(pfad) ? 405 : 201); return res.end(); }
    if (req.method === "DELETE") { const da = ordner(pfad) || dateien.has(pfad); for (const k of [...dateien.keys()]) if (k === pfad || k.startsWith(pfad + "/")) dateien.delete(k); res.writeHead(da ? 204 : 404); return res.end(); }
    if (req.method === "PUT") { dateien.set(pfad, body); res.writeHead(201); return res.end(); }
    res.writeHead(405); res.end();
  });
}
