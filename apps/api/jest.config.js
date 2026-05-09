/** @type {import('jest').Config} */
module.exports = {
  preset: "ts-jest",
  testEnvironment: "node",
  rootDir: ".",
  testMatch: ["**/test/**/*.test.ts"],
  moduleNameMapper: {
    "^@emr/types$": "<rootDir>/../../packages/types/src/index.ts",
    "^@emr/crypto$": "<rootDir>/../../packages/crypto/src/index.ts",
    "^@emr/audit$": "<rootDir>/../../packages/audit/src/index.ts",
    "^@emr/fhir-client$": "<rootDir>/../../packages/fhir-client/src/index.ts",
  },
  setupFiles: ["<rootDir>/test/setup.ts"],
  testTimeout: 30000,
  verbose: true,
  transform: {
    "^.+\\.tsx?$": ["ts-jest", {
      tsconfig: {
        module: "commonjs",
        esModuleInterop: true,
        strict: false,
      },
    }],
  },
};
