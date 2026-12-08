// Einmalig: Launcher-Symbole der Damm-Apps (Android-Vektoren, adaptive Icons) → public/damm/<paket>.svg
// node werkzeuge/damm-symbole.mjs /workspace   (Ordner mit den App-Repos daneben)
import { readFileSync, writeFileSync, existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

const basis = process.argv[2] || "..";
const APPS = { dammtafel: "dammboard", dammzeit: "dammzeit", dammlauncher: "dammlauncher", dammzahlen: "dammzahlen", dammkeyboard: "dammkeyboard", dammblitz: "dammblitz", "dammapp-android": "dammapp", dammtable: "dammtable" };
const attr = (s, n) => (s.match(new RegExp(`android:${n}="([^"]*)"`)) || [])[1];
const farbe = (c) => { if (!c) return null; const m = c.match(/^#([0-9a-f]{8})$/i); return m ? { f: "#" + m[1].slice(2), a: parseInt(m[1].slice(0, 2), 16) / 255 } : { f: c, a: 1 }; };

for (const [repo, kurz] of Object.entries(APPS)) {
  const res = join(basis, repo, "app/src/main/res");
  const farben = {};
  for (const d of readdirSync(res).filter((d) => d.startsWith("values"))) for (const f of readdirSync(join(res, d)))
    for (const [, n, w] of readFileSync(join(res, d, f), "utf8").matchAll(/<color name="([^"]+)">([^<]+)</g)) farben[n] ??= w.trim();
  const icon = readFileSync(join(res, "mipmap-anydpi-v26/ic_launcher.xml"), "utf8");
  const ref = (art) => (icon.match(new RegExp(`<${art} android:drawable="@(color|drawable)/([^"]+)"`)) || []).slice(1);
  const ebene = ([typ, name]) => {
    if (typ === "color") return `<rect width="108" height="108" fill="${farbe(farben[name]).f}"/>`;
    const xml = join(res, "drawable", name + ".xml"), png = join(res, "drawable-nodpi", name + ".png");
    if (existsSync(xml)) {
      const v = readFileSync(xml, "utf8"), vw = +attr(v, "viewportWidth"), vh = +attr(v, "viewportHeight");
      const pfade = [...v.matchAll(/<path\b[^>]*>/g)].map(([p]) => {
        const fill = farbe(attr(p, "fillColor")), stroke = farbe(attr(p, "strokeColor"));
        let a = `d="${attr(p, "pathData")}" fill="${fill ? fill.f : "none"}"`;
        if (fill && fill.a < 1) a += ` fill-opacity="${fill.a.toFixed(3)}"`;
        if (attr(p, "fillAlpha")) a += ` fill-opacity="${attr(p, "fillAlpha")}"`;
        if (attr(p, "fillType") === "evenOdd") a += ` fill-rule="evenodd"`;
        if (stroke) a += ` stroke="${stroke.f}" stroke-width="${attr(p, "strokeWidth") || 1}"` + (stroke.a < 1 ? ` stroke-opacity="${stroke.a.toFixed(3)}"` : "");
        if (attr(p, "strokeLineCap")) a += ` stroke-linecap="${attr(p, "strokeLineCap")}"`;
        if (attr(p, "strokeLineJoin")) a += ` stroke-linejoin="${attr(p, "strokeLineJoin")}"`;
        return `<path ${a}/>`;
      });
      if (/<group|<clip-path|aapt:attr|gradient/.test(v)) console.warn("WARNUNG", repo, name, "nutzt group/clip/gradient – nicht umgesetzt");
      return `<g transform="scale(${108 / vw} ${108 / vh})">${pfade.join("")}</g>`;
    }
    if (existsSync(png)) return `<image width="108" height="108" href="data:image/png;base64,${readFileSync(png).toString("base64")}"/>`;
    throw new Error(repo + ": " + name + " nicht gefunden");
  };
  // sichtbarer Teil eines adaptiven Symbols = mittlere 72 von 108; runde Ecken wie ein Launcher-Symbol
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="18 18 72 72" width="128" height="128"><clipPath id="k"><rect x="18" y="18" width="72" height="72" rx="16"/></clipPath><g clip-path="url(#k)">${ebene(ref("background"))}${ebene(ref("foreground"))}</g></svg>`;
  writeFileSync(new URL(`../public/damm/de.oejendorferdamm.${kurz}.svg`, import.meta.url), svg);
  console.log(kurz, svg.length);
}
