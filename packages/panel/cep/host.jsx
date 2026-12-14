// The part of the CEP panel that runs inside Premiere Pro's own script engine (ExtendScript).
//
// ExtendScript is JavaScript from 1999: no JSON, no Array.indexOf, no Object.keys. Keep it that way.
// Functions from the published scripting guide are used, except in the requests named `inner_…`:
// those go through QE, an interface Adobe does not document, and the person can switch them off.
//
// VIBE.call(name, args) is the only way in, and only the names in `api` exist. Every answer is
// text: {"ok":true,"value":…} or {"ok":false,"error":"…"}.
//
// STATUS: never run inside Premiere. Tested against the stand-in in test/fake-extendscript.ts.
// What only a real Premiere can answer is marked UNVERIFIED and listed in
// docs/REAL_PREMIERE_CHECKLIST.md.
var VIBE = (function () {
  var TICKS = 254016000000;
  var BIN_NAME = "Vibe Editor";

  // ---- plain text out ----

  function quote(text) {
    var out = '"';
    for (var i = 0; i < text.length; i++) {
      var c = text.charAt(i);
      var n = text.charCodeAt(i);
      if (c === '"' || c === "\\") out += "\\" + c;
      else if (n < 32 || n > 126) out += "\\u" + ("0000" + n.toString(16)).slice(-4);
      else out += c;
    }
    return out + '"';
  }

  function encode(value) {
    if (value === null || value === undefined) return "null";
    if (typeof value === "string") return quote(value);
    if (typeof value === "number") return isFinite(value) ? String(value) : "null";
    if (typeof value === "boolean") return value ? "true" : "false";
    var parts = [];
    if (value instanceof Array) {
      for (var i = 0; i < value.length; i++) parts.push(encode(value[i]));
      return "[" + parts.join(",") + "]";
    }
    for (var key in value) if (value.hasOwnProperty(key) && value[key] !== undefined) parts.push(quote(key) + ":" + encode(value[key]));
    return "{" + parts.join(",") + "}";
  }

  // ---- small helpers ----

  function fail(message) {
    throw new Error(message);
  }

  function time(seconds) {
    var t = new Time();
    t.seconds = seconds;
    return t;
  }

  function near(a, b, tolerance) {
    return Math.abs(a - b) <= tolerance;
  }

  /** Runs `read`; gives `otherwise` when Premiere refuses. For details that must not hide the rest. */
  function attempt(read, otherwise) {
    try {
      return read();
    } catch (e) {
      return otherwise;
    }
  }

  function openSequence() {
    var sequence = app.project ? app.project.activeSequence : null;
    if (!sequence) fail("No sequence is open.");
    return sequence;
  }

  function tracksOf(sequence, kind) {
    return kind === "video" ? sequence.videoTracks : sequence.audioTracks;
  }

  function trackAt(sequence, kind, index) {
    var tracks = tracksOf(sequence, kind);
    if (index >= tracks.numTracks) fail("There is no " + kind + " track " + (index + 1) + ".");
    return tracks[index];
  }

  function halfFrame(sequence) {
    var perFrame = Number(sequence.timebase);
    return (perFrame > 0 ? perFrame / TICKS : 1 / 30) / 2 + 0.0001;
  }

  /** `at` is how the last reading named a clip: its kind, track, start and end. */
  function find(sequence, at) {
    var clips = trackAt(sequence, at.kind, at.track).clips;
    for (var i = 0; i < clips.numItems; i++) {
      if (String(clips[i].start.ticks) === at.start && String(clips[i].end.ticks) === at.end) return clips[i];
    }
    return fail("That clip is no longer on the timeline.");
  }

  function startingAt(sequence, kind, track, seconds) {
    var clips = trackAt(sequence, kind, track).clips;
    for (var i = 0; i < clips.numItems; i++) if (near(clips[i].start.seconds, seconds, halfFrame(sequence))) return clips[i];
    return null;
  }

  function address(kind, track, item) {
    return { kind: kind, track: track, start: String(item.start.ticks), end: String(item.end.ticks) };
  }

  function mediaPath(item) {
    return attempt(function () {
      return item.projectItem ? String(item.projectItem.getMediaPath() || "") : "";
    }, "");
  }

  // ---- reading ----

  function isColour(param, value) {
    // UNVERIFIED: that a colour setting answers getColorValue with four channels and others do not.
    // Without this check a colour, which getValue gives as one big number, would look like an ordinary one.
    if (typeof value !== "number") return false;
    return attempt(function () {
      var colour = param.getColorValue();
      return Boolean(colour && colour.length >= 4);
    }, false);
  }

  function plain(param, value) {
    if (typeof value === "number" && isFinite(value) && !isColour(param, value)) return { type: "number", value: value };
    if (typeof value === "boolean") return { type: "boolean", value: value };
    if (value instanceof Array && value.length === 2 && typeof value[0] === "number" && typeof value[1] === "number") return { type: "point", value: [value[0], value[1]] };
    return { type: "other", value: null };
  }

  function readParam(param, index) {
    var varying = attempt(function () {
      return Boolean(param.isTimeVarying());
    }, false);
    var keys = [];
    var raw;
    if (varying) {
      var times = param.getKeys() || [];
      for (var i = 0; i < times.length && i < 5000; i++) {
        var read = plain(param, param.getValueAtKey(times[i]));
        if (read.type === "number" || read.type === "point") keys.push({ at: times[i].seconds, value: read.value });
      }
      raw = times.length > 0 ? param.getValueAtKey(times[0]) : param.getValue();
    } else {
      raw = param.getValue();
    }
    var now = plain(param, raw);
    return { index: index, name: String(param.displayName || ""), type: now.type, value: now.value, varying: varying, keys: now.type === "other" ? [] : keys };
  }

  function readEffects(item) {
    var effects = [];
    for (var c = 0; c < item.components.numItems && c < 100; c++) {
      var component = item.components[c];
      var params = [];
      for (var p = 0; p < component.properties.numItems && p < 300; p++) {
        var one = attempt(function () {
          return readParam(component.properties[p], p);
        }, null);
        if (one) params.push(one);
      }
      effects.push({ matchName: String(component.matchName || ""), name: String(component.displayName || ""), params: params });
    }
    return effects;
  }

  /**
   * The last moment of the file a clip shows. Premiere 26.5.1 leaves outPoint as it was when a
   * script moves the clip's end, so it is worked out from what is on the timeline.
   */
  function sourceEnd(item) {
    var speed = attempt(function () { return Number(item.getSpeed()); }, 0);
    var backwards = attempt(function () { return Boolean(Number(item.isSpeedReversed())); }, false);
    if (!(speed > 0) || backwards) return item.outPoint.seconds;
    return item.inPoint.seconds + (item.end.seconds - item.start.seconds) * speed;
  }

  function readTrack(track, index, kind) {
    var clips = [];
    var i;
    for (i = 0; i < track.clips.numItems; i++) {
      var item = track.clips[i];
      clips.push({
        name: String(item.name || ""),
        start: item.start.seconds,
        end: item.end.seconds,
        startTicks: String(item.start.ticks),
        endTicks: String(item.end.ticks),
        sourceIn: item.inPoint.seconds,
        sourceOut: sourceEnd(item),
        speed: attempt(function () { return Number(item.getSpeed()); }, 1),
        reversed: attempt(function () { return Boolean(Number(item.isSpeedReversed())); }, false),
        disabled: Boolean(item.disabled),
        selected: attempt(function () { return Boolean(item.isSelected()); }, false),
        adjustment: kind === "video" && attempt(function () { return Boolean(item.isAdjustmentLayer()); }, false),
        file: mediaPath(item)
      });
    }
    var transitions = [];
    if (track.transitions) {
      attempt(function () {
        for (i = 0; i < track.transitions.numItems; i++) {
          var t = track.transitions[i];
          transitions.push({ name: String(t.name || ""), matchName: String(t.matchName || ""), start: t.start.seconds, end: t.end.seconds });
        }
      });
    }
    return {
      index: index,
      name: String(track.name || ""),
      muted: attempt(function () { return Boolean(track.isMuted()); }, false),
      clips: clips,
      transitions: transitions
    };
  }

  function eachMarker(sequence, visit) {
    var marker = sequence.markers.getFirstMarker();
    for (var i = 0; marker && i < 10000; i++) {
      if (visit(marker) === false) return;
      marker = sequence.markers.getNextMarker(marker);
    }
  }

  /** Where every clip is, as one line of text per clip. */
  function positions(sequence) {
    var lines = [];
    var kinds = ["video", "audio"];
    for (var k = 0; k < 2; k++) {
      var tracks = tracksOf(sequence, kinds[k]);
      for (var t = 0; t < tracks.numTracks; t++) {
        for (var i = 0; i < tracks[t].clips.numItems; i++) {
          var item = tracks[t].clips[i];
          lines.push(kinds[k] + t + ":" + item.start.ticks + ":" + item.end.ticks);
        }
      }
    }
    return lines;
  }

  // ---- placing ----

  /** The lowest track of a kind with nothing between two times, or -1. */
  function freeTrack(sequence, kind, start, end) {
    var tracks = tracksOf(sequence, kind);
    for (var t = 0; t < tracks.numTracks; t++) {
      var busy = false;
      for (var i = 0; i < tracks[t].clips.numItems; i++) {
        var item = tracks[t].clips[i];
        if (item.start.seconds < end - 0.000001 && start < item.end.seconds - 0.000001) busy = true;
      }
      if (!busy) return t;
    }
    return -1;
  }

  /**
   * Puts a project item on one track. `both` says that its file may hold picture and sound: the
   * half that was not asked for goes to a track that is empty there, and is taken off again
   * unless `keepOther`. Fails when anything that was on the timeline before is not there after.
   */
  function overwrite(sequence, source, kind, track, start, length, both, keepOther) {
    trackAt(sequence, kind, track);
    var otherKind = kind === "video" ? "audio" : "video";
    var other = 0;
    if (both) {
      other = freeTrack(sequence, otherKind, start, start + length);
      if (other < 0) fail("There is no " + otherKind + " track that is empty there, and Premiere needs one for this. Add an empty " + otherKind + " track and try again.");
    }
    var before = positions(sequence);
    // In ticks. The guide says "in seconds", but Premiere 26.5.1 put "89.08" at the very start, over what was there.
    sequence.overwriteClip(source, String(time(start).ticks), kind === "video" ? track : other, kind === "audio" ? track : other);
    var after = "|" + positions(sequence).join("|") + "|";
    for (var i = 0; i < before.length; i++) {
      if (after.indexOf("|" + before[i] + "|") < 0) fail("Premiere changed another clip while placing this one. Go back to the checkpoint.");
    }
    var placed = startingAt(sequence, kind, track, start);
    if (!placed) fail("The new clip did not appear on the timeline.");
    if (both && !keepOther) {
      var extra = startingAt(sequence, otherKind, other, start);
      if (extra) extra.remove(false, false);
    }
    return placed;
  }

  /** Sets the in or out point of a project item. The guide names two units; the answer shows which one it took. */
  function mark(source, which, seconds) {
    var set = which === "in" ? "setInPoint" : "setOutPoint";
    var get = which === "in" ? "getInPoint" : "getOutPoint";
    var ways = [seconds, time(seconds).ticks];
    for (var i = 0; i < 2; i++) {
      source[set](ways[i], 4);
      if (near(source[get]().seconds, seconds, 0.03)) return;
    }
    fail("Premiere did not accept the " + which + " point needed for this.");
  }

  /** Why a second clip made from the same file would not be the same as this one; "" when it would be. */
  function cannotRemake(sequence, at, item) {
    if (!item.projectItem || !mediaPath(item)) return "it has no media file of its own";
    if (Number(item.getSpeed()) !== 1 || Number(item.isSpeedReversed())) return "its speed was changed";
    if (item.mediaType !== "Audio" && attempt(function () { return item.isAdjustmentLayer(); }, false)) return "it is an adjustment layer";
    for (var c = 0; c < item.components.numItems; c++) {
      var component = item.components[c];
      if (!INTRINSIC[String(component.matchName)]) return 'it has the effect "' + component.displayName + '"';
      for (var p = 0; p < component.properties.numItems; p++) {
        if (attempt(function () { return component.properties[p].isTimeVarying(); }, false)) return '"' + component.properties[p].displayName + '" is animated';
      }
    }
    if (at.kind === "video") {
      var transitions = trackAt(sequence, "video", at.track).transitions;
      for (var t = 0; transitions && t < transitions.numItems; t++) {
        if (transitions[t].start.seconds <= item.end.seconds + 0.0001 && transitions[t].end.seconds >= item.start.seconds - 0.0001) return "it has a transition";
      }
    }
    return "";
  }

  /** The effects every clip has. The panel sends the list, so that it is kept in one place. */
  var INTRINSIC = {};

  /** A second clip from the same file, with the same settings, showing `from`–`to` of it at `start`. */
  function remake(sequence, item, kind, track, start, from, to) {
    var source = item.projectItem;
    var keepIn = source.getInPoint().seconds;
    var keepOut = source.getOutPoint().seconds;
    var copy;
    try {
      // The edge that widens the marked stretch goes first, so that it never has a negative length.
      if (to > keepIn) {
        mark(source, "out", to);
        mark(source, "in", from);
      } else {
        mark(source, "in", from);
        mark(source, "out", to);
      }
      copy = overwrite(sequence, source, kind, track, start, to - from, true, false);
    } finally {
      // The person's own marks on the project item are put back.
      attempt(function () {
        if (keepOut > from) {
          mark(source, "out", keepOut);
          mark(source, "in", keepIn);
        } else {
          mark(source, "in", keepIn);
          mark(source, "out", keepOut);
        }
      });
    }
    copy.name = item.name;
    if (item.disabled) copy.disabled = true;
    for (var c = 0; c < item.components.numItems && c < copy.components.numItems; c++) {
      if (item.components[c].matchName !== copy.components[c].matchName) continue;
      for (var p = 0; p < item.components[c].properties.numItems; p++) {
        attempt(function () {
          var value = item.components[c].properties[p].getValue();
          var target = copy.components[c].properties[p];
          if (encode(target.getValue()) !== encode(value)) target.setValue(value, 1);
        });
      }
    }
    return copy;
  }

  // ---- imports ----

  function samePath(a, b) {
    return String(a).replace(/\//g, "\\").toLowerCase() === String(b).replace(/\//g, "\\").toLowerCase();
  }

  function findImported(folder, file, depth) {
    for (var i = 0; i < folder.children.numItems; i++) {
      var child = folder.children[i];
      // UNVERIFIED: the guide writes the types as words, Premiere's own samples compare with ProjectItemType.BIN.
      if (isBin(child)) {
        var inside = depth > 0 ? findImported(child, file, depth - 1) : null;
        if (inside) return inside;
      } else if (attempt(function () { return samePath(child.getMediaPath(), file); }, false)) {
        return child;
      }
    }
    return null;
  }

  function isBin(item) {
    return item.type === "BIN" || (typeof ProjectItemType !== "undefined" && item.type === ProjectItemType.BIN);
  }

  function imported(file) {
    var root = app.project.rootItem;
    var known = findImported(root, file, 4);
    if (known) return known;
    var bin = attempt(function () {
      for (var i = 0; i < root.children.numItems; i++) if (isBin(root.children[i]) && root.children[i].name === BIN_NAME) return root.children[i];
      return root.createBin(BIN_NAME);
    }, null);
    if (!app.project.importFiles([file], true, bin || root, false)) fail("Premiere could not import the file.");
    known = findImported(root, file, 4);
    if (!known) fail("The imported file did not appear in the project.");
    return known;
  }

  // ---- sequences ----

  function sequenceById(id) {
    var all = app.project.sequences;
    for (var i = 0; i < all.numSequences; i++) if (String(all[i].sequenceID) === id) return all[i];
    return null;
  }

  /** Copies a sequence and gives the copy a name. */
  var CHECKPOINT_BIN = "Vibe Editor checkpoints";

  function copySequence(sequence, name) {
    var known = {};
    var all = app.project.sequences;
    var i;
    for (i = 0; i < all.numSequences; i++) known[String(all[i].sequenceID)] = true;
    sequence.clone();
    all = app.project.sequences;
    for (i = 0; i < all.numSequences; i++) {
      if (!known[String(all[i].sequenceID)]) {
        var copy = all[i];
        attempt(function () { copy.name = name; });
        return copy;
      }
    }
    return fail("Premiere did not make a copy of the sequence.");
  }

  function param(item, effect, index) {
    if (effect >= item.components.numItems) fail("That effect is no longer on the clip.");
    var component = item.components[effect];
    if (index >= component.properties.numItems) fail("That effect has no such setting.");
    return component.properties[index];
  }

  // ---- what the documented interface lacks ----
  //
  // Premiere has a second interface, QE, that Adobe does not document and may change in any
  // update. Many panels rely on it, and so do the requests below, each marked `inner`. The panel
  // calls them only while the person allows it (Settings). Nothing here trusts QE's own answer:
  // what it did is read back through the documented interface, and anything else is a failure.
  // UNVERIFIED IN PREMIERE as a whole: the names and arguments come from what other people's
  // published panels use.

  function qeProject() {
    if (typeof qe === "undefined") app.enableQE();
    if (typeof qe === "undefined" || !qe.project) fail("This Premiere does not offer its inner interface.");
    return qe.project;
  }

  function qeSequence() {
    var sequence = qeProject().getActiveSequence();
    if (!sequence) fail("Premiere's inner interface sees no open sequence.");
    return sequence;
  }

  function need(object, name) {
    if (typeof object[name] !== "function") fail("This Premiere's inner interface has no " + name + ".");
    return object;
  }

  function qeTrack(kind, index) {
    var sequence = qeSequence();
    var track = kind === "video" ? sequence.getVideoTrackAt(index) : sequence.getAudioTrackAt(index);
    if (!track) fail("There is no " + kind + " track " + (index + 1) + ".");
    return track;
  }

  /** The same clip as the inner interface sees it. Its list also holds gaps and transitions. */
  function qeClip(at) {
    var track = qeTrack(at.kind, at.track);
    for (var i = 0; i < track.numItems; i++) {
      var item = track.getItemAt(i);
      if (item && String(item.type) === "Clip" && String(item.start.ticks) === at.start) return item;
    }
    return fail("Premiere's inner interface does not see that clip.");
  }

  /** A time as the sequence shows it, such as 00:01:02:03. */
  function timecode(sequence, seconds) {
    var settings = sequence.getSettings();
    // Premiere drops what is left of a frame, so 70.9999 frames would be written as 70.
    return String(time(seconds + halfFrame(sequence) / 2).getFormatted(settings.videoFrameRate, sequence.videoDisplayFormat));
  }

  function names(list) {
    var out = [];
    for (var i = 0; list && i < list.length && i < 5000; i++) if (list[i]) out.push(String(list[i]));
    return out;
  }

  function transitionsAt(sequence, at, edge) {
    var item = find(sequence, at);
    var where = edge === "start" ? item.start.seconds : item.end.seconds;
    var all = trackAt(sequence, at.kind, at.track).transitions;
    var out = [];
    for (var t = 0; all && t < all.numItems; t++) {
      if (all[t].start.seconds <= where + halfFrame(sequence) && all[t].end.seconds >= where - halfFrame(sequence)) out.push(all[t]);
    }
    return out;
  }

  /** Whether another clip on the track meets this one at that edge, with no gap. */
  function touches(sequence, at, edge) {
    var item = find(sequence, at);
    var clips = trackAt(sequence, at.kind, at.track).clips;
    for (var i = 0; i < clips.numItems; i++) {
      var gap = edge === "start" ? clips[i].end.seconds - item.start.seconds : clips[i].start.seconds - item.end.seconds;
      if (Math.abs(gap) < halfFrame(sequence)) return true;
    }
    return false;
  }

  function razor(sequence, at, seconds) {
    var count = trackAt(sequence, at.kind, at.track).clips.numItems;
    need(qeTrack(at.kind, at.track), "razor").razor(timecode(sequence, seconds));
    if (trackAt(sequence, at.kind, at.track).clips.numItems !== count + 1) fail("Premiere's razor did not cut the clip.");
    var clips = trackAt(sequence, at.kind, at.track).clips;
    for (var i = 0; i < clips.numItems; i++) if (String(clips[i].start.ticks) === at.start) return address(at.kind, at.track, clips[i]);
    return fail("The first piece could not be found after the cut.");
  }

  // ---- the project ----

  function idOf(item) {
    return String(item.nodeId);
  }

  function eachItem(folder, visit, parent) {
    for (var i = 0; i < folder.children.numItems; i++) {
      var child = folder.children[i];
      if (visit(child, parent) === false) return false;
      if (isBin(child) && eachItem(child, visit, idOf(child)) === false) return false;
    }
    return true;
  }

  function itemById(id) {
    var found = null;
    eachItem(app.project.rootItem, function (item) {
      if (idOf(item) !== id) return true;
      found = item;
      return false;
    }, null);
    return found || fail("That item is no longer in the project.");
  }

  function binById(id) {
    var bin = itemById(id);
    if (!isBin(bin)) fail('"' + bin.name + '" is not a bin.');
    return bin;
  }

  /** The sequence that was not there before, once `make` has run. */
  function newSequence(make) {
    var known = {};
    var all = app.project.sequences;
    for (var i = 0; i < all.numSequences; i++) known[String(all[i].sequenceID)] = true;
    make();
    all = app.project.sequences;
    for (i = 0; i < all.numSequences; i++) if (!known[String(all[i].sequenceID)]) return all[i];
    return fail("Premiere did not make the sequence.");
  }

  function open(sequence) {
    app.project.openSequence(String(sequence.sequenceID));
    if (!app.project.activeSequence || String(app.project.activeSequence.sequenceID) !== String(sequence.sequenceID)) fail("Premiere could not open the sequence.");
  }

  function resize(sequence, width, height) {
    var settings = sequence.getSettings();
    settings.videoFrameWidth = width;
    settings.videoFrameHeight = height;
    sequence.setSettings(settings);
    var now = sequence.getSettings();
    if (Number(now.videoFrameWidth) !== width || Number(now.videoFrameHeight) !== height) fail("Premiere did not take the new picture size.");
  }

  /** A template keeps a text as a small piece of JSON with its style; only the words are replaced. */
  function retext(value, text) {
    var raw = String(value);
    var found = /"textEditValue"\s*:\s*"(\\.|[^"\\])*"/.exec(raw);
    if (!found) return text;
    return raw.slice(0, found.index) + '"textEditValue":' + quote(text) + raw.slice(found.index + found[0].length).replace(/"fontTextRunLength"\s*:\s*\[\d+\]/, '"fontTextRunLength":[' + text.length + "]");
  }

  // ---- what the panel may ask for, and nothing else ----

  var api = {
    read: function (options) {
      var project = app.project;
      var sequence = project ? project.activeSequence : null;
      if (!sequence) return { project: project ? String(project.name || "") : "", sequence: null };
      var settings = sequence.getSettings();
      var result = {
        id: String(sequence.sequenceID),
        name: String(sequence.name || ""),
        ticksPerFrame: Number(sequence.timebase),
        width: Number(settings.videoFrameWidth),
        height: Number(settings.videoFrameHeight),
        duration: Number(sequence.end) / TICKS,
        video: [],
        audio: [],
        markers: []
      };
      var count = 0;
      var t;
      var i;
      for (t = 0; t < sequence.videoTracks.numTracks; t++) result.video.push(readTrack(sequence.videoTracks[t], t, "video"));
      for (t = 0; t < sequence.audioTracks.numTracks; t++) result.audio.push(readTrack(sequence.audioTracks[t], t, "audio"));
      var kinds = ["video", "audio"];
      for (var k = 0; k < 2; k++) for (t = 0; t < result[kinds[k]].length; t++) count += result[kinds[k]][t].clips.length;
      for (k = 0; k < 2; k++) {
        var live = tracksOf(sequence, kinds[k]);
        for (t = 0; t < result[kinds[k]].length; t++) {
          var clips = result[kinds[k]][t].clips;
          for (i = 0; i < clips.length; i++) {
            // Walking every effect of a long timeline is too slow: then only for selected clips.
            if (count > options.effectLimit && !clips[i].selected) continue;
            clips[i].effects = attempt(function () { return readEffects(live[t].clips[i]); }, undefined);
          }
        }
      }
      attempt(function () {
        eachMarker(sequence, function (marker) {
          result.markers.push({ name: String(marker.name || ""), start: marker.start.seconds, end: marker.end.seconds, type: String(marker.type || "") });
        });
      });
      return { project: String(project.name || ""), sequence: result };
    },

    /** Where this Premiere is installed. */
    about: function () {
      return { folder: attempt(function () { return String(app.path || ""); }, "") };
    },

    /** A short description of the timeline that changes when a clip, track or sequence does. */
    fingerprint: function () {
      var sequence = app.project ? app.project.activeSequence : null;
      if (!sequence) return "none:" + (app.project ? app.project.name : "");
      var lines = [String(sequence.sequenceID), String(sequence.name)];
      var kinds = ["video", "audio"];
      for (var k = 0; k < 2; k++) {
        var tracks = tracksOf(sequence, kinds[k]);
        for (var t = 0; t < tracks.numTracks; t++) {
          lines.push(kinds[k] + t + (tracks[t].isMuted() ? "m" : ""));
          for (var i = 0; i < tracks[t].clips.numItems; i++) {
            var item = tracks[t].clips[i];
            lines.push(item.start.ticks + ":" + item.end.ticks + ":" + item.inPoint.ticks + (item.disabled ? "d" : "") + (item.isSelected() ? "s" : "") + item.name);
          }
          var joins = tracks[t].transitions;
          for (i = 0; joins && i < joins.numItems; i++) lines.push("t" + joins[i].start.ticks + ":" + joins[i].end.ticks);
        }
      }
      eachMarker(sequence, function (marker) {
        lines.push(marker.start.ticks + marker.name);
      });
      return lines.join("|");
    },

    playhead: function () {
      var sequence = app.project ? app.project.activeSequence : null;
      return sequence ? sequence.getPlayerPosition().seconds : 0;
    },

    setPlayhead: function (seconds) {
      openSequence().setPlayerPosition(String(time(seconds).ticks));
    },

    select: function (wanted) {
      var sequence = openSequence();
      var items = [];
      var i;
      for (i = 0; i < wanted.length; i++) items.push(find(sequence, wanted[i]));
      var kinds = ["video", "audio"];
      for (var k = 0; k < 2; k++) {
        var tracks = tracksOf(sequence, kinds[k]);
        for (var t = 0; t < tracks.numTracks; t++) for (i = 0; i < tracks[t].clips.numItems; i++) if (tracks[t].clips[i].isSelected()) tracks[t].clips[i].setSelected(0, 0);
      }
      for (i = 0; i < items.length; i++) items[i].setSelected(1, 1);
    },

    move: function (at, start, track, intrinsic) {
      INTRINSIC = intrinsic;
      var sequence = openSequence();
      var item = find(sequence, at);
      if (track === at.track) {
        // UNVERIFIED: that the amount may be negative.
        item.move(time(start - item.start.seconds));
        return address(at.kind, track, item);
      }
      // There is no "change track": the clip is made again on the other track and the first one taken away.
      var why = cannotRemake(sequence, at, item);
      if (why) fail("In this panel a clip can only go to another track when nothing would be lost, and here " + why + ". Drag it there by hand.");
      var copy = remake(sequence, item, at.kind, track, start, item.inPoint.seconds, sourceEnd(item));
      item.remove(false, false);
      return address(at.kind, track, copy);
    },

    trim: function (at, start, end) {
      var sequence = openSequence();
      var item = find(sequence, at);
      var sourceIn = item.inPoint.seconds + (start - item.start.seconds) * Number(item.getSpeed());
      var reversed = Boolean(Number(item.isSpeedReversed()));
      function setStart() {
        if (near(item.start.seconds, start, 0.000001)) return;
        item.start = time(start);
        // UNVERIFIED: whether the source in point follows by itself. If not, the frames would slip.
        if (!reversed && !near(item.inPoint.seconds, sourceIn, halfFrame(sequence))) item.inPoint = time(sourceIn);
      }
      function setEnd() {
        if (!near(item.end.seconds, end, 0.000001)) item.end = time(end);
      }
      // An edge that grows goes first, so the clip never passes through zero length.
      if (end > item.end.seconds) {
        setEnd();
        setStart();
      } else {
        setStart();
        setEnd();
      }
      return address(at.kind, at.track, item);
    },

    /**
     * Cuts a clip in two. The guide has no razor, so the first piece is shortened and the second
     * one made again from the same file. Refused when that would lose an effect or an animation.
     */
    split: function (at, seconds, intrinsic) {
      INTRINSIC = intrinsic;
      var sequence = openSequence();
      var item = find(sequence, at);
      var why = cannotRemake(sequence, at, item);
      if (why) fail("In this panel a clip can only be cut when nothing would be lost, and here " + why + ". Cut it by hand with Premiere's razor.");
      var end = item.end.seconds;
      var sourceOut = sourceEnd(item);
      var cut = item.inPoint.seconds + (seconds - item.start.seconds);
      item.end = time(seconds);
      try {
        remake(sequence, item, at.kind, at.track, seconds, cut, sourceOut);
      } catch (e) {
        // The second piece could not be made: give the first one its length back, if its place is still free.
        attempt(function () {
          if (!startingAt(sequence, at.kind, at.track, seconds)) item.end = time(end);
        });
        throw e;
      }
      return address(at.kind, at.track, item);
    },

    remove: function (at) {
      find(openSequence(), at).remove(false, false);
    },

    disable: function (at, disabled) {
      find(openSequence(), at).disabled = disabled;
    },

    rename: function (at, name) {
      find(openSequence(), at).name = name;
    },

    mute: function (kind, track, muted) {
      trackAt(openSequence(), kind, track).setMute(muted ? 1 : 0);
    },

    setParam: function (at, effect, index, value) {
      var target = param(find(openSequence(), at), effect, index);
      if (target.isTimeVarying()) fail("That setting has keyframes; change its keyframes instead.");
      target.setValue(value, 1);
    },

    /** `keys`: [{at: source seconds, value, mode}], mode 0 linear, 4 hold, 5 bezier. None: no animation. */
    setKeys: function (at, effect, index, keys) {
      var target = param(find(openSequence(), at), effect, index);
      var i;
      if (target.isTimeVarying()) {
        var old = target.getKeys() || [];
        if (keys.length > 0) for (i = old.length - 1; i >= 0; i--) target.removeKey(old[i]);
        else {
          // The setting keeps the value of its first keyframe, which is what the person was told.
          var first = old.length > 0 ? target.getValueAtKey(old[0]) : undefined;
          target.setTimeVarying(false);
          if (first !== undefined) target.setValue(first, 1);
        }
      }
      if (keys.length === 0) return;
      if (!target.isTimeVarying()) target.setTimeVarying(true);
      for (i = 0; i < keys.length; i++) {
        target.addKey(time(keys[i].at));
        target.setValueAtKey(time(keys[i].at), keys[i].value, i === keys.length - 1 ? 1 : 0);
      }
      for (i = 0; i < keys.length; i++) target.setInterpolationTypeAtKey(time(keys[i].at), keys[i].mode, i === keys.length - 1);
    },

    place: function (file, kind, track, start, duration, both) {
      var sequence = openSequence();
      trackAt(sequence, kind, track);
      var placed = overwrite(sequence, imported(file), kind, track, start, duration, both, true);
      // Pictures come in at Premiere's default still length, and sounds may be asked for shorter than the file.
      if (!near(placed.end.seconds, start + duration, halfFrame(sequence))) placed.end = time(start + duration);
      return address(kind, track, placed);
    },

    addMarker: function (name, type, start, duration) {
      var marker = openSequence().markers.createMarker(start);
      if (!marker) fail("Premiere did not add the marker.");
      marker.name = name;
      if (duration > 0) marker.end = start + duration;
      if (type === "Chapter") marker.setTypeAsChapter();
      else if (type === "Segmentation") marker.setTypeAsSegmentation();
      else if (type === "WebLink") marker.setTypeAsWebLink();
      else marker.setTypeAsComment();
    },

    removeMarker: function (name, start) {
      var sequence = openSequence();
      var found = null;
      eachMarker(sequence, function (marker) {
        if (String(marker.name) === name && near(marker.start.seconds, start, 0.001)) {
          found = marker;
          return false;
        }
        return true;
      });
      if (!found) fail("That marker is no longer on the timeline.");
      sequence.markers.deleteMarker(found);
    },

    // ---- tracks and clips, through the inner interface ----

    /** What can be added to clips, by the names Premiere shows. */
    inner_catalog: function () {
      var project = qeProject();
      return {
        effects: names(project.getVideoEffectList()),
        transitions: names(project.getVideoTransitionList()),
        audioEffects: attempt(function () { return names(project.getAudioEffectList()); }, []),
        audioTransitions: attempt(function () { return names(project.getAudioTransitionList()); }, [])
      };
    },

    inner_split: function (at, seconds) {
      return razor(openSequence(), at, seconds);
    },

    inner_moveTrack: function (at, track) {
      var sequence = openSequence();
      var item = find(sequence, at);
      var start = item.start.seconds;
      var name = item.name;
      if (startingAt(sequence, at.kind, track, start)) fail("There is already a clip at that place.");
      var up = track - at.track;
      need(qeClip(at), "moveToTrack").moveToTrack(at.kind === "video" ? up : 0, at.kind === "audio" ? up : 0, "0", false);
      var moved = startingAt(sequence, at.kind, track, start);
      if (!moved || moved.name !== name) fail("Premiere did not move the clip to the other track.");
      return address(at.kind, track, moved);
    },

    inner_speed: function (at, speed, reversed) {
      var sequence = openSequence();
      var item = find(sequence, at);
      var start = item.start.seconds;
      // Published panels give the speed as a share (2) and as a percentage (200); the answer shows which one it took.
      var ways = [speed, speed * 100];
      for (var i = 0; i < 2; i++) {
        need(qeClip(address(at.kind, at.track, item)), "setSpeed").setSpeed(ways[i], "", reversed, false, false);
        item = startingAt(sequence, at.kind, at.track, start) || fail("The clip could not be found after its speed was changed.");
        if (near(Number(item.getSpeed()), speed, speed * 0.005)) return address(at.kind, at.track, item);
      }
      return fail("Premiere did not take the new speed.");
    },

    inner_addEffect: function (at, name) {
      var sequence = openSequence();
      var before = find(sequence, at).components.numItems;
      var video = at.kind === "video";
      var effect = video ? qeProject().getVideoEffectByName(name) : qeProject().getAudioEffectByName(name);
      if (!effect) fail("Premiere has no effect called " + name + ".");
      if (video) need(qeClip(at), "addVideoEffect").addVideoEffect(effect);
      else need(qeClip(at), "addAudioEffect").addAudioEffect(effect);
      if (find(sequence, at).components.numItems !== before + 1) fail("Premiere did not add the effect.");
    },

    /**
     * The inner interface can only take all added effects off at once, so the others are put on
     * again with their settings. Refused, before anything changes, when that would lose one.
     */
    inner_removeEffect: function (at, index, matchName, intrinsic) {
      var sequence = openSequence();
      var item = find(sequence, at);
      var gone = item.components[index];
      if (!gone) fail("That effect is no longer on the clip.");
      if (matchName && String(gone.matchName) !== matchName && String(gone.displayName) !== matchName) fail("The clip's effects changed; that is no longer the effect at this position.");
      if (intrinsic[String(gone.matchName)]) fail("That effect belongs to every clip and cannot be removed.");
      var keep = [];
      var own = 0;
      for (var c = 0; c < item.components.numItems; c++) {
        var component = item.components[c];
        if (intrinsic[String(component.matchName)]) {
          own++;
          continue;
        }
        if (c === index) continue;
        var values = [];
        for (var p = 0; p < component.properties.numItems; p++) {
          var property = component.properties[p];
          if (attempt(function () { return property.isTimeVarying(); }, false)) fail('"' + component.displayName + '" on the same clip is animated and would be lost. Take the effect off by hand in Effect Controls.');
          values.push(attempt(function () { return property.getValue(); }, undefined));
        }
        keep.push({ name: String(component.displayName), values: values });
      }
      need(qeClip(at), "removeEffects").removeEffects();
      if (find(sequence, at).components.numItems !== own) fail("Premiere did not take the effects off as expected. Go back to the checkpoint.");
      for (var k = 0; k < keep.length; k++) {
        api.inner_addEffect(at, keep[k].name);
        var put = find(sequence, at).components[own + k];
        for (p = 0; p < keep[k].values.length; p++) {
          attempt(function () {
            var value = keep[k].values[p];
            if (value !== undefined && encode(put.properties[p].getValue()) !== encode(value)) put.properties[p].setValue(value, 1);
          });
        }
      }
    },

    inner_addTransition: function (at, edge, name, seconds) {
      var sequence = openSequence();
      if (transitionsAt(sequence, at, edge).length > 0) fail("There is already a transition there.");
      var transition = at.kind === "video" ? qeProject().getVideoTransitionByName(name) : qeProject().getAudioTransitionByName(name);
      if (!transition) fail("Premiere has no transition called " + name + ".");
      var alone = !touches(sequence, at, edge);
      var add = function (alignment) {
        need(qeClip(at), "addTransition").addTransition(transition, edge === "start", timecode(sequence, seconds), "0:00", alignment, alone, true);
        return transitionsAt(sequence, at, edge)[0];
      };
      // Between two clips it has to take in both: one-sided, a dissolve would come out of black.
      // It should lie on this clip's side of the cut. Which alignment does that is read back.
      // (Seen in 26.5.1: asked for the end of a clip with alignment 0, it lay after the cut.)
      var made = add(0);
      var item = find(sequence, at);
      if (made && Math.abs(edge === "start" ? made.start.seconds - item.start.seconds : made.end.seconds - item.end.seconds) > halfFrame(sequence)) {
        api.inner_removeTransition(at, edge);
        made = add(1);
      }
      if (!made) fail("Premiere did not add the transition.");
    },

    inner_removeTransition: function (at, edge) {
      var sequence = openSequence();
      var there = transitionsAt(sequence, at, edge);
      if (there.length === 0) fail("There is no transition there.");
      var ticks = String(there[0].start.ticks);
      var track = need(qeTrack(at.kind, at.track), "getTransitionAt");
      for (var i = 0; i < track.numTransitions; i++) {
        var candidate = track.getTransitionAt(i);
        if (candidate && String(candidate.start.ticks) === ticks) {
          need(candidate, "remove").remove();
          break;
        }
      }
      if (transitionsAt(sequence, at, edge).length >= there.length) fail("Premiere did not take the transition off.");
    },

    inner_addTracks: function (kind, count) {
      var sequence = openSequence();
      var before = tracksOf(sequence, kind).numTracks;
      var other = tracksOf(sequence, kind === "video" ? "audio" : "video").numTracks;
      need(qeSequence(), "addTracks").addTracks(kind === "video" ? count : 0, sequence.videoTracks.numTracks, kind === "audio" ? count : 0, 1, sequence.audioTracks.numTracks, 0, 0, 0);
      if (tracksOf(sequence, kind).numTracks !== before + count || tracksOf(sequence, kind === "video" ? "audio" : "video").numTracks !== other) fail("Premiere did not add the tracks as asked.");
    },

    inner_removeTrack: function (kind, index) {
      var sequence = openSequence();
      var before = tracksOf(sequence, kind).numTracks;
      if (trackAt(sequence, kind, index).clips.numItems > 0) fail("That track is not empty.");
      var name = kind === "video" ? "removeVideoTrack" : "removeAudioTrack";
      need(qeSequence(), name)[name](index);
      if (tracksOf(sequence, kind).numTracks !== before - 1) fail("Premiere did not remove the track.");
    },

    inner_renameTrack: function (kind, index, name) {
      need(qeTrack(kind, index), "setName").setName(name);
    },

    inner_lockTrack: function (kind, index, locked) {
      var track = need(qeTrack(kind, index), "setLock");
      track.setLock(locked);
      if (typeof track.isLocked === "function" && Boolean(qeTrack(kind, index).isLocked()) !== locked) fail("Premiere did not change the lock.");
    },

    inner_frame: function (seconds, file) {
      var sequence = openSequence();
      need(qeSequence(), "exportFramePNG").exportFramePNG(timecode(sequence, seconds), file);
    },

    inner_play: function (playing) {
      if (playing) need(qe, "startPlayback").startPlayback();
      else need(qe, "stopPlayback").stopPlayback();
    },

    // ---- the project, through the documented interface ----

    project: function (limit) {
      var project = app.project;
      if (!project || !project.rootItem) fail("No project is open.");
      var items = [];
      var more = false;
      eachItem(project.rootItem, function (item, parent) {
        if (items.length >= limit) {
          more = true;
          return false;
        }
        var bin = isBin(item);
        var sequence = !bin && attempt(function () { return Boolean(item.isSequence()); }, false);
        var file = bin || sequence ? "" : attempt(function () { return String(item.getMediaPath() || ""); }, "");
        items.push({
          id: idOf(item),
          name: String(item.name || ""),
          kind: bin ? "bin" : sequence ? "sequence" : file ? "media" : "other",
          binId: parent,
          file: file || undefined,
          offline: file && attempt(function () { return Boolean(item.isOffline()); }, false) ? true : undefined
        });
        return true;
      }, null);
      var sequences = [];
      var current = project.activeSequence ? String(project.activeSequence.sequenceID) : "";
      for (var i = 0; i < project.sequences.numSequences && i < 1000; i++) {
        var one = project.sequences[i];
        sequences.push({ id: String(one.sequenceID), name: String(one.name || ""), open: String(one.sequenceID) === current });
      }
      return { items: items, more: more, sequences: sequences };
    },

    createBin: function (name, parent) {
      var bin = (parent ? binById(parent) : app.project.rootItem).createBin(name);
      if (!bin) fail("Premiere did not create the bin.");
    },

    moveItems: function (ids, target) {
      var bin = binById(target);
      var i;
      var items = [];
      for (i = 0; i < ids.length; i++) items.push(itemById(ids[i]));
      for (i = 0; i < items.length; i++) items[i].moveBin(bin);
      for (i = 0; i < ids.length; i++) {
        var there = false;
        for (var c = 0; c < bin.children.numItems; c++) if (idOf(bin.children[c]) === ids[i]) there = true;
        if (!there) fail('"' + items[i].name + '" did not move.');
      }
    },

    renameItem: function (id, name) {
      var item = itemById(id);
      item.name = name;
      if (String(item.name) !== name) fail("Premiere did not take the new name.");
    },

    importFiles: function (files, target) {
      var bin = target ? binById(target) : null;
      for (var i = 0; i < files.length; i++) {
        if (findImported(app.project.rootItem, files[i], 8)) continue;
        if (!bin) imported(files[i]);
        else if (!app.project.importFiles([files[i]], true, bin, false) || !findImported(bin, files[i], 0)) fail("Premiere could not import " + files[i] + ".");
      }
    },

    createSequence: function (name, ids, width, height) {
      var made;
      if (ids && ids.length > 0) {
        var items = [];
        for (var i = 0; i < ids.length; i++) items.push(itemById(ids[i]));
        made = newSequence(function () { app.project.createNewSequenceFromClips(name, items, app.project.rootItem); });
      } else {
        // An empty one: the open sequence's settings and tracks, without what is on them.
        made = copySequence(openSequence(), name);
        var kinds = ["video", "audio"];
        for (var k = 0; k < 2; k++) {
          var tracks = tracksOf(made, kinds[k]);
          for (var t = 0; t < tracks.numTracks; t++) for (var c = tracks[t].clips.numItems - 1; c >= 0; c--) tracks[t].clips[c].remove(false, false);
        }
        for (var m = made.markers.getFirstMarker(); m; m = made.markers.getFirstMarker()) made.markers.deleteMarker(m);
      }
      made.name = name;
      open(made);
      if (width && height) resize(made, width, height);
    },

    duplicateSequence: function (name) {
      var sequence = openSequence();
      copySequence(sequence, name);
      open(sequence);
    },

    openSequence: function (id) {
      open(sequenceById(id) || fail("That sequence is no longer in the project."));
    },

    renameSequence: function (name) {
      openSequence().name = name;
    },

    resizeSequence: function (width, height) {
      resize(openSequence(), width, height);
    },

    /** A point that is null is taken away by setting it to where a sequence without points has it. */
    setInOut: function (from, to) {
      var sequence = openSequence();
      sequence.setInPoint(from === null ? -400000 : from);
      sequence.setOutPoint(to === null ? -400000 : to);
      if (from !== null && !near(Number(sequence.getInPoint()), from, halfFrame(sequence))) fail("Premiere did not take the in point.");
      if (to !== null && !near(Number(sequence.getOutPoint()), to, 3 * halfFrame(sequence))) fail("Premiere did not take the out point.");
    },

    /** Writes the sequence to a file. Premiere does nothing else until it is finished. */
    exportSequence: function (file, preset, inOut) {
      var sequence = openSequence();
      var ending = attempt(function () { return String(sequence.getExportFileExtension(preset) || "").replace(".", "").toLowerCase(); }, "");
      if (ending && file.slice(-ending.length - 1).toLowerCase() !== "." + ending) fail("This preset writes ." + ending + " files.");
      var answer = sequence.exportAsMediaDirect(file, preset, inOut ? 1 : 0);
      if (answer && String(answer) !== "No Error") fail("Premiere could not export: " + answer);
    },

    link: function (wanted, linked) {
      var sequence = openSequence();
      api.select(wanted);
      var done = linked ? sequence.linkSelection() : sequence.unlinkSelection();
      if (done === false) fail("Premiere did not " + (linked ? "link" : "unlink") + " the clips.");
    },

    captions: function (file, start) {
      var sequence = openSequence();
      if (typeof sequence.createCaptionTrack !== "function") fail("This Premiere cannot make a caption track from a file.");
      var source = imported(file);
      var made = typeof Sequence !== "undefined" && Sequence.CAPTION_FORMAT_SUBTITLE !== undefined ? sequence.createCaptionTrack(source, start, Sequence.CAPTION_FORMAT_SUBTITLE) : sequence.createCaptionTrack(source, start);
      if (made === false) fail("Premiere did not make the caption track.");
    },

    template: function (file, track, start, texts) {
      var sequence = openSequence();
      trackAt(sequence, "video", track);
      var free = freeTrack(sequence, "audio", start, start + 0.1);
      var placed = sequence.importMGT(file, time(start).ticks, track, free < 0 ? 0 : free) || startingAt(sequence, "video", track, start);
      if (!placed) fail("Premiere did not place the template.");
      var unknown = [];
      for (var i = 0; texts && i < texts.length; i++) {
        var settings = placed.getMGTComponent().properties;
        var target = settings.getParamForDisplayName(texts[i].setting);
        if (!target) unknown.push(texts[i].setting);
        else target.setValue(retext(target.getValue(), texts[i].text), 1);
      }
      if (unknown.length > 0) {
        var has = [];
        for (var p = 0; p < settings.numItems && p < 40; p++) has.push(String(settings[p].displayName));
        fail("The template is on the timeline, but it has no setting called " + unknown.join(", ") + ". It has: " + has.join(", ") + ".");
      }
    },

    /**
     * Places a text: a template that holds one text layer. Premiere gives it the template's own
     * length first, over whatever is there, so where that could reach another clip it is placed
     * behind the last one, cut to length and then moved. `old`: a text to take away for it.
     */
    text: function (file, name, track, start, duration, old) {
      var sequence = openSequence();
      var clips = trackAt(sequence, "video", track).clips;
      var last = 0;
      var close = Boolean(old);
      for (var i = 0; i < clips.numItems; i++) {
        last = Math.max(last, clips[i].end.seconds);
        if (clips[i].end.seconds > start + 0.000001 && clips[i].start.seconds < start + Math.max(duration, 10)) close = true;
      }
      var first = close ? Math.ceil(Math.max(last, start + duration)) + 1 : start;
      var sound = freeTrack(sequence, "audio", first, first + 0.1);
      var placed = sequence.importMGT(file, time(first).ticks, track, sound < 0 ? 0 : sound) || startingAt(sequence, "video", track, first);
      if (!placed) fail("Premiere did not take the text.");
      if (!near(placed.end.seconds, first + duration, halfFrame(sequence))) placed.end = time(first + duration);
      if (old) find(sequence, old).remove(false, false);
      if (close) {
        placed.move(time(start - placed.start.seconds));
        placed = startingAt(sequence, "video", track, start) || fail("Premiere did not move the text to its place.");
      }
      attempt(function () { placed.name = name; });
      var where = { at: address("video", track, placed), from: placed.inPoint.seconds, motion: -1, opacity: -1 };
      for (i = 0; i < placed.components.numItems; i++) {
        var kind = String(placed.components[i].matchName);
        if (kind === "AE.ADBE Motion") where.motion = i;
        if (kind === "AE.ADBE Opacity") where.opacity = i;
      }
      return where;
    },

    checkpoint: function (label) {
      var sequence = openSequence();
      var id = String(sequence.sequenceID);
      var name = (sequence.name + " · checkpoint · " + label).slice(0, 200);
      var copy = copySequence(sequence, name);
      // Premiere 26.5 opens the copy in a tab of its own. Its place is in the project, out of the way.
      if (String(app.project.activeSequence.sequenceID) !== id) {
        attempt(function () { copy.close(); });
        app.project.openSequence(id);
      }
      attempt(function () {
        var root = app.project.rootItem;
        var bin = null;
        for (var i = 0; i < root.children.numItems; i++) if (isBin(root.children[i]) && root.children[i].name === CHECKPOINT_BIN) bin = root.children[i];
        copy.projectItem.moveBin(bin || root.createBin(CHECKPOINT_BIN));
      });
      return { id: String(copy.sequenceID), name: name };
    },

    restore: function (id) {
      if (!app.project) fail("No project is open.");
      var saved = sequenceById(id);
      if (!saved) fail("That checkpoint is no longer in the project.");
      // The edited sequence stays as it is, and the checkpoint can be returned to again.
      var copy = copySequence(saved, (String(saved.name).split(" · checkpoint · ")[0] + " (restored)").slice(0, 200));
      app.project.openSequence(String(copy.sequenceID));
      if (!app.project.activeSequence || String(app.project.activeSequence.sequenceID) !== String(copy.sequenceID)) fail("Premiere could not open the restored sequence.");
    }
  };

  return {
    call: function (name, args) {
      try {
        if (!api.hasOwnProperty(name)) fail("The panel does not know that request.");
        return '{"ok":true,"value":' + encode(api[name].apply(null, args)) + "}";
      } catch (e) {
        return '{"ok":false,"error":' + quote(String((e && e.message) || e)) + "}";
      }
    }
  };
})();
