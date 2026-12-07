// A local user signs in with an email address; an SSO identity is whatever the identity
// provider asserts. This only spares a round trip: the server applies the full rule, so
// this one must never be stricter than it. zod's own email check is, which is why it
// isn't used here (it rejects non-ASCII addresses and domains without a dot).
export function isInvalidLocalIdentity(identity: string, isSso: boolean): boolean {
  if (isSso) return false;
  const value = identity.trim();
  const at = value.lastIndexOf("@");
  const local = value.slice(0, at);
  const domain = value.slice(at + 1);
  return (
    at < 1 || /\s/.test(value) || local.includes("@") || !domain.split(".").every(Boolean)
  );
}
