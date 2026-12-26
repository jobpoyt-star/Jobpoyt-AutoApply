export type PendingAuthorizationState = {
  candidateId: string;
  platformId: string;
  callbackUrl: string;
  codeVerifier: string;
  createdAt: number;
  expiresAt: number;
};

export type AuthorizationStateDigest = string;

export interface AuthorizationStateStore {
  saveOnce(stateDigest: AuthorizationStateDigest, value: PendingAuthorizationState): Promise<boolean>;
  consumeOnce(stateDigest: AuthorizationStateDigest): Promise<PendingAuthorizationState | null>;
}

export type PkceAuthorizationAttempt = {
  state: string;
  codeChallenge: string;
  codeChallengeMethod: 'S256';
  expiresAt: number;
};

const encodeBase64Url = (bytes: Uint8Array): string =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');

const sha256Base64Url = async (value: string): Promise<string> => {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return encodeBase64Url(new Uint8Array(digest));
};

const randomBase64Url = (length = 32): string => {
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return encodeBase64Url(bytes);
};

export const beginAuthorizationAttempt = async (
  store: AuthorizationStateStore,
  candidateId: string,
  platformId: string,
  callbackUrl: string,
  approvedCallbackUrls: readonly string[],
  now = Date.now(),
): Promise<PkceAuthorizationAttempt> => {
  if (!candidateId || !platformId || !approvedCallbackUrls.includes(callbackUrl)) {
    throw new Error('The authorization request is not approved.');
  }

  const state = randomBase64Url();
  const codeVerifier = randomBase64Url(48);
  const stateDigest = await sha256Base64Url(state);
  const expiresAt = now + 5 * 60 * 1000;
  const saved = await store.saveOnce(stateDigest, {
    candidateId,
    platformId,
    callbackUrl,
    codeVerifier,
    createdAt: now,
    expiresAt,
  });
  if (!saved) throw new Error('Unable to create a unique authorization state.');

  return {
    state,
    codeChallenge: await sha256Base64Url(codeVerifier),
    codeChallengeMethod: 'S256',
    expiresAt,
  };
};

export const consumeAuthorizationAttempt = async (
  store: AuthorizationStateStore,
  state: string,
  expected: { candidateId: string; platformId: string; callbackUrl: string },
  approvedCallbackUrls: readonly string[],
  now = Date.now(),
): Promise<PendingAuthorizationState | null> => {
  if (!state || !expected.candidateId || !expected.platformId
    || !approvedCallbackUrls.includes(expected.callbackUrl)) return null;

  const stateDigest = await sha256Base64Url(state);
  const stored = await store.consumeOnce(stateDigest);
  if (!stored
    || stored.expiresAt <= now
    || stored.candidateId !== expected.candidateId
    || stored.platformId !== expected.platformId
    || stored.callbackUrl !== expected.callbackUrl) return null;
  return stored;
};
