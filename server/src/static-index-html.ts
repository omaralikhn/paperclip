import fs from "node:fs";
import path from "node:path";
import { applyBasePathToIndexHtml, resolveBasePath } from "./http/base-path.js";
import { applyUiBranding } from "./ui-branding.js";

export function readBrandedStaticIndexHtml(uiDist: string): string {
  return applyBasePathToIndexHtml(
    applyUiBranding(fs.readFileSync(path.join(uiDist, "index.html"), "utf-8")),
    resolveBasePath(),
  );
}
