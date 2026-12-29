export function isAuthenticatedSession(
  payload,
  now = Date.now()
) {
  return (
    payload?.connected === true &&
    Number.isFinite(payload?.expiresAt) &&
    payload.expiresAt > now
  );
}
