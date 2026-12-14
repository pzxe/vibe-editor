// Tool registry: everything Vibe Editor can do, what class of action it is, and which
// Premiere features it needs. Tools whose features are missing are reported as unavailable
// and refused, so nothing is ever offered that cannot run.
//
// The rule that matters most: tools of class "mutate" or "destructive" (one raw operation) are
// never callable by an AI engine. An engine changes the timeline only through timeline.edit,
// which hands operations to the execution pipeline: checked, checkpointed, verified, recorded,
// and confirmed by the person first whenever something would be removed.
import { DESTRUCTIVE, locateClip } from "@vibe/protocol";
import type { Capabilities, Operation, SequenceSnapshot, OperationType, ToolClass, ToolInfo } from "@vibe/protocol";

export interface ToolDefinition {
  name: string;
  title: string;
  description: string;
  class: ToolClass;
  requires: string[];
  reversible: boolean;
}

/** Every editing tool needs the executor to support approved-plan execution. */
const EDIT = "plan.execute";

const OPERATION_TOOLS: Record<OperationType, Omit<ToolDefinition, "name" | "class" | "reversible">> = {
  "clip.move": { title: "Move clip", description: "Moves a clip in time, or to another track of the same kind. Refused if it would overlap another clip.", requires: [EDIT, "clip.move"] },
  "clip.trim": { title: "Trim clip", description: "Sets where a clip starts and ends on the timeline, keeping its frames in place.", requires: [EDIT, "clip.trim"] },
  "clip.remove": { title: "Remove clip", description: "Removes a clip from the timeline. Cannot be undone by Vibe Editor; a checkpoint is always saved first.", requires: [EDIT, "clip.remove"] },
  "clip.setDisabled": { title: "Enable or disable clip", description: "Turns a clip off without removing it, or back on.", requires: [EDIT, "clip.disable"] },
  "clip.split": { title: "Cut clip in two", description: "Cuts a clip in two at a timeline time. Both halves keep its effects.", requires: [EDIT, "clip.split"] },
  "graphic.place": { title: "Place graphic", description: "Puts a graphic Vibe Editor rendered on a video track as a new clip.", requires: [EDIT, "graphic.place"] },
  "asset.place": { title: "Place asset", description: "Puts a picture, sound or video from the asset library on a track as a new clip.", requires: [EDIT, "asset.place"] },
  "graphic.remove": { title: "Take graphic off", description: "Takes a rendered graphic off the timeline. Its file is kept. Put back through the checkpoint.", requires: [EDIT, "graphic.place"] },
  "clip.rename": { title: "Rename clip", description: "Changes the name a clip shows on the timeline.", requires: [EDIT, "clip.rename"] },
  "track.setMuted": { title: "Mute or unmute track", description: "Mutes a track, or turns it back on.", requires: [EDIT, "track.mute"] },
  "effect.add": { title: "Add effect", description: "Adds an effect from this Premiere's catalog to a clip.", requires: [EDIT, "effects.video", "effects.read"] },
  "effect.remove": { title: "Remove effect", description: "Removes an effect from a clip. Put back through the checkpoint, not step by step.", requires: [EDIT, "effects.remove", "effects.read"] },
  "effect.setParam": { title: "Set effect setting", description: "Sets one setting of an effect, or of a clip's own Motion, Opacity or Volume.", requires: [EDIT, "effects.params", "effects.read"] },
  "effect.setKeyframes": { title: "Animate effect setting", description: "Replaces the keyframes of one setting. Smooth starts and stops are made from closely spaced keyframes.", requires: [EDIT, "effects.keyframes", "effects.read"] },
  "transition.add": { title: "Add transition", description: "Adds a transition at the start or end of a clip.", requires: [EDIT, "transitions.video"] },
  "transition.remove": { title: "Remove transition", description: "Removes the transition at the start or end of a clip.", requires: [EDIT, "transitions.video"] },
  "marker.add": { title: "Add marker", description: "Adds a sequence marker.", requires: [EDIT, "markers"] },
  "marker.remove": { title: "Remove marker", description: "Removes a sequence marker.", requires: [EDIT, "markers"] },
  "clip.setSpeed": { title: "Change speed", description: "Plays a clip faster, slower or backwards.", requires: [EDIT, "clip.speed"] },
  "clips.link": { title: "Link clips", description: "Links clips that belong together, or takes the link apart.", requires: [EDIT, "clip.link"] },
  "track.add": { title: "Add tracks", description: "Adds empty video or audio tracks.", requires: [EDIT, "track.manage"] },
  "track.remove": { title: "Remove empty track", description: "Removes a track that has nothing on it.", requires: [EDIT, "track.manage"] },
  "track.rename": { title: "Rename track", description: "Changes the name of a track.", requires: [EDIT, "track.manage"] },
  "track.setLocked": { title: "Lock or unlock track", description: "Locks a track against changes, or unlocks it.", requires: [EDIT, "track.manage"] },
  "captions.place": { title: "Add caption track", description: "Puts a subtitle file in the sequence as captions whose text stays editable in Premiere.", requires: [EDIT, "captions.write"] },
  "template.place": { title: "Place template", description: "Puts a motion graphics template (.mogrt) on the timeline and fills in its texts.", requires: [EDIT, "mogrt.insert"] },
  "text.place": { title: "Write text", description: "Puts real Premiere text on a video track, with a font, a style and a movement. Everything about it stays editable in Premiere.", requires: [EDIT, "graphics.createText"] },
  "bin.create": { title: "Create bin", description: "Creates a bin in the project.", requires: [EDIT, "project.organise"] },
  "item.move": { title: "Move project items", description: "Moves project items into a bin.", requires: [EDIT, "project.organise"] },
  "item.rename": { title: "Rename project item", description: "Changes the name of an item or bin in the project.", requires: [EDIT, "project.organise"] },
  "media.import": { title: "Import files", description: "Imports files into the Premiere project.", requires: [EDIT, "project.organise"] },
  "sequence.create": { title: "Create sequence", description: "Creates a sequence, empty or from project items.", requires: [EDIT, "sequence.manage"] },
  "sequence.duplicate": { title: "Copy sequence", description: "Makes a copy of the open sequence.", requires: [EDIT, "sequence.manage"] },
  "sequence.open": { title: "Open sequence", description: "Opens another sequence of the project.", requires: [EDIT, "sequence.manage"] },
  "sequence.rename": { title: "Rename sequence", description: "Changes the name of the open sequence.", requires: [EDIT, "sequence.manage"] },
  "sequence.resize": { title: "Change picture size", description: "Changes the picture size of the open sequence, for example to vertical.", requires: [EDIT, "sequence.manage"] },
  "sequence.setInOut": { title: "Set in and out points", description: "Sets or clears the in and out points of the sequence.", requires: [EDIT, "sequence.manage"] },
  "sequence.export": { title: "Export sequence", description: "Writes the open sequence to a file through Premiere.", requires: [EDIT, "export.sequence"] },
};

const OTHER_TOOLS: ToolDefinition[] = [
  { name: "sequence.read", title: "Read timeline", description: "Reads the tracks, clips, markers, selection and playhead of the active sequence.", class: "read", requires: ["sequence.read"], reversible: true },
  { name: "timeline.edit", title: "Edit timeline", description: "Applies a list of operations through the execution pipeline. Asks the person first when a step removes something, or when they chose to confirm every change.", class: "edit", requires: [EDIT], reversible: true },
  { name: "timeline.undo", title: "Undo a change", description: "Puts back one change Claude made, when the person asks for it.", class: "edit", requires: [EDIT], reversible: true },
  { name: "history.read", title: "Read recent changes", description: "Lists the latest changes Vibe Editor made, with their results.", class: "read", requires: [], reversible: true },
  { name: "clip.effects", title: "Read a clip's effects", description: "Lists a clip's effects, their settings and keyframes, and its transitions.", class: "read", requires: ["sequence.read", "effects.read"], reversible: true },
  { name: "effects.list", title: "List effects", description: "Lists the video effects and transitions installed in this Premiere.", class: "read", requires: ["effects.video"], reversible: true },
  { name: "fonts.list", title: "List fonts", description: "Lists the fonts on this computer that texts in Premiere can use.", class: "read", requires: ["graphics.createText"], reversible: true },
  { name: "graphics.templates", title: "List graphic templates", description: "Lists the graphics Vibe Editor can make and their settings.", class: "read", requires: [], reversible: true },
  { name: "graphic.create", title: "Make a graphic", description: "Renders an animated graphic with a transparent background, from a template or a page written for it, and shows a preview in the chat.", class: "generate", requires: [], reversible: true },
  { name: "workflow.open", title: "Open a workflow", description: "Gives Claude the steps of a workflow pack that is switched on.", class: "read", requires: [], reversible: true },
  { name: "cleanup.plan", title: "Find pauses to cut", description: "Works out the cuts and removals that take the silent pauses out of a recording. Changes nothing itself.", class: "analyze", requires: ["sequence.read"], reversible: true },
  { name: "captions.make", title: "Make captions", description: "Transcribes a clip on this computer and prepares its captions as editable Premiere text. Places nothing itself.", class: "generate", requires: ["sequence.read"], reversible: true },
  { name: "captions.export", title: "Save subtitles", description: "Writes what is said as a subtitle file (SRT or VTT) or as plain text, for one recording or the whole timeline.", class: "generate", requires: [], reversible: true },
  { name: "transcript.open", title: "Open the transcript", description: "Shows what is said in a recording as text in the chat, line by line, where you can correct it.", class: "generate", requires: [], reversible: true },
  { name: "transcript.fix", title: "Correct the transcript", description: "Corrects a misheard word or name. Captions and subtitles made afterwards use it.", class: "generate", requires: [], reversible: true },
  { name: "chapters.plan", title: "Make chapters", description: "Checks a list of chapters against YouTube's rules and writes it as text for the video's description.", class: "analyze", requires: ["sequence.read"], reversible: true },
  { name: "audio.clean", title: "Clean up sound", description: "Makes a copy of a clip's sound with less background noise, at a normal speaking level. The original is kept.", class: "generate", requires: ["sequence.read"], reversible: true },
  { name: "motion.plan", title: "Work out a move", description: "Works out the keyframes for a ready-made zoom, pop or fade on one clip. Changes nothing itself.", class: "analyze", requires: ["sequence.read"], reversible: true },
  { name: "assets.search", title: "Search assets", description: "Looks for a picture or sound in the library and, unless switched off, among openly licensed files on the web (Openverse).", class: "generate", requires: [], reversible: true },
  { name: "asset.add", title: "Add to library", description: "Keeps a search result or an attached file in the asset library, with its source and licence.", class: "generate", requires: [], reversible: true },
  { name: "assets.credits", title: "List credits", description: "Lists the credit lines for library assets that are on the timeline.", class: "read", requires: ["sequence.read"], reversible: true },
  { name: "attachment.view", title: "Look at an attachment", description: "Shows Claude a file the person attached: an image, frames of a video, or text.", class: "analyze", requires: [], reversible: true },
  { name: "media.frames", title: "Look at footage", description: "Extracts still frames from a clip on the timeline so Claude can see the picture.", class: "analyze", requires: ["sequence.read"], reversible: true },
  { name: "media.scenes", title: "Find scene changes", description: "Finds the moments where the picture changes abruptly in a clip or an attached video.", class: "analyze", requires: [], reversible: true },
  { name: "media.sounds", title: "Find sudden sounds", description: "Finds the moments where the sound jumps up in a clip or an attached recording.", class: "analyze", requires: [], reversible: true },
  { name: "media.overview", title: "Look over footage", description: "Shows Claude a grid of small frames chosen where the picture or sound changes.", class: "analyze", requires: [], reversible: true },
  { name: "media.transcribe", title: "Transcribe speech", description: "Turns the speech in a clip or an attached recording into text with times, on this computer.", class: "analyze", requires: [], reversible: true },
  { name: "speech.search", title: "Search speech", description: "Finds where a word or phrase is spoken, in one recording or across the timeline.", class: "analyze", requires: [], reversible: true },
  { name: "person.ask", title: "Ask you questions", description: "Puts questions with ready answers in the chat, when you switched that on in Settings.", class: "read", requires: [], reversible: true },
  { name: "extras.list", title: "See installed plugins", description: "Lists the plugins and packs installed from the Plugins page, and how Claude can use them.", class: "read", requires: [], reversible: true },
  { name: "project.read", title: "Read the project", description: "Lists the bins, files and sequences of the Premiere project.", class: "read", requires: ["project.organise"], reversible: true },
  { name: "timeline.look", title: "Look at the finished picture", description: "Shows Claude frames of the sequence as they really look, with effects, titles and colour.", class: "analyze", requires: ["export.frame"], reversible: true },
  { name: "playback.control", title: "Play or stop", description: "Plays the sequence in Premiere, or stops it.", class: "read", requires: ["playback.control"], reversible: true },
  { name: "timeline.export", title: "Export the video", description: "Exports the open sequence to a video or sound file with one of Premiere's own presets.", class: "edit", requires: [EDIT, "export.sequence"], reversible: true },
  { name: "file.create", title: "Create a file", description: "Writes a text file, a table, a web page, a PDF or a picture, and shares it in the chat.", class: "generate", requires: [], reversible: true },
  { name: "media.make", title: "Make a video or sound file", description: "Makes a new file from a clip, an attachment or a library file: another format, part of it, another speed, colours, blur, reverse and more. The original is kept.", class: "generate", requires: [], reversible: true },
  { name: "sound.make", title: "Make a sound", description: "Makes simple sounds on this computer: tones, whooshes, risers, impacts, clicks and noise.", class: "generate", requires: [], reversible: true },
  { name: "media.listen", title: "Examine the sound", description: "Shows Claude a picture of a sound: how loud it is, how high and how it changes.", class: "analyze", requires: [], reversible: true },
  { name: "media.motion", title: "Look at movement", description: "Shows Claude many frames in a row from a short stretch, to follow how something moves.", class: "analyze", requires: [], reversible: true },
  { name: "link.open", title: "Open a link", description: "Reads a web page, or fetches a picture, sound or video, from a link you wrote in the chat.", class: "generate", requires: [], reversible: true },
  { name: "media.silence", title: "Find silence", description: "Finds the silent stretches in a clip or an attached recording.", class: "analyze", requires: [], reversible: true },
];

export const TOOLS: ToolDefinition[] = [
  ...OTHER_TOOLS,
  ...(Object.entries(OPERATION_TOOLS) as Array<[OperationType, (typeof OPERATION_TOOLS)[OperationType]]>).map(([name, tool]) => ({
    ...tool,
    name,
    class: (DESTRUCTIVE.has(name) ? "destructive" : "mutate") as ToolClass,
    reversible: !DESTRUCTIVE.has(name),
  })),
];

export const isEngineCallable = (tool: ToolDefinition) => tool.class !== "mutate" && tool.class !== "destructive";

export const NOT_CONNECTED = "Premiere is not connected.";
export const NOT_IN_THIS_PREMIERE = "This Premiere cannot do it.";
export const NOT_SET_UP = "It is not set up on this computer (see the setup guide).";
export const WORKFLOW_OFF = "Its workflow is switched off in Settings.";

export function listTools(capabilities: Capabilities | null): ToolInfo[] {
  return TOOLS.map((tool) => {
    const missing = tool.requires.filter((feature) => capabilities?.features[feature] !== true);
    return { ...tool, engineCallable: isEngineCallable(tool), available: missing.length === 0, missing, reason: missing.length === 0 ? null : !capabilities ? NOT_CONNECTED : NOT_IN_THIS_PREMIERE };
  });
}

/** Why an operation type cannot be used with the connected Premiere, or null when it can. */
export function unavailableReason(type: OperationType, capabilities: Capabilities | null): string | null {
  if (!capabilities) return "Premiere is not connected.";
  const tool = OPERATION_TOOLS[type];
  const missing = tool.requires.filter((feature) => capabilities.features[feature] !== true);
  return missing.length === 0 ? null : `"${tool.title}" is not available in this version of Premiere.`;
}

/** The effect or transition an operation names is not one this Premiere has. null when it is, or when nothing is named. */
export function catalogIssue(operation: Operation, capabilities: Capabilities | null, sequence: SequenceSnapshot | null = null): string | null {
  if (operation.type !== "effect.add" && operation.type !== "transition.add" && operation.type !== "transition.remove" && operation.type !== "effect.remove") return null;
  const catalog = capabilities?.catalog;
  // A sound clip takes other effects and transitions than a picture does, and not every Premiere lets us add them.
  const audio = sequence !== null && locateClip(sequence, operation.clipId)?.kind === "audio";
  if (audio && capabilities?.features[operation.type.startsWith("effect") ? "effects.audio" : "transitions.audio"] !== true) return `Adding or removing ${operation.type.startsWith("effect") ? "effects" : "transitions"} on sound clips is not available in this version of Premiere.`;
  if (operation.type === "transition.remove" || operation.type === "effect.remove") return null;
  const list = operation.type === "effect.add" ? (audio ? catalog?.audioEffects : catalog?.effects) : audio ? catalog?.audioTransitions : catalog?.transitions;
  if (list?.some((entry) => entry.matchName === operation.matchName)) return null;
  return `This Premiere has no ${operation.type === "effect.add" ? "effect" : "transition"}${audio ? " for sound" : ""} with the match name "${operation.matchName}". Use one from its catalog.`;
}

/** Everything that stops an operation before the timeline is even looked at. */
export const operationIssue = (operation: Operation, capabilities: Capabilities | null, sequence: SequenceSnapshot | null = null): string | null => unavailableReason(operation.type, capabilities) ?? catalogIssue(operation, capabilities, sequence);

/** What may be used: without the undocumented interface when the person switched it off. */
export function allowed(capabilities: Capabilities | null, internal: boolean): Capabilities | null {
  if (!capabilities || internal || !capabilities.internal?.length) return capabilities;
  return { ...capabilities, features: { ...capabilities.features, ...Object.fromEntries(capabilities.internal.map((name) => [name, false])) } };
}

/** The name Premiere shows for an effect or transition, for sentences people read. */
export const displayNameOf = (capabilities: Capabilities | null) => (matchName: string): string | undefined =>
  [...(capabilities?.catalog?.effects ?? []), ...(capabilities?.catalog?.transitions ?? []), ...(capabilities?.catalog?.audioEffects ?? []), ...(capabilities?.catalog?.audioTransitions ?? [])].find((entry) => entry.matchName === matchName)?.name;
