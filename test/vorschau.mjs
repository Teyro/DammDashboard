// Bildschirmfotos der Oberfläche mit Beispieldaten (läuft in GitHub Actions mit Chrome; Chrome-DevTools-Protokoll ohne Fremdpakete).
// node test/vorschau.mjs <chrome-pfad> <zielordner>
import { spawn } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { attrappe } from "./attrappe.mjs";

const [chrome = "google-chrome", ziel = "vorschau"] = process.argv.slice(2);
mkdirSync(ziel, { recursive: true });
const nc = attrappe();
await new Promise((r) => nc.listen(0, r));
const PORT = 18555;
const srv = spawn(process.execPath, ["server.mjs"], { stdio: "pipe", env: { ...process.env, PORT: String(PORT), DATEN: mkdtempSync(join(tmpdir(), "dd-")), ERSTES_PASSWORT: "startpasswort",
  NEXTCLOUD_SERVER: `http://127.0.0.1:${nc.address().port}`, NEXTCLOUD_BENUTZER: "clevertouch", NEXTCLOUD_PASSWORT: "geheim" } });
srv.stderr.pipe(process.stderr);
await new Promise((r) => srv.stdout.on("data", (d) => String(d).includes("läuft") && r()));
const basis = `http://127.0.0.1:${PORT}`;
const login = await fetch(basis + "/api/login", { method: "POST", headers: { "X-Dashboard": "1", "Content-Type": "application/json" }, body: JSON.stringify({ benutzer: "admin", passwort: "startpasswort" }) });
const token = login.headers.get("set-cookie").split(";")[0].split("=")[1];

const br = spawn(chrome, ["--headless=new", "--remote-debugging-port=9333", "--no-first-run", "--hide-scrollbars", "--lang=de-DE", "--user-data-dir=" + mkdtempSync(join(tmpdir(), "chr-")), "about:blank"], { stdio: "ignore" });
let ws;
for (let i = 0; i < 50 && !ws; i++) {
  try { const l = await (await fetch("http://127.0.0.1:9333/json/list")).json(); ws = l.find((x) => x.type === "page")?.webSocketDebuggerUrl; } catch { await new Promise((r) => setTimeout(r, 200)); }
}
const sock = new WebSocket(ws);
await new Promise((r) => sock.addEventListener("open", r));
let nr = 0;
const warten = new Map();
sock.addEventListener("message", (e) => { const m = JSON.parse(e.data); if (m.id && warten.has(m.id)) { warten.get(m.id)(m); warten.delete(m.id); } });
const cdp = (method, params = {}) => new Promise((r) => { const id = ++nr; warten.set(id, r); sock.send(JSON.stringify({ id, method, params })); });
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

await cdp("Page.enable");
await cdp("Network.enable");
async function foto(name, hash, { breite = 1400, dunkel = false, mitKeks = true } = {}) {
  await cdp("Network.clearBrowserCookies");
  if (mitKeks) await cdp("Network.setCookie", { name: "dd_sitzung", value: token, url: basis });
  await cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: dunkel ? "dark" : "light" }] });
  await cdp("Emulation.setDeviceMetricsOverride", { width: breite, height: 900, deviceScaleFactor: breite < 600 ? 2 : 1, mobile: breite < 600 });
  await cdp("Page.navigate", { url: `${basis}/?bild=${name}#${hash}` }); // eigene URL je Foto: sonst nur Hash-Wechsel ohne Neuladen
  await pause(3500);
  const { result } = await cdp("Page.getLayoutMetrics");
  const hoehe = Math.min(4000, Math.ceil(result.cssContentSize.height));
  await cdp("Emulation.setDeviceMetricsOverride", { width: breite, height: hoehe, deviceScaleFactor: breite < 600 ? 2 : 1, mobile: breite < 600 });
  await pause(600);
  const bild = await cdp("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
  writeFileSync(join(ziel, name + ".png"), Buffer.from(bild.result.data, "base64"));
  console.log("Foto", name, hoehe);
}

await foto("01-anmeldung", "", { breite: 1100, mitKeks: false });
await foto("02-uebersicht", "uebersicht");
await foto("03-haeuser", "haeuser");
await foto("03-boards", "boards");
await foto("04-board", "board/3");
await foto("05-apps", "apps");
await foto("06-app", "app/1");
await foto("07-sperren", "sperren");
await foto("07a-versionen", "versionen");
await foto("07b-mitteilungen", "meldungen");
await foto("07c-aufteilung", "aufteilung");
await foto("08-einstellungen", "einstellungen");
await foto("09-nextcloud", "einstellungen/nextcloud");
await foto("10-handy", "uebersicht", { breite: 390 });
await foto("10-handy-haeuser", "haeuser", { breite: 390 });
await foto("11-dunkel", "uebersicht", { dunkel: true });
sock.close(); br.kill(); srv.kill(); nc.close();
process.exit(0);
