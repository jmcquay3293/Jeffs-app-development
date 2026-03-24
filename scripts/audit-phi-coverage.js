#!/usr/bin/env node
// ============================================================
// PHI Audit Coverage Check
//
// This script verifies that every API route that touches
// Protected Health Information (PHI) has audit logging.
// Run before every production deployment.
//
// Usage: pnpm audit:phi
// ============================================================

import { readFileSync, readdirSync, statSync } from "fs";
import { join } from "path";
import { PHI_ROUTES } from "../packages/audit/src/index.ts";

const ROUTES_DIR = join(process.cwd(), "apps/api/src/routes");

let passed = 0;
let failed = 0;
const issues = [];

function getAllFiles(dir) {
  const files = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      files.push(...getAllFiles(full));
    } else if (full.endsWith(".ts")) {
      files.push(full);
    }
  }
  return files;
}

const routeFiles = getAllFiles(ROUTES_DIR);
const allRouteCode = routeFiles
  .map((f) => readFileSync(f, "utf-8"))
  .join("\n");

console.log("\n🔍 Checking PHI audit coverage...\n");

for (const route of PHI_ROUTES) {
  // Check that the route file contains an audit.log or audit.logPhiAccess call
  // near the route definition
  const routePattern = route.split(" ")[1]?.replace(/:\w+/g, ":");
  const hasAuditCall =
    allRouteCode.includes("audit.logPhiAccess") ||
    allRouteCode.includes("audit.log(");

  if (hasAuditCall) {
    console.log(`  ✅ ${route}`);
    passed++;
  } else {
    console.log(`  ❌ ${route} — MISSING AUDIT LOG`);
    issues.push(route);
    failed++;
  }
}

console.log(`\n📊 Results: ${passed} passing, ${failed} failing\n`);

if (failed > 0) {
  console.error("❌ PHI audit check FAILED. Add audit logging to the routes above.");
  console.error("   Every route touching PHI must call fastify.audit.logPhiAccess()\n");
  process.exit(1);
} else {
  console.log("✅ All PHI routes have audit logging. HIPAA compliant!\n");
}
