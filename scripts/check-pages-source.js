import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { ENGINE_VERSION } from "../site/power.js";

const root = fileURLToPath(new URL("../", import.meta.url));
const tag = `v${ENGINE_VERSION}`;
const git = (...args) => execFileSync("git", ["--no-replace-objects", ...args], {
  cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"],
}).trim();

try {
  if (git("status", "--porcelain=v1", "--untracked-files=all", "--ignored=matching", "--", "site")) {
    throw new Error("Commit or remove local site changes before packaging Pages.");
  }
  let taggedSite;
  try {
    taggedSite = git("rev-parse", "--verify", `refs/tags/${tag}^{commit}:site`);
  } catch {
    throw new Error(`Missing site source at engine tag ${tag}. Create or fetch the matching tag before packaging Pages.`);
  }
  if (git("rev-parse", "--verify", "HEAD:site") !== taggedSite) {
    throw new Error(`The site source differs from engine tag ${tag}. Give the updated site a matching engine version and tag.`);
  }
  console.log(`Pages source matches engine tag ${tag}.`);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
