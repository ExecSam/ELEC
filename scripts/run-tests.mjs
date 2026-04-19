import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { emptyDir } from "../src/lib/fs-utils.mjs";
import { commonProviderCatalog, findProviderTemplate } from "../src/lib/provider-catalog.mjs";
import { normalizeDomain, normalizeDomainList, normalizeNameserverList } from "../src/lib/validators.mjs";

const checks = [];

checks.push(() => {
  assert.equal(normalizeDomain("*.Example.com"), "*.example.com");
});

checks.push(() => {
  assert.throws(() => normalizeDomain("localhost"), /valid public domain/);
});

checks.push(() => {
  assert.deepEqual(normalizeDomainList(["api.example.com", "API.example.com"]), ["api.example.com"]);
});

checks.push(() => {
  assert.deepEqual(normalizeNameserverList("1.1.1.1:53,8.8.8.8:53"), ["1.1.1.1:53", "8.8.8.8:53"]);
});

checks.push(() => {
  assert.ok(commonProviderCatalog.length >= 5);
  assert.equal(findProviderTemplate("cloudflare")?.code, "cloudflare");
});

checks.push(async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "elec-empty-dir-"));
  const nested = path.join(root, "nested");
  await fs.mkdir(nested, { recursive: true });
  await fs.writeFile(path.join(root, "one.txt"), "1", "utf8");
  await fs.writeFile(path.join(nested, "two.txt"), "2", "utf8");

  await emptyDir(root);

  const remaining = await fs.readdir(root);
  assert.deepEqual(remaining, []);
  await fs.rm(root, { recursive: true, force: true });
});

for (const [index, check] of checks.entries()) {
  await check();
  console.log(`check ${index + 1} ok`);
}

console.log(`All ${checks.length} checks passed.`);
