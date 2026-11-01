// n8n Code node: "Auth Session (X)" (Run Once for All Items) — one instance per
// DB sub-chain. Establishes/refreshes a Supabase authenticated user session
// with a password grant and stores the pair (access_token, refresh_token) in
// workflow static data. The clinical tables REVOKED all privileges from
// service_role, so every PostgREST call must use this pharmacist JWT.
// Secrets are read from server-side environment variables only; they are never
// written to items or logged.
const items = $input.all();

const getenv = (name) => {
  try { const v = $env[name]; if (v) return String(v); } catch (err) { /* env access blocked */ }
  try { const t = process.env[name]; return t ? String(t) : ''; } catch (err) { return ''; }
};
const SUPABASE_URL = (getenv('SUPABASE_URL') || getenv('CLINOVA_SUPABASE_URL')).replace(/\/+$/, '');
const ANON_KEY = getenv('SUPABASE_PUBLISHABLE_KEY');
const EMAIL = getenv('SUPABASE_PHARMACIST_EMAIL');
const PASSWORD = getenv('SUPABASE_PHARMACIST_PASSWORD');

const st = $getWorkflowStaticData('global');
const sessionPool = st.clinovaSessions || (st.clinovaSessions = {});
const session = sessionPool[SUPABASE_URL] || (sessionPool[SUPABASE_URL] = { access_token: '', refresh_token: '', expires_at: 0 });

function fail(jsonIn, reason) {
  return [{ json: { ...jsonIn, pharmacist_jwt: '', supabase_url: SUPABASE_URL, supabase_anon_key: ANON_KEY, auth_failed: true, auth_error: reason } }];
}

const params = {
  jsonIn: items.length ? items[0].json : {},
  SUPABASE_URL, ANON_KEY, EMAIL, PASSWORD, session, st,
};

const result = await (async () => {
  if (!SUPABASE_URL || !SUPABASE_URL.startsWith('https://')) {
    return fail(params.jsonIn, 'SUPABASE_URL missing or not https');
  }
  if (!ANON_KEY || !EMAIL || !PASSWORD) {
    return fail(params.jsonIn, 'Missing SUPABASE_PUBLISHABLE_KEY / SUPABASE_PHARMACIST_EMAIL / SUPABASE_PHARMACIST_PASSWORD');
  }
  const now = Date.now();
  if (session.access_token && session.refresh_token && Number(session.expires_at) > now + 60000) {
    return tokenFresh(params);
  }
  if (session.refresh_token) {
    try {
      const refresh = await requestToken.call(this, 'refresh_token', { refresh_token: session.refresh_token });
      return storeSession(params, refresh);
    } catch (err) {
      // fall through to password grant
    }
  }
  if (session.access_token) {
    // Token from an old session may still be valid enough; verify cheaply? skip: password grant is cheap.
  }
  try {
    const login = await requestToken.call(this, 'password', { email: EMAIL, password: PASSWORD });
    return storeSession(params, login);
  } catch (err) {
    return fail(params.jsonIn, 'Supabase authentication failed: ' + String((err && err.message) || err));
  }
})();

function tokenFresh(params) {
  return [{ json: { ...params.jsonIn, pharmacist_jwt: params.session.access_token, supabase_url: params.SUPABASE_URL, supabase_anon_key: params.ANON_KEY, auth_failed: false, auth_error: '' } }];
}

function storeSession(params, authResponse) {
  const access = String((authResponse && authResponse.access_token) || '');
  const refresh = String((authResponse && authResponse.refresh_token) || '');
  const expiresIn = Number((authResponse && authResponse.expires_in) || 3600);
  if (!access) {
    return fail(params.jsonIn, 'Supabase authentication response did not contain an access token.');
  }
  params.session.access_token = access;
  if (refresh) params.session.refresh_token = refresh;
  params.session.expires_at = Date.now() + Math.max(300, expiresIn - 60) * 1000;
  return [{ json: { ...params.jsonIn, pharmacist_jwt: access, supabase_url: params.SUPABASE_URL, supabase_anon_key: params.ANON_KEY, pharmacist_user_id: String(((authResponse.user || {}).id) || ''), auth_failed: false, auth_error: '' } }];
}

async function requestToken(grantType, body) {
  return this.helpers.httpRequest({
    method: 'POST',
    url: SUPABASE_URL + '/auth/v1/token?grant_type=' + grantType,
    json: true,
    headers: { apikey: ANON_KEY },
    body: JSON.stringify(body),
    timeout: 15000,
  });
}

return result;
