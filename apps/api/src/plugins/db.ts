// ============================================================
// Database Plugin
// Connects to PostgreSQL using Prisma ORM and makes the client
// available to all route handlers.
// ============================================================

import fp from "fastify-plugin";
import { PrismaClient } from "@prisma/client";
import type { FastifyInstance } from "fastify";

declare module "fastify" {
  interface FastifyInstance {
    db: PrismaClient;
  }
}

export const dbPlugin = fp(async (fastify: FastifyInstance) => {
  const prisma = new PrismaClient({
    log:
      process.env["NODE_ENV"] === "development"
        ? ["query", "error", "warn"]
        : ["error"],
  });

  await prisma.$connect();

  fastify.decorate("db", prisma);

  fastify.addHook("onClose", async () => {
    await prisma.$disconnect();
  });
});
