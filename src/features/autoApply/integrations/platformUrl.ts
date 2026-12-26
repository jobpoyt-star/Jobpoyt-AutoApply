import { adapterFailure, type AdapterResult } from './types.ts';

export const validatePlatformJobUrl = (
  value: unknown,
  allowedDomains: readonly string[],
): AdapterResult<string> => {
  if (typeof value !== 'string' || value.length > 2048) {
    return { ok: false, error: adapterFailure('INVALID_REQUEST', 'A valid job URL is required.') };
  }

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return { ok: false, error: adapterFailure('INVALID_REQUEST', 'The job URL is invalid.') };
  }

  const hostname = url.hostname.toLowerCase();
  const trustedHost = allowedDomains.some((domain) => {
    const normalizedDomain = domain.toLowerCase().replace(/^\.+|\.+$/g, '');
    return hostname === normalizedDomain || hostname.endsWith(`.${normalizedDomain}`);
  });

  if (url.protocol !== 'https:' || url.username || url.password
    || (url.port && url.port !== '443') || !trustedHost || url.pathname === '/') {
    return { ok: false, error: adapterFailure('INVALID_REQUEST', 'The URL is not an approved exact platform job URL.') };
  }

  url.hash = '';
  return { ok: true, value: url.toString() };
};
