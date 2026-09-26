/* Hearth's proxy, run on this Mac.

   The same code as the Cloudflare Worker (`proxy/hearth-proxy.mjs`), served by Node. Two uses:

     the iOS simulator   runs on the Mac, so it can reach this Mac's own loopback address:
                           OPENAI_API_KEY=… HEARTH_ACCESS_CODE=… node proxy/serve.mjs
                         then set Hearth's address to http://127.0.0.1:8787, with the same code

     a physical iPhone   cannot reach this Mac's loopback. Put an https tunnel in front of it
                         and require an access code:
                           OPENAI_API_KEY=… HEARTH_ACCESS_CODE=… node proxy/serve.mjs
                         (docs/INSTALL-ON-IPHONE.md, option B)

   Settings, all from the environment and never from a file in this repository:
     OPENAI_API_KEY                 required; read once, never printed
     HEARTH_ACCESS_CODE             required, at least 16 characters — even on loopback, because a
                                    tunnel delivers the whole internet's requests to loopback
     HEARTH_PROXY_PORT              default 8787
     HEARTH_PROXY_HOST              default 127.0.0.1 — this Mac only
     HEARTH_ALLOWED_MODELS          default gpt-5.6-terra
     HEARTH_ALLOWED_SPEECH_MODELS   default gpt-4o-mini-tts

   What it prints per request is a summary — route, model, status, latency, token counts — and
   never a body, a header, or the key. */
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import hearthProxy from './hearth-proxy.mjs';

const isLoopbackHost = host => /^(?:127(?:\.\d{1,3}){3}|localhost|::1)$/i.test(String(host || '').replace(/^\[|\]$/g, ''));

/* Node's server in front of the proxy's web-standard handler.

   The access code is required unless a caller turns that off, and only a loopback-bound caller
   may: the development proxy the tests and the live evaluations embed, which nothing outside
   this Mac can reach and no tunnel is pointed at. Listening on loopback alone is not enough to
   waive it — a tunnel hands every request it receives to a loopback port. */
export async function startLocalProxy({
  apiKey,
  accessCode = '',
  requireAccessCode = true,
  host = '127.0.0.1',
  port = 8787,
  upstreamBase = undefined,
  allowedModels = undefined,
  allowedSpeechModels = undefined,
  maxOutputTokens = undefined,
  onForward = null
} = {}) {
  if (!String(apiKey || '').trim()) throw new Error('The Hearth proxy needs OPENAI_API_KEY in its environment.');
  if (!requireAccessCode && !isLoopbackHost(host)) throw new Error('An access code can only be waived for a proxy that listens on loopback.');
  const proxy = hearthProxy.createHearthProxy({
    apiKey, accessCode, upstreamBase, allowedModels, allowedSpeechModels, maxOutputTokens, onForward,
    requireAccessCode
  });

  const server = http.createServer(async (req, res) => {
    try {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const headers = new Headers();
      for (const [name, value] of Object.entries(req.headers)) {
        if (value === undefined || ['host', 'connection', 'content-length', 'transfer-encoding'].includes(name)) continue;
        headers.set(name, Array.isArray(value) ? value.join(', ') : String(value));
      }
      const method = String(req.method || 'GET').toUpperCase();
      const request = new Request(`http://${req.headers.host || `${host}:${port}`}${req.url || '/'}`, {
        method,
        headers,
        body: method === 'GET' || method === 'HEAD' ? undefined : Buffer.concat(chunks)
      });
      const response = await proxy.handle(request);
      res.writeHead(response.status, Object.fromEntries(response.headers));
      res.end(Buffer.from(await response.arrayBuffer()));
    } catch (error) {
      if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'The Hearth proxy could not handle that request.' }));
    }
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, resolve);
  });
  const address = server.address();
  const shownHost = String(host).includes(':') ? `[${host}]` : host;
  return {
    url: `http://${shownHost}:${address.port}`,
    describe: () => proxy.describe(),
    stop: () => new Promise(resolve => server.close(resolve))
  };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const env = process.env;
  startLocalProxy({
    apiKey: env.OPENAI_API_KEY,
    accessCode: env.HEARTH_ACCESS_CODE || '',
    host: env.HEARTH_PROXY_HOST || '127.0.0.1',
    port: Number(env.HEARTH_PROXY_PORT || 8787),
    allowedModels: env.HEARTH_ALLOWED_MODELS,
    allowedSpeechModels: env.HEARTH_ALLOWED_SPEECH_MODELS,
    onForward: detail => {
      const tokens = detail.route === 'responses'
        ? ` in=${detail.inputTokens ?? '?'} out=${detail.outputTokens ?? '?'} calls=[${(detail.functionCalls || []).join(', ')}]`
        : ` audio=${detail.audioBytes ?? 0}B`;
      console.log(`→ ${detail.route} ${detail.model || '?'} ${detail.httpStatus} ${detail.latencyMs}ms${tokens}`);
    }
  }).then(proxy => {
    const state = proxy.describe();
    console.log(`Hearth proxy listening on ${proxy.url}`);
    console.log(`  OpenAI key: ${state.openaiKey} · access code: ${state.accessCode}`);
    if (!state.ready) console.log(`  Not ready: ${state.problem}`);
  }).catch(error => {
    console.error(error.message);
    process.exit(1);
  });
}
