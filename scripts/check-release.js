import { execFileSync } from "node:child_process";
import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { join, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = realpathSync(fileURLToPath(new URL("../", import.meta.url)));
const args = process.argv.slice(2);
const publication = args.length === 1 && args[0] === "--publication";
if (args.length && !publication) {
  console.error("Usage: npm run check:release [-- --publication]");
  process.exit(2);
}

const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
const git = (args, input) => execFileSync("git", ["--no-replace-objects", "-C", root, ...args], {
  env: { ...process.env, GIT_NO_LAZY_FETCH: "1" },
  input,
  // Git errors can include paths and identities. The caller reports a fixed diagnostic.
  stdio: ["pipe", "pipe", "ignore"],
  maxBuffer: 64 * 1024 * 1024,
});
const records = (data) => decoder.decode(data).split("\0").filter(Boolean);
const pngSignature = Buffer.from("89504e470d0a1a0a", "hex");
const cjk = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Bopomofo}\u3000-\u303f\uff00-\uffef]/gu;
const localPath = /(?:\/(?:Users|home)\/[^\s/]|[A-Z]:\\Users\\)/i;
const machinePath = /(?<![\w/])(?:\/(?:(?:private\/)?(?:tmp|var\/tmp)|private\/var\/folders|Volumes|mnt|media)\/[^\s/]|[A-Z]:\\(?:Temp|ProgramData|Documents and Settings)\\)/i;
const email = /[A-Z0-9._%+-]+@[A-Z0-9-]+(?:\.[A-Z0-9-]+)+/gi;
const publicEmail = /^(?:noreply@example\.com|git@github\.com|[^@]+@users\.noreply\.github\.com)$/i;
const assignment = /\b(?:[A-Z0-9]+[_-])*(?:api[_-]?key|client[_-]?secret|(?:access|auth|refresh)[_-]?token|password|passwd|secret|token)["']?\s*[:=]\s*["']?([A-Za-z0-9_+/@.-]{8,})/gi;
const exampleValue = /^(?:process\.env\b|import\.meta\.env\b|(?:your|example|sample|test|dummy|placeholder|redacted|changeme)(?:[-_]|$))/i;
const privacyRules = [
  ["possible phone number", /\b(?:phone|mobile|cell|tel(?:ephone)?)[ \t]*[:=][ \t]*["']?\+?(?:\d|\(\d)[\d(). \t-]{5,20}\d\b|(?<![\d.])(?:\+1[ .-]?)?(?:\([2-9]\d{2}\) *|[2-9]\d{2}-)[2-9]\d{2}-\d{4}(?![\d.])/i],
  ["possible street address", /\b(?:home|street|mailing)[ _-]+address[ \t]*[:=][ \t]*["']?\d+ +[\w .'-]+/i],
  ["private key marker", /-{5}BEGIN (?:(?:RSA|DSA|EC|OPENSSH|ENCRYPTED) )?PRIVATE KEY-{5}|-{5}BEGIN PGP PRIVATE KEY BLOCK-{5}/],
  ["GitHub token", /(?<![A-Za-z0-9])(?:gh[pousr]_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{40,})(?![A-Za-z0-9])/],
  ["GitLab token", /\bglpat-[A-Za-z0-9_-]{20,}\b/],
  ["AWS access key", /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/],
  ["Google API key", /\bAIza[A-Za-z0-9_-]{35}\b/],
  ["Slack token", /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/],
  ["Stripe secret key", /\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}\b/],
  ["OpenAI API key", /\bsk-(?:(?:proj|svcacct|admin)-)?[A-Za-z0-9_-]{30,}\b/],
  ["credential in URL", /\b[a-z][a-z0-9+.-]*:\/\/[^\s/:@]+:[^\s/@]+@[^\s/]/i],
  ["authorization credential", /\bauthorization["']?\s*:\s*["']?(?:Bearer|Basic) +[A-Za-z0-9+_.=/-]{12,}/i],
];

const findings = new Map();
let images = 0;
let textFiles = 0;
let commits = 0;

function report(label, rule, count = 1) {
  findings.set(rule, (findings.get(rule) ?? 0) + count);
  console.error(`${label}: ${rule}${count === 1 ? "" : ` (${count})`}`);
}

function scan(text, label) {
  const rules = [["CJK characters", [...text.matchAll(cjk)].length]];
  if (localPath.test(text)) rules.push(["possible local home path", 1]);
  if (machinePath.test(text)) rules.push(["possible machine-specific path", 1]);
  for (const [rule, pattern] of privacyRules) {
    if (pattern.test(text)) rules.push([rule, 1]);
  }
  if ([...text.matchAll(email)].some(([address]) => !publicEmail.test(address))) {
    rules.push(["possible private email address", 1]);
  }
  if ([...text.matchAll(assignment)].some(([, value]) => !exampleValue.test(value))) {
    rules.push(["possible credential assignment", 1]);
  }
  for (const [rule, count] of rules) {
    if (count) report(label, rule, count);
  }
  return rules.some(([, count]) => count > 0);
}

function safeFilename(path, label) {
  return scan(path, `${label} path`) ? "[filename redacted]" : JSON.stringify(path);
}

// Publication placeholders are permitted in old revisions and in contributor instructions.
const placeholder = /^(?:\{\{[A-Z_]+\}\}|<(?:(?:github|repo)[_-])?(?:author|owner|username)>|(?:your|replace[-_]with)[_-](?:(?:github|repo)[_-])?(?:author|owner|username|name)|your[-_]org)$/i;
const githubOwner = /(?<![\w.-])(?:github\.com[/:]|github:)(\{\{[A-Z_]+\}\}|<[^>\r\n]+>|[\w-]+)\/[^\s/]+|(?:https?:\/\/)(\{\{[A-Z_]+\}\}|<[^>\r\n]+>|[\w-]+)\.github\.io\b/gi;

function hasPlaceholderLink(text) {
  const decoded = text.replace(/%(?:7b|7d|3c|3e)/gi, (value) => decodeURIComponent(value));
  return [...decoded.matchAll(githubOwner)].some(([, repository, pages]) => placeholder.test(repository ?? pages));
}

function isPlaceholder(value) {
  return placeholder.test(value.trim().replace(/^["']|["']$/g, "").replaceAll(" ", "_"));
}

function checkPublication(text, path, label) {
  const reportIf = (rule, condition) => {
    if (condition) report(label, `unresolved publication placeholder in ${rule}`);
  };
  if (path === "LICENSE") {
    const lines = text.matchAll(/^Copyright +(?:\(c\) +)?[\d, -]+ +([^\r\n]+)$/gim);
    reportIf("copyright holder", [...lines].some(([, value]) => isPlaceholder(value)));
  }
  if (path === "CITATION.cff") {
    const authors = text.matchAll(/^[ \t]*(?:- +)?(?:family-names|given-names|name|alias):[ \t]*([^#\r\n]+)/gim);
    const links = text.matchAll(/^[ \t]*(?:- +)?(?:repository(?:-code|-artifact)?|url):[ \t]*([^#\r\n]+)/gim);
    reportIf("citation author", [...authors].some(([, value]) => isPlaceholder(value)));
    reportIf("citation link", [...links].some(([, value]) => hasPlaceholderLink(value)));
  }
  if (path === "README.md") {
    const links = text.matchAll(/(?:\]\(|<(?=https?:\/\/)|\bhref=["']|^(?:[ \t]*(?:\[[^\[\]\r\n]+\]:|git clone +)|(?=https?:\/\/)))([^\r\n]+)/gim);
    reportIf("repository or demo link", [...links].some(([, value]) => hasPlaceholderLink(value)));
    const citation = text.split(/^#{1,6} +(?:Cite|Citation|Citing CountPower|How to cite) *\r?$/im)[1] ?? "";
    const body = citation.split(/^#{1,6} /m)[0];
    reportIf("citation author", /^[ \t]*(?:>[ \t]*|[-*] +)?[`*_]*(?:\{\{[A-Z_]+\}\}|<[^>\r\n]+>|Your Name)(?=[`*_ .,(]|$)/im.test(body));
  }
  if (path === "package.json") {
    const { author, contributors, maintainers, repository, homepage, bugs } = JSON.parse(text);
    const people = [author, ...(contributors ?? []), ...(maintainers ?? [])];
    reportIf("package author", people.some((person) => {
      const name = typeof person === "string" ? person.split(/\s+[<(]/)[0] : person?.name;
      return typeof name === "string" && isPlaceholder(name);
    }));
    reportIf("package link", hasPlaceholderLink(JSON.stringify([repository, homepage, bugs, ...people])));
  }
}

function pngError(data) {
  if (!data.subarray(0, 8).equals(pngSignature)) return "invalid PNG signature";
  for (let offset = 8; offset + 12 <= data.length;) {
    const length = data.readUInt32BE(offset);
    const name = data.toString("ascii", offset + 4, offset + 8);
    offset += length + 12;
    if (offset > data.length) return "truncated PNG chunk";
    if (["tEXt", "zTXt", "iTXt", "eXIf"].includes(name)) return "PNG contains text or EXIF metadata";
    if (name === "IEND" && offset === data.length) return null;
  }
  return "missing final PNG chunk";
}

function scanData(data, path, label, active = false) {
  if (/\.png$/i.test(path) || data.subarray(0, 8).equals(pngSignature)) {
    ++images;
    const error = pngError(data);
    if (error) report(label, error);
    return;
  }
  ++textFiles;
  try {
    const text = decoder.decode(data);
    scan(text, label);
    if (publication && active) checkPublication(text, path, label);
  } catch {
    report(label, "unable to inspect file as UTF-8 text or read its publication fields");
  }
}

function scanWorkingTree() {
  const paths = new Set(records(git(["ls-files", "--cached", "--others", "--exclude-standard", "-z"])));
  let number = 0;
  for (const path of paths) {
    const location = `Working tree file #${++number}`;
    const label = `${location} ${safeFilename(path, location)}`;
    const file = join(root, path);
    try {
      if (!lstatSync(file).isFile() || !realpathSync(file).startsWith(`${root}${sep}`)) {
        report(label, "expected a regular file inside the repository");
        continue;
      }
      scanData(readFileSync(file), path, label, true);
    } catch {
      report(label, "unable to read file");
    }
  }
}

const checkedBlobs = new Set();

function scanBlob(id, path, label) {
  const kind = /\.png$/i.test(path) ? "png" : "file";
  const key = `${id} ${kind}`;
  if (checkedBlobs.has(key)) return;
  checkedBlobs.add(key);
  scanData(git(["cat-file", "blob", id]), path, label);
}

function scanIndex() {
  for (const entry of records(git(["ls-files", "--stage", "-z"]))) {
    const tab = entry.indexOf("\t");
    const [mode, id] = entry.slice(0, tab).split(" ");
    if (mode === "160000") continue;
    const path = entry.slice(tab + 1);
    const location = `Git index ${id.slice(0, 12)}`;
    scanBlob(id, path, `${location} ${safeFilename(path, location)}`);
  }
}

function scanHistory() {
  const ids = git(["rev-list", "--all", "--objects", "--no-object-names"]);
  const objects = decoder.decode(git(["cat-file", "--batch-check=%(objectname) %(objecttype)"], ids));
  const trees = new Set();
  const blobs = new Set();
  for (const entry of objects.trim().split("\n").filter(Boolean)) {
    const [id, type] = entry.split(" ");
    if (type === "blob") blobs.add(id);
    if (type !== "commit" && type !== "tag") continue;

    const object = decoder.decode(git(["cat-file", type, id]));
    const boundary = object.indexOf("\n\n");
    if (boundary < 0) throw new Error("Malformed Git object");
    const headers = object.slice(0, boundary).split("\n");
    const label = `Git ${type} ${id.slice(0, 12)}`;
    if (type === "commit") {
      ++commits;
      const tree = headers.find((header) => header.startsWith("tree "));
      if (!tree) throw new Error("Missing commit tree");
      trees.add(tree.slice(5));
      for (const field of ["author", "committer"]) {
        const value = headers.find((header) => header.startsWith(`${field} `));
        if (value) scan(value.slice(field.length + 1), `${label} ${field}`);
        else report(label, `missing ${field} metadata`);
      }
    } else {
      if (headers.includes("type tree")) trees.add(headers[0].slice("object ".length));
      const tagger = headers.find((header) => header.startsWith("tagger "));
      if (tagger) scan(tagger, `${label} tagger`);
    }
    scan(object.slice(boundary + 2), `${label} message`);
  }

  const refs = decoder.decode(git(["for-each-ref", "--format=%(objecttype) %(objectname) %(refname)"]));
  let refNumber = 0;
  for (const line of refs.split("\n").filter(Boolean)) {
    const [type, id, name] = line.split(" ");
    scan(name, `Git ref #${++refNumber} name`);
    if (type === "tree") trees.add(id);
  }
  const filenames = new Map();
  for (const tree of trees) {
    for (const entry of records(git(["ls-tree", "-r", "-z", "--full-tree", tree]))) {
      const tab = entry.indexOf("\t");
      const [, type, id] = entry.slice(0, tab).split(" ");
      const path = entry.slice(tab + 1);
      if (!filenames.has(path)) filenames.set(path, safeFilename(path, `Git tree ${tree.slice(0, 12)}`));
      if (type === "blob") {
        blobs.delete(id);
        scanBlob(id, path, `Git blob ${id.slice(0, 12)} ${filenames.get(path)}`);
      }
    }
  }
  // A tag or other ref can point directly to a blob with no tree path.
  for (const id of blobs) scanBlob(id, "", `Git blob ${id.slice(0, 12)}`);
}

try {
  if (decoder.decode(git(["rev-parse", "--is-shallow-repository"])).trim() === "true") {
    report("Release scan", "shallow checkout. Run git fetch --unshallow --tags and retry");
  } else {
    scanWorkingTree();
    scanHistory();
    scanIndex();
  }
} catch {
  report("Release scan", "unable to enumerate or read Git files or objects");
}

console.log(`Scanned ${textFiles} text files and blobs, ${images} PNG files and blobs, Git paths and ref names, and ${commits} commits.`);
console.log(`CJK characters: ${findings.get("CJK characters") ?? 0}`);
console.log(`Local home path matches: ${findings.get("possible local home path") ?? 0}`);
console.log(`Other machine path matches: ${findings.get("possible machine-specific path") ?? 0}`);
console.log(`Total findings: ${[...findings.values()].reduce((sum, count) => sum + count, 0)}`);
if (findings.size) process.exitCode = 1;
