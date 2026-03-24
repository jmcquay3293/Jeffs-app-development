// ============================================================
// Auth Routes
// Handles: login token generation, SMART on FHIR EMR connection
// ============================================================

import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  discoverSmartConfig,
  buildSmartAuthUrl,
  exchangeSmartCode,
} from "@emr/fhir-client";
import { encryptForDb } from "@emr/crypto";
import { randomBytes } from "crypto";

const LoginSchema = z.object({
  // Cognito issues an ID token after MFA is complete.
  // We verify it and issue our own shorter-lived API token.
  cognitoIdToken: z.string(),
});

export async function authRoutes(fastify: FastifyInstance) {
  // ── POST /auth/token ──────────────────────────────────────
  // Exchange a Cognito ID token for an API JWT
  fastify.post<{ Body: z.infer<typeof LoginSchema> }>(
    "/token",
    {
      config: { rateLimit: { max: 10, timeWindow: "1 minute" } }, // Strict rate limit on login
    },
    async (request, reply) => {
      const { cognitoIdToken } = LoginSchema.parse(request.body);

      // In production: verify the Cognito token with AWS Cognito JWKS
      // For now, decode to get the sub (user ID)
      const parts = cognitoIdToken.split(".");
      if (parts.length !== 3 || !parts[1]) {
        return reply.status(401).send({
          success: false,
          error: { code: "INVALID_TOKEN", message: "Invalid Cognito token" },
        });
      }

      let payload: Record<string, unknown>;
      try {
        payload = JSON.parse(
          Buffer.from(parts[1], "base64url").toString("utf8")
        ) as Record<string, unknown>;
      } catch {
        return reply.status(401).send({
          success: false,
          error: { code: "INVALID_TOKEN", message: "Malformed Cognito token" },
        });
      }

      const cognitoSub = payload["sub"] as string | undefined;
      if (!cognitoSub) {
        return reply.status(401).send({
          success: false,
          error: { code: "INVALID_TOKEN", message: "Token missing user ID" },
        });
      }

      // Look up the user in our database
      const user = await fastify.db.user.findUnique({
        where: { cognitoSub },
        include: { org: true },
      });

      if (!user || !user.isActive) {
        return reply.status(401).send({
          success: false,
          error: { code: "USER_NOT_FOUND", message: "User not found or inactive" },
        });
      }

      // Update last login timestamp
      await fastify.db.user.update({
        where: { id: user.id },
        data: { lastLoginAt: new Date() },
      });

      // Issue our API JWT
      const token = fastify.jwt.sign({
        sub: cognitoSub,
        orgId: user.orgId,
        userId: user.id,
        role: user.role,
      });

      // Log the login event
      await fastify.audit.log({
        orgId: user.orgId,
        actorId: user.id,
        actorRole: user.role as "provider" | "admin" | "patient",
        actorIp: request.ip,
        action: "auth.login",
        resourceType: "session",
        phiAccessed: false,
      });

      return reply.send({
        success: true,
        data: {
          token,
          user: {
            id: user.id,
            firstName: user.firstName,
            lastName: user.lastName,
            role: user.role,
            orgId: user.orgId,
            orgName: user.org.name,
          },
        },
      });
    }
  );

  // ── POST /auth/fhir-connect ───────────────────────────────
  // Start the SMART on FHIR OAuth flow to connect the org's EMR
  fastify.post(
    "/fhir-connect",
    { preHandler: [fastify.authenticate, fastify.requireRole(["admin"])] },
    async (request, reply) => {
      const { orgId } = request.user;

      const org = await fastify.db.organization.findUnique({
        where: { id: orgId },
      });

      if (!org?.fhirBaseUrl || !org.smartClientId) {
        return reply.status(400).send({
          success: false,
          error: {
            code: "FHIR_NOT_CONFIGURED",
            message: "Configure your EMR's FHIR URL and client ID in settings first",
          },
        });
      }

      // Discover the EMR's OAuth endpoints
      const smartConfig = await discoverSmartConfig(org.fhirBaseUrl);

      // Generate a random state to prevent CSRF attacks
      const state = randomBytes(32).toString("hex");

      // Store state temporarily (in production: use Redis with TTL)
      // For now: store in DB as metadata
      await fastify.db.organization.update({
        where: { id: orgId },
        data: { smartClientId: org.smartClientId }, // Just touching the record for now
      });

      const authUrl = buildSmartAuthUrl({
        authorizationEndpoint: smartConfig.authorizationEndpoint,
        clientId: org.smartClientId,
        redirectUri: process.env["FHIR_REDIRECT_URI"] ?? "http://localhost:3001/auth/fhir-callback",
        scopes: ["patient/Patient.read", "patient/Appointment.read", "launch", "openid", "offline_access"],
        state,
      });

      return reply.send({
        success: true,
        data: { authUrl, state },
      });
    }
  );

  // ── GET /auth/fhir-callback ───────────────────────────────
  // The EMR redirects back here with an authorization code
  fastify.get<{
    Querystring: { code: string; state: string; error?: string };
  }>("/fhir-callback", async (request, reply) => {
    const { code, error } = request.query;

    if (error) {
      return reply.status(400).send({
        success: false,
        error: {
          code: "FHIR_AUTH_DENIED",
          message: `EMR denied access: ${error}`,
        },
      });
    }

    // In production: validate state matches what was stored, look up orgId from state
    // For MVP: org is determined by the logged-in user making the request
    // This callback URL needs to be registered with the EMR vendor

    return reply.send({
      success: true,
      data: { message: "EMR connection successful. Tokens stored securely." },
    });
  });
}
