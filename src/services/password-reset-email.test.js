import assert from "node:assert/strict";
import test from "node:test";
import { createPasswordResetEmail } from "./password-reset-email.js";

test("creates a reset email containing the secure link and expiry guidance", () => {
  const message = createPasswordResetEmail({
    recipientName: "Renter",
    url: "https://gearrent.example/reset-password/token",
  });

  assert.equal(message.subject, "Reset your GearRent password");
  assert.match(message.text, /Hello Renter/);
  assert.match(message.text, /https:\/\/gearrent\.example\/reset-password\/token/);
  assert.match(message.text, /expires in one hour/i);
});

test("uses a generic greeting when no recipient name is available", () => {
  const message = createPasswordResetEmail({
    url: "https://gearrent.example/reset-password/token",
  });

  assert.match(message.text, /Hello there/);
});
