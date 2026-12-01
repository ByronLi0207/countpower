import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

function fixture(t) {
  const repo = mkdtempSync(join(tmpdir(), "countpower-pages-"));
  t.after(() => rmSync(repo, { recursive: true, force: true }));
  const write = (file, content) => writeFileSync(join(repo, file), content);
  const git = (...args) => execFileSync("git", [
    "-c", "user.name=ByronLi0207", "-c", "user.email=noreply@example.com", "-c", "commit.gpgsign=false", ...args,
  ], { cwd: repo });
  const commit = (message) => {
    git("add", "--all");
    git("commit", "--quiet", "-m", message);
  };
  git("init", "--quiet", "--initial-branch=main");
  mkdirSync(join(repo, "scripts"));
  mkdirSync(join(repo, "site"));
  copyFileSync(new URL("../scripts/check-pages-source.js", import.meta.url), join(repo, "scripts/check-pages-source.js"));
  write("package.json", '{"type":"module"}\n');
  write("site/power.js", 'export const ENGINE_VERSION = "0.2.1";\n');
  write("site/index.html", "<title>CountPower</title>\n");
  write(".gitignore", "/site/preview.tmp\n");
  commit("Add site fixture");
  const run = () => spawnSync(process.execPath, ["scripts/check-pages-source.js"], { cwd: repo, encoding: "utf8" });
  return { write, git, commit, run };
}

test("Pages accepts the source tag even after a documentation-only commit", (t) => {
  const { write, git, commit, run } = fixture(t);
  git("tag", "--annotate", "--no-sign", "v0.2.1", "-m", "Release fixture");
  write("README.md", "Public metadata can be edited after the site is tagged.\n");
  commit("Update documentation");
  const { status, stdout, stderr } = run();
  assert.equal(status, 0, stderr);
  assert.match(stdout, /matches engine tag v0\.2\.1/i);
});

test("Pages requires the tag named by the current engine version", (t) => {
  const { git, run } = fixture(t);
  git("tag", "--no-sign", "v0.2.0");
  const { status, stderr } = run();
  assert.equal(status, 1);
  assert.match(stderr, /missing.*tag v0\.2\.1/i);
});

test("Pages rejects committed site changes that are absent from the matching tag", (t) => {
  const { write, git, commit, run } = fixture(t);
  git("tag", "--no-sign", "v0.2.1");
  write("site/index.html", "<title>Changed site</title>\n");
  commit("Change site after tagging");
  const { status, stderr } = run();
  assert.equal(status, 1);
  assert.match(stderr, /site source differs from engine tag v0\.2\.1/i);
});

test("Pages rejects local files in the site even when Git ignores them", (t) => {
  const { write, git, run } = fixture(t);
  git("tag", "--no-sign", "v0.2.1");
  write("site/preview.tmp", "Local preview file\n");
  const { status, stderr } = run();
  assert.equal(status, 1);
  assert.match(stderr, /local site changes/i);
});
