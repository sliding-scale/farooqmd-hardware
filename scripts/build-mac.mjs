import { spawnSync } from "node:child_process";
import { createWriteStream, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { pipeline } from "node:stream/promises";
import { join } from "node:path";
import { Readable } from "node:stream";
import { crc32, deflateRawSync } from "node:zlib";

const fuse = "NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2";

function run(command, args) {
  const result = spawnSync(command, args, { stdio: "inherit" });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} exited with code ${result.status}`);
}

async function download(url, file) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Could not download ${url} (${response.status}).`);
  await pipeline(Readable.fromWeb(response.body), createWriteStream(file));
}

function icns(pngs) {
  const chunks = pngs.map(({ type, png }) => {
    const chunk = Buffer.alloc(8 + png.length);
    chunk.write(type, 0, 4, "ascii");
    chunk.writeUInt32BE(8 + png.length, 4);
    png.copy(chunk, 8);
    return chunk;
  });
  const body = Buffer.concat(chunks);
  const file = Buffer.alloc(8 + body.length);
  file.write("icns", 0, 4, "ascii");
  file.writeUInt32BE(file.length, 4);
  body.copy(file, 8);
  return file;
}

function zip(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name, "utf8");
    const stored = entry.store ? entry.data : deflateRawSync(entry.data, { level: 1 });
    const method = entry.store ? 0 : 8;
    const checksum = crc32(entry.data) >>> 0;
    const local = Buffer.alloc(30 + name.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(checksum, 14);
    local.writeUInt32LE(stored.length, 18);
    local.writeUInt32LE(entry.data.length, 22);
    local.writeUInt16LE(name.length, 26);
    name.copy(local, 30);
    const central = Buffer.alloc(46 + name.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE((3 << 8) | 20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(checksum, 16);
    central.writeUInt32LE(stored.length, 20);
    central.writeUInt32LE(entry.data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE((entry.mode << 16) >>> 0, 38);
    central.writeUInt32LE(offset, 42);
    name.copy(central, 46);
    locals.push(local, stored);
    centrals.push(central);
    offset += local.length + stored.length;
  }
  const directory = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}

const launcher = `#!/bin/bash
ROOT="$(cd "$(dirname "$0")/../Resources" && pwd)"
if [ "$(uname -m)" = "arm64" ]; then
  BIN="$ROOT/bin/farooqmd-arm64"
else
  BIN="$ROOT/bin/farooqmd-x64"
fi
exec "$BIN" "$@"
`;

const installer = `#!/bin/bash
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
APP_NAME="FarooqMD Hardware.app"
SRC="$HERE/$APP_NAME"
if [ ! -d "$SRC" ]; then
  echo "FarooqMD Hardware.app was not found next to this installer."
  exit 1
fi
if [ -w /Applications ]; then
  DEST="/Applications/$APP_NAME"
else
  mkdir -p "$HOME/Applications"
  DEST="$HOME/Applications/$APP_NAME"
fi
echo "Installing FarooqMD Hardware..."
rm -rf "$DEST"
cp -R "$SRC" "$DEST"
xattr -cr "$DEST" || true
lipo -create \\
  "$DEST/Contents/Resources/bin/farooqmd-arm64" \\
  "$DEST/Contents/Resources/bin/farooqmd-x64" \\
  -output "$DEST/Contents/MacOS/FarooqMD Hardware"
chmod 755 "$DEST/Contents/MacOS/FarooqMD Hardware"
sign() {
  codesign --remove-signature "$1" 2>/dev/null || true
  codesign --force --sign - "$1"
}
sign "$DEST/Contents/Resources/bin/farooqmd-arm64"
sign "$DEST/Contents/Resources/bin/farooqmd-x64"
sign "$DEST/Contents/MacOS/FarooqMD Hardware"
sign "$DEST"
echo "Downloading shop data..."
"$DEST/Contents/MacOS/FarooqMD Hardware" --install-sync
open "$DEST"
echo "FarooqMD Hardware is installed. Open it from Applications if it did not open."
`;

const infoPlist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key>
  <string>FarooqMD Hardware</string>
  <key>CFBundleDisplayName</key>
  <string>FarooqMD Hardware</string>
  <key>CFBundleIdentifier</key>
  <string>com.farooqmd.hardware</string>
  <key>CFBundleVersion</key>
  <string>1.0.0</string>
  <key>CFBundleShortVersionString</key>
  <string>1.0.0</string>
  <key>CFBundlePackageType</key>
  <string>APPL</string>
  <key>CFBundleExecutable</key>
  <string>FarooqMD Hardware</string>
  <key>CFBundleIconFile</key>
  <string>AppIcon</string>
  <key>LSMinimumSystemVersion</key>
  <string>12.0</string>
  <key>NSHighResolutionCapable</key>
  <true/>
</dict>
</plist>
`;

export async function buildMacInstaller({ root, release, blobPath, inject }) {
  const version = process.version.slice(1);
  const cache = join(release, "mac-node-cache");
  mkdirSync(cache, { recursive: true });
  const blob = readFileSync(blobPath);
  const publicDir = join(root, "dashboard", "public");
  const folder = "FarooqMD Hardware";
  const app = "FarooqMD Hardware.app";
  const entries = [
    {
      name: `${folder}/Install FarooqMD Hardware.command`,
      data: Buffer.from(installer, "utf8"),
      mode: 0o755,
    },
    {
      name: `${folder}/${app}/Contents/Info.plist`,
      data: Buffer.from(infoPlist, "utf8"),
      mode: 0o644,
    },
    {
      name: `${folder}/${app}/Contents/PkgInfo`,
      data: Buffer.from("APPL????", "utf8"),
      mode: 0o644,
    },
    {
      name: `${folder}/${app}/Contents/MacOS/FarooqMD Hardware`,
      data: Buffer.from(launcher, "utf8"),
      mode: 0o755,
    },
    {
      name: `${folder}/${app}/Contents/Resources/AppIcon.icns`,
      data: icns([
        { type: "icp5", png: readFileSync(join(publicDir, "favicon-32.png")) },
        { type: "ic07", png: readFileSync(join(publicDir, "icon-192.png")) },
        { type: "ic09", png: readFileSync(join(publicDir, "icon-512.png")) },
      ]),
      mode: 0o644,
    },
  ];

  for (const arch of ["arm64", "x64"]) {
    const archiveName = `node-v${version}-darwin-${arch}.tar.gz`;
    const archive = join(cache, archiveName);
    const extracted = join(cache, `darwin-${arch}`);
    const binary = join(extracted, `node-v${version}-darwin-${arch}`, "bin", "node");
    if (!existsSync(binary)) {
      console.log(`Downloading the Mac program for ${arch}.`);
      rmSync(extracted, { recursive: true, force: true });
      mkdirSync(extracted, { recursive: true });
      if (!existsSync(archive)) await download(`https://nodejs.org/dist/v${version}/${archiveName}`, archive);
      run("tar", ["-xzf", archive, "-C", extracted, `node-v${version}-darwin-${arch}/bin/node`]);
    }
    if (!existsSync(binary)) throw new Error(`The Mac ${arch} program was not in the download.`);
    const target = join(cache, `farooqmd-${arch}`);
    const bytes = readFileSync(binary);
    if (!bytes.includes(fuse)) throw new Error(`The Mac ${arch} program cannot carry the shop.`);
    writeFileSync(target, bytes);
    await inject(target, "NODE_SEA_BLOB", blob, {
      sentinelFuse: fuse,
      machoSegmentName: "NODE_SEA",
    });
    const packed = readFileSync(target);
    if (!packed.includes(fuse)) throw new Error(`The Mac ${arch} program lost its shop marker.`);
    entries.push({
      name: `${folder}/${app}/Contents/Resources/bin/farooqmd-${arch}`,
      data: packed,
      mode: 0o755,
      store: true,
    });
  }

  const zipPath = join(release, "FarooqMD Hardware Mac.zip");
  console.log("Packing the Mac installer.");
  writeFileSync(zipPath, zip(entries));
  console.log(`Mac installer ready: ${zipPath}`);
}
