// Plenum key vault: AI keys and access codes are kept encrypted in this browser.
// PIN -> PBKDF2-SHA-256 (600,000 rounds, random salt) -> AES-256-GCM key. Only the
// encrypted blob is stored; the PIN and the plain key exist in memory only while unlocked.

const STORE = "plenum.vault.v1";
const TRIES = "plenum.vault.tries";
const ROUNDS = 600000;
const enc = new TextEncoder(), dec = new TextDecoder();
const b64 = u => btoa(String.fromCharCode(...new Uint8Array(u)));
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

let secrets = null;   // plain contents while unlocked
let aesKey = null;    // derived key while unlocked
let idleTimer = null, idleMs = 15 * 60 * 1000, onLock = () => {};

function read(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } }
function write(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } }

async function derive(pin, salt) {
  const base = await crypto.subtle.importKey("raw", enc.encode(pin), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({name: "PBKDF2", salt, iterations: ROUNDS, hash: "SHA-256"}, base,
    {name: "AES-GCM", length: 256}, false, ["encrypt", "decrypt"]);
}

async function seal(obj, key, salt) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({name: "AES-GCM", iv}, key, enc.encode(JSON.stringify(obj)));
  write(STORE, {v: 1, kdf: "PBKDF2-SHA256", rounds: ROUNDS, salt: b64(salt), iv: b64(iv), ct: b64(ct)});
}

export const vault = {
  exists: () => !!read(STORE),
  unlocked: () => secrets !== null,
  get: () => secrets ? structuredClone(secrets) : null,

  // Wait time after wrong PINs: 5 free tries, then 30 s doubling up to 1 hour.
  waitMs() {
    const t = read(TRIES) || {n: 0, at: 0};
    if (t.n < 5) return 0;
    const wait = Math.min(3600e3, 30e3 * 2 ** (t.n - 5));
    return Math.max(0, t.at + wait - Date.now());
  },

  async create(pin, contents) {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    aesKey = await derive(pin, salt);
    secrets = contents || {};
    await seal(secrets, aesKey, salt);
    write(TRIES, {n: 0, at: 0});
    this.touch();
  },

  async unlock(pin) {
    const box = read(STORE);
    if (!box) return false;
    if (this.waitMs() > 0) return false;
    try {
      const salt = unb64(box.salt);
      const key = await derive(pin, salt);
      const pt = await crypto.subtle.decrypt({name: "AES-GCM", iv: unb64(box.iv)}, key, unb64(box.ct));
      secrets = JSON.parse(dec.decode(pt));
      aesKey = key;
      write(TRIES, {n: 0, at: 0});
      this.touch();
      return true;
    } catch (e) {
      const t = read(TRIES) || {n: 0, at: 0};
      write(TRIES, {n: t.n + 1, at: Date.now()});
      return false;
    }
  },

  async save(contents) {
    const box = read(STORE);
    if (!aesKey || !box) throw new Error("locked");
    secrets = contents;
    await seal(secrets, aesKey, unb64(box.salt));
    this.touch();
  },

  async changePin(oldPin, newPin) {
    if (!(await this.unlock(oldPin))) return false;
    await this.create(newPin, secrets);
    return true;
  },

  lock() {
    secrets = null; aesKey = null;
    clearTimeout(idleTimer);
    onLock();
  },

  forget() {
    try { localStorage.removeItem(STORE); localStorage.removeItem(TRIES); } catch (e) {}
    secrets = null; aesKey = null;
    clearTimeout(idleTimer);
  },

  // Auto-lock after a quiet spell.
  onLock(fn) { onLock = fn; },
  setIdle(minutes) { idleMs = minutes * 60 * 1000; this.touch(); },
  touch() {
    clearTimeout(idleTimer);
    if (secrets !== null) idleTimer = setTimeout(() => this.lock(), idleMs);
  }
};
