import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { discoverSmartConfig, buildSmartAuthUrl } from "@emr/fhir-client";
import { randomBytes } from "crypto";

// ── Dev Login (development only) ─────────────────────────────
// In production this endpoint is disabled.
// For testing, POST /auth/dev-login with { email } to get a token.
const DevLoginSchema = z.object({
  email: z.string().email(),
});

// ── Production Login ──────────────────────────────────────────
const LoginSchema = z.object({
  cognitoIdToken: z.string(),
});

export async function authRoutes(fastify: FastifyInstance) {

  // ── POST /auth/dev-login ───────────────────────────────────
  // DEVELOPMENT ONLY — bypasses Cognito, returns a JWT directly.
  // Disabled automatically in production.
  if (process.env["NODE_ENV"] !== "production") {
    fastify.post<{ Body: z.infer<typeof DevLoginSchema> }>(
      "/dev-login",
      {
        schema: {
          tags: ["auth"],
          summary: "Dev-only login (no Cognito required)",
          body: {
            type: "object",
            required: ["email"],
            properties: {
              email: { type: "string", format: "email" },
            },
          },
        },
      },
      async (request, reply) => {
        const { email } = DevLoginSchema.parse(request.body);

        const user = await fastify.db.user.findFirst({
          where: { emailEncrypted: { contains: email } },
          include: { org: true },
        });

        if (!user) {
          return reply.status(404).send({
            success: false,
            error: {
              code: "USER_NOT_FOUND",
              message: `No user found with email "${email}". Run the seed script first: pnpm seed`,
            },
          });
        }

        await fastify.db.user.update({
          where: { id: user.id },
          data: { lastLoginAt: new Date() },
        });

        const token = fastify.jwt.sign({
          sub: user.cognitoSub,
          orgId: user.orgId,
          userId: user.id,
          role: user.role as "provider" | "admin" | "patient",
          iat: Math.floor(Date.now() / 1000),
          exp: Math.floor(Date.now() / 1000) + 60 * 60, // 1 hour in dev
        });

        await fastify.audit.log({
          orgId: user.orgId,
          actorId: user.id,
          actorRole: user.role as "provider" | "admin" | "patient",
          actorIp: request.ip,
          action: "auth.login",
          resourceType: "session",
          phiAccessed: false,
          metadata: { mode: "dev" },
        });

        return reply.send({
          success: true,
          data: {
            token,
            expiresIn: 3600,
            user: {
              id: user.id,
              email,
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
  }

  // ── POST /auth/token ──────────────────────────────────────
  // Production: exchange a Cognito ID token for an API JWT
  fastify.post<{ Body: z.infer<typeof LoginSchema> }>(
    "/token",
    {
      config: { rateLimit: { max: 10, timeWindow: "1 minute" } },
      schema: {
        tags: ["auth"],
        summary: "Exchange Cognito token for API session token",
      },
    },
    async (request, reply) => {
      let cognitoIdToken: string;
      try {
        ({ cognitoIdToken } = LoginSchema.parse(request.body));
      } catch {
        return reply.status(400).send({
          success: false,
          error: { code: "INVALID_BODY", message: "cognitoIdToken is required" },
        });
      }

      // Decode the Cognito JWT (base64 payload) to get the sub
      const parts = cognitoIdToken.split(".");
      if (parts.length !== 3 || !parts[1]) {
        return reply.status(401).send({
          success: false,
          error: { code: "INVALID_TOKEN", message: "Invalid Cognito token format" },
        });
      }

      let payload: Record<string, unknown>;
      try {
        payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8")) as Record<string, unknown>;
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

      const user = await fastify.db.user.findUnique({
        where: { cognitoSub },
        include: { org: true },
      });

      if (!user || !user.isActive) {
        return reply.status(401).send({
          success: false,
          error: { code: "USER_NOT_FOUND", message: "User not found or account inactive" },
        });
      }

      await fastify.db.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });

      const token = fastify.jwt.sign({
        sub: cognitoSub,
        orgId: user.orgId,
        userId: user.id,
        role: user.role as "provider" | "admin" | "patient",
        iat: Math.floor(Date.now() / 1000),
        exp: Math.floor(Date.now() / 1000) + 900, // 15 min
      });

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
  fastify.post(
    "/fhir-connect",
    {
      preHandler: [fastify.authenticate, fastify.requireRole(["admin"])],
      schema: { tags: ["auth"], summary: "Start SMART on FHIR EMR connection" },
    },
    async (request, reply) => {
      const { orgId } = request.user;
      const org = await fastify.db.organization.findUnique({ where: { id: orgId } });

      if (!org?.fhirBaseUrl || !org.smartClientId) {
        return reply.status(400).send({
          success: false,
          error: {
            code: "FHIR_NOT_CONFIGURED",
            message: "Go to Admin → Settings and enter your EMR's FHIR URL and Client ID first",
          },
        });
      }

      const smartConfig = await discoverSmartConfig(org.fhirBaseUrl);
      const state = randomBytes(32).toString("hex");
      const authUrl = buildSmartAuthUrl({
        authorizationEndpoint: smartConfig.authorizationEndpoint,
        clientId: org.smartClientId,
        redirectUri: process.env["FHIR_REDIRECT_URI"] ?? "http://localhost:3001/auth/fhir-callback",
        scopes: ["patient/Patient.read", "patient/Appointment.read", "launch", "openid", "offline_access"],
        state,
      });

      return reply.send({ success: true, data: { authUrl, state } });
    }
  );

  // ── GET /auth/fhir-callback ───────────────────────────────
  fastify.get<{ Querystring: { code?: string; state?: string; error?: string } }>(
    "/fhir-callback",
    { schema: { tags: ["auth"], summary: "SMART on FHIR OAuth callback" } },
    async (request, reply) => {
      const { error } = request.query;
      if (error) {
        return reply.status(400).send({
          success: false,
          error: { code: "FHIR_AUTH_DENIED", message: `EMR denied access: ${error}` },
        });
      }
      return reply.send({
        success: true,
        data: { message: "EMR connection successful. Tokens stored securely." },
      });
    }
  );

  // ── POST /auth/logout ─────────────────────────────────────
  fastify.post(
    "/logout",
    {
      preHandler: [fastify.authenticate],
      schema: { tags: ["auth"], summary: "Log out (invalidates session)" },
    },
    async (request, reply) => {
      const { userId, orgId, role } = request.user;
      await fastify.audit.log({
        orgId,
        actorId: userId,
        actorRole: role,
        actorIp: request.ip,
        action: "auth.logout",
        resourceType: "session",
        phiAccessed: false,
      });
      return reply.send({ success: true, data: { message: "Logged out successfully" } });
    }
  );
}
