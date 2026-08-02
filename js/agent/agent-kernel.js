(function installAgentKernel(root, factory) {
  const api = factory();
  if (root) root.HearthAgentKernel = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function agentKernelFactory() {
  'use strict';

  const POLICIES = Object.freeze({
    READ: 'read',
    LOCAL_REVERSIBLE: 'local_reversible',
    CONFIRMATION_REQUIRED: 'confirmation_required',
    FORBIDDEN: 'forbidden'
  });
  const POLICY_VALUES = new Set(Object.values(POLICIES));
  const SCHEMA_KEYS = new Set([
    'type', 'properties', 'required', 'additionalProperties', 'items', 'enum', 'const',
    'minLength', 'maxLength', 'minimum', 'maximum', 'minItems', 'maxItems', 'pattern'
  ]);

  function isPlainObject(value) {
    if (!value || typeof value !== 'object') return false;
    const prototype = Object.getPrototypeOf(value);
    if (prototype === null || prototype === Object.prototype) return true;
    return Object.prototype.toString.call(value) === '[object Object]'
      && typeof prototype.constructor === 'function'
      && prototype.constructor.name === 'Object';
  }

  function jsonClone(value, label = 'value') {
    const seen = new Set();
    const encoded = JSON.stringify(value, function safeJson(key, item) {
      if (typeof item === 'function' || typeof item === 'symbol' || typeof item === 'bigint') {
        throw new TypeError(`${label} must contain only JSON values`);
      }
      if (item && typeof item === 'object') {
        if (seen.has(item)) throw new TypeError(`${label} must not contain circular references`);
        seen.add(item);
      }
      return item;
    });
    if (encoded === undefined) throw new TypeError(`${label} must be JSON serializable`);
    return JSON.parse(encoded);
  }

  function stableStringify(value) {
    if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
    if (value && typeof value === 'object') {
      return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(',')}}`;
    }
    return JSON.stringify(value);
  }

  function validateSchemaDefinition(schema, path = '$') {
    if (!isPlainObject(schema)) throw new TypeError(`${path} must be a schema object`);
    for (const key of Object.keys(schema)) {
      if (!SCHEMA_KEYS.has(key)) throw new TypeError(`${path}.${key} is not supported`);
    }
    const supportedTypes = new Set(['object', 'array', 'string', 'number', 'integer', 'boolean', 'null']);
    if (typeof schema.type !== 'string' || !supportedTypes.has(schema.type)) {
      throw new TypeError(`${path}.type must be one supported JSON type`);
    }
    if ('enum' in schema && (!Array.isArray(schema.enum) || schema.enum.length === 0)) {
      throw new TypeError(`${path}.enum must be a non-empty array`);
    }
    if (schema.type === 'object') {
      if ('properties' in schema && !isPlainObject(schema.properties)) throw new TypeError(`${path}.properties must be an object`);
      if ('required' in schema && (!Array.isArray(schema.required) || schema.required.some(key => typeof key !== 'string'))) {
        throw new TypeError(`${path}.required must contain property names`);
      }
      if ('additionalProperties' in schema && schema.additionalProperties !== false) {
        throw new TypeError(`${path}.additionalProperties must be false`);
      }
      for (const [key, child] of Object.entries(schema.properties || {})) validateSchemaDefinition(child, `${path}.properties.${key}`);
      for (const required of schema.required || []) {
        if (!Object.prototype.hasOwnProperty.call(schema.properties || {}, required)) {
          throw new TypeError(`${path}.required references unknown property ${required}`);
        }
      }
    }
    if (schema.type === 'array') {
      if (!schema.items) throw new TypeError(`${path}.items is required for arrays`);
      validateSchemaDefinition(schema.items, `${path}.items`);
    }
    if ('pattern' in schema) {
      if (typeof schema.pattern !== 'string') throw new TypeError(`${path}.pattern must be a string`);
      try { new RegExp(schema.pattern); } catch { throw new TypeError(`${path}.pattern must be a valid regular expression`); }
    }
    for (const key of ['minLength', 'maxLength', 'minItems', 'maxItems']) {
      if (key in schema && (!Number.isInteger(schema[key]) || schema[key] < 0)) throw new TypeError(`${path}.${key} must be a non-negative integer`);
    }
    for (const key of ['minimum', 'maximum']) {
      if (key in schema && (typeof schema[key] !== 'number' || !Number.isFinite(schema[key]))) throw new TypeError(`${path}.${key} must be finite`);
    }
    return schema;
  }

  function validateJson(schema, value, path = '$') {
    const errors = [];
    function visit(node, candidate, at) {
      const matches = node.type === 'null' ? candidate === null
        : node.type === 'array' ? Array.isArray(candidate)
        : node.type === 'object' ? isPlainObject(candidate)
        : node.type === 'integer' ? Number.isInteger(candidate)
        : node.type === 'number' ? typeof candidate === 'number' && Number.isFinite(candidate)
        : typeof candidate === node.type;
      if (!matches) {
        errors.push(`${at} must be ${node.type}`);
        return;
      }
      if ('const' in node && stableStringify(candidate) !== stableStringify(node.const)) errors.push(`${at} must equal the allowed constant`);
      if (node.enum && !node.enum.some(item => stableStringify(item) === stableStringify(candidate))) errors.push(`${at} must be an allowed value`);
      if (node.type === 'object') {
        for (const key of node.required || []) if (!Object.prototype.hasOwnProperty.call(candidate, key)) errors.push(`${at}.${key} is required`);
        for (const key of Object.keys(candidate)) {
          if (!Object.prototype.hasOwnProperty.call(node.properties || {}, key)) {
            if (node.additionalProperties === false || node.additionalProperties === undefined) errors.push(`${at}.${key} is not allowed`);
          } else visit(node.properties[key], candidate[key], `${at}.${key}`);
        }
      } else if (node.type === 'array') {
        if ('minItems' in node && candidate.length < node.minItems) errors.push(`${at} must contain at least ${node.minItems} items`);
        if ('maxItems' in node && candidate.length > node.maxItems) errors.push(`${at} must contain at most ${node.maxItems} items`);
        candidate.forEach((item, index) => visit(node.items, item, `${at}[${index}]`));
      } else if (node.type === 'string') {
        if ('minLength' in node && candidate.length < node.minLength) errors.push(`${at} is too short`);
        if ('maxLength' in node && candidate.length > node.maxLength) errors.push(`${at} is too long`);
        if (node.pattern && !(new RegExp(node.pattern)).test(candidate)) errors.push(`${at} has an invalid format`);
      } else if (node.type === 'number' || node.type === 'integer') {
        if ('minimum' in node && candidate < node.minimum) errors.push(`${at} must be at least ${node.minimum}`);
        if ('maximum' in node && candidate > node.maximum) errors.push(`${at} must be at most ${node.maximum}`);
      }
    }
    visit(schema, value, path);
    return { valid: errors.length === 0, errors };
  }

  function createContextProviderRegistry({ maxBytes = 32768, onError = null } = {}) {
    const providers = new Map();
    const listeners = new Set();
    let revision = 0;
    let providerValues = {};
    let fingerprint = stableStringify(providerValues);
    let refreshQueue = Promise.resolve();

    function snapshot() {
      return Object.freeze({ revision, providers: jsonClone(providerValues, 'context') });
    }

    function publish(nextValues, { force = false, reason = 'refresh' } = {}) {
      const clean = jsonClone(nextValues, 'context');
      const encoded = stableStringify(clean);
      if (encoded.length > maxBytes) throw new RangeError(`context exceeds ${maxBytes} bytes`);
      if (!force && encoded === fingerprint) return snapshot();
      providerValues = clean;
      fingerprint = encoded;
      revision += 1;
      const next = snapshot();
      for (const listener of [...listeners]) {
        try { listener(next, { reason }); } catch (error) { onError?.(error, { source: 'subscriber' }); }
      }
      return next;
    }

    async function collect(reason, force) {
      const next = {};
      for (const [name, record] of providers) {
        try { next[name] = await record.getContext(); }
        catch (error) {
          onError?.(error, { source: 'provider', provider: name });
          next[name] = null;
        }
      }
      return publish(next, { force, reason });
    }

    function refresh({ reason = 'refresh', force = false } = {}) {
      const task = refreshQueue.then(() => collect(reason, force));
      refreshQueue = task.catch(() => {});
      return task;
    }

    function requestRefresh(options) {
      refresh(options).catch(error => onError?.(error, { source: 'refresh' }));
    }

    function register(name, provider) {
      if (typeof name !== 'string' || !name.trim()) throw new TypeError('context provider name is required');
      if (providers.has(name)) throw new Error(`context provider already registered: ${name}`);
      const getContext = typeof provider === 'function' ? provider : provider?.getContext;
      if (typeof getContext !== 'function') throw new TypeError('context provider must be a function or expose getContext()');
      const record = { getContext: getContext.bind(provider), unsubscribe: null };
      providers.set(name, record);
      if (typeof provider?.subscribe === 'function') {
        const unsubscribe = provider.subscribe(() => requestRefresh({ reason: `provider:${name}` }));
        if (typeof unsubscribe === 'function') record.unsubscribe = unsubscribe;
      }
      let active = true;
      return function unregister() {
        if (!active) return false;
        active = false;
        record.unsubscribe?.();
        providers.delete(name);
        requestRefresh({ reason: `unregister:${name}`, force: true });
        return true;
      };
    }

    function subscribe(listener, { emitCurrent = false } = {}) {
      if (typeof listener !== 'function') throw new TypeError('context subscriber must be a function');
      listeners.add(listener);
      if (emitCurrent) listener(snapshot(), { reason: 'subscribe' });
      return () => listeners.delete(listener);
    }

    return Object.freeze({
      register,
      refresh,
      subscribe,
      getSnapshot: snapshot,
      getRevision: () => revision
    });
  }

  function defaultToken() {
    const cryptoObject = typeof globalThis !== 'undefined' ? globalThis.crypto : null;
    if (cryptoObject?.randomUUID) return cryptoObject.randomUUID();
    if (cryptoObject?.getRandomValues) {
      const bytes = new Uint8Array(24);
      cryptoObject.getRandomValues(bytes);
      return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
    }
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
  }

  function createToolRegistry({
    getRevision = () => 0,
    now = () => Date.now(),
    createToken = defaultToken,
    confirmationTtlMs = 120000
  } = {}) {
    const tools = new Map();
    const pending = new Map();
    const consumed = new Map();
    const rollbacks = new Map();
    let actionQueue = Promise.resolve();

    function serialized(task) {
      const run = actionQueue.then(task, task);
      actionQueue = run.catch(() => {});
      return run;
    }

    function prune() {
      const time = now();
      for (const [token, record] of pending) if (record.expiresAt <= time) pending.delete(token);
      for (const [token, expiresAt] of consumed) if (expiresAt <= time) consumed.delete(token);
      for (const [token, record] of rollbacks) if (record.expiresAt <= time) rollbacks.delete(token);
    }

    function unusedToken() {
      for (let attempt = 0; attempt < 8; attempt += 1) {
        const token = String(createToken() || '');
        if (token && !pending.has(token) && !consumed.has(token) && !rollbacks.has(token)) return token;
      }
      throw new Error('could not create a unique action token');
    }

    function register(definition) {
      const { name, description = '', inputSchema, policy, handler, rollback = null } = definition || {};
      if (typeof name !== 'string' || !/^[A-Za-z][A-Za-z0-9_.-]*$/.test(name)) throw new TypeError('tool name is invalid');
      if (tools.has(name)) throw new Error(`tool already registered: ${name}`);
      if (!POLICY_VALUES.has(policy)) throw new TypeError(`tool policy is invalid: ${policy}`);
      validateSchemaDefinition(inputSchema);
      if (policy !== POLICIES.FORBIDDEN && typeof handler !== 'function') throw new TypeError('tool handler is required');
      if (rollback !== null && typeof rollback !== 'function') throw new TypeError('rollback must be a function');
      const record = Object.freeze({ name, description: String(description), inputSchema: jsonClone(inputSchema, 'schema'), policy, handler, rollback });
      tools.set(name, record);
      return () => tools.delete(name);
    }

    function listTools() {
      return [...tools.values()].map(tool => ({
        name: tool.name,
        description: tool.description,
        inputSchema: jsonClone(tool.inputSchema, 'schema'),
        policy: tool.policy
      }));
    }

    function staleResult(requestedRevision) {
      const currentRevision = getRevision();
      if (!Number.isInteger(requestedRevision) || requestedRevision !== currentRevision) {
        return { ok: false, status: 'stale_context', requestedRevision: requestedRevision ?? null, currentRevision };
      }
      return null;
    }

    function normalizeCall(call, sessionId) {
      if (!sessionId) return { error: { ok: false, status: 'invalid_session' } };
      const tool = tools.get(String(call?.name || ''));
      if (!tool) return { error: { ok: false, status: 'unknown_tool' } };
      let args;
      try { args = jsonClone(call?.arguments ?? {}, 'tool arguments'); }
      catch (error) { return { error: { ok: false, status: 'invalid_arguments', errors: [error.message] } }; }
      const validation = validateJson(tool.inputSchema, args);
      if (!validation.valid) return { error: { ok: false, status: 'invalid_arguments', errors: validation.errors } };
      const stale = staleResult(call?.contextRevision);
      if (stale) return { error: stale };
      return { tool, args, callId: call?.id == null ? null : String(call.id), sessionId: String(sessionId), revision: call.contextRevision };
    }

    async function invoke(record) {
      const execution = Object.freeze({
        sessionId: record.sessionId,
        contextRevision: record.revision,
        callId: record.callId,
        toolName: record.tool.name
      });
      try {
        const raw = await record.tool.handler(record.args, execution);
        let value = raw;
        let rollbackHook = record.tool.rollback;
        if (isPlainObject(raw) && typeof raw.rollback === 'function') {
          rollbackHook = raw.rollback;
          value = Object.prototype.hasOwnProperty.call(raw, 'value') ? raw.value : null;
        }
        const result = { ok: true, status: 'completed', value: jsonClone(value ?? null, 'tool result') };
        if (record.tool.policy === POLICIES.LOCAL_REVERSIBLE && rollbackHook) {
          const rollbackToken = unusedToken();
          rollbacks.set(rollbackToken, {
            hook: rollbackHook,
            sessionId: record.sessionId,
            revision: getRevision(),
            expiresAt: now() + confirmationTtlMs
          });
          result.rollbackToken = rollbackToken;
        }
        return result;
      } catch (error) {
        return { ok: false, status: 'tool_error', message: String(error?.message || 'Tool action failed') };
      }
    }

    function execute(call, { sessionId } = {}) {
      return serialized(async () => {
        prune();
        const record = normalizeCall(call, sessionId);
        if (record.error) return record.error;
        if (record.tool.policy === POLICIES.FORBIDDEN) return { ok: false, status: 'forbidden' };
        if (record.tool.policy === POLICIES.CONFIRMATION_REQUIRED) {
          const confirmationToken = unusedToken();
          const expiresAt = now() + confirmationTtlMs;
          pending.set(confirmationToken, {
            ...record,
            argumentsFingerprint: stableStringify(record.args),
            expiresAt
          });
          return {
            ok: false,
            status: 'confirmation_required',
            confirmationToken,
            expiresAt,
            tool: record.tool.name,
            callId: record.callId,
            contextRevision: record.revision
          };
        }
        return invoke(record);
      });
    }

    const confirmationController = Object.freeze({
      approve(confirmationToken, { sessionId } = {}) {
        return serialized(async () => {
          prune();
          const token = String(confirmationToken || '');
          if (consumed.has(token)) return { ok: false, status: 'confirmation_replayed' };
          const record = pending.get(token);
          if (!record) return { ok: false, status: 'confirmation_invalid_or_expired' };
          if (record.sessionId !== String(sessionId || '')) return { ok: false, status: 'confirmation_session_mismatch' };
          if (stableStringify(record.args) !== record.argumentsFingerprint) return { ok: false, status: 'confirmation_invalid' };
          const stale = staleResult(record.revision);
          pending.delete(token);
          consumed.set(token, now() + confirmationTtlMs);
          if (stale) return stale;
          const result = await invoke(record);
          return { ...result, callId: record.callId, tool: record.tool.name };
        });
      },
      reject(confirmationToken, { sessionId } = {}) {
        return serialized(() => {
          prune();
          const token = String(confirmationToken || '');
          if (consumed.has(token)) return { ok: false, status: 'confirmation_replayed' };
          const record = pending.get(token);
          if (!record) return { ok: false, status: 'confirmation_invalid_or_expired' };
          if (record.sessionId !== String(sessionId || '')) return { ok: false, status: 'confirmation_session_mismatch' };
          pending.delete(token);
          consumed.set(token, now() + confirmationTtlMs);
          return { ok: true, status: 'confirmation_rejected', tool: record.tool.name, callId: record.callId };
        });
      }
    });

    function rollback(rollbackToken, { sessionId, contextRevision } = {}) {
      return serialized(async () => {
        prune();
        const token = String(rollbackToken || '');
        const record = rollbacks.get(token);
        if (!record) return { ok: false, status: 'rollback_invalid_or_expired' };
        if (record.sessionId !== String(sessionId || '')) return { ok: false, status: 'rollback_session_mismatch' };
        const stale = staleResult(contextRevision);
        if (stale) return stale;
        rollbacks.delete(token);
        try {
          const value = await record.hook({ sessionId: record.sessionId, contextRevision });
          return { ok: true, status: 'rolled_back', value: jsonClone(value ?? null, 'rollback result') };
        } catch (error) {
          return { ok: false, status: 'rollback_error', message: String(error?.message || 'Rollback failed') };
        }
      });
    }

    return Object.freeze({ register, listTools, describe: listTools, execute, rollback, confirmationController });
  }

  function createAgentKernel(options = {}) {
    const context = options.context || createContextProviderRegistry(options.contextOptions);
    const directToolOptions = {};
    for (const key of ['now', 'createToken', 'confirmationTtlMs']) {
      if (Object.prototype.hasOwnProperty.call(options, key)) directToolOptions[key] = options[key];
    }
    const tools = options.tools || createToolRegistry({
      ...directToolOptions,
      ...options.toolOptions,
      getRevision: () => context.getRevision()
    });
    return Object.freeze({ context, tools, actions: tools, confirmations: tools.confirmationController });
  }

  return Object.freeze({
    POLICIES,
    createAgentKernel,
    createContextProviderRegistry,
    createToolRegistry,
    validateJson,
    validateSchemaDefinition
  });
});
