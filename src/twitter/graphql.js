import X_QUERIES from "../../assets/queries.json" with {type: "json"};

const WEB_BEARER =
  "AAAAAAAAAAAAAAAAAAAAANRILgAAAAAAnNwIzUejRCOuH5E6I8xnZz4puTs%3D1Zv7ttfk8LF81IUq16cHjhLTvJu4FA33AGWWjCpTnA";
const GRAPHQL_BASE = "https://api.x.com/graphql";
const AUTH_COOLDOWN_MS = 30 * 60 * 1000;
const RATE_COOLDOWN_MS = 60 * 1000;
const QUERY_BUDGET_MS = 5_000;

let rotation = 0;
const cooledUntil = new Map();

function orderedSessions(sessions, operation) {
  const now = Date.now();
  const start = rotation % sessions.length;
  rotation += 1;
  return [...sessions.slice(start), ...sessions.slice(0, start)]
    .filter(({label}) => (cooledUntil.get(label) ?? 0) <= now &&
      (cooledUntil.get(label + "/" + operation) ?? 0) <= now);
}

function cool(session, status, operation) {
  cooledUntil.set(
    operation ? session.label + "/" + operation : session.label,
    Date.now() + (status === 429 ? RATE_COOLDOWN_MS : AUTH_COOLDOWN_MS),
  );
}

export function resetSessionRotation() {
  rotation = 0;
  cooledUntil.clear();
}

/*//////////////////////////////////////////////////////////////////////*/

export async function graphql(sessions, name, variables, { timeoutMs = 3_500 } = {}) {
  const query = X_QUERIES[name];
  if (!query) throw new Error(`Unknown twitter query ${name}`);

  const url = new URL(`${GRAPHQL_BASE}/${query.id}/${name}`);
  const providers = Object.fromEntries((query.providers ?? []).map((provider) =>
    ["__relay_internal__pv__" + provider, true]));
  url.searchParams.set("variables", JSON.stringify({...providers, ...variables}));
  const features = query.features ?? X_QUERIES[query.featuresFrom]?.features;
  if (features && Object.keys(features).length) {
    url.searchParams.set("features", JSON.stringify(features));
  }

  return twitterJson(sessions, url, {name, timeoutMs, select: (json) => json?.data});
}

export async function twitterJson(sessions, url, {
  name = "request", timeoutMs = 3_500, language = "en", select = (json) => json,
} = {}) {
  if (!sessions?.length) throw new Error("No twitter sessions configured");

  let lastError = null;
  const deadline = Date.now() + QUERY_BUDGET_MS;
  for (const session of orderedSessions(sessions, name)) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) break;
    try {
      const response = await fetch(url, {
        headers: {
          Accept: "application/json",
          Authorization: `Bearer ${WEB_BEARER}`,
          "x-csrf-token": session.ct0,
          "x-twitter-auth-type": "OAuth2Session",
          "x-twitter-active-user": "yes",
          "x-twitter-client-language": language,
          cookie: `auth_token=${session.authToken}; ct0=${session.ct0}`,
          Referer: "https://x.com/",
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        },
        redirect: "manual",
        signal: AbortSignal.timeout(Math.min(timeoutMs, remaining)),
      });
      const text = await response.text();
      let json = null;
      try {
        json = text ? JSON.parse(text) : null;
      } catch {
        json = null;
      }

      const errorCode = json?.errors?.[0]?.code;
      const authFailed = response.status === 401 || errorCode === 32 || errorCode === 353;
      if (response.status === 429 || response.status === 403 || authFailed) {
        cool(session, response.status, authFailed ? null : name);
        lastError = new Error(`twitter session ${session.label} returned HTTP ${response.status}`);
        lastError.status = response.status;
        continue;
      }
      const result = response.ok ? select(json) : null;
      if (!result) {
        lastError = new Error(`twitter ${name} returned HTTP ${response.status}`);
        lastError.status = response.status;
        continue;
      }
      return result;
    } catch (error) {
      lastError = error;
    }
  }

  throw lastError ?? new Error(`twitter ${name} failed`);
}
