const assert = require("node:assert/strict");
const http = require("node:http");
const { providerRequest } = require("../electron/ai-provider.cjs");

const received = [];
const server = http.createServer((request, response) => {
  let raw = "";
  request.on("data", (chunk) => { raw += chunk; });
  request.on("end", () => {
    const body = JSON.parse(raw || "{}");
    received.push({ url: request.url, headers: request.headers, body });
    response.setHeader("Content-Type", "application/json");
    if (request.url === "/v1/responses") {
      response.end(JSON.stringify({ output_text: "openai-ok" }));
    } else if (request.url === "/chat/completions") {
      response.end(JSON.stringify({ choices: [{ message: { content: "deepseek-ok" } }] }));
    } else if (request.url === "/v1/messages") {
      response.end(JSON.stringify({ content: [{ type: "text", text: "anthropic-ok" }] }));
    } else if (request.url === "/v1beta/models/gemini-test:streamGenerateContent?alt=sse") {
      response.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: "gemini-ok" }] } }] }));
    } else {
      response.statusCode = 404;
      response.end(JSON.stringify({ error: { message: `unexpected ${request.url}` } }));
    }
  });
});

server.listen(0, "127.0.0.1", async () => {
  const port = server.address().port;
  const messages = [{ role: "user", content: "hello" }];
  try {
    const results = [];
    results.push(await providerRequest({ provider: "openai", model: "gpt-test", baseUrl: `http://127.0.0.1:${port}/v1`, apiKey: "openai-key" }, messages));
    results.push(await providerRequest({ provider: "deepseek", model: "deepseek-test", baseUrl: `http://127.0.0.1:${port}`, apiKey: "deepseek-key" }, messages));
    results.push(await providerRequest({ provider: "anthropic", model: "claude-test", baseUrl: `http://127.0.0.1:${port}`, apiKey: "anthropic-key" }, messages));
    results.push(await providerRequest({ provider: "gemini", model: "gemini-test", baseUrl: `http://127.0.0.1:${port}`, apiKey: "gemini-key" }, messages));
    for (const provider of ["qwen", "doubao", "kimi", "minimax", "mimo", "custom"]) {
      results.push(await providerRequest({ provider, model: `${provider}-test`, baseUrl: `http://127.0.0.1:${port}`, apiKey: `${provider}-key` }, messages));
    }

    assert.deepEqual(results.map((result) => result.text), [
      "openai-ok", "deepseek-ok", "anthropic-ok", "gemini-ok",
      "deepseek-ok", "deepseek-ok", "deepseek-ok", "deepseek-ok", "deepseek-ok", "deepseek-ok",
    ]);
    assert.equal(received[0].headers.authorization, "Bearer openai-key");
    assert.equal(received[1].headers.authorization, "Bearer deepseek-key");
    assert.equal(received[2].headers["x-api-key"], "anthropic-key");
    assert.equal(received[2].headers["anthropic-version"], "2023-06-01");
    assert.equal(received[3].headers["x-goog-api-key"], "gemini-key");
    assert.equal(received[4].headers.authorization, "Bearer qwen-key");
    assert.equal(received[8].headers.authorization, "Bearer mimo-key");
    assert.equal(received[0].body.model, "gpt-test");
    assert.equal(received[1].body.messages[0].role, "system");
    assert.equal(received[2].body.messages[0].content, "hello");
    assert.equal(received[3].body.contents[0].role, "user");
    console.log(JSON.stringify({
      passed: true,
      providers: results.map(({ provider, model, text }) => ({ provider, model, text })),
      endpoints: received.map((item) => item.url),
    }, null, 2));
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  } finally {
    server.close();
  }
});
