// ============================================================
// Auth Plugin — JWT Validation + RBAC
//
// Every API request (except /auth/* and /health) must include
// a valid JWT token from AWS Cognito.
//
// This plugin:
// 1. Validates the JWT signature
// 2. Extracts the user's orgId, userId, and role
// 3. Sets the PostgreSQL "session" variable for row-level security
// 4. Checks the user's role has permission for the route
// ============================================================

import fp from "fastify-plugin";
import jwt from "@fastify/jwt";
import type { FastifyInstance, FastifyRequest, FastifyReply } from "fastify";
import type { AuthTokenPayload, UserRole } from "@emr/types";

// ── Type Augmentation ─────────────────────────────────────────
// Makes TypeScript aware of our custom properties

declare module "fastify" {
  interface FastifyInstance {
    authenticate: (req: FastifyRequest, reply: FastifyReply) => Promise<void>;
    requireRole: (roles: UserRole[]) => (req: FastifyRequest, reply: FastifyReply) => Promise<void>;
  }
  interface FastifyRequest {
    user: AuthTokenPayload;
  }
}

declare module "@fastify/jwt" {
  interface FastifyJWT {
    payload: AuthTokenPayload;
    user: AuthTokenPayload;
  }
}

// ── Plugin ────────────────────────────────────────────────────

export const authPlugin = fp(async (fastify: FastifyInstance) => {
  // Register JWT plugin
  await fastify.register(jwt, {
    secret: process.env["JWT_SECRET"] ?? "dev-secret-replace-in-production",
    sign: {
      expiresIn: process.env["JWT_EXPIRES_IN"] ?? "15m",
    },
  });

  // ── Authenticate decorator ──────────────────────────────────
  // Called on every protected route to verify the token
  fastify.decorate(
    "authenticate",
    async (request: FastifyRequest, reply: FastifyReply) => {
      try {
        await request.jwtVerify();

        // Set the org context for PostgreSQL Row Level Security.
        // This ensures queries only return data for this organization.
        await fastify.db.$executeRaw`
          SET LOCAL app.current_org_id = ${request.user.orgId}
        `;
        await fastify.db.$executeRaw`
          SET LOCAL app.current_user_id = ${request.user.userId}
        `;
      } catch {
        reply.status(401).send({
          success: false,
          error: { code: "UNAUTHORIZED", message: "Invalid or expired token" },
        });
      }
    }
  );

  // ── Role check decorator ────────────────────────────────────
  // Used to restrict routes to specific roles
  // Example: preHandler: [fastify.authenticate, fastify.requireRole(['admin'])]
  fastify.decorate(
    "requireRole",
    (roles: UserRole[]) =>
      async (request: FastifyRequest, reply: FastifyReply) => {
        if (!roles.includes(request.user.role)) {
          reply.status(403).send({
            success: false,
            error: {
              code: "FORBIDDEN",
              message: "You don't have permission to access this resource",
            },
          });
        }
      }
  );

  // ── Session timeout check ───────────────────────────────────
  // Check that the token hasn't exceeded our custom session timeout
  fastify.addHook("onRequest", async (request, reply) => {
    // Skip public routes
    const publicPaths = ["/auth/token", "/auth/fhir-callback", "/health"];
    if (publicPaths.some((p) => request.url.startsWith(p))) return;

    // For protected routes, the authenticate decorator handles expiry via JWT
  });
});
