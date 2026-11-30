import { STORY_WORLDS } from "../../story-assets.js";

// Only environment artwork is exposed. A caller cannot select a path, character
// sheet, private upload or remote URL. The broader reference guard stays intact.
export async function worldReferenceResponse(request, assets) {
  const id = new URL(request.url).searchParams.get("id") ?? "";
  if (!assets || !Object.hasOwn(STORY_WORLDS, id)) return notFound();
  try {
    const path = STORY_WORLDS[id].plates.approach;
    const response = await assets.fetch(new Request(new URL(path, request.url)));
    if (!response.ok || response.headers.get("content-type")?.split(";")[0] !== "image/webp") return notFound();
    return new Response(response.body, {
      headers: {
        "Content-Type": "image/webp",
        "Cache-Control": "private, max-age=86400",
        "Content-Security-Policy": "default-src 'none'; sandbox",
        "Cross-Origin-Resource-Policy": "same-origin",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return notFound();
  }
}

function notFound() {
  return new Response("Not found", { status: 404, headers: {
    "Cache-Control": "no-store", "Content-Type": "text/plain; charset=utf-8",
  } });
}
