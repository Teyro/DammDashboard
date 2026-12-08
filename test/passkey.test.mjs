import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, sign, randomBytes } from "node:crypto";
import { registrierungPruefen, anmeldungPruefen, cbor, b64u, Herausforderungen } from "../lib/passkey.mjs";

const RP = "dashboard.example.de", ORIGIN = "https://dashboard.example.de";
const sha = (b) => createHash("sha256").update(b).digest();

// kleiner CBOR-Schreiber nur für den Test
function enc(v) {
  const kopf = (art, n) => n < 24 ? Buffer.from([(art << 5) | n]) : n < 256 ? Buffer.from([(art << 5) | 24, n]) : Buffer.from([(art << 5) | 25, n >> 8, n & 255]);
  if (typeof v === "number") return v >= 0 ? kopf(0, v) : kopf(1, -1 - v);
  if (Buffer.isBuffer(v)) return Buffer.concat([kopf(2, v.length), v]);
  if (typeof v === "string") { const b = Buffer.from(v); return Buffer.concat([kopf(3, b.length), b]); }
  if (v instanceof Map) return Buffer.concat([kopf(5, v.size), ...[...v].flatMap(([k, w]) => [enc(k), enc(w)])]);
  throw new Error("typ");
}

function authData(flags, zaehler, credId, cose) {
  const z = Buffer.alloc(4); z.writeUInt32BE(zaehler);
  const teile = [sha(RP), Buffer.from([flags]), z];
  if (credId) { const l = Buffer.alloc(2); l.writeUInt16BE(credId.length); teile.push(Buffer.alloc(16), l, credId, enc(cose)); }
  return Buffer.concat(teile);
}

function geraet(art = "ec") {
  const { publicKey, privateKey } = art === "ec" ? generateKeyPairSync("ec", { namedCurve: "P-256" }) : art === "rsa" ? generateKeyPairSync("rsa", { modulusLength: 2048 }) : generateKeyPairSync("ed25519");
  const j = publicKey.export({ format: "jwk" }), b = (s) => Buffer.from(s, "base64url");
  const cose = art === "ec" ? new Map([[1, 2], [3, -7], [-1, 1], [-2, b(j.x)], [-3, b(j.y)]])
    : art === "rsa" ? new Map([[1, 3], [3, -257], [-1, b(j.n)], [-2, b(j.e)]])
    : new Map([[1, 1], [3, -8], [-1, 6], [-2, b(j.x)]]);
  const credId = randomBytes(16);
  return {
    registrieren(challenge, origin = ORIGIN) {
      const cd = Buffer.from(JSON.stringify({ type: "webauthn.create", challenge, origin }));
      const att = enc(new Map([["fmt", "none"], ["attStmt", new Map()], ["authData", authData(0x45, 0, credId, cose)]]));
      return { id: b64u(credId), clientDataJSON: b64u(cd), attestationObject: b64u(att) };
    },
    anmelden(challenge, zaehler = 1) {
      const cd = Buffer.from(JSON.stringify({ type: "webauthn.get", challenge, origin: ORIGIN }));
      const ad = authData(0x05, zaehler);
      const daten = Buffer.concat([ad, sha(cd)]);
      const sig = art === "ec" ? sign("sha256", daten, { key: privateKey, dsaEncoding: "der" }) : art === "rsa" ? sign("sha256", daten, privateKey) : sign(null, daten, privateKey);
      return { id: b64u(credId), clientDataJSON: b64u(cd), authenticatorData: b64u(ad), signature: b64u(sig) };
    },
  };
}

for (const art of ["ec", "rsa", "ed25519"]) {
  test(`Passkey ${art}: registrieren und anmelden`, () => {
    const g = geraet(art), c = "abc", erw = { challenge: c, origin: ORIGIN, rpId: RP };
    const s = registrierungPruefen(g.registrieren(c), erw);
    assert.equal(s.alg, art === "ec" ? -7 : art === "rsa" ? -257 : -8);
    assert.equal(anmeldungPruefen(g.anmelden(c, 5), erw, s), 5);
  });
}

test("Passkey: falsche Herkunft, falsche Herausforderung, fremde Unterschrift, alter Zähler", () => {
  const g = geraet(), erw = { challenge: "x", origin: ORIGIN, rpId: RP };
  assert.throws(() => registrierungPruefen(g.registrieren("x", "https://boese.de"), erw), /gehört zu/);
  assert.throws(() => registrierungPruefen(g.registrieren("y"), erw), /abgelaufen/);
  const s = registrierungPruefen(g.registrieren("x"), erw);
  assert.throws(() => anmeldungPruefen(geraet().anmelden("x"), erw, s), /Unterschrift/);
  assert.throws(() => anmeldungPruefen(g.anmelden("x", 3), erw, { ...s, zaehler: 7 }), /Zähler/);
  assert.throws(() => anmeldungPruefen(g.anmelden("x"), { ...erw, rpId: "andere.de" }, s), /anderen Adresse/);
});

test("Herausforderungen nur einmal gültig", () => {
  const h = new Herausforderungen();
  const c = h.neu({ zweck: "anmelden" });
  const antwort = { clientDataJSON: b64u(Buffer.from(JSON.stringify({ challenge: c }))) };
  assert.equal(h.nimm(antwort).zweck, "anmelden");
  assert.equal(h.nimm(antwort), null);
});

test("CBOR liest Zahlen, Texte, Listen", () => {
  assert.deepEqual(cbor(Buffer.from([0x83, 0x01, 0x20, 0x61, 0x61])), [1, -1, "a"]);
});
