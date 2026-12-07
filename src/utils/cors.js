/**
 * Shared CORS origin matching for the REST API (Netlify) and the realtime
 * service (Render). Supports:
 *   - "*"                          any origin
 *   - exact origins                 https://app.vercel.app (trailing "/" ignored)
 *   - one-label wildcards           https://*.vercel.app  (Vercel preview URLs)
 */
function normalize(origin) {
  return String(origin || '').trim().replace(/\/+$/, '').toLowerCase();
}

function wildcardToRegExp(pattern) {
  const escaped = pattern.split('*').map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'));
  return new RegExp(`^${escaped.join('[a-z0-9-]+')}$`, 'i');
}

function originAllowed(allowedOrigins, origin) {
  const list = Array.isArray(allowedOrigins) ? allowedOrigins : [];
  if (list.includes('*')) return true;
  const o = normalize(origin);
  if (!o) return false;
  return list.some((entry) => {
    const e = normalize(entry);
    if (!e) return false;
    if (e === o) return true;
    return e.includes('*') && wildcardToRegExp(e).test(o);
  });
}

module.exports = { originAllowed, normalize };
