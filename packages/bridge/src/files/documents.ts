// Files made from words: which kinds may be written, and Word and Excel files in their simplest form.
// Also the other way round: the words inside an office document or a ZIP file a person attaches.
import { readZip, writeZip } from "./zip.ts";

/**
 * Kinds of text Vibe Editor writes as they are. Only kinds that hold content: nothing Windows
 * would run when it is double-clicked (.js, .bat, .ps1, .vbs, .reg, ...), because the words may
 * have come from a web page or a file. The person can have such text as .txt.
 */
export const TEXT_FORMATS = ["txt", "md", "csv", "tsv", "json", "xml", "yaml", "html", "svg", "css", "srt", "vtt", "ass", "lrc", "edl", "cube", "ics", "rtf", "log"] as const;
export const OFFICE_FORMATS = ["docx", "xlsx"] as const;

const xml = (text: string) =>
  text
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f￾￿]/g, "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const entry = (name: string, text: string) => ({ name, data: Buffer.from(HEAD + text, "utf8") });
const RIGHT_TO_LEFT = /^[^\p{L}]*[\p{Script=Arabic}\p{Script=Hebrew}]/u;
const PACKAGE = "http://schemas.openxmlformats.org/package/2006";
const OFFICE = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

const relations = (list: Array<[id: string, type: string, target: string]>) =>
  `<Relationships xmlns="${PACKAGE}/relationships">${list.map(([id, type, target]) => `<Relationship Id="${id}" Type="${OFFICE}/${type}" Target="${target}"/>`).join("")}</Relationships>`;
const types = (list: Array<[part: string, type: string]>) =>
  `<Types xmlns="${PACKAGE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${list.map(([part, type]) => `<Override PartName="${part}" ContentType="application/vnd.openxmlformats-officedocument.${type}+xml"/>`).join("")}</Types>`;

/** A Word document. Lines starting with #, ## or ### are headings, "- " is a list item, **words** are bold; the rest are paragraphs. */
export function wordDocument(text: string): Buffer {
  const runs = (line: string, size: number, heading: boolean, rtl: boolean) =>
    line
      .split(/(\*\*[^*]+\*\*)/)
      .filter(Boolean)
      .map((part) => {
        const bold = heading || /^\*\*[^*]+\*\*$/.test(part);
        const words = heading || !bold ? part : part.slice(2, -2);
        return `<w:r><w:rPr>${bold ? "<w:b/><w:bCs/>" : ""}<w:sz w:val="${size}"/><w:szCs w:val="${size}"/>${rtl ? "<w:rtl/>" : ""}</w:rPr><w:t xml:space="preserve">${xml(words)}</w:t></w:r>`;
      })
      .join("");
  const paragraphs = text.split(/\r?\n/).map((line) => {
    const heading = /^(#{1,3})\s+(.*)$/.exec(line);
    const item = /^\s*[-*]\s+(.*)$/.exec(line);
    const words = heading ? heading[2]! : item ? `•  ${item[1]!}` : line;
    const rtl = RIGHT_TO_LEFT.test(words);
    return `<w:p><w:pPr>${rtl ? "<w:bidi/>" : ""}<w:spacing w:before="${heading ? 240 : 0}" w:after="120"/>${item ? '<w:ind w:left="360"/>' : ""}</w:pPr>${runs(words, heading ? [36, 30, 26][heading[1]!.length - 1]! : 22, heading !== null, rtl)}</w:p>`;
  });
  return writeZip([
    entry("[Content_Types].xml", types([["/word/document.xml", "wordprocessingml.document.main"]])),
    entry("_rels/.rels", relations([["rId1", "officeDocument", "word/document.xml"]])),
    entry("word/document.xml", `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${paragraphs.join("")}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>`),
  ]);
}

/** Splits comma-separated text into rows, honouring quotes. */
export function readCsv(text: string, separator = ","): string[][] {
  const rows: string[][] = [[]];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') (cell += '"'), i++;
      else quoted = false;
    } else if (c === '"' && cell === "") quoted = true;
    else if (c === separator) rows.at(-1)!.push(cell), (cell = "");
    else if (c === "\n") rows.at(-1)!.push(cell.replace(/\r$/, "")), (cell = ""), rows.push([]);
    else cell += c;
  }
  if (cell !== "" || rows.at(-1)!.length > 0) rows.at(-1)!.push(cell);
  else rows.pop();
  return rows;
}

/** An Excel file with one sheet. Plain numbers become numbers; everything else stays text, so nothing is ever run as a formula. */
export function spreadsheet(rows: string[][]): Buffer {
  const column = (n: number): string => (n < 26 ? "" : column(Math.floor(n / 26) - 1)) + String.fromCharCode(65 + (n % 26));
  const cells = rows.map((row, r) => {
    const inside = row.map((value, c) => {
      const ref = `${column(c)}${r + 1}`;
      return /^-?(0|[1-9]\d{0,14})(\.\d{1,12})?$/.test(value.trim()) ? `<c r="${ref}"><v>${value.trim()}</v></c>` : `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${xml(value)}</t></is></c>`;
    });
    return `<row r="${r + 1}">${inside.join("")}</row>`;
  });
  const rtl = rows.some((row) => row.some((value) => RIGHT_TO_LEFT.test(value)));
  const main = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
  return writeZip([
    entry("[Content_Types].xml", types([["/xl/workbook.xml", "spreadsheetml.sheet.main"], ["/xl/worksheets/sheet1.xml", "spreadsheetml.worksheet"]])),
    entry("_rels/.rels", relations([["rId1", "officeDocument", "xl/workbook.xml"]])),
    entry("xl/workbook.xml", `<workbook xmlns="${main}" xmlns:r="${OFFICE}"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>`),
    entry("xl/_rels/workbook.xml.rels", relations([["rId1", "worksheet", "worksheets/sheet1.xml"]])),
    entry("xl/worksheets/sheet1.xml", `<worksheet xmlns="${main}">${rtl ? '<sheetViews><sheetView rightToLeft="1" workbookViewId="0"/></sheetViews>' : ""}<sheetData>${cells.join("")}</sheetData></worksheet>`),
  ]);
}

// ---------- reading what a person attached ----------

const plain = (text: string) => text.replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&quot;", '"').replaceAll("&apos;", "'").replace(/&#(x?)([0-9a-f]+);/gi, (_, hex: string, n: string) => String.fromCodePoint(Math.min(0x10ffff, parseInt(n, hex ? 16 : 10)))).replaceAll("&amp;", "&");
const between = (source: string, tag: string) => [...source.matchAll(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, "g"))].map((match) => match[1]!);

/** The words in a Word, Excel or PowerPoint file, or the list of contents of a ZIP file. Null when it is none of these. */
export function readDocument(bytes: Buffer): { kind: string; text: string } | null {
  const zip = readZip(bytes);
  if (!zip) return null;
  const read = (name: string) => zip.read(name)?.toString("utf8") ?? "";
  const byNumber = (pattern: RegExp) => zip.names.filter((name) => pattern.test(name)).sort((a, b) => Number(/(\d+)\.xml$/.exec(a)?.[1]) - Number(/(\d+)\.xml$/.exec(b)?.[1]));

  if (zip.names.includes("word/document.xml")) {
    const text = between(read("word/document.xml"), "w:p").map((p) => plain([...p.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:(tab|br)\s*\/>/g)].map((m) => m[1] ?? (m[2] === "tab" ? "\t" : "\n")).join("")));
    return { kind: "Word document", text: text.join("\n") };
  }
  const sheets = byNumber(/^xl\/worksheets\/sheet\d+\.xml$/);
  if (sheets.length > 0) {
    const shared = between(read("xl/sharedStrings.xml"), "si").map((si) => plain(between(si, "t").join("")));
    const text = sheets.map((name, n) => {
      const rows = between(read(name), "row").map((row) =>
        [...row.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)]
          .map(([, attributes, inner]) => {
            const value = between(inner ?? "", "v")[0] ?? "";
            return /t="s"/.test(attributes!) ? (shared[Number(value)] ?? "") : /t="inlineStr"/.test(attributes!) ? plain(between(inner ?? "", "t").join("")) : plain(value);
          })
          .join("\t"),
      );
      return `--- sheet ${n + 1} ---\n${rows.join("\n")}`;
    });
    return { kind: "spreadsheet", text: text.join("\n") };
  }
  const slides = byNumber(/^ppt\/slides\/slide\d+\.xml$/);
  if (slides.length > 0) return { kind: "presentation", text: slides.map((name, n) => `--- slide ${n + 1} ---\n${between(read(name), "a:p").map((p) => plain(between(p, "a:t").join(""))).filter(Boolean).join("\n")}`).join("\n") };
  return { kind: "ZIP file", text: `It contains:\n${zip.names.slice(0, 500).join("\n")}${zip.names.length > 500 ? `\n… and ${zip.names.length - 500} more` : ""}` };
}

/** The text of a file whose kind is not known, or null when it is not text. */
export function asText(bytes: Buffer): string | null {
  if (bytes.includes(0)) return null;
  const text = bytes.toString("utf8");
  return (text.match(/�/g)?.length ?? 0) > text.length / 100 ? null : text;
}
