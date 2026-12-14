// node test/check-locale.mjs de fr …: says what is wrong with those language files.
import { localeProblems } from "./locale-problems.ts";
let bad = 0;
for (const code of process.argv.slice(2)) {
  const problems = localeProblems(code);
  bad += problems.length;
  console.log(`${code}: ${problems.length === 0 ? "complete" : `${problems.length} problems\n  ${problems.slice(0, 20).join("\n  ")}`}`);
}
process.exitCode = bad ? 1 : 0;
