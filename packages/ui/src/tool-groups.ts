// How the Tools view arranges the tools, and how its search matches. Kept apart from the view so it can be tested.
import type { ToolInfo } from "@vibe/protocol";

export const GROUPS = ["clips", "effects", "graphics", "assets", "footage", "files", "timeline"] as const;
export type Group = (typeof GROUPS)[number];

const PREFIXES: Array<[RegExp, Group]> = [
  [/^(clip\.effects|effects?\.|transition\.|motion\.)/, "effects"],
  [/^(file\.|media\.make|sound\.make|link\.|sequence\.export|timeline\.export)/, "files"],
  [/^(clips?\.|track\.|cleanup\.)/, "clips"],
  [/^(graphics?\.|captions\.|chapters\.|template\.)/, "graphics"],
  [/^(assets?\.|attachment\.)/, "assets"],
  [/^(media\.|speech\.|transcript\.|audio\.)/, "footage"],
];

/** A tool nobody sorted still shows, under Timeline. */
export const groupOf = (tool: Pick<ToolInfo, "name">): Group => PREFIXES.find(([pattern]) => pattern.test(tool.name))?.[1] ?? "timeline";

/** Ignores case, accents, Arabic vowel marks and the different forms of alef. */
export const searchable = (text: string): string => text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();

/** Every word of the search is somewhere in the texts (the translated and the English ones). */
export function matches(query: string, texts: string[]): boolean {
  const hay = searchable(texts.join(" \n "));
  return searchable(query).split(/\s+/).every((word) => hay.includes(word));
}
