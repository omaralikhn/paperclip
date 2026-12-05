#!/usr/bin/env node
// Loads board pages under PAPERCLIP_BASE_PATH and fails on any same-origin request outside it.
// Usage: node scripts/smoke/base-path.mjs http://127.0.0.1:3100/port/paperclip / /OAK/dashboard
// Set CHROME to a Chromium binary when the installed Playwright browser revision is missing.
import { chromium } from "@playwright/test";

const [, , base, ...paths] = process.argv;
if (!base) throw new Error("Usage: base-path.mjs <base URL> [path ...]");
const baseUrl = new URL(base);
const basePath = baseUrl.pathname.replace(/\/+$/, "");
const isInside = (pathname) => pathname === basePath || pathname.startsWith(`${basePath}/`);

const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined });
let escaped = 0;
try {
  for (const path of paths.length ? paths : ["/"]) {
    const page = await browser.newPage();
    const outside = [];
    const failed = [];
    const sockets = [];
    page.on("request", (request) => {
      const url = new URL(request.url());
      if (url.origin === baseUrl.origin && !isInside(url.pathname)) outside.push(`${request.method()} ${url.pathname}`);
    });
    page.on("websocket", (socket) => sockets.push(new URL(socket.url()).pathname));
    page.on("response", (response) => {
      if (response.status() >= 400) failed.push(`${response.status()} ${new URL(response.url()).pathname}`);
    });
    page.on("pageerror", (error) => failed.push(`pageerror ${error.message}`));
    await page.goto(`${baseUrl.origin}${basePath}${path}`, { waitUntil: "networkidle", timeout: 60_000 });
    await page.waitForTimeout(3_000);
    for (const socket of sockets) if (!isInside(socket)) outside.push(`WS ${socket}`);
    console.log(JSON.stringify({ path, landed: new URL(page.url()).pathname, outside, failed, sockets }));
    escaped += outside.length;
    await page.close();
  }
} finally {
  await browser.close();
}
if (escaped > 0) {
  console.error(`${escaped} request(s) escaped ${basePath}`);
  process.exit(1);
}
