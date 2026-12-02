export function validateJsonWriteRequest(request: Request, maxBytes: number): Response | null {
  const contentLength = request.headers.get("content-length");
  if (contentLength && !/^\d+$/.test(contentLength)) return writeJsonResponse({ error: "Content-Length is invalid." }, 400);
  if (Number(contentLength) > maxBytes) return bodyTooLarge(maxBytes);

  const contentType = request.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase();
  if (contentType !== "application/json") return writeJsonResponse({ error: "Content-Type must be application/json." }, 415);
  const contentEncoding = request.headers.get("content-encoding")?.trim().toLowerCase();
  if (contentEncoding && contentEncoding !== "identity") return writeJsonResponse({ error: "Compressed request bodies are not accepted." }, 415);
  if (request.headers.get("origin") !== new URL(request.url).origin) return writeJsonResponse({ error: "A same-origin Origin header is required." }, 403);
  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite && fetchSite !== "same-origin" && fetchSite !== "none") return writeJsonResponse({ error: "Cross-site submissions are not allowed." }, 403);
  return null;
}

export async function readJsonWriteBody(request: Request, maxBytes: number): Promise<{ data: unknown } | { response: Response }> {
  let text: string | null;
  try {
    text = await readBoundedText(request, maxBytes);
  } catch {
    return { response: writeJsonResponse({ error: "Request body must be valid UTF-8." }, 400) };
  }
  if (text === null) return { response: bodyTooLarge(maxBytes) };
  try {
    return { data: JSON.parse(text) };
  } catch {
    return { response: writeJsonResponse({ error: "Request body must be valid JSON." }, 400) };
  }
}

export function writeJsonResponse(payload: unknown, status: number, extraHeaders?: HeadersInit) {
  const headers = new Headers(extraHeaders);
  headers.set("cache-control", "no-store");
  headers.set("x-content-type-options", "nosniff");
  return Response.json(payload, { status, headers });
}

function bodyTooLarge(maxBytes: number) {
  return writeJsonResponse({ error: `Request body exceeds ${maxBytes / 1024} KB.` }, 413);
}

async function readBoundedText(request: Request, maxBytes: number): Promise<string | null> {
  if (!request.body) return "";
  const reader = request.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let total = 0;
  let text = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel("body limit exceeded");
        return null;
      }
      text += decoder.decode(value, { stream: true });
    }
    return text + decoder.decode();
  } finally {
    reader.releaseLock();
  }
}
