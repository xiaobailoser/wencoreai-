const assert = require("node:assert/strict");
const http = require("node:http");
const { generateMedia, testMediaProvider } = require("../electron/media-provider.cjs");

async function main() {
  const received = [];
  const server = http.createServer(async (request, response) => {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
    received.push({ authorization: request.headers.authorization, googleKey: request.headers["x-goog-api-key"], body });
    if (body.prompt === "fail") {
      response.writeHead(401, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ error: { message: "invalid key" } }));
      return;
    }
    response.writeHead(200, { "Content-Type": "application/json" });
    response.end(JSON.stringify({
      data: [{
        b64_json: Buffer.from("mock-image").toString("base64"),
        mime_type: "image/png",
      }],
    }));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  const profile = {
    provider: "custom",
    apiKey: "secret",
    timeoutMs: 5000,
    baseUrl: `http://127.0.0.1:${port}`,
    capabilities: {
      media: {
        image: {
          enabled: true,
          model: "mock-image",
          baseUrl: `http://127.0.0.1:${port}/images`,
          protocol: "openai-compatible",
          timeoutMs: 5000,
        },
      },
    },
  };

  const generated = await generateMedia(profile, { mediaType: "image", prompt: "blue circle" });
  assert.equal(generated.buffer.toString(), "mock-image");
  assert.equal(generated.mimeType, "image/png");
  assert.equal(received[0].authorization, "Bearer secret");
  assert.equal(received[0].body.model, "mock-image");
  assert.equal(received[0].body.response_format, "b64_json");

  const tested = await testMediaProvider(profile, "image");
  assert.equal(tested.ok, true);
  assert.equal(tested.bytes, 10);
  await assert.rejects(
    generateMedia(profile, { mediaType: "image", prompt: "fail" }),
    /401/,
  );
  await assert.rejects(
    generateMedia({ ...profile, capabilities: { media: { image: { enabled: false } } } }, { mediaType: "image", prompt: "x" }),
    /尚未配置/,
  );

  const geminiProfile = {
    ...profile,
    provider: "gemini",
    capabilities: {
      media: {
        image: {
          ...profile.capabilities.media.image,
          protocol: "native",
        },
      },
    },
  };
  await generateMedia(geminiProfile, { mediaType: "image", prompt: "native" });
  assert.equal(received.at(-1).googleKey, "secret");
  assert.equal(received.at(-1).body.contents[0].parts[0].text, "native");

  await new Promise((resolve) => server.close(resolve));
  console.log("Media provider tests passed");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
