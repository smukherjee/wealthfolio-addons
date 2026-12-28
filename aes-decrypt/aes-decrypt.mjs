#!/usr/bin/env node
// AES decrypt utility. Node 18+, no dependencies.
import { createDecipheriv, createHash, createHmac, pbkdf2Sync, timingSafeEqual } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import { parseArgs } from "node:util";

const USAGE = `Usage: aes-decrypt.mjs [options] [file...]     (reads stdin without a file)

AES Crypt files (.aes, stream versions 0-3), detected automatically:
  Each file is written beside itself without ".aes"; existing files are
  skipped. Use -o for another name (one file only) or -o - for stdout.

Password input (OpenSSL "Salted__" format, also produced by CryptoJS):
  -m, --mode    cbc | ctr                     default cbc
  -b, --bits    128 | 192 | 256               default 256
      --kdf     pbkdf2 | evp-sha256 | evp-md5 default pbkdf2
                (CryptoJS and OpenSSL before 1.1.0 use evp-md5)
      --iter    PBKDF2 iterations             default 10000
      --md      PBKDF2 hash                   default sha256
  Password comes from $AES_PASSWORD, otherwise you are prompted.

Raw key input:
      --key     hex key, or set $AES_KEY (32, 48 or 64 hex characters)
      --iv      hex IV; if omitted, taken from the start of the data
  -m, --mode    cbc | ctr | gcm               default cbc
  GCM expects the 16-byte auth tag at the end of the data.
      --aad     GCM additional authenticated data (text)

Common:
  -o, --out     output file (never overwrites), default stdout
      --base64  input is base64 (detected automatically for "U2FsdGVkX1...")
  -h, --help`;

function fail(message) {
  console.error(`aes-decrypt: ${message}`);
  process.exit(1);
}

function hex(value, name) {
  if (!/^([0-9a-f]{2})+$/i.test(value)) fail(`${name} must be hex`);
  return Buffer.from(value, "hex");
}

function askPassword() {
  if (!process.stdin.isTTY) fail("set AES_PASSWORD when the data comes from stdin");
  const silent = new Writable({ write: (_chunk, _enc, done) => done() });
  const rl = createInterface({ input: process.stdin, output: silent, terminal: true });
  // Prompt only once echo is off, so a fast paste is never shown.
  process.stderr.write("Password: ");
  return new Promise((resolve) => {
    rl.on("SIGINT", () => process.exit(130));
    rl.question("", (answer) => {
      rl.close();
      process.stderr.write("\n");
      resolve(answer);
    });
  });
}

function cbc(key, iv, bytes, padded) {
  const decipher = createDecipheriv("aes-256-cbc", key, iv).setAutoPadding(padded);
  return Buffer.concat([decipher.update(bytes), decipher.final()]);
}

function checkHmac(key, parts, expected, message) {
  const hmac = createHmac("sha256", key);
  for (const part of parts) hmac.update(part);
  if (!timingSafeEqual(hmac.digest(), expected)) throw new Error(message);
}

// Key derivation of stream versions 0-2: 8192 rounds of SHA-256.
function legacyKey(password, iv) {
  const bytes = Buffer.from(password, "utf16le");
  let digest = Buffer.concat([iv, Buffer.alloc(16)]);
  for (let i = 0; i < 8192; i += 1) {
    digest = createHash("sha256").update(digest).update(bytes).digest();
  }
  return digest;
}

// https://www.aescrypt.com/aes_file_format.html
function decryptAesCrypt(data, password) {
  const version = data[3];
  let offset = 5;
  const take = (length) => {
    if (offset + length > data.length) throw new Error("file is truncated");
    offset += length;
    return data.subarray(offset - length, offset);
  };

  // Extensions are plain metadata; skip them.
  if (version >= 2) {
    for (let size = take(2).readUInt16BE(); size; size = take(2).readUInt16BE()) take(size);
  }
  let iterations = 0;
  if (version === 3) {
    iterations = take(4).readUInt32BE();
    if (!iterations || iterations > 5_000_000) throw new Error("bad iteration count");
  }
  let iv = take(16);
  let key =
    version === 3 ? pbkdf2Sync(password, iv, iterations, 32, "sha512") : legacyKey(password, iv);

  if (version >= 1) {
    const session = take(48);
    const suffix = version === 3 ? [Buffer.from([version])] : [];
    checkHmac(key, [session, ...suffix], take(32), "wrong password, or damaged header");
    const opened = cbc(key, iv, session, false);
    iv = opened.subarray(0, 16);
    key = opened.subarray(16);
  }

  // Versions 1 and 2 keep "plaintext length mod 16" just before the last HMAC.
  const trailer = version === 1 || version === 2 ? 33 : 32;
  const length = data.length - offset - trailer;
  if (length < 0 || length % 16) throw new Error("file is truncated");
  const body = take(length);
  const modulo = version === 0 ? data[4] : version < 3 ? take(1)[0] : 0;
  const wrong = version === 0 ? "wrong password, or damaged file" : "file is damaged";
  checkHmac(key, [body], take(32), wrong);

  if (version === 3) return cbc(key, iv, body, true);
  const plain = cbc(key, iv, body, false);
  const rest = modulo & 15;
  return rest && length ? plain.subarray(0, length - 16 + rest) : plain;
}

// OpenSSL's EVP_BytesToKey with one iteration.
function evpBytesToKey(password, salt, length, md) {
  let block = Buffer.alloc(0);
  let out = Buffer.alloc(0);
  while (out.length < length) {
    block = createHash(md).update(block).update(password).update(salt).digest();
    out = Buffer.concat([out, block]);
  }
  return out.subarray(0, length);
}

let args;
try {
  args = parseArgs({
    allowPositionals: true,
    options: {
      mode: { type: "string", short: "m", default: "cbc" },
      bits: { type: "string", short: "b", default: "256" },
      kdf: { type: "string", default: "pbkdf2" },
      iter: { type: "string", default: "10000" },
      md: { type: "string", default: "sha256" },
      key: { type: "string" },
      iv: { type: "string" },
      aad: { type: "string" },
      out: { type: "string", short: "o" },
      base64: { type: "boolean", default: false },
      help: { type: "boolean", short: "h", default: false },
    },
  });
} catch (error) {
  fail(error.message);
}

const { values: opt, positionals } = args;
if (opt.help) {
  console.log(USAGE);
  process.exit(0);
}
if (!["cbc", "ctr", "gcm"].includes(opt.mode)) fail("mode must be cbc, ctr or gcm");

function read(file) {
  try {
    return readFileSync(file ?? 0);
  } catch (error) {
    fail(error.message);
  }
}

function isAesCrypt(bytes) {
  return bytes.length > 4 && bytes.toString("latin1", 0, 3) === "AES" && bytes[3] <= 3;
}

function write(file, bytes) {
  writeFileSync(file, bytes, { flag: "wx", mode: 0o600 });
}

let data = read(positionals[0]);

if (isAesCrypt(data)) {
  if (opt.out && opt.out !== "-" && positionals.length > 1) fail("-o takes one input file");
  if (!positionals.length && !opt.out) opt.out = "-";
  const password = process.env.AES_PASSWORD ?? (await askPassword());
  let failed = 0;
  for (const [index, file] of (positionals.length ? positionals : [undefined]).entries()) {
    try {
      const out = opt.out ?? file.replace(/\.aes$/i, "");
      if (out === file) throw new Error('name does not end in ".aes"; use -o');
      if (out !== "-" && existsSync(out)) throw new Error(`${out} already exists`);
      const bytes = index === 0 ? data : readFileSync(file);
      const plain = decryptAesCrypt(bytes, password);
      if (out === "-") process.stdout.write(plain);
      else write(out, plain);
    } catch (error) {
      failed += 1;
      console.error(`aes-decrypt: ${file ?? "stdin"}: ${error.message}`);
    }
  }
  if (positionals.length > 1) {
    console.error(`${positionals.length - failed} decrypted, ${failed} failed or skipped`);
  }
  process.exitCode = failed ? 1 : 0;
} else {
  if (positionals.length > 1) fail("only AES Crypt files can be decrypted in a batch");
  await decryptOther();
}

async function decryptOther() {
  if (opt.base64 || data.subarray(0, 10).toString() === "U2FsdGVkX1") {
    data = Buffer.from(data.toString(), "base64");
  }

  const rawKey = opt.key ?? process.env.AES_KEY;
  let key;
  let iv;

  if (rawKey) {
    key = hex(rawKey, "key");
    if (![16, 24, 32].includes(key.length)) fail("key must be 16, 24 or 32 bytes");
    if (opt.iv) {
      iv = hex(opt.iv, "iv");
    } else {
      const size = opt.mode === "gcm" ? 12 : 16;
      iv = data.subarray(0, size);
      data = data.subarray(size);
    }
  } else {
    if (opt.mode === "gcm") fail("gcm needs --key; OpenSSL's enc format does not support it");
    if (data.subarray(0, 8).toString() !== "Salted__") {
      fail('no "Salted__" header; use --key for raw data, or --base64 if the input is base64');
    }
    const keyLength = Number(opt.bits) / 8;
    if (![16, 24, 32].includes(keyLength)) fail("bits must be 128, 192 or 256");
    const salt = data.subarray(8, 16);
    data = data.subarray(16);
    const password = process.env.AES_PASSWORD ?? (await askPassword());

    let material;
    if (opt.kdf === "pbkdf2") {
      const iterations = Number(opt.iter);
      if (!Number.isInteger(iterations) || iterations < 1) fail("iter must be a positive integer");
      material = pbkdf2Sync(password, salt, iterations, keyLength + 16, opt.md);
    } else if (opt.kdf === "evp-sha256" || opt.kdf === "evp-md5") {
      material = evpBytesToKey(password, salt, keyLength + 16, opt.kdf.slice(4));
    } else {
      fail("kdf must be pbkdf2, evp-sha256 or evp-md5");
    }
    key = material.subarray(0, keyLength);
    iv = material.subarray(keyLength);
  }

  let plain;
  try {
    const decipher = createDecipheriv(`aes-${key.length * 8}-${opt.mode}`, key, iv, {
      ...(opt.mode === "gcm" && { authTagLength: 16 }),
    });
    if (opt.mode === "gcm") {
      decipher.setAuthTag(data.subarray(-16));
      if (opt.aad) decipher.setAAD(Buffer.from(opt.aad));
      data = data.subarray(0, -16);
    }
    plain = Buffer.concat([decipher.update(data), decipher.final()]);
  } catch (error) {
    fail(`decryption failed (wrong password, key or options?): ${error.message}`);
  }

  if (opt.out && opt.out !== "-") {
    try {
      write(opt.out, plain);
    } catch (error) {
      fail(error.message);
    }
  } else {
    process.stdout.write(plain);
  }
}
