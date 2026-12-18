import { promises as fs } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const files = [];
async function walk(dir) {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (["node_modules", ".git"].includes(entry.name)) continue;
      await walk(path.join(dir, entry.name));
    } else if (/\.(js|mjs|json|md|yml|yaml|sh)$/i.test(entry.name)) {
      files.push(path.join(dir, entry.name));
    }
  }
}
await walk(root);
const bad = [];
for (const file of files) {
  const text = await fs.readFile(file, "utf8");
  if (text.includes("\r\n")) bad.push(path.relative(root, file));
}
if (bad.length) {
  console.error("CRLF detected:", bad.join(", "));
  process.exit(1);
}
console.log(`lf: ${files.length} 个文件均为 LF`);
