// Load environment variables before any tests run
import "dotenv/config";

// Set test-specific env vars
process.env["NODE_ENV"] = "test";
process.env["JWT_SECRET"] = "test-secret-min-32-characters-long!!";
process.env["DATABASE_URL"] =
  process.env["DATABASE_URL"] ??
  "postgresql://emr_user:emr_password@localhost:5432/emr_platform";
process.env["KMS_KEY_ARN"] = ""; // Use dev mode encryption in tests
