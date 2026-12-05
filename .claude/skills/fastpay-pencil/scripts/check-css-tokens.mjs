#!/usr/bin/env node
// Checks that every CSS definition of a FastPay token (--primario: #...) in apps/customer
// and apps/driver matches tokens.json. Run from the repo root. Exit 1 on a mismatch.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const { colors } = JSON.parse(readFileSync(join(here, "..", "tokens.json"), "utf8"));
const root = process.cwd();
const roots = ["apps/customer/app", "apps/driver/app"];
const skip = new Set(["node_modules", ".next", "out", "dist"]);

function* cssFiles(dir) {
  let entries;
  try { entries = readdirSync(dir); } catch { return; }
  for (const name of entries) {
    if (skip.has(name)) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) yield* cssFiles(path);
    else if (name.endsWith(".css")) yield path;
  }
}

const normalize = (hex) => {
  let h = hex.toLowerCase();
  if (/^#[0-9a-f]{3}$/.test(h)) h = "#" + [...h.slice(1)].map((c) => c + c).join("");
  return h;
};

const names = Object.keys(colors).sort((a, b) => b.length - a.length);
const pattern = new RegExp(`--(${names.map((n) => n.replace(/-/g, "\\-")).join("|")})\\s*:\\s*(#[0-9a-fA-F]{3,8})\\b`, "g");

let checked = 0;
const mismatches = [];
for (const base of roots) {
  for (const file of cssFiles(join(root, base))) {
    const lines = readFileSync(file, "utf8").split(/\r?\n/);
    lines.forEach((line, i) => {
      for (const [, name, value] of line.matchAll(pattern)) {
        checked += 1;
        if (normalize(value) !== normalize(colors[name])) {
          mismatches.push(`${relative(root, file)}:${i + 1}  --${name}: ${value}  (tokens.json: ${colors[name]})`);
        }
      }
    });
  }
}

if (mismatches.length) {
  console.log(`Token mismatches (${mismatches.length} of ${checked} definitions):`);
  for (const m of mismatches) console.log("  " + m);
  process.exit(1);
}
console.log(`OK: ${checked} FastPay token definitions match tokens.json.`);
