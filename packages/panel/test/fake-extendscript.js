// A stand-in for the part of Premiere's ExtendScript interface that cep/host.jsx uses, for tests
// only. A plain script: the tests load it in the same empty world as host.jsx, and the browser
// test loads it in a page.
//
// THIS IS NOT PREMIERE. It encodes our reading of the scripting guide. A test that passes here
// shows that host.jsx and the panel agree with that reading; it shows nothing about how Premiere
// itself behaves. Where the guide is unclear there is a switch in `fake.rules`, and the tests run
// both ways.
var TICKS = 254016000000;

class Time {
  constructor() {
    this.n = 0;
  }
  get seconds() {
    return this.n / TICKS;
  }
  set seconds(value) {
    this.n = Math.round(value * TICKS);
  }
  get ticks() {
    return String(this.n);
  }
  set ticks(value) {
    this.n = Number(value);
  }
  /** 25 frames a second, like the fake sequences */
  getFormatted() {
    var frames = Math.floor((this.n / TICKS) * 25);
    var two = function (n) {
      return (n < 10 ? "0" : "") + n;
    };
    return two(Math.floor(frames / 90000)) + ":" + two(Math.floor(frames / 1500) % 60) + ":" + two(Math.floor(frames / 25) % 60) + ":" + two(frames % 25);
  }
}
function at(n) {
  var t = new Time();
  t.n = n;
  return t;
}

var fake = {
  rules: {
    /** moving a clip's start edge also moves its source in point */
    inPointFollows: false,
    /** what ProjectItem.setInPoint/setOutPoint take */
    marksIn: "seconds",
    /** copying a sequence opens the copy */
    cloneOpens: true,
    /** whether this Premiere has the inner interface (QE) at all */
    inner: true,
    /** how QE takes a clip's speed: 1 = a share, 100 = a percentage */
    speedUnit: 1,
    /** a request to QE that answers and does nothing */
    ignored: "",
  },
  /** file → { length, video, audio } */
  media: {},
  asked: [],
};

/** ExtendScript collections: numbered members and a count, not arrays. */
function collection(list, count) {
  var out = {};
  for (var i = 0; i < list.length; i++) out[i] = list[i];
  out[count] = list.length;
  return out;
}

class Param {
  constructor(displayName, value, colour) {
    this.displayName = displayName;
    this.value = value;
    this.colour = Boolean(colour);
    this.keys = null;
  }
  isTimeVarying() {
    return this.keys !== null;
  }
  setTimeVarying(on) {
    this.keys = on ? [] : null;
  }
  getValue() {
    return this.value;
  }
  getColorValue() {
    if (!this.colour) throw new Error("Unknown error");
    return [255, 1, 2, 3];
  }
  setValue(value) {
    if (typeof value !== typeof this.value) throw new Error("Illegal Parameter type");
    this.value = value;
  }
  index(time) {
    for (var i = 0; i < this.keys.length; i++) if (Math.abs(this.keys[i].n - time.n) < TICKS / 1000) return i;
    return -1;
  }
  getKeys() {
    var out = [];
    for (var i = 0; i < this.keys.length; i++) out.push(at(this.keys[i].n));
    return out;
  }
  addKey(time) {
    if (this.index(time) < 0) this.keys.push({ n: time.n, value: this.value, mode: 0 });
    this.keys.sort(function (a, b) {
      return a.n - b.n;
    });
  }
  removeKey(time) {
    this.keys.splice(this.index(time), 1);
  }
  setValueAtKey(time, value) {
    this.keys[this.index(time)].value = value;
  }
  getValueAtKey(time) {
    return this.keys[this.index(time)].value;
  }
  setInterpolationTypeAtKey(time, mode) {
    this.keys[this.index(time)].mode = mode;
  }
  copy() {
    var p = new Param(this.displayName, this.value, this.colour);
    if (this.keys) {
      p.keys = [];
      for (var i = 0; i < this.keys.length; i++) p.keys.push({ n: this.keys[i].n, value: this.keys[i].value, mode: this.keys[i].mode });
    }
    return p;
  }
}

class Component {
  constructor(matchName, displayName, params) {
    this.matchName = matchName;
    this.displayName = displayName;
    this.params = params;
  }
  get properties() {
    return collection(this.params, "numItems");
  }
  copy() {
    var params = [];
    for (var i = 0; i < this.params.length; i++) params.push(this.params[i].copy());
    return new Component(this.matchName, this.displayName, params);
  }
}

class TrackItem {
  constructor(track, source, start, end, sourceIn) {
    this.backwards = 0;
    this.track = track;
    this.projectItem = source;
    this.name = source.name;
    this.s = start;
    this.e = end;
    this.in = sourceIn;
    this.disabled = false;
    this.chosen = false;
    this.speed = 1;
    this.mediaType = track.mediaType;
    this.list =
      track.mediaType === "Video"
        ? [new Component("AE.ADBE Opacity", "Opacity", [new Param("Opacity", 100)]), new Component("AE.ADBE Motion", "Motion", [new Param("Position", [0.5, 0.5]), new Param("Scale", 100), new Param("Scale Width", 100), new Param("Uniform Scale", true), new Param("Rotation", 0), new Param("Anchor Point", [0.5, 0.5])])]
        : [new Component("Internal Volume Stereo", "Volume", [new Param("Bypass", false), new Param("Level", 0.18)])];
  }
  get components() {
    return collection(this.list, "numItems");
  }
  get start() {
    return at(this.s);
  }
  set start(time) {
    if (fake.rules.inPointFollows) this.in += time.n - this.s;
    this.s = time.n;
  }
  get end() {
    return at(this.e);
  }
  set end(time) {
    if (this.oldOut === undefined) this.oldOut = this.outPoint.n; // Premiere 26.5.1 does not update it
    this.e = time.n;
  }
  get inPoint() {
    return at(this.in);
  }
  set inPoint(time) {
    this.in = time.n;
  }
  get outPoint() {
    return at(this.oldOut !== undefined ? this.oldOut : this.in + (this.e - this.s) * this.speed);
  }
  getSpeed() {
    return this.speed;
  }
  isSpeedReversed() {
    return this.backwards;
  }
  isAdjustmentLayer() {
    return false;
  }
  isSelected() {
    return this.chosen;
  }
  setSelected(on) {
    this.chosen = Boolean(on);
  }
  move(by) {
    this.s += by.n;
    this.e += by.n;
  }
  remove() {
    for (var i = 0; i < this.track.items.length; i++) if (this.track.items[i] === this) this.track.items.splice(i, 1);
  }
  copy(track) {
    var c = new TrackItem(track, this.projectItem, this.s, this.e, this.in);
    c.name = this.name;
    c.disabled = this.disabled;
    c.speed = this.speed;
    c.backwards = this.backwards;
    c.list = [];
    for (var i = 0; i < this.list.length; i++) c.list.push(this.list[i].copy());
    return c;
  }
}

class Track {
  constructor(mediaType, name) {
    this.mediaType = mediaType;
    this.name = name;
    this.items = [];
    this.dissolves = [];
    this.silent = false;
    this.locked = false;
  }
  get clips() {
    this.items.sort(function (a, b) {
      return a.s - b.s;
    });
    return collection(this.items, "numItems");
  }
  get transitions() {
    return collection(this.dissolves, "numItems");
  }
  isMuted() {
    return this.silent;
  }
  setMute(on) {
    this.silent = on === 1;
  }
  overwrite(item) {
    var kept = [];
    for (var i = 0; i < this.items.length; i++) if (this.items[i].e <= item.s || this.items[i].s >= item.e) kept.push(this.items[i]);
    kept.push(item);
    this.items = kept;
  }
}

class Marker {
  constructor(seconds) {
    this.name = "";
    this.s = seconds;
    this.e = seconds;
    this.type = "Comment";
  }
  get start() {
    return at(Math.round(this.s * TICKS));
  }
  get end() {
    return at(Math.round(this.e * TICKS));
  }
  set end(seconds) {
    this.e = seconds;
  }
  setTypeAsChapter() {
    this.type = "Chapter";
  }
  setTypeAsComment() {
    this.type = "Comment";
  }
  setTypeAsSegmentation() {
    this.type = "Segmentation";
  }
  setTypeAsWebLink() {
    this.type = "WebLink";
  }
}

class Markers {
  constructor() {
    this.list = [];
  }
  createMarker(seconds) {
    var m = new Marker(seconds);
    this.list.push(m);
    this.list.sort(function (a, b) {
      return a.s - b.s;
    });
    return m;
  }
  getFirstMarker() {
    return this.list[0];
  }
  getNextMarker(marker) {
    for (var i = 0; i < this.list.length; i++) if (this.list[i] === marker) return this.list[i + 1];
  }
  deleteMarker(marker) {
    for (var i = 0; i < this.list.length; i++) if (this.list[i] === marker) this.list.splice(i, 1);
  }
}

var made = 0;
class Sequence {
  constructor(name, video, audio) {
    this.name = name;
    this.sequenceID = "seq-" + ++made;
    this.timebase = String(TICKS / 25);
    this.markers = new Markers();
    this.position = 0;
    this.v = [];
    this.a = [];
    for (var i = 0; i < video; i++) this.v.push(new Track("Video", "Video " + (i + 1)));
    for (i = 0; i < audio; i++) this.a.push(new Track("Audio", "Audio " + (i + 1)));
  }
  get videoTracks() {
    return collection(this.v, "numTracks");
  }
  get audioTracks() {
    return collection(this.a, "numTracks");
  }
  get end() {
    var last = 0;
    var all = this.v.concat(this.a);
    for (var t = 0; t < all.length; t++) for (var i = 0; i < all[t].items.length; i++) last = Math.max(last, all[t].items[i].e);
    return String(last);
  }
  getSettings() {
    return { videoFrameWidth: this.width || 1920, videoFrameHeight: this.height || 1080, videoFrameRate: at(TICKS / 25) };
  }
  setSettings(settings) {
    this.width = settings.videoFrameWidth;
    this.height = settings.videoFrameHeight;
  }
  setInPoint(seconds) {
    this.from = seconds;
  }
  setOutPoint(seconds) {
    this.to = seconds;
  }
  getInPoint() {
    return String(this.from);
  }
  getOutPoint() {
    return String(this.to);
  }
  getExportFileExtension() {
    return "mp4";
  }
  exportAsMediaDirect(file, preset, range) {
    fake.asked.push(["export", file, preset, range]);
    return "No Error";
  }
  chosen() {
    var out = [];
    var all = this.v.concat(this.a);
    for (var t = 0; t < all.length; t++) for (var i = 0; i < all[t].items.length; i++) if (all[t].items[i].chosen) out.push(all[t].items[i].name);
    return out;
  }
  linkSelection() {
    fake.asked.push(["link", this.chosen().join("+")]);
    return true;
  }
  unlinkSelection() {
    fake.asked.push(["unlink", this.chosen().join("+")]);
    return true;
  }
  createCaptionTrack(source, start) {
    fake.asked.push(["captions", source.name, start]);
    return true;
  }
  importMGT(file, ticks, v, a) {
    fake.media[file] = { length: 5, video: true, audio: false };
    var item = new TrackItem(this.v[v], new ProjectItem(file, "CLIP", file), Number(ticks), Number(ticks) + 5 * TICKS, 0);
    var params = [new Param("Title", '{"textEditValue":"Old","fontTextRunLength":[3]}'), new Param("Name", "Plain")];
    item.getMGTComponent = function () {
      var all = collection(params, "numItems");
      all.getParamForDisplayName = function (name) {
        for (var i = 0; i < params.length; i++) if (params[i].displayName === name) return params[i];
        return null;
      };
      return { properties: all };
    };
    this.v[v].overwrite(item);
    return item;
  }
  getPlayerPosition() {
    return at(this.position);
  }
  setPlayerPosition(ticks) {
    if (typeof ticks !== "string") throw new Error("Illegal Parameter type");
    this.position = Number(ticks);
    return true;
  }
  overwriteClip(source, ticks, v, a) {
    if (typeof ticks !== "string") throw new Error("Illegal Parameter type");
    var media = fake.media[source.path];
    var from = source.markIn;
    var start = Math.floor(Number(ticks)); // as Premiere 26.5.1 does, whatever its guide says
    var end = start + (source.markOut - from);
    if (media.video) this.v[v].overwrite(new TrackItem(this.v[v], source, start, end, from));
    if (media.audio) this.a[a].overwrite(new TrackItem(this.a[a], source, start, end, from));
    return true;
  }
  close() {
    fake.tabs--;
    return true;
  }
  clone() {
    var c = new Sequence(this.name + " Copy", 0, 0);
    var kinds = ["v", "a"];
    for (var k = 0; k < 2; k++) {
      var tracks = this[kinds[k]];
      for (var t = 0; t < tracks.length; t++) {
        var track = new Track(tracks[t].mediaType, tracks[t].name);
        track.silent = tracks[t].silent;
        for (var i = 0; i < tracks[t].items.length; i++) track.items.push(tracks[t].items[i].copy(track));
        c[kinds[k]].push(track);
      }
    }
    app.project.all.push(c);
    c.projectItem = new ProjectItem(c.name, "CLIP");
    app.project.rootItem.list.push(c.projectItem);
    fake.tabs = (fake.tabs || 0) + (fake.rules.cloneOpens ? 1 : 0);
    if (fake.rules.cloneOpens) app.project.activeSequence = c;
    return true;
  }
}

var nodes = 0;
class ProjectItem {
  constructor(name, type, path) {
    this.nodeId = "node-" + ++nodes;
    this.name = name;
    this.type = type;
    this.path = path;
    this.list = [];
    if (path) {
      this.markIn = 0;
      this.markOut = Math.round(fake.media[path].length * TICKS);
    }
  }
  get children() {
    return collection(this.list, "numItems");
  }
  getMediaPath() {
    return this.path || "";
  }
  getInPoint() {
    return at(this.markIn);
  }
  getOutPoint() {
    return at(this.markOut);
  }
  units(value) {
    return fake.rules.marksIn === "seconds" ? Math.round(Number(value) * TICKS) : Number(value);
  }
  setInPoint(value) {
    this.markIn = Math.min(this.units(value), Math.round(fake.media[this.path].length * TICKS));
  }
  setOutPoint(value) {
    this.markOut = Math.min(this.units(value), Math.round(fake.media[this.path].length * TICKS));
  }
  isSequence() {
    return false;
  }
  isOffline() {
    return false;
  }
  moveBin(bin) {
    (function take(folder, item) {
      for (var i = 0; i < folder.list.length; i++) {
        if (folder.list[i] === item) folder.list.splice(i, 1);
        else take(folder.list[i], item);
      }
    })(app.project.rootItem, this);
    bin.list.push(this);
  }
  createBin(name) {
    var bin = new ProjectItem(name, "BIN");
    this.list.push(bin);
    return bin;
  }
}

/** QE as published panels use it: our reading of them, not of any documentation. */
fake.inner = function () {
  var does = function (name, act) {
    return function () {
      if (fake.rules.ignored === name) return true;
      return act.apply(this, arguments);
    };
  };
  var frames = function (code) {
    var p = code.split(":");
    return Math.round((((Number(p[0]) * 60 + Number(p[1])) * 60 + Number(p[2])) * 25 + Number(p[3])) * (TICKS / 25));
  };
  var clipOf = function (sequence, kind, track, item) {
    return {
      type: "Clip",
      start: { ticks: String(item.s) },
      setSpeed: does("setSpeed", function (speed, duration, backwards) {
        var next = speed / fake.rules.speedUnit;
        var length = ((item.e - item.s) * item.speed) / next;
        item.e = Math.round(item.s + length);
        item.speed = next;
        item.backwards = backwards ? 1 : 0;
      }),
      addVideoEffect: does("addVideoEffect", function (effect) {
        item.list.push(new Component("AE." + effect.name, effect.name, [new Param("Amount", 50)]));
      }),
      addAudioEffect: does("addAudioEffect", function (effect) {
        item.list.push(new Component("Audio." + effect.name, effect.name, [new Param("Amount", 50)]));
      }),
      removeEffects: does("removeEffects", function () {
        item.list = item.list.slice(0, kind === "v" ? 2 : 1);
      }),
      addTransition: does("addTransition", function (transition, atStart, length, offset, alignment, oneSided) {
        var n = frames(length);
        // Two-sided, the alignment says which side of the cut it lies on.
        var from = oneSided ? (atStart ? item.s : item.e - n) : (atStart ? item.s : item.e) - (alignment === fake.rules.afterCut ? 0 : n);
        fake.asked.push("transition," + (oneSided ? "one clip" : "both clips"));
        track.dissolves.push({ name: transition.name, matchName: transition.name, start: at(from), end: at(from + n) });
      }),
      moveToTrack: does("moveToTrack", function (v, a) {
        var tracks = sequence[kind];
        var here = 0;
        while (tracks[here] !== track) here++;
        var target = tracks[here + (kind === "v" ? v : a)];
        item.remove();
        item.track = target;
        target.items.push(item);
      }),
    };
  };
  var trackOf = function (sequence, kind, index) {
    var track = sequence[kind][index];
    if (!track) return null;
    return {
      get numItems() {
        return track.items.length + 1;
      },
      getItemAt: function (i) {
        // Its list has a gap in it, as the real one does.
        return i === 0 ? { type: "Empty", start: { ticks: "0" } } : clipOf(sequence, kind, track, track.items[i - 1]);
      },
      get numTransitions() {
        return track.dissolves.length;
      },
      getTransitionAt: function (i) {
        return {
          start: track.dissolves[i].start,
          remove: does("remove", function () {
            track.dissolves.splice(i, 1);
          }),
        };
      },
      razor: does("razor", function (code) {
        var n = frames(code);
        for (var i = 0; i < track.items.length; i++) {
          var item = track.items[i];
          if (item.s >= n || item.e <= n) continue;
          var second = item.copy(track);
          second.in += (n - item.s) * item.speed;
          second.s = n;
          item.e = n;
          track.items.push(second);
          return;
        }
      }),
      setName: function (name) {
        track.name = name;
      },
      setLock: function (on) {
        track.locked = on;
      },
      isLocked: function () {
        return track.locked;
      },
    };
  };
  var byName = function (name) {
    return { name: name };
  };
  return {
    startPlayback: function () {
      fake.asked.push(["play"]);
    },
    stopPlayback: function () {
      fake.asked.push(["stop"]);
    },
    project: {
      getVideoEffectList: function () {
        return ["Gaussian Blur", "Tint"];
      },
      getVideoTransitionList: function () {
        return ["Cross Dissolve"];
      },
      getAudioEffectList: function () {
        return ["DeNoise"];
      },
      getAudioTransitionList: function () {
        return ["Constant Power"];
      },
      getVideoEffectByName: byName,
      getAudioEffectByName: byName,
      getVideoTransitionByName: byName,
      getAudioTransitionByName: byName,
      getActiveSequence: function () {
        var sequence = app.project.activeSequence;
        return {
          getVideoTrackAt: function (i) {
            return trackOf(sequence, "v", i);
          },
          getAudioTrackAt: function (i) {
            return trackOf(sequence, "a", i);
          },
          addTracks: does("addTracks", function (video, afterV, audio) {
            for (var i = 0; i < video; i++) sequence.v.push(new Track("Video", "Video " + (sequence.v.length + 1)));
            for (i = 0; i < audio; i++) sequence.a.push(new Track("Audio", "Audio " + (sequence.a.length + 1)));
          }),
          removeVideoTrack: function (i) {
            sequence.v.splice(i, 1);
          },
          removeAudioTrack: function (i) {
            sequence.a.splice(i, 1);
          },
          exportFramePNG: function (code, file) {
            fake.asked.push(["frame", code, file]);
          },
        };
      },
    },
  };
};

var app = {
  path: "C:\\Adobe\\Premiere\\",
  enableQE: function () {
    if (fake.rules.inner) globalThis.qe = fake.inner();
  },
  project: {
    name: "vibe-editor-test.prproj",
    all: [],
    activeSequence: 0,
    rootItem: new ProjectItem("root", "ROOT"),
    get sequences() {
      return collection(this.all, "numSequences");
    },
    openSequence: function (id) {
      for (var i = 0; i < this.all.length; i++) if (this.all[i].sequenceID === id) this.activeSequence = this.all[i];
      return true;
    },
    createNewSequenceFromClips: function (name, items) {
      var s = new Sequence(name, 3, 3);
      var from = 0;
      for (var i = 0; i < items.length; i++) {
        s.overwriteClip(items[i], String(Math.round(from * TICKS)), 0, 0);
        from += fake.media[items[i].path].length;
      }
      this.all.push(s);
      return s;
    },
    importFiles: function (files, quiet, bin) {
      for (var i = 0; i < files.length; i++) {
        if (!fake.media[files[i]]) return false;
        var parts = files[i].split("\\");
        bin.list.push(new ProjectItem(parts[parts.length - 1], "CLIP", files[i]));
      }
      return true;
    },
  },
};

/** The timeline the tests start from: A, B and C one after the other, with A's and B's sound. */
fake.open = function () {
  fake.media["C:\\v\\A.mp4"] = { length: 60, video: true, audio: true };
  fake.media["C:\\v\\B.mp4"] = { length: 60, video: true, audio: true };
  fake.media["C:\\v\\C.mp4"] = { length: 60, video: true, audio: true };
  fake.media["C:\\v\\title.mov"] = { length: 3, video: true, audio: false };
  fake.media["C:\\v\\photo.png"] = { length: 5, video: true, audio: false };
  fake.media["C:\\v\\bang.wav"] = { length: 4, video: false, audio: true };
  fake.media["C:\\v\\extra.mp4"] = { length: 8, video: true, audio: true };
  var s = new Sequence("Main", 3, 3);
  app.project.all.push(s);
  app.project.activeSequence = s;
  app.project.importFiles(["C:\\v\\A.mp4", "C:\\v\\B.mp4", "C:\\v\\C.mp4"], true, app.project.rootItem);
  var root = app.project.rootItem.list;
  for (var i = 0; i < 3; i++) s.v[0].items.push(new TrackItem(s.v[0], root[i], i * 10 * TICKS, (i + 1) * 10 * TICKS, 2 * TICKS));
  for (i = 0; i < 2; i++) s.a[0].items.push(new TrackItem(s.a[0], root[i], i * 10 * TICKS, (i + 1) * 10 * TICKS, 2 * TICKS));
  s.markers.createMarker(1).name = "Intro";
};
