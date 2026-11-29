// Checks for the sign-up and login requests. These are plain functions with no
// database or server code, so tests can run them directly.

export const MAX_NAME_LENGTH = 100;
export const MAX_EMAIL_LENGTH = 254;
export const MIN_PASSWORD_LENGTH = 8;
// bcrypt only reads the first 72 bytes of a password.
export const MAX_PASSWORD_BYTES = 72;
// Just a sanity cap on what login will accept.
export const MAX_LOGIN_PASSWORD_LENGTH = 1000;
export const MAX_AVATAR_URL_LENGTH = 500;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/g;

export type CheckFailure = {
  ok: false;
  status: number;
  message: string;
};

export type RegisterValues = {
  name: string;
  email: string;
  password: string;
  avatarUrl: string | undefined;
};

export type RegisterCheck = { ok: true; value: RegisterValues } | CheckFailure;

export type LoginValues = {
  email: string;
  password: string;
};

export type LoginCheck = { ok: true; value: LoginValues } | CheckFailure;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function fail(status: number, message: string): CheckFailure {
  return { ok: false, status, message };
}

// Returns the clean link, "" when none was given, or null when it is not valid.
function cleanAvatarUrl(value: unknown): string | null {
  if (value === undefined || value === null || value === "") return "";
  if (typeof value !== "string") return null;

  const trimmed = value.trim();

  if (!trimmed) return "";
  if (trimmed.length > MAX_AVATAR_URL_LENGTH) return null;

  try {
    const url = new URL(trimmed);

    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  } catch {
    return null;
  }

  return trimmed;
}

export function checkRegisterInput(body: unknown): RegisterCheck {
  if (!isRecord(body)) {
    return fail(400, "Name, email and password are required");
  }

  const { name, email, password, avatarUrl } = body;

  if (!name || !email || !password) {
    return fail(400, "Name, email and password are required");
  }

  if (typeof name !== "string" || typeof email !== "string") {
    return fail(400, "Name and email must be strings");
  }

  if (typeof password !== "string") {
    return fail(400, "Password must be a string");
  }

  const cleanName = name.replace(CONTROL_CHARACTERS, " ").trim();

  if (!cleanName) {
    return fail(400, "Name is required");
  }

  if (cleanName.length > MAX_NAME_LENGTH) {
    return fail(
      400,
      `Name cannot be longer than ${MAX_NAME_LENGTH} characters`,
    );
  }

  const cleanEmail = email.trim().toLowerCase();

  if (cleanEmail.length > MAX_EMAIL_LENGTH || !EMAIL_PATTERN.test(cleanEmail)) {
    return fail(400, "Enter a valid email address");
  }

  if (password.length < MIN_PASSWORD_LENGTH) {
    return fail(
      400,
      `Password must be at least ${MIN_PASSWORD_LENGTH} characters`,
    );
  }

  if (Buffer.byteLength(password, "utf8") > MAX_PASSWORD_BYTES) {
    return fail(
      400,
      `Password is too long (maximum ${MAX_PASSWORD_BYTES} bytes; characters outside English letters count as more than one)`,
    );
  }

  const cleanAvatar = cleanAvatarUrl(avatarUrl);

  if (cleanAvatar === null) {
    return fail(
      400,
      "Profile picture must be a web link starting with http:// or https://",
    );
  }

  return {
    ok: true,
    value: {
      name: cleanName,
      email: cleanEmail,
      password,
      avatarUrl: cleanAvatar || undefined,
    },
  };
}

export function checkLoginInput(body: unknown): LoginCheck {
  if (!isRecord(body)) {
    return fail(400, "Email and password are required");
  }

  const { email, password } = body;

  if (!email || !password) {
    return fail(400, "Email and password are required");
  }

  if (typeof email !== "string" || typeof password !== "string") {
    return fail(400, "Email and password must be strings");
  }

  if (
    email.length > MAX_EMAIL_LENGTH ||
    password.length > MAX_LOGIN_PASSWORD_LENGTH
  ) {
    // Too long to be a real account, so it gets the usual answer.
    return fail(401, "Invalid email or password");
  }

  return {
    ok: true,
    value: {
      email: email.trim().toLowerCase(),
      password,
    },
  };
}