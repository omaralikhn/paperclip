import { once } from "node:events";
import { afterEach, describe, expect, it, vi } from "vitest";
import { applyBasePathToIndexHtml, resolveBasePath, stripBasePath } from "./base-path.js";
import { createPaperclipHttpServer } from "./server.js";

describe("base path", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each([
    [undefined, ""],
    ["", ""],
    ["/port/paperclip", "/port/paperclip"],
    ["port/paperclip/", "/port/paperclip"],
  ])("resolves PAPERCLIP_BASE_PATH %j to %j", (value, expected) => {
    expect(resolveBasePath({ PAPERCLIP_BASE_PATH: value })).toBe(expected);
  });

  it.each([
    ["/port/paperclip/api/health?full=1", "/api/health?full=1"],
    ["/port/paperclip", "/"],
    ["/port/paperclip?tab=runs", "/?tab=runs"],
    // NOTE: A sibling path that only shares the prefix text stays outside the base path.
    ["/port/paperclipx/api", "/port/paperclipx/api"],
    ["/api/health", "/api/health"],
  ])("strips the base path from %s", (url, expected) => {
    expect(stripBasePath(url, "/port/paperclip")).toBe(expected);
  });

  it("routes prefixed requests to the app as root-relative URLs over the real listener", async () => {
    vi.stubEnv("PAPERCLIP_BASE_PATH", "/port/paperclip");
    const server = createPaperclipHttpServer((req, res) => res.end(req.url), { apiUrl: "http://127.0.0.1:3210" });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Listener not bound");
    const origin = `http://127.0.0.1:${address.port}`;
    try {
      expect(await (await fetch(`${origin}/port/paperclip/api/companies?limit=5`)).text()).toBe("/api/companies?limit=5");
      expect(await (await fetch(`${origin}/port/paperclip`)).text()).toBe("/");
    } finally {
      server.closeAllConnections();
      await new Promise<void>(resolve => server.close(() => resolve()));
    }
  });

  it("serves root URLs unchanged when no base path is set", async () => {
    vi.stubEnv("PAPERCLIP_BASE_PATH", "");
    const server = createPaperclipHttpServer((req, res) => res.end(req.url), { apiUrl: "http://127.0.0.1:3210" });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Listener not bound");
    try {
      expect(await (await fetch(`http://127.0.0.1:${address.port}/api/health`)).text()).toBe("/api/health");
    } finally {
      server.closeAllConnections();
      await new Promise<void>(resolve => server.close(() => resolve()));
    }
  });

  it("prefixes root-absolute shell URLs and injects the browser shim", () => {
    const html = [
      "<html><head>",
      '<link rel="icon" href="/favicon.ico" />',
      '<link rel="preconnect" href="//fonts.example.test" />',
      '<script type="module" src="/assets/index.js"></script>',
      "</head></html>",
    ].join("\n");

    const result = applyBasePathToIndexHtml(html, "/port/paperclip");

    // NOTE: The shim body is checked by the browser smoke script, so only its base value is pinned here.
    const shim = /<script>([\s\S]*?)<\/script>/.exec(result)?.[1] ?? "";
    expect(shim).toContain('const base = "/port/paperclip";');
    expect(result.replace(shim, "SHIM")).toBe([
      "<html><head>",
      "    <script>SHIM</script>",
      '<link rel="icon" href="/port/paperclip/favicon.ico" />',
      '<link rel="preconnect" href="//fonts.example.test" />',
      '<script type="module" src="/port/paperclip/assets/index.js"></script>',
      "</head></html>",
    ].join("\n"));
  });

  it("leaves the shell unchanged when no base path is set", () => {
    const html = '<html><head><script type="module" src="/assets/index.js"></script></head></html>';

    expect(applyBasePathToIndexHtml(html, "")).toBe(html);
  });
});
