import assert from "node:assert/strict";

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

checks.forEach((check, index) => {
  check();
  console.log(`check ${index + 1} ok`);
});

console.log(`All ${checks.length} checks passed.`);
