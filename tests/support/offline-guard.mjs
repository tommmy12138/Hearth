/* The test suite never leaves this machine.

   Every automated test in Hearth runs offline. Loopback is allowed — the fake upstreams, the
   reference proxy and Chrome's debugging port all live on 127.0.0.1 — and nothing else is: not
   OpenAI, not a deployed proxy, not a stray lookup for a host that happens to resolve. The rule
   is wider than "not OpenAI" on purpose. A test pointed at the owner's own proxy would reach
   OpenAI through it with a real key, and no hostname check could see that coming.

   What it covers: `fetch`, WebSockets, `dns.lookup`, and every TCP connection this process opens —
   `net.Socket.prototype.connect` is where http, https, http2, tls, undici and raw sockets all end
   up. What it cannot see: a child process (curl, another node) and raw UDP. No test uses either to
   reach a network, and a test that did would have to do so deliberately.

   Installed two ways, so it holds however the suite is started:

     npm test          preloads it into every test process (`node --import`)
     node --test …     every support module that can reach a network imports it

   A blocked attempt throws, and is also remembered. Code under test is allowed to catch a network
   error — the adapter turns one into "Hearth couldn't reach the service" — which would let a test
   pass while quietly trying to go live. So a test process that tried at all exits non-zero, and
   the runner reports its file as failed with the destination named.

   Opt-in only: HEARTH_LIVE_EVALS=1, set by a person on purpose, turns the guard off for the live
   evaluations. Nothing in this repository sets it. */
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import tls from 'node:tls';
import dns from 'node:dns';

const INSTALLED = Symbol.for('hearth.offline-guard');
const WRAPPED = Symbol.for('hearth.offline-guard.wrapped');
export const LIVE_OPT_IN = 'HEARTH_LIVE_EVALS';

export const liveOptedIn = (env = process.env) => env?.[LIVE_OPT_IN] === '1';

/* No host at all is local too: a unix socket, or Node's own default of localhost. */
export function isLoopback(host) {
  const value = String(host ?? '').trim().toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!value) return true;
  return value === 'localhost' || value.endsWith('.localhost')
    || /^127(?:\.\d{1,3}){3}$/.test(value) || value === '0.0.0.0'
    || value === '::1' || value === '0:0:0:0:0:0:0:1' || value === '::ffff:127.0.0.1';
}

export const isOpenAI = host => /(^|\.)openai\.com$/i.test(String(host ?? '').trim().replace(/\.$/, ''));

function hostOfUrl(value) {
  try { return new URL(String(value)).hostname; } catch (error) { return null; }
}

/* Where each kind of call is going, read from the arguments it was given. Anything unreadable is
   treated as leaving, because a guard that waves through what it cannot parse is not one. */
export const destinations = Object.freeze({
  fetch(input) {
    if (typeof input === 'string' || input instanceof URL) return hostOfUrl(input);
    if (input && typeof input.url === 'string') return hostOfUrl(input.url);
    return null;
  },
  request(first, second) {
    const options = first && typeof first === 'object' && !(first instanceof URL) ? first : second;
    const named = options && typeof options === 'object' ? (options.hostname ?? options.host) : undefined;
    if (named !== undefined && named !== null) return String(named);
    if (typeof first === 'string' || first instanceof URL) return hostOfUrl(first);
    return 'localhost';
  },
  socket(first, second) {
    if (first && typeof first === 'object') return first.path ? 'localhost' : (first.host ?? first.servername ?? 'localhost');
    if (typeof first === 'number' || /^\d+$/.test(String(first ?? ''))) return typeof second === 'string' ? second : 'localhost';
    return 'localhost';   // a string that is not a port is a unix socket path
  },
  lookup(hostname) { return String(hostname ?? ''); },
  websocket(url) { return hostOfUrl(url); }
});

export class OfflineGuardError extends Error {
  constructor(host, via) {
    super([
      `Hearth tests are offline: ${via} to "${host ?? 'an unreadable destination'}" was blocked.`,
      isOpenAI(host) ? 'No test may reach OpenAI. Use a fake upstream on 127.0.0.1.' : 'Only loopback (127.0.0.1, localhost) is reachable from a test.',
      `Live evaluations are opt-in: ${LIVE_OPT_IN}=1, set by a person on purpose.`
    ].join(' '));
    this.name = 'OfflineGuardError';
    this.code = 'HEARTH_OFFLINE';
    this.host = host ?? null;
    this.via = via;
  }
}

/* The decision and the bookkeeping, separate from what is wrapped, so the guard's own tests can
   prove it against stand-ins without a single real call being attempted. */
export function createGuard({ ledger = [], report = null } = {}) {
  function refuse(host, via) {
    if (host !== null && isLoopback(host)) return null;
    const error = new OfflineGuardError(host, via);
    ledger.push({ host: host ?? null, via, openai: isOpenAI(host) });
    if (typeof report === 'function') { try { report(error); } catch (e) { /* reporting cannot unblock */ } }
    return error;
  }

  const mark = (wrapper, original) => {
    Object.defineProperty(wrapper, WRAPPED, { value: original });
    return wrapper;
  };

  return Object.freeze({
    ledger,
    refuse,
    fetch: original => mark(function guardedFetch(input, init) {
      const refusal = refuse(destinations.fetch(input), 'fetch');
      if (refusal) return Promise.reject(refusal);
      return original.call(this, input, init);
    }, original),
    request: (original, via) => mark(function guardedRequest(...args) {
      const refusal = refuse(destinations.request(args[0], args[1]), via);
      if (refusal) throw refusal;
      return original.apply(this, args);
    }, original),
    socket: (original, via) => mark(function guardedSocket(...args) {
      const refusal = refuse(destinations.socket(args[0], args[1]), via);
      if (refusal) throw refusal;
      return original.apply(this, args);
    }, original),
    /* Node calls this with its arguments already normalized into an array; anyone else calls it as
       documented. Either way the destination is read the same. */
    socketConnect: original => mark(function guardedSocketConnect(...args) {
      const [first, second] = Array.isArray(args[0]) ? [args[0][0], undefined] : args;
      const refusal = refuse(destinations.socket(first, second), 'net.Socket.connect');
      if (refusal) throw refusal;
      return original.apply(this, args);
    }, original),
    lookup: original => mark(function guardedLookup(hostname, ...rest) {
      const refusal = refuse(destinations.lookup(hostname), 'dns.lookup');
      if (!refusal) return original.call(this, hostname, ...rest);
      const callback = rest.find(item => typeof item === 'function');
      if (callback) { process.nextTick(() => callback(refusal)); return undefined; }
      throw refusal;
    }, original),
    lookupPromise: original => mark(function guardedLookupPromise(hostname, ...rest) {
      const refusal = refuse(destinations.lookup(hostname), 'dns.promises.lookup');
      if (refusal) return Promise.reject(refusal);
      return original.call(this, hostname, ...rest);
    }, original),
    websocket: Original => {
      class GuardedWebSocket extends Original {
        constructor(url, protocols) {
          const refusal = refuse(destinations.websocket(url), 'WebSocket');
          if (refusal) throw refusal;
          super(url, protocols);
        }
      }
      return mark(GuardedWebSocket, Original);
    }
  });
}

export const isGuarded = fn => typeof fn === 'function' && Object.prototype.hasOwnProperty.call(fn, WRAPPED);

/* Everything in this process that could open a connection, wrapped once. */
export function installOfflineGuard({ env = process.env } = {}) {
  if (globalThis[INSTALLED]) return globalThis[INSTALLED];
  if (liveOptedIn(env)) {
    globalThis[INSTALLED] = Object.freeze({ live: true, ledger: [] });
    return globalThis[INSTALLED];
  }

  const ledger = [];
  const guard = createGuard({
    ledger,
    report: error => process.stderr.write(`\n✖ ${error.message}\n`)
  });

  if (typeof globalThis.fetch === 'function' && !isGuarded(globalThis.fetch)) globalThis.fetch = guard.fetch(globalThis.fetch);
  for (const [module, name] of [[http, 'http'], [https, 'https']]) {
    if (!isGuarded(module.request)) module.request = guard.request(module.request, `${name}.request`);
    if (!isGuarded(module.get)) module.get = guard.request(module.get, `${name}.get`);
  }
  if (!isGuarded(net.connect)) net.connect = guard.socket(net.connect, 'net.connect');
  if (!isGuarded(net.createConnection)) net.createConnection = guard.socket(net.createConnection, 'net.createConnection');
  if (!isGuarded(tls.connect)) tls.connect = guard.socket(tls.connect, 'tls.connect');
  if (!isGuarded(net.Socket.prototype.connect)) net.Socket.prototype.connect = guard.socketConnect(net.Socket.prototype.connect);
  if (!isGuarded(dns.lookup)) dns.lookup = guard.lookup(dns.lookup);
  if (dns.promises && !isGuarded(dns.promises.lookup)) dns.promises.lookup = guard.lookupPromise(dns.promises.lookup);
  if (typeof globalThis.WebSocket === 'function' && !isGuarded(globalThis.WebSocket)) globalThis.WebSocket = guard.websocket(globalThis.WebSocket);

  /* A swallowed refusal still fails the file. */
  process.once('exit', () => {
    if (!ledger.length) return;
    const where = [...new Set(ledger.map(entry => `${entry.via} → ${entry.host ?? '?'}`))].join(', ');
    process.stderr.write(`\n✖ Hearth tests are offline, and this file tried to leave the machine ${ledger.length} time(s): ${where}\n`);
    process.exitCode = 1;
  });

  globalThis[INSTALLED] = Object.freeze({
    live: false,
    ledger,
    wrapped: Object.freeze({
      fetch: () => isGuarded(globalThis.fetch),
      http: () => isGuarded(http.request) && isGuarded(http.get),
      https: () => isGuarded(https.request) && isGuarded(https.get),
      net: () => isGuarded(net.connect) && isGuarded(net.createConnection) && isGuarded(net.Socket.prototype.connect),
      tls: () => isGuarded(tls.connect),
      dns: () => isGuarded(dns.lookup) && (!dns.promises || isGuarded(dns.promises.lookup)),
      websocket: () => typeof globalThis.WebSocket !== 'function' || isGuarded(globalThis.WebSocket)
    })
  });
  return globalThis[INSTALLED];
}

export const offlineGuard = installOfflineGuard();
