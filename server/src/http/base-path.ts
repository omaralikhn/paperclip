import type { IncomingMessage, RequestListener, Server } from "node:http";

/**
 * Reads `PAPERCLIP_BASE_PATH`, the URL prefix a reverse proxy serves Paperclip under, such as `/paperclip`.
 * Returns `""` when unset, which keeps every route at the root.
 */
export function resolveBasePath(env: NodeJS.ProcessEnv = process.env): string {
  const trimmed = env.PAPERCLIP_BASE_PATH?.trim().replace(/\/+$/, "") ?? "";
  if (!trimmed) return "";
  return trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
}

/** Removes the base path from a request URL, and leaves a URL outside it unchanged. */
export function stripBasePath(url: string, basePath: string): string {
  if (!basePath || !url.startsWith(basePath)) return url;
  const rest = url.slice(basePath.length);
  if (rest === "") return "/";
  if (rest.startsWith("?")) return `/${rest}`;
  return rest.startsWith("/") ? rest : url;
}

/**
 * Wraps a request listener and the server's upgrade path so the app, its WebSocket servers, and
 * its static UI all see root-relative URLs, the way they do without a base path.
 */
export function installBasePath(server: Server, listener: RequestListener, basePath: string): RequestListener {
  if (!basePath) return listener;
  const rewrite = (req: IncomingMessage) => {
    if (req.url) req.url = stripBasePath(req.url, basePath);
  };
  // NOTE: Prepending keeps this ahead of every upgrade handler, including those registered later in startup.
  server.prependListener("upgrade", rewrite);
  return (req, res) => {
    rewrite(req);
    listener(req, res);
  };
}

/**
 * Prefixes the root-absolute `src` and `href` attributes of the UI shell with the base path, and
 * injects a script that publishes it as `window.__PAPERCLIP_BASE_PATH__` and prefixes the
 * root-absolute same-origin URLs the bundle requests.
 */
export function applyBasePathToIndexHtml(html: string, basePath: string): string {
  if (!basePath) return html;
  const prefixed = html.replace(/\b(src|href)="\/(?!\/)/g, `$1="${basePath}/`);
  return prefixed.replace("<head>", `<head>\n    <script>${buildBrowserBasePathScript(basePath)}</script>`);
}

// NOTE: The bundle calls `/api/...` and builds same-origin WebSocket URLs in many modules, so one
//       browser-side rewrite keeps every request under the prefix without touching each call site.
function buildBrowserBasePathScript(basePath: string): string {
  return `(() => {
  const base = ${JSON.stringify(basePath)};
  window.__PAPERCLIP_BASE_PATH__ = base;
  const prefix = (value) => {
    if (typeof value !== "string" && !(value instanceof URL)) return value;
    const text = String(value);
    const rootRelative = text.startsWith("/") && !text.startsWith("//");
    if (!rootRelative && !/^(https?|wss?):\\/\\//.test(text)) return value;
    const url = new URL(text, location.href);
    if (url.host !== location.host || url.pathname === base || url.pathname.startsWith(base + "/")) return value;
    url.pathname = base + url.pathname;
    return rootRelative ? url.pathname + url.search + url.hash : url.href;
  };
  const nativeFetch = window.fetch.bind(window);
  window.fetch = (input, init) => input instanceof Request
    ? nativeFetch(prefix(input.url) === input.url ? input : new Request(prefix(input.url), input), init)
    : nativeFetch(prefix(input), init);
  const nativeOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, url, ...rest) { return nativeOpen.call(this, method, prefix(url), ...rest); };
  for (const name of ["WebSocket", "EventSource"]) {
    const Native = window[name];
    window[name] = new Proxy(Native, { construct: (target, args) => new target(prefix(args[0]), ...args.slice(1)) });
  }
  const prefixSrcset = (value) => String(value).split(",").map((candidate) => {
    const [url, ...descriptors] = candidate.trim().split(/\\s+/);
    return [prefix(url), ...descriptors].join(" ");
  }).join(", ");
  const nativeSetAttribute = Element.prototype.setAttribute;
  Element.prototype.setAttribute = function (name, value) {
    const lower = String(name).toLowerCase();
    const next = lower === "src" ? prefix(value) : lower === "srcset" ? prefixSrcset(value) : value;
    return nativeSetAttribute.call(this, name, next);
  };
  for (const Media of [HTMLImageElement, HTMLSourceElement]) {
    for (const [name, rewrite] of [["src", prefix], ["srcset", prefixSrcset]]) {
      const native = Object.getOwnPropertyDescriptor(Media.prototype, name);
      Object.defineProperty(Media.prototype, name, { ...native, set(value) { native.set.call(this, rewrite(value)); } });
    }
  }
})();`;
}
