/* The credential boundary, made real enough to evaluate against.

   Hearth's client never holds an OpenAI key. It holds a URL, and something at that URL holds
   the key and forwards. That something is `proxy/hearth-proxy.mjs` — the same file the owner
   deploys — and this is it, run on loopback for the evaluations, so a live evaluation exercises
   the real proxy rather than a shortcut where the adapter suddenly knows a secret.

   That matters more than it looks. If the eval harness were allowed to pass a key straight to
   the adapter, the one architectural property most worth protecting — that no Hearth file
   above `openai-responses.js` can reach a credential — would be true in the product and false
   in the tests that certify it. Evaluations should test the system the user gets.

   What differs from a deployment, and why: any model is allowed and there is no output cap,
   because an evaluation is a developer deciding what to spend; and no access code, which is only
   ever waived for a proxy that listens on this machine's loopback and nowhere else.

   **The key comes from the environment and goes nowhere else.** It is never written to disk,
   never logged, never echoed in an error, and never included in the metrics this module
   reports. If OpenAI rejects it, the status travels back; the key does not.

   Two ways to run it:

     embedded   const proxy = await startOpenAIProxy(); proxy.url  →  used by the eval harness
     standalone HEARTH_LIVE_EVALS=1 OPENAI_API_KEY=… node tests/support/openai-proxy.mjs

   For Hearth itself — the simulator or an iPhone — run `proxy/serve.mjs` instead, which is the
   same proxy with a deployment's rules.

   Development only. Nothing here ships. Importing it installs the offline guard: `upstream`
   pointed anywhere but loopback is refused unless HEARTH_LIVE_EVALS=1 was set on purpose. */
import './offline-guard.mjs';
import { fileURLToPath } from 'node:url';
import { startLocalProxy } from '../../proxy/serve.mjs';

export async function startOpenAIProxy({
  apiKey = process.env.OPENAI_API_KEY || '',
  /* Where OpenAI is. Historically the full Responses URL; either form is accepted, and the proxy
     adds `/v1/responses` or `/v1/audio/speech` itself. */
  upstream = 'https://api.openai.com',
  host = '127.0.0.1',
  port = 0,
  onRequest = null
} = {}) {
  if (!apiKey) throw new Error('startOpenAIProxy needs OPENAI_API_KEY in the environment.');

  const requests = [];
  let upstreamErrors = 0;

  const local = await startLocalProxy({
    apiKey,
    host,
    port,
    requireAccessCode: false,
    upstreamBase: String(upstream).replace(/\/v1\/responses\/?$/, ''),
    allowedModels: null,
    allowedSpeechModels: null,
    maxOutputTokens: null,
    /* Everything the proxy will say about a request, and nothing it must not. Latency and token
       counts are the Phase 23/24 baseline; the body is summarised rather than retained, because a
       proxy that logs conversations is a worse privacy problem than the one it was built to solve. */
    onForward: detail => {
      if (detail.upstreamUnreachable || detail.httpStatus >= 400) upstreamErrors += 1;
      if (detail.upstreamUnreachable || detail.route !== 'responses') return;
      requests.push(detail);
      if (typeof onRequest === 'function') { try { onRequest(detail); } catch (e) {} }
    }
  });

  return {
    url: local.url,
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
    stop: () => local.stop()
  };
}

/* Standalone. Prints the URL to point HEARTH_EVAL_ENDPOINT at, and never prints the key. */
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const port = Number(process.env.HEARTH_PROXY_PORT || 8787);
  startOpenAIProxy({ port, onRequest: detail => {
    console.log(`→ ${detail.model} ${detail.httpStatus} ${detail.latencyMs}ms in=${detail.inputTokens ?? '?'} out=${detail.outputTokens ?? '?'} calls=[${detail.functionCalls.join(', ')}]`);
  } }).then(proxy => {
    console.log(`Hearth intelligence endpoint listening on ${proxy.url}`);
    console.log(`Run evals with:  HEARTH_LIVE_EVALS=1 HEARTH_EVAL_ENDPOINT=${proxy.url} node --test tests/intelligence-evals.mjs`);
  }).catch(error => {
    console.error(error.message);
    process.exit(1);
  });
}
