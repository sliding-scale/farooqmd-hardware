import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const publicDir = join(root, "dashboard", "public");
const svg = readFileSync(join(publicDir, "favicon.svg"));
const work = join(tmpdir(), "hardware-shop-icon");
rmSync(work, { recursive: true, force: true });
mkdirSync(work, { recursive: true });

const htmlPath = join(work, "icon.html");
writeFileSync(
  htmlPath,
  `<!doctype html><html><head><style>html,body{margin:0;width:512px;height:512px;background:transparent}svg{display:block;width:512px;height:512px}</style></head><body>${svg}</body></html>`,
);

function chromePath() {
  const candidates = [
    join(process.env.PROGRAMFILES || "", "Google", "Chrome", "Application", "chrome.exe"),
    join(process.env["PROGRAMFILES(X86)"] || "", "Google", "Chrome", "Application", "chrome.exe"),
    join(process.env.LOCALAPPDATA || "", "Google", "Chrome", "Application", "chrome.exe"),
  ];
  return candidates.find((path) => path && existsSync(path)) || "";
}

const chrome = chromePath();
if (!chrome) throw new Error("Google Chrome is required to draw the application icon.");
const shot = join(work, "source.png");
const render = spawnSync(
  chrome,
  [
    "--headless=new",
    "--disable-gpu",
    "--hide-scrollbars",
    "--force-device-scale-factor=1",
    "--default-background-color=00000000",
    "--window-size=512,512",
    `--screenshot=${shot}`,
    htmlPath,
  ],
  { stdio: "inherit" },
);
if (render.status !== 0 || !existsSync(shot)) throw new Error("Chrome did not draw the icon.");

const sizes = [16, 24, 32, 48, 64, 128, 192, 256, 512];
function psQuote(value) {
  return `'${String(value).replaceAll("'", "''")}'`;
}

const resizeScript = join(work, "resize.ps1");
writeFileSync(
  resizeScript,
  `
Add-Type -AssemblyName System.Drawing
$src = [System.Drawing.Image]::FromFile(${psQuote(shot)})
$sizes = @(${sizes.join(",")})
foreach ($size in $sizes) {
  $bmp = New-Object System.Drawing.Bitmap $size, $size, ([System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
  $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $g.Clear([System.Drawing.Color]::Transparent)
  $g.DrawImage($src, (New-Object System.Drawing.Rectangle 0, 0, $size, $size))
  $g.Dispose()
  $out = Join-Path ${psQuote(work)} ("icon-" + $size + ".png")
  $bmp.Save($out, [System.Drawing.Imaging.ImageFormat]::Png)
  $bmp.Dispose()
}
$src.Dispose()
`,
);
const resized = spawnSync("powershell.exe", ["-NoProfile", "-File", resizeScript], { stdio: "inherit" });
if (resized.status !== 0) throw new Error("Could not resize the icon.");

function icoFromPngs(items) {
  const count = items.length;
  let offset = 6 + count * 16;
  const entries = items.map((item) => {
    const entry = { ...item, offset };
    offset += item.png.length;
    return entry;
  });
  const file = Buffer.alloc(offset);
  file.writeUInt16LE(0, 0);
  file.writeUInt16LE(1, 2);
  file.writeUInt16LE(count, 4);
  for (const [index, entry] of entries.entries()) {
    const at = 6 + index * 16;
    file.writeUInt8(entry.size >= 256 ? 0 : entry.size, at);
    file.writeUInt8(entry.size >= 256 ? 0 : entry.size, at + 1);
    file.writeUInt16LE(1, at + 4);
    file.writeUInt16LE(32, at + 6);
    file.writeUInt32LE(entry.png.length, at + 8);
    file.writeUInt32LE(entry.offset, at + 12);
    entry.png.copy(file, entry.offset);
  }
  return file;
}

const icoSizes = [16, 24, 32, 48, 64, 128, 256];
writeFileSync(
  join(publicDir, "favicon.ico"),
  icoFromPngs(
    icoSizes.map((size) => ({ size, png: readFileSync(join(work, `icon-${size}.png`)) })),
  ),
);
writeFileSync(join(publicDir, "favicon-32.png"), readFileSync(join(work, "icon-32.png")));
writeFileSync(join(publicDir, "icon-192.png"), readFileSync(join(work, "icon-192.png")));
writeFileSync(join(publicDir, "icon-512.png"), readFileSync(join(work, "icon-512.png")));
console.log("Wrote favicon.ico, favicon-32.png, icon-192.png, and icon-512.png.");
