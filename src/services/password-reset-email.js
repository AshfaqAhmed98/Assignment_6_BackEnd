export function createPasswordResetEmail({ recipientName, url }) {
  return {
    subject: "Reset your GearRent password",
    text: [
      `Hello ${recipientName || "there"},`,
      "",
      "We received a request to reset your GearRent password.",
      "Use the secure link below to choose a new password:",
      url,
      "",
      "This link expires in one hour and can only be used once.",
      "If you did not request a password reset, you can ignore this email.",
    ].join("\n"),
  };
}
