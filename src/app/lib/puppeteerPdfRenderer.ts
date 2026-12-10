import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { pathToFileURL } from "node:url";
import puppeteer, { type PDFOptions } from "puppeteer-core";
import chromium from "@sparticuz/chromium";

const DEFAULT_MAX_SOURCE_IMAGE_BYTES = 15 * 1024 * 1024;
const DEFAULT_MAX_IMAGE_DIMENSION = 1280;
const IMAGE_CONCURRENCY = 5;

function findSystemBrowserExecutable(): string | null {
  const envPath =
    process.env.CHROME_EXECUTABLE_PATH ||
    process.env.PUPPETEER_EXECUTABLE_PATH ||
    "";
  if (envPath && fs.existsSync(envPath)) {
    return envPath;
  }

  if (process.platform === "win32") {
    const winCandidates = [
      "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
      "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
      "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
      "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    ];
    for (const p of winCandidates) {
      if (fs.existsSync(p)) return p;
    }
    return null;
  }

  if (process.platform === "darwin") {
    const macCandidates = [
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
      "/Applications/Chromium.app/Contents/MacOS/Chromium",
    ];
    for (const p of macCandidates) {
      if (fs.existsSync(p)) return p;
    }
    return null;
  }

  // Linux: prefer system Chrome/Chromium if installed (e.g. Docker / Cloud Run), otherwise fall back to @sparticuz/chromium
  const linuxCandidates = [
    "/usr/bin/google-chrome-stable",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
  ];
  for (const p of linuxCandidates) {
    if (fs.existsSync(p)) return p;
  }

  return null;
}

export async function launchPdfBrowser() {
  const systemExec = findSystemBrowserExecutable();

  if (systemExec) {
    return puppeteer.launch({
      executablePath: systemExec,
      headless: true,
      protocolTimeout: 120_000,
      defaultViewport: { width: 1200, height: 1600 },
      args: [
        "--no-sandbox",
        "--disable-setuid-sandbox",
        "--disable-dev-shm-usage",
        "--disable-gpu",
        "--no-first-run",
        "--disable-extensions",
        "--font-render-hinting=none",
      ],
    });
  }

  // Serverless Linux (@sparticuz/chromium v149 uses chrome-headless-shell)
  // Disable 3D WebGL/SwiftShader extraction to save ~45MB RAM during 2D PDF printing
  try {
    chromium.setGraphicsMode = false;
  } catch {
    // ignore if readonly in future versions
  }

  // @sparticuz/chromium v149 includes literal "--headless='shell'" with single quotes;
  // strip raw --headless* flags so puppeteer-core sets --headless cleanly for 'shell' mode.
  const sanitizedSparticuzArgs = chromium.args.filter(
    (arg) => !arg.startsWith("--headless")
  );

  const execPath = await chromium.executablePath();

  return puppeteer.launch({
    executablePath: execPath,
    headless: "shell",
    protocolTimeout: 120_000,
    defaultViewport: { width: 1200, height: 1600 },
    args: [
      ...sanitizedSparticuzArgs,
      "--disable-dev-shm-usage",
      "--disable-gpu",
      "--no-first-run",
    ],
  });
}

/**
 * Renders an HTML string to a PDF buffer without sending large HTML/base64 strings
 * through CDP `Runtime.callFunctionOn` (`page.setContent`), preventing renderer OOM
 * and `Protocol error (Runtime.callFunctionOn): Target closed`.
 */
export async function renderHtmlToPdfSafe(
  html: string,
  pdfOptions: PDFOptions
): Promise<Uint8Array> {
  let browser: Awaited<ReturnType<typeof launchPdfBrowser>> | null = null;
  let tmpHtmlPath: string | null = null;

  try {
    try {
      tmpHtmlPath = path.join(
        os.tmpdir(),
        `crm-pdf-${process.pid}-${Date.now()}-${crypto.randomUUID()}.html`
      );
      fs.writeFileSync(tmpHtmlPath, html, "utf8");
    } catch {
      tmpHtmlPath = null;
    }

    browser = await launchPdfBrowser();
    const page = await browser.newPage();
    page.setDefaultNavigationTimeout(60_000);
    page.setDefaultTimeout(60_000);

    if (tmpHtmlPath && fs.existsSync(tmpHtmlPath)) {
      const fileUrl = pathToFileURL(tmpHtmlPath).href;
      await page.goto(fileUrl, { waitUntil: "load", timeout: 45_000 });
    } else {
      await page.setContent(html, { waitUntil: "load", timeout: 45_000 });
    }

    await page
      .evaluate(() => document.fonts.ready)
      .catch(() => {
        // Proceed even if font readiness promise rejects
      });

    await page
      .evaluate(async () => {
        const images = Array.from(document.querySelectorAll("img"));
        await Promise.all(
          images.map((img) => {
            if (img.complete) return Promise.resolve();
            return new Promise<void>((resolve) => {
              const timer = setTimeout(() => resolve(), 6000);
              img.onload = () => {
                clearTimeout(timer);
                resolve();
              };
              img.onerror = () => {
                clearTimeout(timer);
                resolve();
              };
            });
          })
        );
      })
      .catch(() => {
        // Proceed if evaluation times out
      });

    const pdfBuffer = await page.pdf(pdfOptions);
    await page.close().catch(() => {});
    return pdfBuffer;
  } finally {
    if (browser) {
      await browser.close().catch(() => {});
    }
    if (tmpHtmlPath) {
      try {
        if (fs.existsSync(tmpHtmlPath)) {
          fs.unlinkSync(tmpHtmlPath);
        }
      } catch {
        // ignore temp cleanup failure
      }
    }
  }
}

export function guessImageMimeFromExt(filePathOrUrl: string): string {
  const ext = path
    .extname(filePathOrUrl.split("?")[0].split("#")[0])
    .toLowerCase();
  if (ext === ".png") return "image/png";
  if (ext === ".webp") return "image/webp";
  if (ext === ".gif") return "image/gif";
  if (ext === ".svg") return "image/svg+xml";
  return "image/jpeg";
}

/**
 * Downscales and compresses large photographic images using `sharp` so multi-photo PDFs
 * (e.g. 20-60 solar installation photos) stay crisp at A4 print DPI while using ~90% less RAM
 * inside headless Chromium. Preserves transparency for PNG signatures/logos.
 */
export async function optimizeImageBufferForPdf(
  inputBuf: Buffer,
  inputMime: string,
  options?: {
    maxDimension?: number;
    jpegQuality?: number;
  }
): Promise<{ buffer: Buffer; mime: string }> {
  const cleanMime = (inputMime || "image/jpeg").toLowerCase();
  if (cleanMime.includes("svg") || cleanMime.includes("gif")) {
    return { buffer: inputBuf, mime: cleanMime };
  }

  // Keep small PNGs (such as transparent signatures and logos) untouched and lossless
  if (cleanMime === "image/png" && inputBuf.byteLength <= 180 * 1024) {
    return { buffer: inputBuf, mime: "image/png" };
  }

  const maxDim = options?.maxDimension ?? DEFAULT_MAX_IMAGE_DIMENSION;
  const quality = options?.jpegQuality ?? 80;

  try {
    const sharpMod = await import("sharp");
    const sharpFn = sharpMod.default || (sharpMod as unknown as typeof sharpMod.default);
    const instance = sharpFn(inputBuf, { failOn: "none" }).rotate();
    const meta = await instance.metadata();

    const hasAlpha = Boolean(meta.hasAlpha);
    const needsResize =
      (meta.width && meta.width > maxDim) ||
      (meta.height && meta.height > maxDim);

    if (!needsResize && inputBuf.byteLength <= 220 * 1024 && cleanMime !== "image/webp") {
      return { buffer: inputBuf, mime: cleanMime };
    }

    const resized = needsResize
      ? instance.resize({
          width: maxDim,
          height: maxDim,
          fit: "inside",
          withoutEnlargement: true,
        })
      : instance;

    if (hasAlpha && cleanMime === "image/png") {
      const outPng = await resized
        .png({ compressionLevel: 8, adaptiveFiltering: true })
        .toBuffer();
      return { buffer: outPng, mime: "image/png" };
    }

    const outJpeg = await resized
      .flatten({ background: "#ffffff" })
      .jpeg({ quality, mozjpeg: true })
      .toBuffer();
    return { buffer: outJpeg, mime: "image/jpeg" };
  } catch {
    return { buffer: inputBuf, mime: cleanMime };
  }
}

export async function resolveAndOptimizeImagesToDataUris(
  urls: (string | null | undefined)[],
  options?: {
    maxSourceBytes?: number;
    maxDimension?: number;
    jpegQuality?: number;
  }
): Promise<Record<string, string>> {
  const resolved: Record<string, string> = {};
  const maxSourceBytes = options?.maxSourceBytes ?? DEFAULT_MAX_SOURCE_IMAGE_BYTES;

  const uniqueEntries = Array.from(
    new Set(urls.map((u) => (u || "").trim()).filter(Boolean))
  );
  if (uniqueEntries.length === 0) return resolved;

  const publicDir = path.resolve(process.cwd(), "public");

  // Process with bounded concurrency to prevent memory spikes when 40+ photos are attached
  let cursor = 0;
  const worker = async () => {
    while (cursor < uniqueEntries.length) {
      const idx = cursor++;
      const rawUrl = uniqueEntries[idx];
      try {
        // 1. Optimize oversized inline data:image/... URIs (>240 KB) stored directly in DB
        if (rawUrl.startsWith("data:image/")) {
          if (rawUrl.length <= 320_000) continue;
          const commaIdx = rawUrl.indexOf(",");
          if (commaIdx === -1) continue;
          const header = rawUrl.slice(5, commaIdx);
          const isBase64 = header.includes(";base64");
          if (!isBase64) continue;
          const mime = header.split(";")[0].trim().toLowerCase() || "image/jpeg";
          const rawBuf = Buffer.from(rawUrl.slice(commaIdx + 1), "base64");
          const opt = await optimizeImageBufferForPdf(rawBuf, mime, options);
          if (opt.buffer.byteLength < rawBuf.byteLength) {
            resolved[rawUrl] = `data:${opt.mime};base64,${opt.buffer.toString("base64")}`;
          }
          continue;
        }

        // 2. Local /public path
        if (rawUrl.startsWith("/") && !rawUrl.startsWith("//")) {
          const rel = rawUrl.split("?")[0].split("#")[0].replace(/^\/+/, "");
          const fullPath = path.resolve(publicDir, rel);
          if (!fullPath.startsWith(publicDir) || !fs.existsSync(fullPath)) continue;
          const stat = fs.statSync(fullPath);
          if (stat.size <= 0 || stat.size > maxSourceBytes) continue;
          const rawBuf = fs.readFileSync(fullPath);
          const rawMime = guessImageMimeFromExt(fullPath);
          const opt = await optimizeImageBufferForPdf(rawBuf, rawMime, options);
          resolved[rawUrl] = `data:${opt.mime};base64,${opt.buffer.toString("base64")}`;
          continue;
        }

        // 3. Remote HTTP/HTTPS URL
        if (!rawUrl.startsWith("http://") && !rawUrl.startsWith("https://")) {
          continue;
        }

        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 10_000);
        try {
          const res = await fetch(rawUrl, { signal: controller.signal });
          if (!res.ok) continue;
          const lenHdr = Number(res.headers.get("content-length") || 0);
          if (lenHdr > maxSourceBytes) continue;

          const arrBuf = await res.arrayBuffer();
          if (arrBuf.byteLength === 0 || arrBuf.byteLength > maxSourceBytes) continue;

          const ctHeader = (res.headers.get("content-type") || "")
            .split(";")[0]
            .trim()
            .toLowerCase();
          const rawMime = ctHeader.startsWith("image/")
            ? ctHeader
            : guessImageMimeFromExt(rawUrl);
          const rawBuf = Buffer.from(arrBuf);
          const opt = await optimizeImageBufferForPdf(rawBuf, rawMime, options);
          resolved[rawUrl] = `data:${opt.mime};base64,${opt.buffer.toString("base64")}`;
        } finally {
          clearTimeout(timer);
        }
      } catch {
        // Fallback to rawUrl in HTML if fetch/optimization fails
      }
    }
  };

  const workersCount = Math.min(IMAGE_CONCURRENCY, uniqueEntries.length);
  await Promise.all(Array.from({ length: workersCount }, () => worker()));

  return resolved;
}
