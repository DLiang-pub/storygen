import { env } from "cloudflare:workers";
import { proxyLocalPreparation } from "./preparation-proxy.js";

export function POST(request: Request) { return proxyLocalPreparation(request, env); }
export function GET(request: Request) { return proxyLocalPreparation(request, env); }
