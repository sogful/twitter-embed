function unquote(value) {
  const text = String(value ?? "").trim();
  if (
    (text.startsWith("\"") && text.endsWith("\"")) ||
    (text.startsWith("'") && text.endsWith("'"))
  ) {
    return text.slice(1, -1);
  }
  return text;
}

function firstEnv(env, keys) {
  for (const key of keys) {
    const value = unquote(env?.[key]);
    if (value) return value;
  }
  return "";
}

/*//////////////////////////////////////////////////////////////////////*/

export function loadSessions(env = {}) {
  const sessions = [];
  const legacySlots = new Set();
  for (const key of Object.keys(env)) {
    const match = /^(?:(\d+)[-_]XAUTHTOKEN|X_AUTH_(\d+)|XAUTHTOKEN_(\d+))$/.exec(key);
    if (match) legacySlots.add(match[1] ?? match[2] ?? match[3]);
  }
  for (const label of [...legacySlots].sort((left, right) => Number(left) - Number(right))) {
    const authKeys = [label + "-XAUTHTOKEN", label + "_XAUTHTOKEN", "X_AUTH_" + label, "XAUTHTOKEN_" + label];
    const ct0Keys = [label + "-XCT0", label + "_XCT0", "X_CT0_" + label, "XCT0_" + label];
    const authToken = firstEnv(env, authKeys);
    const ct0 = firstEnv(env, ct0Keys);
    if (authToken && ct0) sessions.push({ label, authToken, ct0 });
  }

  const packed = unquote(env?.X_SESSIONS);
  if (packed) {
    try {
      const parsed = JSON.parse(packed);
      if (Array.isArray(parsed)) {
        for (const [index, item] of parsed.entries()) {
          const authToken = unquote(item?.auth_token ?? item?.authToken);
          const ct0 = unquote(item?.ct0);
          if (authToken && ct0) {
            sessions.push({ label: `packed-${index + 1}`, authToken, ct0 });
          }
        }
      }
    } catch {
    }
  }

  const seen = new Set();
  return sessions.filter((session) => {
    const key = `${session.authToken}:${session.ct0}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
