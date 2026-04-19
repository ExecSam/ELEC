import test from "node:test";
import assert from "node:assert/strict";

import { commonProviderCatalog, findProviderTemplate } from "../src/lib/provider-catalog.mjs";

test("provider catalog exposes common providers", () => {
  assert.ok(commonProviderCatalog.length >= 5);
  assert.equal(findProviderTemplate("cloudflare")?.code, "cloudflare");
});
