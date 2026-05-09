// Integration test: Health endpoint
// Tests that the API server starts and responds correctly.
// Requires: no database (health endpoint has no DB dependency)

import supertest from "supertest";
import { buildApp } from "../../src/index";

describe("GET /health", () => {
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeAll(async () => {
    app = await buildApp();
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
  });

  test("returns 200 with status ok", async () => {
    const res = await supertest(app.server).get("/health");
    expect(res.status).toBe(200);
    expect(res.body.status).toBe("ok");
    expect(res.body.version).toBe("0.1.0");
    expect(res.body.timestamp).toBeTruthy();
  });

  test("returns environment name", async () => {
    const res = await supertest(app.server).get("/health");
    expect(res.body.environment).toBe("test");
  });
});
