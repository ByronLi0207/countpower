import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import test from "node:test";

const scanner = fileURLToPath(new URL("../scripts/check-release.js", import.meta.url));
const placeholderEmail = ["noreply", "example.com"].join("@");
const publicEmail = ["12345+contributor", "users.noreply.github.com"].join("@");
const privateEmail = ["private.person", "mail.invalid"].join("@");
const secondEmail = ["private.committer", "mail.invalid"].join("@");
const token = `ghp_${"a".repeat(36)}`;
const repositoryUrl = "https://github.com/research-tools/countpower";
const citationAuthors = 'authors:\n  - family-names: "Public Contributor"\n';

function writePublicationMetadata(repo) {
  repo.write("README.md", "# CountPower\n\n## Cite\n\n`Public Contributor. (2026). CountPower.`\n");
  repo.write("LICENSE", "MIT License\n\nCopyright (c) 2026 Public Contributor\n");
  repo.write("CITATION.cff", `${citationAuthors}repository-code: "${repositoryUrl}"\n`);
}

function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), "countpower-release-test-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const env = {
    ...process.env,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_AUTHOR_NAME: "{{AUTHOR}}",
    GIT_AUTHOR_EMAIL: placeholderEmail,
    GIT_COMMITTER_NAME: "{{AUTHOR}}",
    GIT_COMMITTER_EMAIL: placeholderEmail,
  };
  const git = (...args) => execFileSync("git", args, { cwd, env });
  const write = (path, text) => writeFileSync(join(cwd, path), text);
  const remove = (path) => rmSync(join(cwd, path));
  const commit = (message) => {
    git("add", "--all");
    git("commit", "-qm", message);
  };
  const scanAt = (directory, ...args) => {
    const { status, stdout, stderr, error } = spawnSync(
      process.execPath, ["scripts/check-release.js", ...args], { cwd: directory, env, encoding: "utf8" },
    );
    assert.ifError(error);
    return { status, output: stdout + stderr };
  };

  git("init", "-qb", "main");
  mkdirSync(join(cwd, "scripts"));
  copyFileSync(scanner, join(cwd, "scripts", "check-release.js"));
  write("README.md", "# CountPower\n");
  commit("Initial clean files");
  return { git, write, remove, commit, scan: (...args) => scanAt(cwd, ...args), scanAt, cwd, env };
}

test("release and publication scans require full repository history", (t) => {
  const repo = fixture(t);
  repo.write("README.md", "# CountPower release\n");
  repo.commit("Update public documentation");
  const shallow = join(repo.cwd, "shallow");
  repo.git("clone", "--quiet", "--depth", "1", pathToFileURL(repo.cwd).href, shallow);

  for (const args of [[], ["--publication"]]) {
    const result = repo.scanAt(shallow, ...args);
    assert.equal(result.status, 1, result.output);
    assert.match(result.output, /shallow checkout.*git fetch --unshallow/i);
  }

  repo.git("-C", shallow, "fetch", "--quiet", "--unshallow");
  const full = repo.scanAt(shallow);
  assert.equal(full.status, 0, full.output);
  assert.match(full.output, /2 commits/);
});

test("the release scan accepts reserved and public noreply identities", (t) => {
  const repo = fixture(t);
  repo.env.GIT_AUTHOR_EMAIL = publicEmail;
  writePublicationMetadata(repo);
  repo.write("CONTRIBUTING.md", "Replace {{AUTHOR}} and {{GITHUB_USER}} before publishing.\n");
  repo.commit("Document the publication placeholders");
  for (const args of [[], ["--publication"]]) {
    const result = repo.scan(...args);
    assert.equal(result.status, 0, result.output);
  }
});

test("working-tree findings do not disclose private filenames or values", (t) => {
  const repo = fixture(t);
  const filename = `${privateEmail}\tcontact.txt`;
  const phone = ["604", "555", "0142"].join("-");
  repo.write(filename, `Phone: ${phone}\n${token}\n`);
  const result = repo.scan();
  assert.equal(result.status, 1);
  assert.match(result.output, /working tree.*path.*email address/i);
  assert.match(result.output, /working tree.*phone number/i);
  assert.match(result.output, /working tree.*GitHub token/i);
  for (const value of [privateEmail, filename, phone, token]) {
    assert.equal(result.output.includes(value), false);
  }
});

test("machine-specific paths outside home directories are detected and redacted", (t) => {
  const repo = fixture(t);
  const paths = [
    ["", "private", "var", "folders", "build", "artifact"].join("/"),
    ["", "Volumes", "work-drive", "workspace"].join("/"),
  ];
  repo.write("notes.txt", paths.join("\n"));
  const result = repo.scan();
  assert.equal(result.status, 1);
  assert.match(result.output, /possible machine-specific path/);
  for (const path of paths) assert.equal(result.output.includes(path), false);
});

test("reachable historical files and renamed blob paths are scanned off the current branch", (t) => {
  const repo = fixture(t);
  repo.write("public-note.txt", "This content is shared between the two filenames.\n");
  repo.commit("Track a public note");
  repo.git("switch", "-qc", "review");
  const filename = `private\tname-${privateEmail}.txt`;
  const privateKey = ["-----", "BEGIN OPENSSH PRIVATE KEY", "-----"].join("");
  repo.write(filename, "This content is shared between the two filenames.\n");
  repo.write("historical.txt", `${privateKey}\n${token}\n`);
  repo.commit("Add historical files");
  repo.remove(filename);
  repo.remove("historical.txt");
  repo.commit("Remove historical files");
  repo.git("switch", "-q", "main");

  const result = repo.scan();
  assert.equal(result.status, 1);
  assert.match(result.output, /Git.*path.*email address/i);
  assert.match(result.output, /Git blob.*private key/i);
  assert.match(result.output, /Git blob.*GitHub token/i);
  for (const value of [privateEmail, filename, privateKey, token]) {
    assert.equal(result.output.includes(value), false);
  }
});

test("branch and tag name findings are redacted", (t) => {
  const repo = fixture(t);
  const branch = `review-${privateEmail}`;
  const tag = `release-${token}`;
  repo.git("branch", branch);
  repo.git("tag", tag);

  const result = repo.scan();
  assert.equal(result.status, 1);
  assert.match(result.output, /Git ref.*name.*email address/i);
  assert.match(result.output, /Git ref.*name.*GitHub token/i);
  for (const value of [branch, tag, privateEmail, token]) {
    assert.equal(result.output.includes(value), false);
  }
});

test("reachable PNG metadata and blobs referenced directly by tags are scanned", (t) => {
  const repo = fixture(t);
  const signature = Buffer.from("89504e470d0a1a0a", "hex");
  const chunk = (name) => {
    const bytes = Buffer.alloc(12);
    bytes.write(name, 4);
    return bytes;
  };
  repo.write("old-image.png", Buffer.concat([signature, chunk("tEXt"), chunk("IEND")]));
  repo.commit("Track an old image");
  repo.remove("old-image.png");
  repo.commit("Remove the old image");
  repo.write("untracked.txt", token);
  const blob = repo.git("hash-object", "-w", "untracked.txt").toString().trim();
  repo.git("tag", "direct-blob", blob);
  repo.remove("untracked.txt");

  const result = repo.scan();
  assert.equal(result.status, 1);
  assert.match(result.output, /Git blob.*old-image\.png.*PNG contains text or EXIF metadata/i);
  assert.match(result.output, new RegExp(`Git blob ${blob.slice(0, 12)}.*GitHub token`, "i"));
  assert.equal(result.output.includes(token), false);
});

test("raw author, committer, and commit-message findings are redacted", (t) => {
  const repo = fixture(t);
  const homePath = ["", "home", "private-author"].join("/");
  repo.env.GIT_AUTHOR_NAME = `Author ${homePath}`;
  repo.env.GIT_AUTHOR_EMAIL = privateEmail;
  repo.env.GIT_COMMITTER_NAME = `Committer \u6807`;
  repo.env.GIT_COMMITTER_EMAIL = secondEmail;
  repo.write("README.md", "# Updated clean readme\n");
  repo.commit(`Add an updated readme ${token}`);

  const result = repo.scan();
  assert.equal(result.status, 1);
  assert.match(result.output, /Git commit.*author.*home path/i);
  assert.match(result.output, /Git commit.*author.*email address/i);
  assert.match(result.output, /Git commit.*committer.*CJK/i);
  assert.match(result.output, /Git commit.*committer.*email address/i);
  assert.match(result.output, /Git commit.*message.*GitHub token/i);
  for (const value of [homePath, privateEmail, secondEmail, "\u6807", token]) {
    assert.equal(result.output.includes(value), false);
  }
});

test("the release scan checks staged contents separately from the worktree", (t) => {
  const repo = fixture(t);
  const sample = `AIza${"a".repeat(35)}`;
  repo.write("README.md", sample);
  repo.git("add", "README.md");
  repo.write("README.md", "# Clean working copy\n");

  const result = repo.scan();
  assert.equal(result.status, 1);
  assert.match(result.output, /Git index.*Google API key/i);
  assert.equal(result.output.includes(sample), false);
});

test("publication mode blocks active author and repository owner placeholders", (t) => {
  const repo = fixture(t);
  const repository = ["https://github.com/", "{{GITHUB_USER}}", "/countpower"].join("");
  repo.write("README.md", `# CountPower\n\n[Repository](${repository})\n\n## Cite\n\n` +
    "`{{AUTHOR}}. (2026). CountPower [Computer software].`\n");
  repo.write("LICENSE", "MIT License\n\nCopyright (c) 2026 {{AUTHOR}}\n");
  repo.write("CITATION.cff", `authors:\n  - family-names: "{{AUTHOR}}"\nrepository-code: "${repository}"\n`);
  repo.write("package.json", JSON.stringify({ repository: { url: repository } }));
  repo.write("CONTRIBUTING.md", "Replace {{AUTHOR}} and {{GITHUB_USER}} before publishing.\n");
  repo.commit("Add publication fields");

  const normal = repo.scan();
  assert.equal(normal.status, 0, normal.output);
  const strict = repo.scan("--publication");
  assert.equal(strict.status, 1);
  for (const path of ["README.md", "LICENSE", "CITATION.cff", "package.json"]) {
    assert.match(strict.output, new RegExp(`${path.replaceAll(".", "\\.")}.*publication placeholder`, "i"));
  }
  assert.match(strict.output, /README\.md.*publication placeholder in citation author/i);
  assert.match(strict.output, /README\.md.*publication placeholder in repository or demo link/i);

  writePublicationMetadata(repo);
  repo.write("README.md", "# CountPower\n\n## Cite\n\nPublic Contributor. (2026). CountPower.\n\n" +
    `## Development\n\nA former placeholder was \`${repository}\`.\n`);
  repo.write("package.json", JSON.stringify({ repository: "github:public-contributor/countpower" }));
  const ready = repo.scan("--publication");
  assert.equal(ready.status, 0, ready.output);
});

test("publication mode rejects missing attribution fields and repository-code", (t) => {
  const repo = fixture(t);
  repo.write("README.md", "# CountPower\n\n## Cite\n\nSee [CITATION.cff](CITATION.cff).\n");
  repo.write("LICENSE", "MIT License\n\nCopyright (c) 2026  \n");
  repo.write("CITATION.cff", `title: CountPower\nurl: ${repositoryUrl}\n`);
  const normal = repo.scan();
  assert.equal(normal.status, 0, normal.output);

  const strict = repo.scan("--publication");
  assert.equal(strict.status, 1, strict.output);
  assert.match(strict.output, /README\.md.*missing.*citation author/i);
  assert.match(strict.output, /LICENSE.*missing.*copyright holder/i);
  assert.match(strict.output, /CITATION\.cff.*missing.*citation author/i);
  assert.match(strict.output, /CITATION\.cff.*missing.*repository-code/i);
  assert.match(strict.output, /Total findings: 4/);
});

test("publication mode rejects removed metadata files", (t) => {
  const repo = fixture(t);
  repo.git("rm", "--quiet", "README.md");
  const strict = repo.scan("--publication");
  assert.equal(strict.status, 1, strict.output);
  for (const path of [/README\.md/, /LICENSE/, /CITATION\.cff/]) {
    assert.match(strict.output, new RegExp(`${path.source}.*missing`, "i"));
  }
});

test("publication mode requires a name for every CFF author", (t) => {
  const repo = fixture(t);
  writePublicationMetadata(repo);
  for (const authors of [
    "authors: []\n",
    'authors:\n  - name: ""\n    alias: Writer\n',
    `${citationAuthors}  - affiliation: CountPower\n`,
    "authors:\n  - family-names: null\n",
    "preferred-citation:\n  authors:\n    - name: Public Contributor\n",
    `${citationAuthors}'authors': []\n`,
  ]) {
    repo.write("CITATION.cff", `${authors}repository-code: ${repositoryUrl}\n`);
    const strict = repo.scan("--publication");
    assert.equal(strict.status, 1, strict.output);
    assert.match(strict.output, /CITATION\.cff.*missing.*citation author/i);
  }
});

test("publication mode requires exactly one canonical GitHub repository-code URL", (t) => {
  const repo = fixture(t);
  writePublicationMetadata(repo);
  const invalid = [
    '""',
    repositoryUrl.replace("https:", "http:"),
    repositoryUrl.replace("github.com", "github.example"),
    repositoryUrl.replace("research-tools/", ""),
    repositoryUrl.replace("research-tools", "OWNER"),
    repositoryUrl.replace("countpower", "REPO"),
    repositoryUrl.replace("countpower", "your-repo-name"),
    repositoryUrl.replace("research-tools", "research--tools"),
    repositoryUrl.replace("github.com", `demo${"@"}github.com`),
    `" ${repositoryUrl} "`,
    `${repositoryUrl}/tree/main`,
    `${repositoryUrl}.git`,
    `${repositoryUrl}?tab=readme`,
    `${repositoryUrl}#readme`,
    `${repositoryUrl}\n'repository-code': ${repositoryUrl}`,
  ];
  for (const value of invalid) {
    repo.write("CITATION.cff", `${citationAuthors}repository-code: ${value}\n`);
    const strict = repo.scan("--publication");
    assert.equal(strict.status, 1, `Unexpectedly accepted ${value}\n${strict.output}`);
    assert.match(strict.output, /CITATION\.cff.*repository-code.*canonical GitHub/i);
  }
});

test("publication mode accepts populated attribution and a repository URL before Pages deployment", (t) => {
  const repo = fixture(t);
  writePublicationMetadata(repo);
  repo.write("CITATION.cff", `${citationAuthors}  - name: Research Tools\n` +
    `repository-code: '${repositoryUrl}' # Source repository\n`);
  const strict = repo.scan("--publication");
  assert.equal(strict.status, 0, strict.output);
  assert.match(strict.output, /Total findings: 0/);
});
