import { env } from "cloudflare:workers";
import { createReviewAuthorizationResponse } from "./review-authorization.js";

export function POST(request) { return createReviewAuthorizationResponse(request, env); }
