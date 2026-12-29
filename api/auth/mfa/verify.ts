import { accessTokenAal, challengeTotp, clearSessionCookies, getTotpFactors, requireSession, setSessionCookies, verifyTotp } from '../../../server/auth.js';
import { ApiError, assertSameOrigin, handleApi, methodNotAllowed, readJsonBody, sendJson, type HttpBodyRequest, type HttpJsonResponse } from '../../../server/http.js';
import { parseMfaInput } from '../../../server/authInput.js';
import { isOwner } from '../../../server/storage.js';
import { isAuthRejection } from '../../../server/upstream.js';

export default async function handler(req: HttpBodyRequest, res: HttpJsonResponse) {
  await handleApi(res, async () => {
    if (req.method !== 'POST') return methodNotAllowed(res, ['POST']);
    assertSameOrigin(req);
    const { code, requestedFactorId } = parseMfaInput(await readJsonBody(req, 8 * 1024));

    const session = await requireSession(req, res);
    if (!(await isOwner(session.accessToken))) {
      clearSessionCookies(req, res);
      throw new ApiError(401, 'AUTH_REQUIRED', 'Authentication required.');
    }

    const factors = requestedFactorId ? [] : await getTotpFactors(session.accessToken);
    const factorId = requestedFactorId || factors.find(item => item.status === 'verified')?.id;
    if (!factorId) throw new ApiError(401, 'MFA_NOT_CONFIGURED', 'Verification is unavailable.');

    try {
      const challenge = await challengeTotp(session.accessToken, factorId);
      const tokens = await verifyTotp(session.accessToken, factorId, challenge.id, code);
      if (!tokens.access_token || !tokens.refresh_token || accessTokenAal(tokens.access_token) !== 'aal2' || !(await isOwner(tokens.access_token))) {
        throw new Error('MFA verification did not produce an owner AAL2 session.');
      }
      setSessionCookies(req, res, tokens);
      return sendJson(res, 200, { authenticated: true, email: tokens.user?.email || session.user.email || null });
    } catch (error) {
      if (isAuthRejection(error)) throw new ApiError(401, 'INVALID_MFA_CODE', 'Invalid verification code.');
      if (error instanceof ApiError) throw error;
      throw new ApiError(401, 'INVALID_MFA_CODE', 'Invalid verification code.');
    }
  });
}
