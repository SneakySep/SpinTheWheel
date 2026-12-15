import { execFileSync } from "node:child_process";
import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const roots = ["api", "lib", "public", "scripts"];
const files = [];

function walk(directory) {
  for (const entry of readdirSync(directory)) {
    const full = join(directory, entry);
    const stats = statSync(full);
    if (stats.isDirectory()) walk(full);
    else if (/\.(mjs|js)$/.test(entry)) files.push(full);
  }
}

for (const root of roots) walk(root);

let failed = 0;
for (const file of files) {
  try {
    execFileSync(process.execPath, ["--check", file], { stdio: "pipe" });
    console.log(`ok   ${file}`);
  } catch (error) {
    failed += 1;
    console.error(`FAIL ${file}`);
    if (error.stderr) console.error(error.stderr.toString());
  }
}

if (failed) {
  console.error(`\n${failed} file(s) failed.`);
  process.exit(1);
}
console.log(`\n${files.length} files passed.`);