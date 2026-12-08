// Builds the detailed coastline tiles in public/data/land-detail/ from GSHHG
// "high" (about 200 m; docs/DECISIONS.md, 2026-12-08). One-off: `npm run land-detail`.
//
// 1. Downloads GSHHG 2.3.7 (about 150 MB) once into .cache/gshhg/ and checks
//    its SHA-256, so a changed file can't slip in.
// 2. Unzips level 1 (land vs sea) at "high" resolution (needs `unzip`).
// 3. Clips it to a box a degree wider than the grid with mapshaper.
// 4. Cuts it into CELL-degree tiles (lib/land-detail.ts) and writes one GeoJSON
//    per tile with land, plus index.json listing them.
// Steps 2 and 3 are cached in .cache/gshhg/; after changing GRID, delete
// clipped-h.json there. Needs `unzip` and Node 22.18+ (runs .ts directly).

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

import { GRID, allCells, buildCell, cellBox, landRings } from "../lib/land-detail.ts";

const URL = "https://www.soest.hawaii.edu/pwessel/gshhg/gshhg-shp-2.3.7.zip";
const SHA256 = "8dbbe7e071e77e9e75f2d639239099ebca8d5c16d6a07df8169729d49f15cf41";
const USER_AGENT = "sargasso-map (https://github.com/PuriyaMirza/sargasso)";
const CACHE = ".cache/gshhg";
const ZIP = join(CACHE, "gshhg-shp-2.3.7.zip");
const SHP = join(CACHE, "GSHHS_shp/h/GSHHS_h_L1.shp");
const CLIPPED = join(CACHE, "clipped-h.json");
const OUT = "public/data/land-detail";
const DECIMALS = 3; // about 110 m: under half a screen pixel at the map's max zoom (9)

async function download() {
  for (let attempt = 1; ; attempt++) {
    try {
      console.log(`Downloading ${URL} (about 150 MB)…`);
      const res = await fetch(URL, { headers: { "User-Agent": USER_AGENT } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buf = Buffer.from(await res.arrayBuffer());
      const sha = createHash("sha256").update(buf).digest("hex");
      if (sha !== SHA256) throw new Error(`SHA-256 mismatch: got ${sha}`);
      writeFileSync(ZIP, buf);
      return;
    } catch (err) {
      if (attempt >= 4 || String(err).includes("SHA-256")) throw err;
      const wait = 5 * 2 ** attempt;
      console.warn(`Download failed (${err}); retrying in ${wait} s`);
      await new Promise((r) => setTimeout(r, wait * 1000));
    }
  }
}

async function main() {
  mkdirSync(CACHE, { recursive: true });
  if (!existsSync(ZIP)) await download();
  if (![".shp", ".shx", ".dbf"].every((ext) => existsSync(SHP.replace(".shp", ext)))) execFileSync("unzip", ["-o", "-q", ZIP, "GSHHS_shp/h/GSHHS_h_L1.*", "-d", CACHE], { stdio: "inherit" });
  if (!existsSync(CLIPPED)) {
    const bbox = [GRID.west - 1, GRID.south - 1, GRID.east + 1, GRID.north + 1].join(",");
    execFileSync("npx", ["--yes", "mapshaper@0.7.101", SHP, "-clip", `bbox=${bbox}`, "-filter-fields", "-o", CLIPPED, "format=geojson", "precision=0.0001"], { stdio: "inherit" });
  }

  const rings = landRings(JSON.parse(readFileSync(CLIPPED, "utf8")));
  console.log(`${rings.length} land rings`);

  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });
  const cells: string[] = [];
  let raw = 0, gz = 0, biggest = { id: "", gz: 0 };
  for (const id of allCells()) {
    const cell = buildCell(rings, cellBox(id), DECIMALS);
    if (!cell) continue;
    const text = JSON.stringify(cell);
    writeFileSync(join(OUT, `${id}.json`), text);
    const z = gzipSync(text, { level: 9 }).length;
    raw += text.length;
    gz += z;
    if (z > biggest.gz) biggest = { id, gz: z };
    cells.push(id);
  }
  writeFileSync(join(OUT, "index.json"), JSON.stringify({ source: "GSHHG 2.3.7 high, level 1", cells }) + "\n");
  console.log(`${cells.length} tiles (${readdirSync(OUT).length - 1} files): ${(raw / 1024).toFixed(0)} KB, ${(gz / 1024).toFixed(0)} KB gzipped; biggest ${biggest.id} at ${(biggest.gz / 1024).toFixed(1)} KB gzipped`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
