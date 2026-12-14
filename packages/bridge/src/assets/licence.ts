// What a licence allows, reduced to what matters when a file goes into someone's video.
//
// Only four are accepted for anything fetched from the web: CC0, the Public Domain Mark, CC BY
// and CC BY-SA. The others are left out on purpose. "NonCommercial" rules out a monetised
// video, and "NoDerivatives" arguably rules out putting the work into a video at all.

export interface Licence {
  /** cc0, pdm, by, by-sa, or "unknown" */
  id: string;
  /** what the person is shown, such as "CC BY 4.0" */
  name: string;
  url: string | null;
  /** the licence asks for the author to be named */
  needsCredit: boolean;
  /** the licence asks for works built on it to carry the same licence */
  shareAlike: boolean;
}

const KNOWN: Record<string, { label: string; path: string; versioned: boolean; needsCredit: boolean; shareAlike: boolean }> = {
  cc0: { label: "CC0", path: "publicdomain/zero/1.0/", versioned: false, needsCredit: false, shareAlike: false },
  pdm: { label: "Public domain", path: "publicdomain/mark/1.0/", versioned: false, needsCredit: false, shareAlike: false },
  by: { label: "CC BY", path: "licenses/by/", versioned: true, needsCredit: true, shareAlike: false },
  "by-sa": { label: "CC BY-SA", path: "licenses/by-sa/", versioned: true, needsCredit: true, shareAlike: true },
};

/** The licence codes a search asks a provider for. */
export const ACCEPTED_LICENCES = Object.keys(KNOWN);

/** For a file whose licence Vibe Editor was never told, such as one the person supplied. */
export const UNKNOWN_LICENCE: Licence = { id: "unknown", name: "Unknown", url: null, needsCredit: false, shareAlike: false };

/**
 * Reads a provider's licence code and version. Null means "not one of the accepted licences",
 * which includes every code this file has never heard of. The link is always rebuilt from the
 * code, never taken from the provider.
 */
export function parseLicence(code: unknown, version: unknown): Licence | null {
  if (typeof code !== "string") return null;
  const known = KNOWN[code.trim().toLowerCase()];
  if (!known) return null;
  if (!known.versioned) return { id: code.trim().toLowerCase(), name: known.label, url: `https://creativecommons.org/${known.path}`, needsCredit: known.needsCredit, shareAlike: known.shareAlike };
  const v = typeof version === "string" && /^[1-4]\.[05]$/.test(version.trim()) ? version.trim() : null;
  // Without a version the exact terms are not known, so it is not accepted.
  if (!v) return null;
  return { id: code.trim().toLowerCase(), name: `${known.label} ${v}`, url: `https://creativecommons.org/${known.path}${v}/`, needsCredit: known.needsCredit, shareAlike: known.shareAlike };
}

/** The line to put in a video's description. */
export function creditLine(title: string, creator: string | null, licence: Licence, pageUrl: string | null): string {
  const by = creator ? ` by ${creator}` : "";
  const where = pageUrl ? ` ${pageUrl}` : "";
  return `"${title}"${by}, ${licence.name}${licence.url ? ` (${licence.url})` : ""}.${where}`.trim();
}
