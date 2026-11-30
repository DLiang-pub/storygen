// @ts-expect-error The private Worker injects this runtime module; standalone tsc lacks its ambient types.
import { env } from "cloudflare:workers";
import { proxyLocalBooks } from "./book-proxy.js";

export function POST(request: Request) { return proxyLocalBooks(request, env); }
