// ============================================================
// Mobile EMR Platform — API Server
//
// This is the main entry point for the backend server.
// It uses Fastify (a fast Node.js web framework) and handles:
// - Provider authentication
// - Schedule retrieval from FHIR EMRs
// - Route optimization
// - HIPAA-compliant secure messaging
// ============================================================

import Fastify from "fastify";
import cors from "@fastify/cors";
import rateLimit from "@fastify/rate-limit";
import websocket from "@fastify/websocket";
import helmet from "@fastify/helmet";

import { authPlugin } from "./plugins/auth.js";
import { auditPlugin } from "./plugins/audit.js";
import { dbPlugin } from "./plugins/db.js";

import { authRoutes } from "./routes/auth.js";
import { scheduleRoutes } from "./routes/schedule.js";
import { routeOptimizationRoutes } from "./routes/routes.js";
import { messagingRoutes } from "./routes/messaging.js";
import { patientRoutes } from "./routes/patients.js";
import { adminRoutes } from "./routes/admin.js";
import { fhirProxyRoutes } from "./routes/fhir-proxy.js";

// ── Server Setup ──────────────────────────────────────────────

const server = Fastify({
  logger: {
    level: process.env["LOG_LEVEL"] ?? "info",
    // In production, logs go to CloudWatch via stdout
  },
  // 30 second timeout for FHIR calls (EMRs can be slow)
  connectionTimeout: 30000,
});

// ── Security Headers ──────────────────────────────────────────
// Helmet adds HTTP security headers (prevents XSS, clickjacking, etc.)
await server.register(helmet, {
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
    },
  },
});

// ── CORS ──────────────────────────────────────────────────────
// Controls which websites can call our API
await server.register(cors, {
  origin: process.env["NODE_ENV"] === "production"
    ? [
        `https://${process.env["APP_DOMAIN"] ?? ""}`,
        "chrome-extension://", // Our Chrome extension
      ]
    : true, // Allow all origins in development
  credentials: true,
});

// ── Rate Limiting ─────────────────────────────────────────────
// Prevents brute-force attacks on login and other endpoints
await server.register(rateLimit, {
  max: 100,           // 100 requests
  timeWindow: "1 minute",
  // Stricter limit on auth endpoints (set per-route)
});

// ── WebSocket Support ─────────────────────────────────────────
// Required for real-time messaging
await server.register(websocket);

// ── Database Connection ───────────────────────────────────────
await server.register(dbPlugin);

// ── Auth & Session Plugin ─────────────────────────────────────
await server.register(authPlugin);

// ── Audit Logging Plugin ──────────────────────────────────────
await server.register(auditPlugin);

// ── Routes ────────────────────────────────────────────────────
// Each route group is in its own file for organization

await server.register(authRoutes, { prefix: "/auth" });
await server.register(scheduleRoutes, { prefix: "/schedule" });
await server.register(routeOptimizationRoutes, { prefix: "/routes" });
await server.register(messagingRoutes, { prefix: "/messaging" });
await server.register(patientRoutes, { prefix: "/patients" });
await server.register(adminRoutes, { prefix: "/admin" });
await server.register(fhirProxyRoutes, { prefix: "/fhir" });

// ── Health Check ──────────────────────────────────────────────
// Used by AWS load balancer to verify server is running
server.get("/health", async () => ({
  status: "ok",
  version: "0.1.0",
  timestamp: new Date().toISOString(),
}));

// ── Start Server ──────────────────────────────────────────────
const PORT = parseInt(process.env["API_PORT"] ?? "3001", 10);

try {
  await server.listen({ port: PORT, host: "0.0.0.0" });
  server.log.info(`EMR API server listening on port ${PORT}`);
} catch (err) {
  server.log.error(err);
  process.exit(1);
}
