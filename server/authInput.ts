import { ApiError } from './http.js';

// The transport JSON parser returns unknown, never a caller-asserted shape.
// A missing or malformed credential object has the same stable rejection as
// missing credential fields; no upstream request may run before this check.
function fields(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

export function parseLoginInput(value: unknown) {
  const body = fields(value);
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  if (!email || email.length > 254 || !email.includes('@') || password.length < 8 || password.length > 512) {
    throw new ApiError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
  }
  return { email, password };
}

export function parseMfaInput(value: unknown) {
  const body = fields(value);
  const code = typeof body.code === 'string' ? body.code.trim() : '';
  const requestedFactorId = typeof body.factorId === 'string' ? body.factorId.trim() : '';
  if (!/^\d{6}$/.test(code)) throw new ApiError(401, 'INVALID_MFA_CODE', 'Invalid verification code.');
  return { code, requestedFactorId };
}
