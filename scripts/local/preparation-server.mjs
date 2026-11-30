import http from "node:http";
import { mkdir, open, readFile, rm } from "node:fs/promises";
import { timingSafeEqual } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PreparationError, PreparationManager, MAX_REQUEST_BYTES } from "./preparation-manager.mjs";
import { BookLibrary } from "./book-library.mjs";
import { archivePreparedBook } from "./archive-prepared-book.mjs";
import { BackgroundImageProvider, relayImageProvider } from "./image-provider.mjs";
import { BOOK_MEDIA_REQUEST_LIMIT } from "../../app/story-book-format.js";

export function createPreparationServer({ manager, secret, books, imageProvider }) {
  if (!/^[a-f0-9]{64}$/u.test(secret ?? "")) throw new Error("The private preparation bridge needs its own secret.");
  const server = http.createServer(async (request, response) => {
    const supplied = request.headers.authorization?.replace(/^Bearer /u, "") ?? "";
    if (!/^[a-f0-9]{64}$/u.test(supplied) || !timingSafeEqual(Buffer.from(supplied, "ascii"), Buffer.from(secret, "ascii"))) {
      response.writeHead(404); response.end(); return;
    }
    try {
      const url = new URL(request.url, "http://127.0.0.1");
      if (request.method === "POST" && url.pathname === "/image-provider" && imageProvider) return await relayImageProvider(request, response, { provider: imageProvider });
      if (request.method === "POST" && url.pathname === "/books" && books) return json(response, await books.action(await readRequest(request, BOOK_MEDIA_REQUEST_LIMIT)));
      if (request.method === "GET" && url.pathname === "/health") return json(response, { available: true, retentionDays: 7 });
      if (request.method === "GET" && url.pathname === "/media") {
        const media = await manager.media(url.searchParams.get("jobId"), url.searchParams.get("capability"), url.searchParams.get("media"));
        response.writeHead(200, { "Content-Type": media.contentType, "Content-Length": media.bytes.length,
          "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer" });
        response.end(media.bytes); return;
      }
      if (request.method !== "POST" || url.pathname !== "/jobs") throw new PreparationError("Not found.", 404);
      const body = await readRequest(request);
      if (body.action === "submit") return json(response, await manager.submit(body), 202);
      if (body.action === "status") return json(response, manager.status(body.jobId, body.capability));
      if (body.action === "approve" || body.action === "simplify") return json(response, await manager.reviewAction(body.action, body.jobId, body.capability, body.revision), 202);
      if (body.action === "resume") return json(response, await manager.resume(body.jobId, body.capability, {
        retryMissingImages: body.retryMissingImages, retryRevision: body.retryRevision,
      }), 202);
      if (body.action === "cancel") return json(response, await (body.jobId
        ? manager.cancel(body.jobId, body.capability) : manager.cancelRequest(body.requestId, body.capability)));
      throw new PreparationError("Unknown preparation action.");
    } catch (error) {
      json(response, { error: error instanceof PreparationError ? error.message : "The private preparation could not be opened." },
        error instanceof PreparationError ? error.status : 500);
    }
  });
  server.requestTimeout = 60_000;
  server.headersTimeout = 10_000;
  return server;
}

function json(response, value, status = 200) {
  response.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" });
  response.end(JSON.stringify(value));
}
async function readRequest(request, limit = MAX_REQUEST_BYTES + 1000) {
  const chunks = [];
  let length = 0;
  for await (const chunk of request) {
    length += chunk.length;
    if (length > limit) throw new PreparationError("That request is too large.", 413);
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8")); }
  catch { throw new PreparationError("The preparation request is incomplete."); }
}

// A second sidecar must never resume the same media checkpoints concurrently.
async function claimProcessLock(root) {
  await mkdir(root, { recursive: true, mode: 0o700 });
  const filename = path.join(root, "sidecar.lock");
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const handle = await open(filename, "wx", 0o600);
      await handle.writeFile(String(process.pid)); await handle.sync(); await handle.close();
      return () => rm(filename, { force: true });
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
      const pid = Number(await readFile(filename, "utf8"));
      if (!Number.isInteger(pid) || pid < 1) throw new Error("The preparation process lock needs checking.");
      try { process.kill(pid, 0); throw new Error("Another private preparation process is already running."); }
      catch (probe) { if (probe.code !== "ESRCH") throw probe; }
      await rm(filename, { force: true });
    }
  }
  throw new Error("The preparation process lock could not be acquired.");
}

async function main() {
  const root = process.env.STORYGEN2_PREPARATION_ROOT;
  const port = Number(process.env.STORYGEN2_PREPARATION_PORT ?? 3811);
  const origin = process.env.STORYGEN2_WORKER_ORIGIN ?? "http://127.0.0.1:3810";
  if (!root || !path.isAbsolute(root) || !Number.isInteger(port) || port < 1024 || port > 65535) throw new Error("Invalid private preparation configuration.");
  const releaseLock = await claimProcessLock(root);
  const books = new BookLibrary({ root: path.join(path.dirname(root), "books") });
  await books.initialize();
  const manager = new PreparationManager({ root, origin, bridgeSecret: process.env.STORYGEN2_PREPARATION_SECRET,
    durableImages: true,
    loadRecentAdventures: () => books.recentAdventures(),
    archiveBook: (job) => archivePreparedBook(books, job, root) });
  const imageProvider = new BackgroundImageProvider({ root: path.join(path.dirname(root), "image-jobs") });
  await imageProvider.cleanup();
  const server = createPreparationServer({ manager, books, imageProvider, secret: process.env.STORYGEN2_PREPARATION_SECRET });
  // The parent starts this process only once the local Worker is listening.
  await manager.initialize();
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(port, "127.0.0.1", resolve); });
  const cleanupTimer = setInterval(() => {
    void manager.cleanup().catch(() => undefined);
    void books.cleanupUploads().catch(() => undefined);
    void imageProvider.cleanup().catch(() => undefined);
  }, 60 * 60 * 1000);
  let closing = false;
  const shutdown = async () => {
    if (closing) return;
    closing = true;
    clearInterval(cleanupTimer);
    server.close();
    await manager.shutdown();
    await books.queue;
    await releaseLock();
    process.exit(0);
  };
  process.on("SIGTERM", () => void shutdown());
  process.on("SIGINT", () => void shutdown());
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(() => { console.error("The private story preparation service could not start."); process.exitCode = 1; });
}
