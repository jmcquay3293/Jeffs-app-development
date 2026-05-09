// Unit tests for the crypto package.
// These run without a database or AWS — pure encryption logic.

import { encrypt, decrypt, encryptForDb, decryptFromDb } from "@emr/crypto";

describe("Crypto Package — AES-256-GCM", () => {
  const testData = [
    "123 Main Street, Springfield IL 62701",
    "Patient: Margaret Thompson",
    "MRN-10001",
    "Special characters: <>&\"'",
    "Unicode: 日本語テスト",
    "A".repeat(5000), // large payload
  ];

  test("encrypts and decrypts a string correctly", async () => {
    const plaintext = "test patient address";
    const encrypted = await encrypt(plaintext, "");
    const decrypted = await decrypt(encrypted);
    expect(decrypted).toBe(plaintext);
  });

  test.each(testData)(
    "round-trips various strings: %s",
    async (original) => {
      const encrypted = await encrypt(original, "");
      const result = await decrypt(encrypted);
      expect(result).toBe(original);
    }
  );

  test("produces different ciphertexts for the same plaintext (IV randomness)", async () => {
    const plaintext = "same text";
    const enc1 = await encrypt(plaintext, "");
    const enc2 = await encrypt(plaintext, "");
    expect(enc1.ciphertext).not.toBe(enc2.ciphertext);
    expect(enc1.iv).not.toBe(enc2.iv);
  });

  test("encrypted output contains required fields", async () => {
    const encrypted = await encrypt("test", "");
    expect(encrypted).toHaveProperty("ciphertext");
    expect(encrypted).toHaveProperty("iv");
    expect(encrypted).toHaveProperty("authTag");
    expect(encrypted).toHaveProperty("encryptedDataKey");
  });

  test("tampered ciphertext fails to decrypt", async () => {
    const encrypted = await encrypt("sensitive data", "");
    const tampered = { ...encrypted, ciphertext: "aaaaaaaaaaaa" };
    await expect(decrypt(tampered)).rejects.toThrow();
  });

  test("encryptForDb returns null for null input", async () => {
    expect(await encryptForDb(null, "")).toBeNull();
    expect(await encryptForDb(undefined, "")).toBeNull();
    expect(await encryptForDb("", "")).toBeNull();
  });

  test("decryptFromDb returns null for null input", async () => {
    expect(await decryptFromDb(null)).toBeNull();
    expect(await decryptFromDb(undefined)).toBeNull();
  });

  test("encryptForDb and decryptFromDb round-trip", async () => {
    const original = "456 Oak Avenue, Springfield IL";
    const stored = await encryptForDb(original, "");
    expect(stored).toBeTruthy();
    const recovered = await decryptFromDb(stored);
    expect(recovered).toBe(original);
  });
});
