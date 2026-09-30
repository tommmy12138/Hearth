/* What a development build is set up with, from a file that never leaves this Mac.

   `hearth.local.json`, at the root of the repository and ignored by git, names Hearth's proxy and
   carries that proxy's access code:

     { "intelligence": { "endpoint": "https://hearth-proxy.<you>.workers.dev", "accessCode": "…" } }

   `npm run cap:sync` writes it into the build as `hearth-build.js`, so a phone running that build
   thinks at that address from its first launch and nobody is asked to type an address. It is the
   deployer's configuration, never the user's consent: Hearth still asks before anything is sent.

   It holds exactly what the app could already be given by hand, and nothing more. Never an OpenAI
   key — the key lives on the proxy, and a value shaped like one is refused here. An access code
   inside a build can be read by anyone who has that build, so a build made with this file is for
   your own devices, never one to hand out. */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

export const LOCAL_CONFIG_FILE = 'hearth.local.json';
export const BUILD_SCRIPT_FILE = 'hearth-build.js';

/* The same rules the app applies when an address is set on the device
   (`hearth-agent-bridge.js` › configure): https, or plain http to this machine's own loopback. */
const acceptableEndpoint = value => /^https:\/\/[a-z0-9.-]+(?::\d{1,5})?(?:[/?#]\S*)?$/i.test(value)
  || /^http:\/\/(?:127\.0\.0\.1|localhost)(?::\d{1,5})?(?:[/?#]\S*)?$/i.test(value);
const acceptableAccessCode = value => /^[\x21-\x7e]{1,200}$/.test(value);
const looksLikeOpenAIKey = value => /\bsk-[A-Za-z0-9_-]{8,}/.test(value);

/* The file, checked, or null when there is none. A file that is there and wrong stops the build:
   a phone that silently could not think would be found only on the phone. */
export async function readDevelopmentConfig(root) {
  let text;
  try { text = await readFile(join(root, LOCAL_CONFIG_FILE), 'utf8'); }
  catch (error) {
    if (error?.code === 'ENOENT') return null;
    throw error;
  }
  if (looksLikeOpenAIKey(text)) {
    throw new Error(`${LOCAL_CONFIG_FILE} contains something shaped like an OpenAI key. The key belongs on the proxy, never in the app. Nothing was built.`);
  }
  let parsed;
  try { parsed = JSON.parse(text); }
  catch (error) { throw new Error(`${LOCAL_CONFIG_FILE} is not valid JSON. Nothing was built.`); }

  const endpoint = String(parsed?.intelligence?.endpoint || '').trim();
  const accessCode = String(parsed?.intelligence?.accessCode || '').trim();
  if (!acceptableEndpoint(endpoint)) {
    throw new Error(`${LOCAL_CONFIG_FILE}: intelligence.endpoint must be an https:// address, or http:// to 127.0.0.1 or localhost. Nothing was built.`);
  }
  if (accessCode && !acceptableAccessCode(accessCode)) {
    throw new Error(`${LOCAL_CONFIG_FILE}: intelligence.accessCode has a space or a character Hearth can’t send. Nothing was built.`);
  }
  return Object.freeze({ intelligence: Object.freeze({ endpoint, accessCode }) });
}

/* The script the page loads before any of its own: one frozen global, `window.HearthBuild`. */
export function developmentBuildScript(config) {
  const intelligence = { endpoint: config.intelligence.endpoint, accessCode: config.intelligence.accessCode };
  return [
    `/* Written by \`npm run cap:sync\` from ${LOCAL_CONFIG_FILE}. A development build, for your own devices. */`,
    `window.HearthBuild = Object.freeze({ development: true, intelligence: Object.freeze(${JSON.stringify(intelligence)}) });`,
    ''
  ].join('\n');
}

/* One line for the terminal: the host and whether a code is included — never the code. */
export function describeDevelopmentConfig(config) {
  const host = (config.intelligence.endpoint.match(/^[a-z]+:\/\/([^/?#]+)/i) || [])[1] || config.intelligence.endpoint;
  return `Development build: Hearth will think at ${host}${config.intelligence.accessCode ? ', with its access code' : ', without an access code'}. For your own devices only.`;
}
