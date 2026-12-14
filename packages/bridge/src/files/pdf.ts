// Turns pages of a PDF into pictures with Windows' own PDF reader (Windows.Data.Pdf, part of
// Windows 10 and 11), so scans and every script are readable and nothing has to be installed.
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { childEnv } from "@vibe/renderer";

export const PDF_PAGES = 6;

export interface PdfPages {
  count: number;
  pages: Array<{ page: number; png: Buffer }>;
}

/** The script is fixed; the file, folder and page numbers reach it through the environment. */
const SCRIPT = `
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime]
$null = [Windows.Data.Pdf.PdfDocument, Windows.Data.Pdf, ContentType = WindowsRuntime]
$null = [Windows.Storage.Streams.InMemoryRandomAccessStream, Windows.Storage.Streams, ContentType = WindowsRuntime]
$methods = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 }
$withResult = $methods | Where-Object { $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1' } | Select-Object -First 1
$plain = $methods | Where-Object { $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncAction' } | Select-Object -First 1
function Wait-Result($operation, $type) { $task = $withResult.MakeGenericMethod($type).Invoke($null, @($operation)); $task.Wait(); $task.Result }
$file = Wait-Result ([Windows.Storage.StorageFile]::GetFileFromPathAsync($env:VIBE_PDF)) ([Windows.Storage.StorageFile])
$pdf = Wait-Result ([Windows.Data.Pdf.PdfDocument]::LoadFromFileAsync($file)) ([Windows.Data.Pdf.PdfDocument])
foreach ($n in $env:VIBE_PDF_PAGES.Split(',')) {
  $index = [int]$n - 1
  if ($index -lt 0 -or $index -ge $pdf.PageCount) { continue }
  $page = $pdf.GetPage($index)
  $options = New-Object Windows.Data.Pdf.PdfPageRenderOptions
  $scale = [Math]::Min(1400 / $page.Size.Width, 1800 / $page.Size.Height)
  $options.DestinationWidth = [uint32][Math]::Max(1, $page.Size.Width * $scale)
  $options.DestinationHeight = [uint32][Math]::Max(1, $page.Size.Height * $scale)
  $memory = New-Object Windows.Storage.Streams.InMemoryRandomAccessStream
  $plain.Invoke($null, @($page.RenderToStreamAsync($memory, $options))).Wait()
  $reader = [System.IO.WindowsRuntimeStreamExtensions]::AsStreamForRead($memory)
  $out = [System.IO.File]::Create((Join-Path $env:VIBE_PDF_OUT "$n.png"))
  $reader.CopyTo($out); $out.Close(); $page.Dispose()
}
[Console]::Out.Write($pdf.PageCount)
`;


/** Null when Windows cannot open it: damaged, locked with a password, or not a PDF. */
export async function pdfPages(file: string, pages: number[]): Promise<PdfPages | null> {
  if (process.platform !== "win32") return null;
  const wanted = [...new Set(pages.filter((page) => Number.isInteger(page) && page > 0 && page < 100_000))].slice(0, PDF_PAGES);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vibe-pdf-"));
  try {
    // Windows' reader goes by the ending, and an attachment is kept without one.
    const copy = path.join(dir, "document.pdf");
    fs.copyFileSync(file, copy);
    const powershell = path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
    const count = await new Promise<number>((resolve) =>
      execFile(powershell, ["-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(SCRIPT, "utf16le").toString("base64")], { timeout: 60_000, windowsHide: true, env: { ...childEnv(), VIBE_PDF: copy, VIBE_PDF_OUT: dir, VIBE_PDF_PAGES: wanted.join(",") } }, (error, stdout) => resolve(error ? 0 : Number(stdout.trim()) || 0)),
    );
    if (count === 0) return null;
    return { count, pages: wanted.flatMap((page) => (fs.existsSync(path.join(dir, `${page}.png`)) ? [{ page, png: fs.readFileSync(path.join(dir, `${page}.png`)) }] : [])) };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
