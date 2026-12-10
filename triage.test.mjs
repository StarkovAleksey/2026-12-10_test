import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createApp } from "./app.mjs";

let server;
let base;

before(async () => {
  server = createApp();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => server.close());

function triage(body, raw) {
  return fetch(`${base}/api/triage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: raw ?? JSON.stringify(body),
  }).then(async (response) => ({ status: response.status, body: await response.json() }));
}

test("корректная заявка возвращает ready с темой и черновиком", async () => {
  const { status, body } = await triage({ text: "Подскажите сроки доставки" });
  assert.equal(status, 200);
  assert.equal(body.status, "ready");
  assert.equal(body.topic, "delivery");
  assert.equal(typeof body.draft, "string");
  assert.ok(body.draft.trim().length > 0);
});

test("ошибка модели возвращает manual_review", async () => {
  const { status, body } = await triage({ text: "[error]" });
  assert.equal(status, 200);
  assert.deepEqual(body, { status: "manual_review", topic: null, draft: null });
});

test("таймаут модели возвращает manual_review и не ждёт дольше задержки имитатора", async () => {
  const started = Date.now();
  const { status, body } = await triage({ text: "[timeout]" });
  assert.equal(status, 200);
  assert.deepEqual(body, { status: "manual_review", topic: null, draft: null });
  assert.ok(Date.now() - started < 1100);
});

test("некорректные ответы модели возвращают manual_review", async () => {
  for (const marker of ["[bad-json]", "[bad-topic]", "[empty-draft]"]) {
    const { status, body } = await triage({ text: marker });
    assert.equal(status, 200, marker);
    assert.deepEqual(body, { status: "manual_review", topic: null, draft: null }, marker);
  }
});

test("пустой, отсутствующий, нестроковой ввод и битый JSON возвращают 400 invalid_input", async () => {
  for (const payload of [{ text: "" }, { text: "   " }, {}, { text: 42 }]) {
    const { status, body } = await triage(payload);
    assert.equal(status, 400, JSON.stringify(payload));
    assert.deepEqual(body, { status: "invalid_input" });
  }
  const { status, body } = await triage(undefined, "{not json");
  assert.equal(status, 400);
  assert.deepEqual(body, { status: "invalid_input" });
});
