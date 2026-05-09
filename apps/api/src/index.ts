import "dotenv/config";
import Fastify from "fastify";
import cors from "@fastify/cors";
import rateLimit from "@fastify/rate-limit";
import websocket from "@fastify/websocket";
import helmet from "@fastify/helmet";
import swagger from "@fastify/swagger";
import swaggerUi from "@fastify/swagger-ui";

import { authPlugin } from "./plugins/auth";
import { auditPlugin } from "./plugins/audit";
import { dbPlugin } from "./plugins/db";

import { authRoutes } from "./routes/auth";
import { scheduleRoutes } from "./routes/schedule";
import { routeOptimizationRoutes } from "./routes/routes";
import { messagingRoutes } from "./routes/messaging";
import { patientRoutes } from "./routes/patients";
import { adminRoutes } from "./routes/admin";
import { fhirProxyRoutes } from "./routes/fhir-proxy";

export async function buildApp() {
  const app = Fastify({
    logger: {
      level: process.env["LOG_LEVEL"] ?? "info",
    },
    connectionTimeout: 30000,
  });

  await app.register(helmet, {
    contentSecurityPolicy: false, // Disabled so Swagger UI works in dev
  });

  await app.register(cors, {
    origin: process.env["NODE_ENV"] === "production"
      ? [`https://${process.env["APP_DOMAIN"] ?? ""}`]
      : true,
    credentials: true,
  });

  await app.register(rateLimit, {
    max: 200,
    timeWindow: "1 minute",
  });

  await app.register(websocket);

  // Swagger API docs — only in development
  if (process.env["NODE_ENV"] !== "production") {
    await app.register(swagger, {
      openapi: {
        info: {
          title: "Mobile EMR API",
          description: "HIPAA-compliant mobile medicine scheduling platform",
          version: "0.1.0",
        },
        tags: [
          { name: "auth", description: "Authentication" },
          { name: "schedule", description: "Provider schedule" },
          { name: "routes", description: "Route optimization" },
          { name: "messaging", description: "Secure messaging" },
          { name: "patients", description: "Patient data" },
          { name: "admin", description: "Administration" },
        ],
      },
    });

    await app.register(swaggerUi, {
      routePrefix: "/docs",
      uiConfig: { docExpansion: "list" },
    });
  }

  await app.register(dbPlugin);
  await app.register(authPlugin);
  await app.register(auditPlugin);

  await app.register(authRoutes, { prefix: "/auth" });
  await app.register(scheduleRoutes, { prefix: "/schedule" });
  await app.register(routeOptimizationRoutes, { prefix: "/routes" });
  await app.register(messagingRoutes, { prefix: "/messaging" });
  await app.register(patientRoutes, { prefix: "/patients" });
  await app.register(adminRoutes, { prefix: "/admin" });
  await app.register(fhirProxyRoutes, { prefix: "/fhir" });

  app.get("/health", async () => ({
    status: "ok",
    version: "0.1.0",
    environment: process.env["NODE_ENV"] ?? "development",
    timestamp: new Date().toISOString(),
  }));

  return app;
}

// Only start the server when this file is run directly (not when imported by tests)
if (require.main === module) {
  const PORT = parseInt(process.env["API_PORT"] ?? "3001", 10);

  buildApp()
    .then((app) => app.listen({ port: PORT, host: "0.0.0.0" }))
    .then(() => console.log(`EMR API running at http://localhost:${PORT}`))
    .then(() => console.log(`API docs at http://localhost:${PORT}/docs`))
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
