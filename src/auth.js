import { dash } from "@better-auth/infra";
import { mongodbAdapter } from "@better-auth/mongo-adapter";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { betterAuth } from "better-auth";
import { jwt } from "better-auth/plugins";
import mongoose from "mongoose";
import { getFrontendOrigin } from "./config/frontend-origin.js";
import { isAccountStatusActive } from "./services/account-status.js";
import { createBookingCompletionMailer } from "./services/booking-completion-email.js";
import { createPasswordResetEmail } from "./services/password-reset-email.js";

export function isRoleInputAllowed(path, role) {
  if (path === "/sign-up/email") {
    return role === undefined || role === "Customer" || role === "Owner";
  }

  if (path === "/update-user") {
    return role === undefined;
  }

  return true;
}

export function getProfileInputError(body) {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return "Provide valid profile information.";
  }

  if (
    body.name !== undefined &&
    (typeof body.name !== "string" ||
      body.name.trim().length === 0 ||
      body.name.trim().length > 80)
  ) {
    return "Enter a name between 1 and 80 characters.";
  }

  if (
    body.phoneNumber !== undefined &&
    (typeof body.phoneNumber !== "string" ||
      (body.phoneNumber.trim() !== "" &&
        !/^[+0-9()\-\s]{7,30}$/.test(body.phoneNumber.trim())))
  ) {
    return "Enter a valid phone number.";
  }

  if (
    body.address !== undefined &&
    (typeof body.address !== "string" || body.address.trim().length > 500)
  ) {
    return "Address must be 500 characters or fewer.";
  }

  if (body.image !== undefined && body.image !== null && body.image !== "") {
    if (typeof body.image !== "string" || body.image.length > 2048) {
      return "Enter a valid profile photo URL.";
    }

    let photoUrl;
    try {
      photoUrl = new URL(body.image.trim());
    } catch {
      return "Enter a valid profile photo URL.";
    }

    if (!["http:", "https:"].includes(photoUrl.protocol)) {
      return "Profile photo URL must use HTTP or HTTPS.";
    }
  }

  return null;
}

export function isAccountSignInAllowed(user) {
  return Boolean(user) && isAccountStatusActive(user.accountStatus);
}

export function getPasswordInputError(password) {
  if (
    typeof password === "string" &&
    (!/[A-Z]/.test(password) || !/[a-z]/.test(password))
  ) {
    return "Password must include an uppercase and a lowercase letter.";
  }
  return null;
}

const validateAuthUserInput = createAuthMiddleware(async (context) => {
  const role = context.body?.role;
  if (!isRoleInputAllowed(context.path, role)) {
    throw new APIError("BAD_REQUEST", {
      message:
        context.path === "/update-user"
          ? "Account roles cannot be changed through profile updates."
          : "Choose either a Customer or Owner account. Admin access is assigned by an administrator.",
    });
  }

  if (context.path === "/update-user") {
    const profileError = getProfileInputError(context.body);
    if (profileError) {
      throw new APIError("BAD_REQUEST", { message: profileError });
    }
    return;
  }

  if (context.path === "/reset-password") {
    const passwordError = getPasswordInputError(context.body?.newPassword);
    if (passwordError) {
      throw new APIError("BAD_REQUEST", { message: passwordError });
    }
    return;
  }

  if (context.path !== "/sign-up/email") {
    return;
  }

  const { name, password, image } = context.body ?? {};

  if (
    typeof name !== "string" ||
    name.trim().length === 0 ||
    name.trim().length > 80
  ) {
    throw new APIError("BAD_REQUEST", {
      message: "Enter a name between 1 and 80 characters.",
    });
  }

  const passwordError = getPasswordInputError(password);
  if (passwordError) {
    throw new APIError("BAD_REQUEST", { message: passwordError });
  }

  if (
    typeof image !== "string" ||
    image.trim().length === 0 ||
    image.length > 2048
  ) {
    throw new APIError("BAD_REQUEST", {
      message: "Enter a valid profile photo URL.",
    });
  }

  let photoUrl;
  try {
    photoUrl = new URL(image.trim());
  } catch {
    throw new APIError("BAD_REQUEST", {
      message: "Enter a valid profile photo URL.",
    });
  }

  if (!["http:", "https:"].includes(photoUrl.protocol)) {
    throw new APIError("BAD_REQUEST", {
      message: "Profile photo URL must use HTTP or HTTPS.",
    });
  }
});

export function createAuth({ mailer = createBookingCompletionMailer() } = {}) {
  const secret = process.env.BETTER_AUTH_SECRET;
  const infraApiKey = process.env.BETTER_AUTH_API_KEY?.trim();

  if (!secret || secret.length < 32) {
    throw new Error("BETTER_AUTH_SECRET must be set to at least 32 characters.");
  }

  if (!infraApiKey) {
    throw new Error("BETTER_AUTH_API_KEY must be set to enable Better Auth Dash.");
  }

  const googleClientId = process.env.GOOGLE_CLIENT_ID?.trim();
  const googleClientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();

  if (Boolean(googleClientId) !== Boolean(googleClientSecret)) {
    throw new Error(
      "GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET must both be set to enable Google sign-in.",
    );
  }

  const baseURL =
    process.env.BETTER_AUTH_URL ||
    `http://localhost:${process.env.PORT || 5000}`;
  const secureCookies = new URL(baseURL).protocol === "https:";
  const client = mongoose.connection.getClient();
  const database = client.db();

  return betterAuth({
    database: mongodbAdapter(database, { client, transaction: false }),
    secret,
    baseURL,
    trustedOrigins: [getFrontendOrigin()],
    advanced: {
      defaultCookieAttributes: {
        sameSite: secureCookies ? "none" : "lax",
        secure: secureCookies,
      },
    },
    user: {
      additionalFields: {
        role: {
          type: "string",
          required: true,
          defaultValue: "Customer",
          input: true,
        },
        phoneNumber: {
          type: "string",
          required: false,
          defaultValue: "",
          input: true,
        },
        address: {
          type: "string",
          required: false,
          defaultValue: "",
          input: true,
        },
        accountStatus: {
          type: "string",
          required: true,
          defaultValue: "active",
          input: false,
        },
      },
    },
    socialProviders:
      googleClientId && googleClientSecret
        ? {
            google: {
              clientId: googleClientId,
              clientSecret: googleClientSecret,
            },
          }
        : undefined,
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: false,
      minPasswordLength: 6,
      maxPasswordLength: 128,
      resetPasswordTokenExpiresIn: 3600,
      sendResetPassword: async ({ user, url }) => {
        await mailer.sendMail({
          to: user.email,
          ...createPasswordResetEmail({ recipientName: user.name, url }),
        });
      },
    },
    plugins: [
      dash({ apiKey: infraApiKey }),
      jwt({
        jwt: {
          issuer: baseURL,
          audience: "gearrent-api",
          expirationTime: "15m",
          definePayload: ({ user }) => ({
            role: user.role ?? "Customer",
            name: user.name,
            email: user.email,
          }),
        },
      }),
    ],
    databaseHooks: {
      session: {
        create: {
          before: async (session) => {
            if (!mongoose.isValidObjectId(session.userId)) {
              throw new APIError("FORBIDDEN", {
                message: "This account cannot sign in.",
              });
            }

            const user = await database
              .collection("user")
              .findOne(
                { _id: new mongoose.Types.ObjectId(session.userId) },
                { projection: { accountStatus: 1 } },
              );
            if (!isAccountSignInAllowed(user)) {
              throw new APIError("FORBIDDEN", {
                message:
                  "This account is suspended or deleted. Contact a platform administrator.",
              });
            }
          },
        },
      },
    },
    hooks: {
      before: validateAuthUserInput,
    },
  });
}
