import { fixtureLink } from "./fixtures/filesystem-link.js";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { readGitBranch } from "../src/workspace/git-branch.js";

function fixture(): string {
  return mkdtempSync(join(tmpdir(), "corax-git-branch-"));
}

test("reads a normal branch from the selected workspace only", async () => {
  const root = fixture();
  try {
    mkdirSync(join(root, ".git"));
    writeFileSync(
      join(root, ".git", "HEAD"),
      "ref: refs/heads/feature/composer\n",
    );
    assert.equal(await readGitBranch(root), "feature/composer");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("does not report detached, malformed, or externally linked git metadata", async () => {
  const root = fixture();
  const external = fixture();
  try {
    mkdirSync(join(root, ".git"));
    writeFileSync(join(root, ".git", "HEAD"), "abc123\n");
    assert.equal(await readGitBranch(root), undefined);
    writeFileSync(join(root, ".git", "HEAD"), "ref: refs/heads/bad..name\n");
    assert.equal(await readGitBranch(root), undefined);
    rmSync(join(root, ".git"), { recursive: true, force: true });
    writeFileSync(join(root, ".git"), "gitdir: ../outside/.git\n");
    mkdirSync(join(external, ".git"));
    writeFileSync(join(external, ".git", "HEAD"), "ref: refs/heads/external\n");
    assert.equal(await readGitBranch(root), undefined);
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(external, { recursive: true, force: true });
  }
});

test("fails closed when HEAD is a symlink", async () => {
  const root = fixture();
  try {
    mkdirSync(join(root, ".git"));
    writeFileSync(join(root, "HEAD-outside"), "ref: refs/heads/secret\n");
    fixtureLink(join(root, "HEAD-outside"), join(root, ".git", "HEAD"));
    assert.equal(await readGitBranch(root), undefined);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
