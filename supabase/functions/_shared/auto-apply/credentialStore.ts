export type CredentialReference = string & { readonly __credentialReference: unique symbol };

export type CredentialMetadata = {
  platformId: string;
  candidateId: string;
  expiresAt: string | null;
  scopeNames: string[];
};

export interface ServerCredentialStore {
  store(metadata: CredentialMetadata, secretPayload: Uint8Array): Promise<CredentialReference>;
  resolve(reference: CredentialReference, candidateId: string, platformId: string): Promise<Uint8Array>;
  revoke(reference: CredentialReference, candidateId: string): Promise<void>;
}

export const unavailableCredentialStore: ServerCredentialStore = {
  async store() {
    throw new Error('No approved server-side credential vault is configured.');
  },
  async resolve() {
    throw new Error('No approved server-side credential vault is configured.');
  },
  async revoke() {
    throw new Error('No approved server-side credential vault is configured.');
  },
};

export const redactCredentialText = (value: string): string => value
  .replace(/\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi, 'Bearer [REDACTED]')
  .replace(/((?:access|refresh|id)_token|client_secret|authorization_code|code_verifier)=([^&\s]+)/gi, '$1=[REDACTED]')
  .replace(/("(?:access_token|refresh_token|client_secret|code_verifier)"\s*:\s*)"[^"]*"/gi, '$1"[REDACTED]"');
