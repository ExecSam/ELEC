import test from "node:test";
import assert from "node:assert/strict";

import { normalizeDomain, normalizeDomainList, normalizeNameserverList } from "../src/lib/validators.mjs";

test("normalizeDomain accepts wildcard domains", () => {
  assert.equal(normalizeDomain("*.Example.com"), "*.example.com");
});

test("normalizeDomain rejects invalid values", () => {
  assert.throws(() => normalizeDomain("localhost"), /valid public domain/);
});

test("normalizeDomainList de-duplicates domains", () => {
  assert.deepEqual(normalizeDomainList(["api.example.com", "API.example.com"]), ["api.example.com"]);
});

test("normalizeNameserverList handles CSV input", () => {
  assert.deepEqual(normalizeNameserverList("1.1.1.1:53,8.8.8.8:53"), ["1.1.1.1:53", "8.8.8.8:53"]);
});
