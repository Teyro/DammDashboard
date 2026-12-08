// Passkeys (WebAuthn) ohne Fremdpakete: Registrierung mit attestation "none", Anmeldung über auffindbare Schlüssel.
// Unterstützt ES256 (Apple, Google, Bitwarden …), RS256 (Windows Hello) und Ed25519.
import { createHash, createPublicKey, randomBytes, verify } from "node:crypto";

export const b64u = (b) => Buffer.from(b).toString("base64url");
export const ausB64u = (s) => Buffer.from(String(s || ""), "base64url");
const sha256 = (b) => createHash("sha256").update(b).digest();

/** Minimaler CBOR-Leser (reicht für attestationObject und COSE-Schlüssel) */
export function cbor(buf) {
  let i = 0;
  const lies = () => {
    if (i >= buf.length) throw new Error("CBOR zu kurz");
    const b = buf[i++], art = b >> 5, info = b & 31;
    let n = info;
    if (info === 24) n = buf[i++];
    else if (info === 25) { n = buf.readUInt16BE(i); i += 2; }
    else if (info === 26) { n = buf.readUInt32BE(i); i += 4; }
    else if (info === 27) { n = Number(buf.readBigUInt64BE(i)); i += 8; }
    else if (info > 27) throw new Error("CBOR: unbestimmte Länge wird nicht unterstützt");
    switch (art) {
      case 0: return n;
      case 1: return -1 - n;
      case 2: { const v = buf.subarray(i, i + n); i += n; return v; }
      case 3: { const v = buf.toString("utf8", i, i + n); i += n; return v; }
      case 4: return Array.from({ length: n }, lies);
      case 5: { const m = new Map(); for (let k = 0; k < n; k++) { const key = lies(); m.set(key, lies()); } return m; }
      case 6: return lies(); // Tag: Inhalt
      case 7: return info === 20 ? false : info === 21 ? true : null;
      default: throw new Error("CBOR-Typ " + art);
    }
  };
  return lies();
}

export function authDaten(b) {
  if (b.length < 37) throw new Error("authenticatorData zu kurz");
  const flags = b[32];
  const r = { rpIdHash: b.subarray(0, 32), up: !!(flags & 1), uv: !!(flags & 4), zaehler: b.readUInt32BE(33) };
  if (flags & 64) {
    const len = b.readUInt16BE(53);
    r.credId = b.subarray(55, 55 + len);
    r.cose = cbor(b.subarray(55 + len));
  }
  return r;
}

/** COSE-Schlüssel → { alg, pem } */
export function coseSchluessel(cose) {
  const kty = cose.get(1), alg = cose.get(3), j = (k) => b64u(cose.get(k));
  let jwk;
  if (kty === 2 && alg === -7 && cose.get(-1) === 1) jwk = { kty: "EC", crv: "P-256", x: j(-2), y: j(-3) };
  else if (kty === 3 && alg === -257) jwk = { kty: "RSA", n: j(-1), e: j(-2) };
  else if (kty === 1 && alg === -8 && cose.get(-1) === 6) jwk = { kty: "OKP", crv: "Ed25519", x: j(-2) };
  else throw new Error(`Schlüsseltyp wird nicht unterstützt (kty ${kty}, alg ${alg}).`);
  return { alg, pem: createPublicKey({ key: jwk, format: "jwk" }).export({ type: "spki", format: "pem" }) };
}

function clientDaten(antwort, typ, erwartet) {
  const roh = ausB64u(antwort.clientDataJSON);
  const c = JSON.parse(roh.toString("utf8"));
  if (c.type !== typ) throw new Error("Falscher Vorgang.");
  if (c.challenge !== erwartet.challenge) throw new Error("Anfrage abgelaufen – bitte noch einmal.");
  if (c.origin !== erwartet.origin) throw new Error(`Passkey gehört zu ${c.origin}, erwartet ${erwartet.origin}.`);
  return roh;
}

function rpPruefen(a, rpId) {
  if (!sha256(rpId).equals(Buffer.from(a.rpIdHash))) throw new Error("Passkey gehört zu einer anderen Adresse.");
  if (!a.up) throw new Error("Keine Bestätigung am Gerät.");
}

/** Registrierung prüfen → { id, alg, pem, zaehler } */
export function registrierungPruefen(antwort, erwartet) {
  clientDaten(antwort, "webauthn.create", erwartet);
  const att = cbor(ausB64u(antwort.attestationObject));
  const a = authDaten(Buffer.from(att.get("authData")));
  rpPruefen(a, erwartet.rpId);
  if (!a.credId || !a.cose) throw new Error("Kein Schlüssel in der Antwort.");
  return { id: b64u(a.credId), ...coseSchluessel(a.cose), zaehler: a.zaehler };
}

/** Anmeldung prüfen gegen gespeicherten Schlüssel → neuer Zähler */
export function anmeldungPruefen(antwort, erwartet, schluessel) {
  const roh = clientDaten(antwort, "webauthn.get", erwartet);
  const ad = ausB64u(antwort.authenticatorData);
  const a = authDaten(ad);
  rpPruefen(a, erwartet.rpId);
  const daten = Buffer.concat([ad, sha256(roh)]), sig = ausB64u(antwort.signature);
  const key = createPublicKey(schluessel.pem);
  const ok = schluessel.alg === -7 ? verify("sha256", daten, { key, dsaEncoding: "der" }, sig)
    : schluessel.alg === -257 ? verify("sha256", daten, key, sig)
    : verify(null, daten, key, sig);
  if (!ok) throw new Error("Unterschrift des Passkeys stimmt nicht.");
  if (a.zaehler && schluessel.zaehler && a.zaehler <= schluessel.zaehler) throw new Error("Passkey-Zähler passt nicht (Kopie?).");
  return a.zaehler;
}

/** Einmal-Herausforderungen, 5 Minuten gültig */
export class Herausforderungen {
  constructor() { this.offen = new Map(); }
  neu(daten) {
    const c = b64u(randomBytes(32));
    this.offen.set(c, { ...daten, bis: Date.now() + 5 * 60_000 });
    for (const [k, v] of this.offen) if (v.bis < Date.now()) this.offen.delete(k);
    return c;
  }
  /** aus clientDataJSON die Herausforderung holen und verbrauchen */
  nimm(antwort) {
    let c;
    try { c = JSON.parse(ausB64u(antwort?.clientDataJSON).toString("utf8")).challenge; } catch { return null; }
    const d = this.offen.get(c);
    this.offen.delete(c);
    return d && d.bis > Date.now() ? { ...d, challenge: c } : null;
  }
}
