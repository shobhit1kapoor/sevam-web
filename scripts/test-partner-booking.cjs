const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");

// Load the production TypeScript helpers without adding a test runner dependency.
require.extensions[".ts"] = (module, filename) => {
  const source = fs.readFileSync(filename, "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  module._compile(compiled.outputText, filename);
};
const { partnerBookingMetadata, partnerJobTypes, matchPartnerService, confirmedPartnerPrice } = require("../lib/server/jobs/partner-booking.ts");
const { partnerCatalog } = require("../lib/server/jobs/partner_catalog.ts");

test("requires a current positive server price and explicit confirmation", () => {
  assert.equal(confirmedPartnerPrice(500, 500), true);
  for (const current of [null, 0, -1, 501, NaN, Infinity, 500.5]) {
    assert.equal(confirmedPartnerPrice(500, current), false);
  }
});

test("customer catalog labels resolve to canonical partner services", () => {
  assert.deepEqual(matchPartnerService("Plumbing", "Leak Repair"), { type: "PLUMBING", service: "Leak repair" });
  assert.deepEqual(matchPartnerService("Electrician", "Wiring / Rewiring"), { type: "ELECTRICAL", service: "Wiring" });
  assert.equal(matchPartnerService("Unknown", "Leak Repair"), null);
  assert.deepEqual(matchPartnerService("Repairing", "Fridge Repair"), { type: "APPLIANCE_REPAIR", service: "Refrigerator repair" });
  assert.deepEqual(matchPartnerService("Grooming", "Haircut / Hair Styling"), { type: "GROOMING", service: "" });
});

test("every partner service maps to its job type and structured locality", () => {
  assert.deepEqual(Object.keys(partnerJobTypes).sort(), Object.keys(partnerCatalog).sort());
  assert.equal(new Set(Object.values(partnerJobTypes)).size, Object.keys(partnerCatalog).length);
  for (const [category, services] of Object.entries(partnerCatalog)) {
    for (const service of services) {
      assert.deepEqual(partnerBookingMetadata(partnerJobTypes[category], service, " Pune ", " Kothrud "),
        { serviceName: service, city: "Pune", area: "Kothrud" });
    }
  }
});

test("rejects mismatched services and missing or oversized locality", () => {
  for (const args of [
    ["PLUMBING", "Daily cooking", "Pune", "Kothrud"],
    ["PAINTING", "Tap repair", "Pune", "Kothrud"],
    ["PLUMBING", "Tap repair", "", "Kothrud"],
    ["PLUMBING", "Tap repair", "Pune", " "],
    ["PLUMBING", "Tap repair", "x".repeat(121), "Kothrud"],
    ["PLUMBING", "Tap repair", "Pune", "x".repeat(201)],
  ]) assert.equal(partnerBookingMetadata(...args), null);
});
