import { describe, test, expect, mock, beforeAll, beforeEach, afterEach } from "bun:test";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import type * as vscode from "vscode";
import type { Provider } from "./providers";

// providers.ts loads wrapper.ts, which needs the vscode module to exist at import time.
mock.module("vscode", () => ({}));

const auth = (name: string) => JSON.stringify({ tokens: { access_token: name, refresh_token: `${name}-refresh` } });

describe("codexProvider own-login backup", () => {
  const realCodexHome = process.env.CODEX_HOME;
  let codex: Provider;
  let dir: string;
  let authPath: string;
  let ctx: vscode.ExtensionContext;

  beforeAll(async () => {
    codex = (await import("./providers")).codexProvider;
  });

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "ats-codex-"));
    // Must be set before any provider call, or the test would rewrite the real ~/.codex/auth.json.
    process.env.CODEX_HOME = path.join(dir, "codex");
    fs.mkdirSync(process.env.CODEX_HOME);
    authPath = path.join(process.env.CODEX_HOME, "auth.json");
    ctx = { globalStorageUri: { fsPath: path.join(dir, "storage") } } as unknown as vscode.ExtensionContext;
  });

  afterEach(() => {
    if (realCodexHome === undefined) delete process.env.CODEX_HOME;
    else process.env.CODEX_HOME = realCodexHome;
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const live = () => JSON.parse(fs.readFileSync(authPath, "utf8")).tokens.access_token;
  // Stands in for the codex CLI rotating its own tokens between switches.
  const refreshOwnLogin = (name: string) => fs.writeFileSync(authPath, auth(name));

  test("clear restores the login that was live at the latest switch", async () => {
    refreshOwnLogin("own-1");
    await codex.apply(ctx, auth("shared"));
    await codex.clear(ctx);
    expect(live()).toBe("own-1");

    refreshOwnLogin("own-2");
    await codex.apply(ctx, auth("shared"));
    expect(live()).toBe("shared");
    await codex.clear(ctx);
    expect(live()).toBe("own-2");
  });

  test("a second clear leaves a refreshed own login alone", async () => {
    refreshOwnLogin("own-1");
    await codex.apply(ctx, auth("shared"));
    await codex.clear(ctx);

    refreshOwnLogin("own-2");
    await codex.clear(ctx);
    expect(live()).toBe("own-2");
  });

  test("switching between shared accounts keeps the own-login backup", async () => {
    refreshOwnLogin("own-1");
    await codex.apply(ctx, auth("shared-a"));
    await codex.apply(ctx, auth("shared-b"));
    expect(live()).toBe("shared-b");
    await codex.clear(ctx);
    expect(live()).toBe("own-1");
  });
});
