'use strict';
/* OpenID Connect authorisation-code flow with PKCE and ID-token signature verification. */
const crypto = require('crypto');

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
function providers(config) {
  const e = config.env, tenant = e.MICROSOFT_TENANT || 'common';
  const ms = `https://login.microsoftonline.com/${tenant}`;
  const list = {
    google: { label: 'Google', need: ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'], clientId: e.GOOGLE_CLIENT_ID, secret: () => e.GOOGLE_CLIENT_SECRET,
      auth: 'https://accounts.google.com/o/oauth2/v2/auth', token: 'https://oauth2.googleapis.com/token', jwks: 'https://www.googleapis.com/oauth2/v3/certs',
      issuer: (c) => (c.iss === 'accounts.google.com' ? c.iss : 'https://accounts.google.com'), scope: 'openid email profile', trustsEmail: true },
    microsoft: { label: 'Microsoft', need: ['MICROSOFT_CLIENT_ID', 'MICROSOFT_CLIENT_SECRET'], clientId: e.MICROSOFT_CLIENT_ID, secret: () => e.MICROSOFT_CLIENT_SECRET,
      auth: `${ms}/oauth2/v2.0/authorize`, token: `${ms}/oauth2/v2.0/token`, jwks: `${ms}/discovery/v2.0/keys`,
      issuer: (c) => `https://login.microsoftonline.com/${c.tid}/v2.0`, scope: 'openid email profile', trustsEmail: false },
    apple: { label: 'Apple', need: ['APPLE_CLIENT_ID', 'APPLE_TEAM_ID', 'APPLE_KEY_ID', 'APPLE_PRIVATE_KEY'], clientId: e.APPLE_CLIENT_ID,
      auth: 'https://appleid.apple.com/auth/authorize', token: 'https://appleid.apple.com/auth/token', jwks: 'https://appleid.apple.com/auth/keys',
      issuer: () => 'https://appleid.apple.com', scope: 'name email', formPost: true, trustsEmail: true,
      secret: () => {
        const iat = Math.floor(Date.now() / 1000);
        const data = `${b64({ alg: 'ES256', kid: e.APPLE_KEY_ID })}.${b64({ iss: e.APPLE_TEAM_ID, iat, exp: iat + 300, aud: 'https://appleid.apple.com', sub: e.APPLE_CLIENT_ID })}`;
        const sig = crypto.sign('sha256', Buffer.from(data), { key: e.APPLE_PRIVATE_KEY.replace(/\\n/g, '\n'), dsaEncoding: 'ieee-p1363' });
        return `${data}.${sig.toString('base64url')}`;
      } },
  };
  for (const [name, p] of Object.entries(list)) {
    p.name = name;
    p.missing = p.need.filter((k) => !e[k]);
    p.enabled = p.missing.length === 0;
    p.redirectUri = `${config.baseUrl}/auth/oauth/${name}/callback`;
    Object.assign(p, config.oauthOverride?.[name]);
  }
  return list;
}

function authorizeUrl(p, { state, nonce, verifier }) {
  const q = new URLSearchParams({ client_id: p.clientId, redirect_uri: p.redirectUri, response_type: 'code', scope: p.scope, state, nonce,
    code_challenge: crypto.createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256' });
  if (p.formPost) q.set('response_mode', 'form_post');
  return `${p.auth}?${q}`;
}

async function exchange(p, { code, verifier, nonce }) {
  const res = await fetch(p.token, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: p.redirectUri, client_id: p.clientId, client_secret: p.secret(), code_verifier: verifier }),
    signal: AbortSignal.timeout(10000) });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.id_token) throw new Error(`token exchange failed (${res.status})`);
  const [h, c, s] = body.id_token.split('.');
  const header = JSON.parse(Buffer.from(h, 'base64url')), claims = JSON.parse(Buffer.from(c, 'base64url'));
  const keys = (await (await fetch(p.jwks, { signal: AbortSignal.timeout(10000) })).json()).keys || [];
  const jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk || header.alg !== 'RS256') throw new Error('unknown signing key');
  if (!crypto.verify('RSA-SHA256', Buffer.from(`${h}.${c}`), crypto.createPublicKey({ key: jwk, format: 'jwk' }), Buffer.from(s, 'base64url'))) throw new Error('bad signature');
  const audience = [].concat(claims.aud);
  if (claims.iss !== p.issuer(claims) || !audience.includes(p.clientId) || claims.exp * 1000 < Date.now() || claims.nonce !== nonce || !claims.sub) throw new Error('invalid ID token claims');
  return claims;
}
module.exports = { providers, authorizeUrl, exchange };
