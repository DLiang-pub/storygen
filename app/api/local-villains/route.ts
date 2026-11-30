import { env } from "cloudflare:workers";
import { loadLocalVillains } from "./custom-villain-store.js";

export async function GET(request: Request) {
  const runtimeEnv = env as typeof env & { ASSETS?: Fetcher; STORYGEN2_RUNTIME_KIND?: string };
  if (runtimeEnv.STORYGEN2_RUNTIME_KIND !== "private-local") {
    return Response.json(
      { villains: [] },
      { headers: privateHeaders("application/json; charset=utf-8") },
    );
  }
  try {
    const villains = (await loadLocalVillains(
      runtimeEnv.ASSETS,
      request.url,
      runtimeEnv.STORYGEN2_RUNTIME_KIND,
    )).map((villain) => ({
      id: villain.id,
      name: villain.name,
      method: villain.method,
      imageUrl: `/api/villain-reference?id=${encodeURIComponent(villain.id)}`,
      custom: true as const,
    }));
    return Response.json(
      { villains },
      { headers: privateHeaders("application/json; charset=utf-8") },
    );
  } catch (error) {
    console.error("Private custom villain roster failed to load", error instanceof Error ? error.message : error);
    return Response.json(
      { error: "The private villain roster could not be opened." },
      { status: 503, headers: privateHeaders("application/json; charset=utf-8") },
    );
  }
}

function privateHeaders(contentType: string) {
  return {
    "Cache-Control": "private, no-store, max-age=0",
    "Content-Type": contentType,
    "Cross-Origin-Resource-Policy": "same-origin",
    "X-Content-Type-Options": "nosniff",
  };
}
