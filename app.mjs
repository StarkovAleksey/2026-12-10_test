import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { classify } from "./mock-ai.mjs";

const MODEL_TIMEOUT_MS = 300;
const VALID_TOPICS = new Set(["delivery", "pricing", "other"]);

const html = await readFile(new URL("./index.html", import.meta.url));

function json(response, status, body) {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(body));
}

async function readBody(request) {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  return Buffer.concat(chunks).toString("utf8");
}

async function analyze(text) {
  const raw = await Promise.race([
    classify(text, { signal: AbortSignal.timeout(MODEL_TIMEOUT_MS) }),
    delay(MODEL_TIMEOUT_MS).then(() => {
      throw new Error("model timeout");
    }),
  ]);

  let result;
  try {
    result = JSON.parse(raw);
  } catch {
    return null;
  }
  if (
    result === null ||
    typeof result !== "object" ||
    !VALID_TOPICS.has(result.topic) ||
    typeof result.draft !== "string" ||
    result.draft.trim() === ""
  ) {
    return null;
  }
  return { topic: result.topic, draft: result.draft };
}

async function handleTriage(request, response) {
  let payload;
  try {
    payload = JSON.parse(await readBody(request));
  } catch {
    return json(response, 400, { status: "invalid_input" });
  }
  if (typeof payload?.text !== "string" || payload.text.trim() === "") {
    return json(response, 400, { status: "invalid_input" });
  }

  try {
    const result = await analyze(payload.text);
    if (!result) {
      return json(response, 200, { status: "manual_review", topic: null, draft: null });
    }
    return json(response, 200, { status: "ready", ...result });
  } catch {
    return json(response, 200, { status: "manual_review", topic: null, draft: null });
  }
}

export function createApp() {
  return createServer(async (request, response) => {
    if (request.method === "GET" && request.url === "/") {
      response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      response.end(html);
      return;
    }
    if (request.method !== "POST" || request.url !== "/api/triage") {
      return json(response, 404, { status: "not_found" });
    }
    try {
      await handleTriage(request, response);
    } catch {
      json(response, 500, { status: "server_error" });
    }
  });
}
