import { execFileSync } from "node:child_process";
import { lstatSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const git = (...args) => execFileSync("git", ["-C", root, ...args], { encoding: "utf8" });
const entries = git("ls-files", "--cached", "--others", "--exclude-standard", "-z").split("\0");
const paths = [...new Set(entries.filter(Boolean))];
const decoder = new TextDecoder("utf-8", { fatal: true });
const cjk = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Bopomofo}\u3000-\u303f\uff00-\uffef]/gu;
const localPath = /(?:\/(?:Users|home)\/[^\s/]|[A-Z]:\\Users\\)/i;

let cjkCount = 0;
let pathCount = 0;
let errors = 0;
let images = 0;

function scan(text, label) {
  const matches = [...text.matchAll(cjk)];
  if (matches.length) console.error(`${label}: ${matches.length} CJK characters`);
  cjkCount += matches.length;
  if (localPath.test(text)) {
    ++pathCount;
    console.error(`${label}: possible local home path`);
  }
}

function checkImage(data) {
  const signature = "89504e470d0a1a0a";
  if (data.subarray(0, 8).toString("hex") !== signature) throw new Error("Invalid PNG signature");
  for (let offset = 8; offset + 12 <= data.length;) {
    const length = data.readUInt32BE(offset);
    const name = data.toString("ascii", offset + 4, offset + 8);
    offset += length + 12;
    if (offset > data.length) throw new Error("Truncated PNG chunk");
    if (["tEXt", "zTXt", "iTXt", "eXIf"].includes(name)) {
      throw new Error(`Remove PNG metadata chunk ${name}`);
    }
    if (name === "IEND" && offset === data.length) return;
  }
  throw new Error("Missing final PNG chunk");
}

for (const path of paths) {
  scan(path, "File path");
  const file = `${root}${path}`;
  try {
    if (!lstatSync(file).isFile()) throw new Error("Expected a regular file");
    const data = readFileSync(file);
    if (path.endsWith(".png")) {
      checkImage(data);
      ++images;
    } else {
      scan(decoder.decode(data), path);
    }
  } catch (error) {
    ++errors;
    console.error(`${path}: ${error.message}`);
  }
}

const head = git("rev-list", "--all", "-1").trim();
if (head) scan(git("log", "HEAD", "--format=%B"), "Git commit messages");
console.log(`Scanned ${paths.length - images} text files, file paths, Git messages, and metadata from ${images} PNG files.`);
console.log(`CJK characters: ${cjkCount}`);
console.log(`Local home path matches: ${pathCount}`);
if (cjkCount || pathCount || errors) process.exitCode = 1;
