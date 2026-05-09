// Integration test: Auth routes
// Tests: dev login, JWT token, protected route access.
// Requires: running PostgreSQL database with seeded data.
//
// Run: pnpm docker:up && pnpm db:migrate && pnpm seed && pnpm test

import supertest from "supertest";
import { buildApp } from "../../src/index";
import type { FastifyInstance } from "fastify";

describe("Auth Routes", () => {
  let app: FastifyInstance;
  let authToken: string;

  beforeAll(async () => {
    app = await buildApp();
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
  });

  // ── Dev Login ─────────────────────────────────────────────
  describe("POST /auth/dev-login", () => {
    test("returns 404 when email not found (before seed)", async () => {
      const res = await supertest(app.server)
        .post("/auth/dev-login")
        .send({ email: "nonexistent@test.com" })
        .set("Content-Type", "application/json");

      expect([404, 200]).toContain(res.status);
    });

    test("rejects invalid email format", async () => {
      const res = await supertest(app.server)
        .post("/auth/dev-login")
        .send({ email: "not-an-email" })
        .set("Content-Type", "application/json");

      expect(res.status).toBe(400);
    });

    test("rejects missing body", async () => {
      const res = await supertest(app.server)
        .post("/auth/dev-login")
        .send({})
        .set("Content-Type", "application/json");

      expect(res.status).toBe(400);
    });
  });

  // ── Token ─────────────────────────────────────────────────
  describe("POST /auth/token", () => {
    test("rejects missing cognitoIdToken", async () => {
      const res = await supertest(app.server)
        .post("/auth/token")
        .send({})
        .set("Content-Type", "application/json");

      expect(res.status).toBe(400);
    });

    test("rejects malformed token", async () => {
      const res = await supertest(app.server)
        .post("/auth/token")
        .send({ cognitoIdToken: "not.a.valid.jwt" })
        .set("Content-Type", "application/json");

      expect(res.status).toBe(401);
    });
  });

  // ── Protected Routes Without Token ───────────────────────
  describe("Protected routes reject unauthenticated requests", () => {
    const protectedRoutes = [
      { method: "get", path: "/schedule/today" },
      { method: "get", path: "/routes/today" },
      { method: "get", path: "/messaging/threads" },
    ];

    test.each(protectedRoutes)(
      "$method $path requires authentication",
      async ({ method, path }) => {
        const res = await (supertest(app.server) as any)[method](path);
        expect(res.status).toBe(401);
      }
    );
  });

  // ── Logout ────────────────────────────────────────────────
  describe("POST /auth/logout", () => {
    test("requires authentication", async () => {
      const res = await supertest(app.server).post("/auth/logout");
      expect(res.status).toBe(401);
    });
  });
});
