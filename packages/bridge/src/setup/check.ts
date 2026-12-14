// What the installer shows at the end: is everything Vibe Editor works with on this computer, and
// if not, what to do about it. It only looks. In the installer's two languages.
import type { SignIn } from "../engines/sign-in.ts";
import { supported } from "../premiere/readiness.ts";
import type { PremiereFound } from "../premiere/readiness.ts";

export interface Found {
  premiere: PremiereFound;
  /** null: Claude Code is not installed */
  claude: SignIn | null;
  /** this installation brought the Premiere panel with it */
  panelIncluded: boolean;
}

const TEXT = {
  en: {
    claude: "Claude Code",
    claudeMissing: "Not found. Vibe Editor works best with it: install it from code.claude.com, open it once and sign in with your Claude account.",
    plan: (plan: string) => `Ready. Signed in with your Claude plan (${plan}).`,
    signedOut: 'Found, but not signed in. Open Vibe Editor, then Settings, and press "Sign in to Claude".',
    other: (source: string) => `Found, but it would not use your Claude plan but this: ${source}. Vibe Editor will not use it like that.`,
    unclear: "Found, but it did not say how it is signed in. Update it, then look in Vibe Editor under Settings.",
    premiere: "Adobe Premiere Pro",
    ok: (version: string) => `Found, version ${version}.`,
    old: (version: string) => `Found, version ${version}. Vibe Editor's panel needs 26.3 or later.`,
    noPremiere: 'Not found. You can still try Vibe Editor on a made-up timeline: "Vibe Editor (try without Premiere)" in the Start menu.',
    unknown: "Windows did not answer, so this is not known.",
    panel: "Vibe Editor's Premiere panel",
    notIncluded: "Not in this version: it has not been tested in Premiere yet.",
    included: 'Included but not added: choose "Vibe Editor (add the panel to Premiere)" in the Start menu.',
    added: "Added. Open it in Premiere under Window > Extensions > Vibe Editor.",
  },
  ar: {
    claude: "Claude Code",
    claudeMissing: "غير موجود. يعمل Vibe Editor معه بأفضل شكل: ثبّته من code.claude.com ثم افتحه مرة واحدة وسجّل الدخول بحساب Claude الخاص بك.",
    plan: (plan: string) => `جاهز. تم تسجيل الدخول بخطة Claude الخاصة بك (${plan}).`,
    signedOut: "موجود، لكن لم يتم تسجيل الدخول. افتح Vibe Editor ثم الإعدادات واضغط «تسجيل الدخول إلى Claude».",
    other: (source: string) => `موجود، لكنه لن يستخدم خطة Claude الخاصة بك بل هذا: ${source}. لن يستخدمه Vibe Editor بهذه الحالة.`,
    unclear: "موجود، لكنه لم يوضح طريقة تسجيل الدخول. حدّثه ثم راجع الإعدادات في Vibe Editor.",
    premiere: "Adobe Premiere Pro",
    ok: (version: string) => `موجود، الإصدار ${version}.`,
    old: (version: string) => `موجود، الإصدار ${version}. تحتاج لوحة Vibe Editor إلى 26.3 أو أحدث.`,
    noPremiere: "غير موجود. يمكنك تجربة Vibe Editor على مخطط زمني وهمي: «Vibe Editor (try without Premiere)» في قائمة ابدأ.",
    unknown: "لم يُجب Windows، لذلك هذا غير معروف.",
    panel: "لوحة Vibe Editor داخل Premiere",
    notIncluded: "غير مضمّنة في هذا الإصدار: لم تُختبر بعد داخل Premiere.",
    included: "مضمّنة لكنها لم تُضَف: اختر «Vibe Editor (إضافة اللوحة إلى Premiere)» من قائمة ابدأ.",
    added: "أُضيفت. افتحها في Premiere من Window > Extensions > Vibe Editor.",
  },
};

export function describeFound({ premiere, claude, panelIncluded }: Found, language: string): string {
  const t = TEXT[language === "ar" ? "ar" : "en"];
  const newest = premiere.installed?.[0];
  const claudeLine =
    claude === null ? t.claudeMissing : claude.state === "plan" ? t.plan(claude.plan) : claude.state === "signed-out" ? t.signedOut : claude.state === "other" ? t.other(claude.source) : t.unclear;
  const premiereLine = premiere.installed === null ? t.unknown : newest === undefined ? t.noPremiere : supported(newest) ? t.ok(newest) : t.old(newest);
  return [
    [t.claude, claudeLine],
    [t.premiere, premiereLine],
    [t.panel, premiere.added ? t.added : panelIncluded ? t.included : t.notIncluded],
  ]
    .map(([what, line]) => `${what}\r\n    ${line}`)
    .join("\r\n\r\n");
}
