// Adds the Premiere panel for this Windows account, or takes it away again.
//
// The panel is a signed folder. Premiere looks for such folders in one place in the account's own
// application data, which Adobe documents for this; copying it there is the whole installation.
// Only our own folder is written or deleted there. No program of Adobe's is touched, and its check
// of signatures stays as it is: a panel that is not signed is not installed.
// UNVERIFIED: no Premiere has loaded the panel from there yet (docs/REAL_PREMIERE_CHECKLIST.md).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/** The panel's own name, and that of its folder. Also in packages/panel/cep/CSXS/manifest.xml. */
export const PANEL_ID = "com.vibeeditor.cep";

/** Where Premiere looks for the panels of this Windows account. */
export const panelsFolder = (env: NodeJS.ProcessEnv = process.env) => path.join(env.APPDATA ?? path.join(os.homedir(), "AppData", "Roaming"), "Adobe", "CEP", "extensions");

const isOurs = (folder: string) => {
  try {
    return fs.readFileSync(path.join(folder, "CSXS", "manifest.xml"), "utf8").includes(`ExtensionBundleId="${PANEL_ID}"`);
  } catch {
    return false;
  }
};
const isSigned = (folder: string) => fs.existsSync(path.join(folder, "META-INF", "signatures.xml"));

export const panelAdded = (panels = panelsFolder()) => isOurs(path.join(panels, PANEL_ID)) && isSigned(path.join(panels, PANEL_ID));

const SAID = {
  noFile: { en: "The panel is missing from this installation, or it is not signed.", ar: "اللوحة غير موجودة في هذا التثبيت، أو أنها غير موقّعة." },
  done: {
    en: "The Vibe Editor panel was added. Restart Premiere Pro, then open Window > Extensions > Vibe Editor.",
    ar: "أُضيفت لوحة Vibe Editor. أعد تشغيل Premiere Pro ثم افتح Window > Extensions > Vibe Editor.",
  },
  notOurs: {
    en: `The panel was not added: Premiere's folder for panels already has something else named ${PANEL_ID}. Nothing was changed there. Everything else in Vibe Editor is installed.`,
    ar: `لم تُضَف اللوحة: يوجد في مجلد اللوحات الخاص ببرنامج Premiere شيء آخر باسم ${PANEL_ID}. لم يتغيّر أي شيء هناك. كل شيء آخر في Vibe Editor مثبّت.`,
  },
  failed: {
    en: 'The panel could not be added. Close Premiere Pro, then choose "Vibe Editor (add the panel to Premiere)" in the Start menu. Everything else in Vibe Editor is installed.',
    ar: "تعذّرت إضافة اللوحة. أغلق Premiere Pro ثم اختر «Vibe Editor (إضافة اللوحة إلى Premiere)» من قائمة ابدأ. كل شيء آخر في Vibe Editor مثبّت.",
  },
};
/** In the installer's language; a window opened by hand does not know it and shows both. */
const say = (what: keyof typeof SAID, language: string) => (language === "both" ? `${SAID[what].en}\n\n${SAID[what].ar}` : SAID[what][language === "ar" ? "ar" : "en"]);

const filesIn = (folder: string) => fs.readdirSync(folder, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => path.relative(folder, path.join(entry.parentPath, entry.name))).sort();

export function installPanel(source: string, language = "en", panels = panelsFolder()): { ok: boolean; message: string } {
  if (!isOurs(source) || !isSigned(source)) return { ok: false, message: say("noFile", language) };
  const target = path.join(panels, PANEL_ID);
  if (fs.existsSync(target) && !isOurs(target)) return { ok: false, message: say("notOurs", language) };
  try {
    fs.rmSync(target, { recursive: true, force: true });
    fs.cpSync(source, target, { recursive: true });
    // One file too many, too few or different, and Premiere refuses the signature.
    const files = filesIn(source);
    const same = filesIn(target).join() === files.join() && files.every((file) => fs.readFileSync(path.join(source, file)).equals(fs.readFileSync(path.join(target, file))));
    return same ? { ok: true, message: say("done", language) } : { ok: false, message: say("failed", language) };
  } catch {
    return { ok: false, message: say("failed", language) };
  }
}

export function removePanel(panels = panelsFolder()): { ok: boolean; message: string } {
  const target = path.join(panels, PANEL_ID);
  if (!isOurs(target)) return { ok: true, message: "The Premiere panel was not installed." };
  try {
    fs.rmSync(target, { recursive: true, force: true });
    return { ok: true, message: "The Premiere panel was removed." };
  } catch {
    return { ok: false, message: "The Premiere panel could not be removed. Close Premiere Pro and try again." };
  }
}
