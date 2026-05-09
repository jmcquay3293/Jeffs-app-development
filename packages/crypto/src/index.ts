// ============================================================
// HIPAA-Compliant Encryption Package
//
// Production: uses AWS KMS envelope encryption (AES-256-GCM).
// Development: uses a local AES-256-GCM key so the app runs
//              without any AWS credentials.
//
// The environment variable KMS_KEY_ARN determines the mode.
// NEVER run without KMS_KEY_ARN in production.
// ============================================================

import {
  KMSClient,
  GenerateDataKeyCommand,
  DecryptCommand,
} from "@aws-sdk/client-kms";
import { createCipheriv, createDecipheriv, randomBytes } from "crypto";

const ALGORITHM = "aes-256-gcm";
const KEY_SPEC = "AES_256";
const AUTH_TAG_LENGTH = 16;
const IV_LENGTH = 12;

// ── Dev mode key (never used in production) ───────────────────
const DEV_KEY = Buffer.from("dev-only-key-not-hipaa-32bytes!!", "utf8").slice(0, 32);

function isDevMode(): boolean {
  return !process.env["KMS_KEY_ARN"] || process.env["KMS_KEY_ARN"] === "";
}

// ── Types ─────────────────────────────────────────────────────
export interface EncryptedField {
  ciphertext: string;
  iv: string;
  authTag: string;
  encryptedDataKey: string;
}

// ── KMS Client (lazy-initialized) ────────────────────────────
let kmsClient: KMSClient | null = null;
function getKmsClient(): KMSClient {
  if (!kmsClient) {
    kmsClient = new KMSClient({ region: process.env["AWS_REGION"] ?? "us-east-1" });
  }
  return kmsClient;
}

// ── Core encrypt ─────────────────────────────────────────────
export async function encrypt(
  plaintext: string,
  kmsKeyArn: string
): Promise<EncryptedField> {
  if (isDevMode()) {
    return encryptWithKey(plaintext, DEV_KEY, "DEV_MODE");
  }

  const client = getKmsClient();
  const { Plaintext: dataKey, CiphertextBlob: encryptedDataKey } =
    await client.send(new GenerateDataKeyCommand({ KeyId: kmsKeyArn, KeySpec: KEY_SPEC }));

  if (!dataKey || !encryptedDataKey) {
    throw new Error("KMS failed to generate data key");
  }

  const result = encryptWithKey(plaintext, Buffer.from(dataKey), Buffer.from(encryptedDataKey).toString("base64"));
  dataKey.fill(0);
  return result;
}

// ── Core decrypt ─────────────────────────────────────────────
export async function decrypt(field: EncryptedField): Promise<string> {
  if (field.encryptedDataKey === "DEV_MODE") {
    return decryptWithKey(field, DEV_KEY);
  }

  const client = getKmsClient();
  const { Plaintext: dataKey } = await client.send(
    new DecryptCommand({ CiphertextBlob: Buffer.from(field.encryptedDataKey, "base64") })
  );

  if (!dataKey) throw new Error("KMS failed to decrypt data key");

  const result = decryptWithKey(field, Buffer.from(dataKey));
  dataKey.fill(0);
  return result;
}

function encryptWithKey(plaintext: string, key: Buffer, encryptedDataKey: string): EncryptedField {
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv(ALGORITHM, key, iv, { authTagLength: AUTH_TAG_LENGTH });
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return {
    ciphertext: ciphertext.toString("base64"),
    iv: iv.toString("base64"),
    authTag: cipher.getAuthTag().toString("base64"),
    encryptedDataKey,
  };
}

function decryptWithKey(field: EncryptedField, key: Buffer): string {
  const decipher = createDecipheriv(
    ALGORITHM, key, Buffer.from(field.iv, "base64"), { authTagLength: AUTH_TAG_LENGTH }
  );
  decipher.setAuthTag(Buffer.from(field.authTag, "base64"));
  return Buffer.concat([
    decipher.update(Buffer.from(field.ciphertext, "base64")),
    decipher.final(),
  ]).toString("utf8");
}

// ── Serialization helpers ─────────────────────────────────────
export function serializeEncrypted(field: EncryptedField): string {
  return JSON.stringify(field);
}

export function deserializeEncrypted(raw: string): EncryptedField {
  return JSON.parse(raw) as EncryptedField;
}

// ── DB helpers ────────────────────────────────────────────────
export async function encryptForDb(
  value: string | null | undefined,
  kmsKeyArn: string
): Promise<string | null> {
  if (value == null || value === "") return null;
  const encrypted = await encrypt(value, kmsKeyArn);
  return serializeEncrypted(encrypted);
}

export async function decryptFromDb(stored: string | null | undefined): Promise<string | null> {
  if (!stored) return null;
  const field = deserializeEncrypted(stored);
  return decrypt(field);
}

// ── Convenience: get KMS key ARN (or empty string in dev) ────
export function getKmsKeyArn(): string {
  return process.env["KMS_KEY_ARN"] ?? "";
}
