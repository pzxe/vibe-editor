# Compatibility

## Honest summary

**No Premiere Pro version has been runtime-tested yet, and the release does not install anything into Premiere.** The installer and the installed program have been run on one computer only (Windows 11), never on a clean one. The table below separates what has actually been run from what has only been checked against Adobe's published type definitions or documentation. A version is listed as *supported* only after the live checklist has passed on it.

## Matrix

Last updated: 2026-12-13 · Vibe Editor 0.1.0

| Premiere Pro | Status | Evidence | Notes |
|---|---|---|---|
| 27.1 (beta) | Not tested | Type definitions reviewed (`@adobe/premierepro` beta) | Adds native razor actions |
| 27.0 | Not tested | Documentation reviewed | Adds `MogrtText`, queued frame export, drag from panel to timeline |
| 26.5 | **Type-checked only** | Plugin code compiles against `@adobe/premierepro@26.5.1` | Development target. Runtime behaviour unproven |
| 26.3 – 26.4 | Not tested | Documentation reviewed | Minimum version: 26.3 changed the transaction rules the executor relies on |
| 25.6 – 26.2 | Not supported | — | Different transaction and selection behaviour; would need a separate adapter |
| below 25.6 | Not supported | — | UXP API not released |

Other requirements:

| Component | Requirement | Status |
|---|---|---|
| Operating system | Windows 10 / 11 x64 | Developed on Windows 11 |
| macOS | — | Not supported. UXP restricts plain `http://` there, which the local bridge uses |
| Node.js | 22.18+ | Tested on 26.x |
| Claude engines | independent of the Premiere version | Engines talk only to the bridge |

## How version differences are handled

The Claude integration, the bridge and the interface never call Premiere directly, so they do not depend on the Premiere version. Everything version-specific is isolated in one place:

1. **Runtime detection.** The executor reads the host version from UXP (`require("uxp").host.version`) when it connects. Before that, the bridge asks Windows which Premiere is installed and running, only to say what is missing (`packages/bridge/src/premiere/readiness.ts`). It reads Windows' list of programs, not Adobe's files, shows no paths, and never guesses a cause such as licensing.
2. **Capability probing.** The executor tests for each API it may use (for example, whether the sequence editor exposes a razor action) and reports a feature map to the bridge. See `Capabilities` in `packages/protocol/src/index.ts` and `probeFeatures` in `packages/panel/src/adapter.ts` (not yet run in Premiere).
3. **Tools declare requirements.** Every tool lists the features it needs. The registry hides tools whose requirements are not met, so Claude is never offered an operation that cannot run.
4. **One adapter interface.** Everything that touches Premiere implements `PremiereAdapter` in `packages/executor-core`. The simulated Premiere and the real one implement the same interface, and the sync logic above it is shared.
4a. **Adapters per feature.** Where two Premiere versions need different code for the same job (for example split: native razor on 27.1+, clone-and-trim before that), the executor selects an implementation from the probed features. Callers see one operation.
5. **Graceful degradation.** A missing feature disables its tools and is shown in the Project Context view under "Not available in this version". It never throws at startup.
6. **Only documented APIs.** Premiere's files are never modified. One exception to documented APIs: the CEP panel uses QE for what nothing else can do (D133). It has a switch, and every result is read back.

Probing features rather than comparing version numbers means a new Premiere release that adds an API is picked up without a code change, and a beta that removes one degrades cleanly.

## Feature availability by version

From Adobe's documentation and type definitions. "Yes" here means the API exists in that version, not that Vibe Editor has verified it.

| Feature key | 26.3–26.5 | 27.0 | 27.1 beta | Fallback when missing |
|---|---|---|---|---|
| `clip.insert` / `overwrite` / `remove` / `move` / `trim` | Yes | Yes | Yes | — |
| `clip.razor` | No | No | Yes | `clip.split`: clone-and-trim (built on the simulator; unproven in Premiere) |
| `clip.split`, `clip.rename`, `track.mute`, `effects.read`, `effects.params` | Documented APIs exist | Yes | Yes | written for real Premiere, never run there |
| `clip.speed` | No | No | No | reported as unsupported |
| `track.manage` | No | No | No | new track only by inserting past the last index |
| `effects.video`, `effects.keyframes`, `transitions.video` | Yes | Yes | Yes | — |
| `transitions.audio` | No | No | No | volume keyframe fades |
| `graphics.createText` | No | No | No | rendered overlay video |
| `asset.place` (import a library file and put it on an audio or video track) | Documented APIs exist (`importFiles`, overwrite at a time) | Yes | Yes | built on the simulator; **written for real Premiere, never run there**. How Premiere sets a still picture's length on insert is untested |
| `graphic.place` (import a rendered graphic and put it on a video track) | Documented APIs exist (`importFiles`, overwrite at a time) | Yes | Yes | built on the simulator; **written for real Premiere, never run there**. Whether Premiere reads the ProRes 4444 alpha as straight without an Interpret Footage step is untested |
| workflow packs (cut pauses, captions, zooms, beats, highlights) | Each needs the operations it uses (`clip.split`, `clip.remove`, `clip.move`, `effects.keyframes`, `markers`, `graphic.place`) | Yes | Yes | a pack whose operations are missing is shown as "cannot run now" with the reason; **never run on real Premiere** |
| `mogrt.insert` | Yes | Yes | Yes | — |
| `mogrt.text` | No | Yes | Yes | rendered overlay video |
| `captions.write` | No | No | No | rendered caption overlay |
| `transcript` (read) | Yes | Yes | Yes | local speech recognition |
| `transcript` (trigger) | 26.5+ | Yes | Yes | local speech recognition |
| `export.frame` | Yes (serial calls) | Yes | Yes | — |
| `playback.control` | No | No | No | reported as unsupported |

## Compatibility testing strategy

Three layers, so most of the project can be tested by anyone, with or without Premiere:

**1. Automated, no Premiere (`pnpm test`).** Runs on every change. Covers the protocol, bridge security, and, from phase 3, the full approval and execution pipeline against the simulated Premiere. The simulated Premiere can be started with any feature map, so each row of the feature table has a test proving that the dependent tools disappear and that requests for them produce a clear message.

**2. Type-level check per Premiere release.** The plugin is compiled against each supported `@adobe/premierepro` release tag (`release-26.5`, `latest`, `beta`). A signature Adobe removed or changed fails the build before anyone opens Premiere.

**3. Live checklist per Premiere version.** `pnpm test:premiere` runs the same nine steps against the real or the simulated Premiere and writes a result file that says which it was; only a real, complete pass counts. The rest is checked by hand. It must be run by a person with a licensed installation of that version. The checklist is [REAL_PREMIERE_CHECKLIST.md](REAL_PREMIERE_CHECKLIST.md).

Rules for the matrix:

- A version moves to **Supported** only when layer 3 has passed on it, and the row records the exact build tested and the date.
- A release states which versions were tested for that release. Untested versions are labelled as such, never implied.
- Results contributed by others are welcome through pull requests that attach the results file; see [CONTRIBUTING.md](../CONTRIBUTING.md).
- Testing never depends on a particular person's Adobe account: fixtures are generated locally, and no account data is read or stored.
