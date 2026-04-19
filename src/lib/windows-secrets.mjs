import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

import { ensureDir, fileExists } from "./fs-utils.mjs";
import { encryptionKeyFile } from "./paths.mjs";

async function getKey() {
  if (await fileExists(encryptionKeyFile)) {
    return fs.readFile(encryptionKeyFile);
  }

  await ensureDir(path.dirname(encryptionKeyFile));
  const key = crypto.randomBytes(32);
  await fs.writeFile(encryptionKeyFile, key);
  return key;
}

export async function protectSecret(value) {
  const key = await getKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(String(value), "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return JSON.stringify({
    iv: iv.toString("base64"),
    tag: tag.toString("base64"),
    value: ciphertext.toString("base64")
  });
}

export async function unprotectSecret(payload) {
  const key = await getKey();
  const decoded = JSON.parse(payload);
  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    key,
    Buffer.from(decoded.iv, "base64")
  );
  decipher.setAuthTag(Buffer.from(decoded.tag, "base64"));
  const plaintext = Buffer.concat([
    decipher.update(Buffer.from(decoded.value, "base64")),
    decipher.final()
  ]);
  return plaintext.toString("utf8");
}
