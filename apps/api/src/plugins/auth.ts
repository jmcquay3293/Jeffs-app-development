import fp from "fastify-plugin";
import jwt from "@fastify/jwt";
import type { FastifyInstance, FastifyRequest, FastifyReply } from "fastify";
import type { AuthTokenPayload, UserRole } from "@emr/types";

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

export const authPlugin = fp(async (fastify: FastifyInstance) => {
  await fastify.register(jwt, {
    secret: process.env["JWT_SECRET"] ?? "dev-secret-change-in-production-min-32chars!",
    sign: {
      expiresIn: process.env["JWT_EXPIRES_IN"] ?? "15m",
    },
  });

  fastify.decorate(
    "authenticate",
    async (request: FastifyRequest, reply: FastifyReply) => {
      try {
        await request.jwtVerify();
      } catch {
        reply.status(401).send({
          success: false,
          error: { code: "UNAUTHORIZED", message: "Invalid or expired token. Please log in again." },
        });
      }
    }
  );

  fastify.decorate(
    "requireRole",
    (roles: UserRole[]) =>
      async (request: FastifyRequest, reply: FastifyReply) => {
        if (!roles.includes(request.user.role)) {
          reply.status(403).send({
            success: false,
            error: {
              code: "FORBIDDEN",
              message: "Your account role does not have access to this resource",
            },
          });
        }
      }
  );
});
