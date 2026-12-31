import { assertLocalRequest } from "@/lib/paid-local/guard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Retire the old sample URL. Never read a prompt export into an HTTP response.
export function GET(request: Request) {
  if (process.env.NODE_ENV !== "development" || process.env.NEXT_PUBLIC_GRAND_TABLEAU_PREVIEW !== "1") {
    return new Response(null, { status: 404 });
  }
  try {
    assertLocalRequest(request);
  } catch {
    return new Response(null, { status: 404 });
  }
  return new Response(null, { status: 307, headers: {
    Location: "/deep#", "Cache-Control": "private, no-store"
  } });
}
