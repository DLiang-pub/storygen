// @ts-expect-error The Worker provides this module; standalone tsc lacks its ambient types.
import { env } from "cloudflare:workers";
import { worldReferenceResponse } from "./world-reference.js";

export function GET(request: Request) {
  return worldReferenceResponse(request, env.ASSETS);
}
