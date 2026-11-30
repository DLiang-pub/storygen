import { env } from "cloudflare:workers";
import { storyVillain } from "../../story-assets.js";
import { resolveLocalVillain } from "../local-villains/custom-villain-store.js";

const MAX_REFERENCE_BYTES = 2_000_000;

export async function GET(request: Request) {
  const runtimeEnv = env as typeof env & { ASSETS?: Fetcher; STORYGEN2_RUNTIME_KIND?: string };
  if (!runtimeEnv.ASSETS) return notFound();
  const id = new URL(request.url).searchParams.get("id") ?? "";
  if (!/^[a-z0-9][a-z0-9-]{1,78}$/u.test(id)) return notFound();

  try {
    if (id.startsWith("custom-") && runtimeEnv.STORYGEN2_RUNTIME_KIND !== "private-local") {
      return notFound();
    }
    const local = id.startsWith("custom-")
      ? await resolveLocalVillain(
          runtimeEnv.ASSETS,
          request.url,
          id,
          runtimeEnv.STORYGEN2_RUNTIME_KIND,
        )
      : null;
    const builtIn = local ? null : storyVillain(id);
    const referencePath = local?.referencePath ?? builtIn?.reference ?? null;
    if (!referencePath) return notFound();

    const response = await runtimeEnv.ASSETS.fetch(new Request(new URL(referencePath, request.url)));
    if (!response.ok) return notFound();
    const bytes = await response.arrayBuffer();
    if (bytes.byteLength < 100 || bytes.byteLength > MAX_REFERENCE_BYTES) return notFound();
    if (local && (bytes.byteLength !== local.bytes
      || !constantTimeEqual(await sha256Hex(bytes), local.sha256))) return notFound();
    const contentType = local?.mime ?? response.headers.get("content-type") ?? "image/webp";
    if (!["image/png", "image/jpeg", "image/webp"].includes(contentType)) return notFound();
    return new Response(bytes, {
      headers: {
        "Cache-Control": "private, no-store, max-age=0",
        "Content-Type": contentType,
        "Content-Length": String(bytes.byteLength),
        "Content-Security-Policy": "default-src 'none'; sandbox",
        "Cross-Origin-Resource-Policy": "same-origin",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    console.error("Villain reference failed to load", error instanceof Error ? error.message : error);
    return notFound();
  }
}

async function sha256Hex(bytes: ArrayBuffer) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return [...digest].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function constantTimeEqual(left: string, right: string) {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) {
    difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }
  return difference === 0;
}

function notFound() {
  return new Response("Not found", {
    status: 404,
    headers: {
      "Cache-Control": "no-store",
      "Content-Type": "text/plain; charset=utf-8",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
