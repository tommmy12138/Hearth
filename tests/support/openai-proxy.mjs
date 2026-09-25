/* The credential boundary, made real enough to evaluate against.

   Hearth's client never holds an OpenAI key. It holds a URL, and something at that URL holds
   the key and forwards. `docs/AI.md` states the contract in one line: take Hearth's body, add
   `Authorization`, forward, return the JSON unchanged. This is that endpoint, small enough to
   read in one sitting, so a live evaluation exercises the real shape rather than a shortcut
   where the adapter suddenly knows a secret.

   That matters more than it looks. If the eval harness were allowed to pass a key straight to
   the adapter, the one architectural property most worth protecting — that no Hearth file
   above `openai-responses.js` can reach a credential — would be true in the product and false
   in the tests that certify it. Evaluations should test the system the user gets.

   **The key comes from the environment and goes nowhere else.** It is read once at start, is
   never written to disk, never logged, never echoed in an error, and never included in the
   metrics this module reports. If OpenAI rejects it, the status travels back; the key does
   not.

   Two ways to run it:

     embedded   const proxy = await startOpenAIProxy(); proxy.url  →  used by the eval harness
     standalone OPENAI_API_KEY=… node tests/support/openai-proxy.mjs

   Development only. Nothing here ships. */
import http from 'node:http';

const OPENAI_RESPONSES_URL = 'https://api.openai.com/v1/responses';

/* The pages allowed to read this proxy's answers: the app opened from a file (whose origin a
   browser reports as "null"), the iOS app's own scheme, and a page served from this machine. */
const HEARTH_ORIGINS = Object.freeze([
  /^null$/,
  /^hearth:\/\/localhost$/,
  /^capacitor:\/\/localhost$/,
  /^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d{1,5})?$/
]);

/* Everything the proxy will say about a request, and nothing it must not. Latency and token
   counts are the Phase 23/24 baseline; the body is summarised rather than retained, because a
   proxy that logs conversations is a worse privacy problem than the one it was built to
   solve. */
function summarise(body, payload, startedAt) {
  const usage = payload?.usage || null;
  return {
    at: new Date().toISOString(),
    model: body?.model || null,
    toolsOffered: Array.isArray(body?.tools) ? body.tools.length : 0,
    inputItems: Array.isArray(body?.input) ? body.input.length : 0,
    store: body?.store === true,
    reasoningEffort: body?.reasoning?.effort || null,
    latencyMs: Date.now() - startedAt,
    inputTokens: usage?.input_tokens ?? null,
    cachedInputTokens: usage?.input_tokens_details?.cached_tokens ?? null,
    outputTokens: usage?.output_tokens ?? null,
    reasoningTokens: usage?.output_tokens_details?.reasoning_tokens ?? null,
    outputItems: Array.isArray(payload?.output) ? payload.output.length : 0,
    functionCalls: Array.isArray(payload?.output)
      ? payload.output.filter(item => item?.type === 'function_call').map(item => item.name)
      : []
  };
}

export async function startOpenAIProxy({
  apiKey = process.env.OPENAI_API_KEY || '',
  upstream = OPENAI_RESPONSES_URL,
  host = '127.0.0.1',
  port = 0,
  onRequest = null
} = {}) {
  if (!apiKey) throw new Error('startOpenAIProxy needs OPENAI_API_KEY in the environment.');

  const requests = [];
  let upstreamErrors = 0;

  const server = http.createServer((req, res) => {
    /* Hearth running as a page — the app opened from disk, or the iOS app in the simulator — is a
       different origin from this proxy, and a browser only lets it read the answer if the proxy
       says it may. Hearth's own origins only: a proxy that answered any page would let any
       website open in the same browser spend the key. Chrome additionally keeps public sites off
       loopback addresses unless a proxy opts in, and this one never does. */
    const origin = req.headers.origin;
    if (origin && HEARTH_ORIGINS.some(pattern => pattern.test(origin))) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
    }
    /* A page from anywhere else is refused before anything is forwarded. Withholding the header
       alone would only stop that page reading the answer: a plain-text POST needs no preflight, so
       it would still reach OpenAI and still spend the key. */
    if (origin && !res.getHeader('Access-Control-Allow-Origin')) {
      res.writeHead(403, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'This endpoint answers Hearth only.' }));
      return;
    }
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Methods': 'POST',
        'Access-Control-Allow-Headers': 'Content-Type',
        'Access-Control-Max-Age': '600'
      });
      res.end();
      return;
    }
    if (req.method !== 'POST') {
      res.writeHead(405, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'This endpoint accepts POST only.' }));
      return;
    }

    const chunks = [];
    req.on('data', chunk => chunks.push(chunk));
    req.on('end', async () => {
      const startedAt = Date.now();
      let body = null;
      try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
      catch (error) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Hearth sent a body this endpoint could not read.' }));
        return;
      }

      /* `store` is Hearth's decision and the proxy does not get to change it. Asserted rather
         than assumed: a deployer's endpoint that quietly flipped it would have OpenAI retain
         conversations about someone's family, and nothing downstream would notice. */
      if (body.store !== false) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Refusing to forward a request that would be stored upstream.' }));
        return;
      }

      try {
        const upstreamResponse = await fetch(upstream, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            // The one line that is the entire reason this process exists.
            Authorization: `Bearer ${apiKey}`
          },
          body: JSON.stringify(body)
        });

        const text = await upstreamResponse.text();
        let payload = null;
        try { payload = JSON.parse(text); } catch (e) { payload = null; }

        if (!upstreamResponse.ok) upstreamErrors += 1;
        const detail = summarise(body, payload, startedAt);
        detail.httpStatus = upstreamResponse.status;
        requests.push(detail);
        if (typeof onRequest === 'function') { try { onRequest(detail); } catch (e) {} }

        // Returned unchanged, including failures — the adapter's job is to interpret them.
        res.writeHead(upstreamResponse.status, { 'Content-Type': 'application/json' });
        res.end(text);
      } catch (error) {
        upstreamErrors += 1;
        /* Deliberately not `error.message`. A fetch failure can carry the request it was
           making, and the request carries the header. */
        res.writeHead(502, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'The intelligence endpoint could not reach the provider.' }));
      }
    });
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, resolve);
  });

  const address = server.address();
  return {
    url: `http://${host}:${address.port}`,
    requests,
    get requestCount() { return requests.length; },
    get upstreamErrorCount() { return upstreamErrors; },
    /* The Phase 23/24 baseline, computed rather than eyeballed. Worst case is reported
       alongside the median because a voice loop is judged by its bad turns. */
    metrics() {
      if (!requests.length) return null;
      const latencies = requests.map(item => item.latencyMs).sort((a, b) => a - b);
      const sum = key => requests.reduce((total, item) => total + (item[key] || 0), 0);
      return {
        requests: requests.length,
        medianLatencyMs: latencies[Math.floor(latencies.length / 2)],
        maxLatencyMs: latencies[latencies.length - 1],
        totalInputTokens: sum('inputTokens'),
        totalCachedInputTokens: sum('cachedInputTokens'),
        totalOutputTokens: sum('outputTokens'),
        totalReasoningTokens: sum('reasoningTokens'),
        maxToolsOffered: Math.max(...requests.map(item => item.toolsOffered)),
        maxInputItems: Math.max(...requests.map(item => item.inputItems))
      };
    },
    async stop() { await new Promise(resolve => server.close(resolve)); }
  };
}

/* Standalone. Prints the URL to point HEARTH_EVAL_ENDPOINT at, and never prints the key. */
if (import.meta.url === `file://${process.argv[1]}`) {
  const port = Number(process.env.HEARTH_PROXY_PORT || 8787);
  startOpenAIProxy({ port, onRequest: detail => {
    console.log(`→ ${detail.model} ${detail.httpStatus} ${detail.latencyMs}ms in=${detail.inputTokens ?? '?'} out=${detail.outputTokens ?? '?'} calls=[${detail.functionCalls.join(', ')}]`);
  } }).then(proxy => {
    console.log(`Hearth intelligence endpoint listening on ${proxy.url}`);
    console.log(`Run evals with:  HEARTH_EVAL_ENDPOINT=${proxy.url} node --test tests/intelligence-evals.mjs`);
  }).catch(error => {
    console.error(error.message);
    process.exit(1);
  });
}
