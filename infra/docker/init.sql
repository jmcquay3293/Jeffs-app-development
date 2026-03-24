-- ============================================================
-- PostgreSQL Initialization Script
-- Runs once when the database is first created.
-- Sets up Row Level Security (RLS) for multi-tenant isolation.
-- ============================================================

-- Enable the uuid-ossp extension for UUID generation
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- Enable pgcrypto for additional encryption functions
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ── Row Level Security Setup ──────────────────────────────────
-- After Prisma runs migrations, we apply RLS policies.
-- These ensure that even if there's a bug in the app code,
-- the database will never return data from the wrong organization.

-- The app sets this variable on every request:
-- SET LOCAL app.current_org_id = 'uuid-here';

-- Note: RLS policies are added after table creation via migration.
-- See: apps/api/prisma/migrations/ for the full migration.
