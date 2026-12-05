let cachedKey = null;
let cachedExpiresAt = 0;
let keyRequest = null;

const keygenError = (message, fix, status) => {
  const error = new Error(message);
  error.fix = fix;
  error.status = status;
  return error;
};

const parseExpiry = (value) => {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value < 1_000_000_000_000 ? value * 1000 : value;
  }
  if (typeof value === 'string' && value.trim()) {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
};

export const invalidateKey = () => {
  cachedKey = null;
  cachedExpiresAt = 0;
};

export async function getKey(options = {}) {
  const force = options === true || Boolean(options.force);
  if (!force && cachedKey && Date.now() < cachedExpiresAt) return cachedKey;
  if (keyRequest) return keyRequest;

  keyRequest = (async () => {
    const keygenUrl = typeof process.env.KEYGEN_URL === 'string' ? process.env.KEYGEN_URL.trim().replace(/\/+$/, '') : '';
    const keygenToken = typeof process.env.KEYGEN_TOKEN === 'string' ? process.env.KEYGEN_TOKEN.trim() : '';
    if (!keygenUrl || keygenUrl === 'paste-here' || !keygenToken || keygenToken === 'paste-here') {
      throw keygenError('The AI key is not configured.', 'Set the server’s MindDo KEYGEN_URL and KEYGEN_TOKEN environment variables, then restart or redeploy.', 503);
    }

    let response;
    try {
      response = await fetch(keygenUrl + '/api/lookup-key', {
        method: 'POST',
        headers: { Accept: 'application/json', Authorization: `Bearer ${keygenToken}` }
      });
    } catch {
      throw keygenError('The AI key service could not be reached.', 'Check the MindDo service address and network connection, then try again.');
    }

    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw keygenError('The AI key could not be issued.', 'Check the MindDo key service and the server’s KEYGEN_URL and KEYGEN_TOKEN values.');
    }

    const apiKey = typeof payload?.apiKey === 'string' ? payload.apiKey.trim() : '';
    const expiresAt = parseExpiry(payload?.expiresAt);
    if (!apiKey || !expiresAt || expiresAt <= Date.now()) {
      throw keygenError('The AI key response was incomplete or expired.', 'Ask MindDo for a valid apiKey and expiresAt response, then try again.');
    }

    cachedKey = apiKey;
    cachedExpiresAt = expiresAt;
    return cachedKey;
  })().finally(() => {
    keyRequest = null;
  });

  return keyRequest;
}
