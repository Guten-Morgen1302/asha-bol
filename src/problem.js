import { randomUUID } from "node:crypto";

// RFC 9457 problem+json errors with stable codes. Bodies never echo keys or upstream headers.
export const CODES = {
  RATE_LIMITED: { status: 429, title: "Too many requests" },
  SPEND_CAP: { status: 503, title: "Daily paid-call cap reached" },
  STT_UPSTREAM: { status: 503, title: "Speech-to-text failed" },
  STT_KEY_NOT_SET: { status: 503, title: "Speech-to-text key not set" },
  TTS_KEY_NOT_SET: { status: 503, title: "Text-to-speech key not set or voice disabled" },
  TTS_UPSTREAM: { status: 503, title: "Text-to-speech failed" },
  EXTRACT_INVALID: { status: 422, title: "Extraction failed" },
  SAVE_FAILED: { status: 500, title: "Save failed" },
  SAVE_INVALID: { status: 422, title: "Record is not ready to save" },
  READBACK_REQUIRED: { status: 422, title: "BP and haemoglobin read-back not confirmed" },
  SAVE_CONFLICT: { status: 409, title: "client_id already used with a different record" },
  UNAUTHORIZED: { status: 401, title: "Passcode required" },
  BAD_REQUEST: { status: 400, title: "Bad request" },
  TOO_LARGE: { status: 413, title: "Payload too large" },
  NOT_FOUND: { status: 404, title: "Not found" },
  INTERNAL: { status: 500, title: "Unexpected error" },
};

export class ProblemError extends Error {
  constructor(code, detail, extra = {}) {
    super(detail);
    this.code = code;
    this.detail = detail;
    this.extra = extra;
  }
}

export function problemBody(code, detail, extra = {}, correlationId = randomUUID()) {
  const def = CODES[code] || CODES.INTERNAL;
  return {
    type: `https://asha-bol.example/errors/${code}`,
    title: def.title,
    status: def.status,
    detail,
    code,
    correlation_id: correlationId,
    ...extra,
  };
}

export function sendProblem(res, code, detail, extra = {}, correlationId) {
  const body = problemBody(code, detail, extra, correlationId);
  const headers = { "content-type": "application/problem+json; charset=utf-8" };
  if (extra.retry_after) headers["retry-after"] = String(extra.retry_after);
  res.writeHead(body.status, headers);
  res.end(JSON.stringify(body));
  return body;
}
