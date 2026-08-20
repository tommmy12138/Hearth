(function installRealtimeAgent(root, factory) {
  const api = factory();
  if (root) root.HearthRealtimeAgent = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function realtimeAgentFactory() {
  'use strict';

  const STATES = Object.freeze({
    DISABLED: 'disabled',
    IDLE: 'idle',
    CONNECTING: 'connecting',
    LISTENING: 'listening',
    THINKING: 'thinking',
    SPEAKING: 'speaking',
    AWAITING_CONFIRMATION: 'awaiting_confirmation',
    INTERRUPTED: 'interrupted',
    STOPPING: 'stopping',
    ERROR: 'error'
  });
  const LIVE_STATES = new Set([
    STATES.LISTENING,
    STATES.THINKING,
    STATES.SPEAKING,
    STATES.AWAITING_CONFIRMATION,
    STATES.INTERRUPTED
  ]);

  function defaultSessionId() {
    const cryptoObject = typeof globalThis !== 'undefined' ? globalThis.crypto : null;
    if (cryptoObject?.randomUUID) return cryptoObject.randomUUID();
    return `hearth-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  }

  function createRealtimeSessionCoordinator({
    context,
    actions,
    tools,
    transport = null,
    getTransport = null,
    presentation = null,
    /* A string, or a function returning one — resolved at connect, so a Hearth renamed
       after this coordinator was built is named in the next session. It cannot be resolved
       any later than that: the transport is handed its instruction when the session opens
       and has no way to be given a new one mid-conversation. That is the transport's limit,
       recorded rather than papered over. */
    instructions = '',
    createSessionId = defaultSessionId,
    schedule = fn => Promise.resolve().then(fn),
    onError = null
  } = {}) {
    const toolRegistry = actions || tools;
    const listeners = new Set();
    const canResolveTransport = !!transport || typeof getTransport === 'function';
    let state = canResolveTransport ? STATES.IDLE : STATES.DISABLED;
    let sessionId = null;
    let connection = null;
    let startPromise = null;
    let stopPromise = null;
    let unsubscribeContext = null;
    let sentRevision = -1;
    let contextRefreshScheduled = false;
    let sendQueue = Promise.resolve();
    let generation = 0;

    /* Never throws into a connect. A persona that cannot be read is a reason to speak
       without the user's name, not a reason to refuse to open the session. */
    function resolveInstructions() {
      if (typeof instructions !== 'function') return String(instructions || '');
      try { return String(instructions() || ''); }
      catch (error) { return ''; }
    }

    function status() {
      return Object.freeze({ state, sessionId, available: state !== STATES.DISABLED });
    }

    function sessionIsLive() {
      return LIVE_STATES.has(state);
    }

    function emitState(next, detail = null) {
      state = next;
      const current = status();
      try { presentation?.setAgentState?.(next, current); } catch (error) { onError?.(error, { source: 'presentation' }); }
      for (const listener of [...listeners]) {
        try { listener(current, detail); } catch (error) { onError?.(error, { source: 'subscriber' }); }
      }
    }

    function subscribe(listener, { emitCurrent = false } = {}) {
      if (typeof listener !== 'function') throw new TypeError('session subscriber must be a function');
      listeners.add(listener);
      if (emitCurrent) listener(status(), null);
      return () => listeners.delete(listener);
    }

    function getSnapshot() {
      if (typeof context?.getSnapshot === 'function') return context.getSnapshot();
      if (typeof context?.snapshot === 'function') return context.snapshot();
      return { revision: 0, providers: {} };
    }

    async function refreshContext(reason, force = false) {
      if (typeof context?.refresh === 'function') return context.refresh({ reason, force });
      if (typeof context?.notify === 'function') return context.notify(reason);
      return getSnapshot();
    }

    function describeTools() {
      if (typeof toolRegistry?.listTools === 'function') return toolRegistry.listTools();
      if (typeof toolRegistry?.describe === 'function') return toolRegistry.describe();
      return [];
    }

    function send(message) {
      if (!connection || state === STATES.DISABLED || state === STATES.IDLE) return Promise.resolve(false);
      const activeConnection = connection;
      const task = sendQueue.then(async () => {
        if (activeConnection !== connection) return false;
        if (typeof activeConnection.send === 'function') await activeConnection.send(message);
        else if (typeof transport?.send === 'function') await transport.send(message);
        else return false;
        return true;
      });
      sendQueue = task.catch(error => {
        onError?.(error, { source: 'transport-send' });
      });
      return task;
    }

    async function sendContext(snapshot = getSnapshot(), { force = false } = {}) {
      if (!snapshot || !Number.isInteger(snapshot.revision)) return false;
      if (!force && snapshot.revision === sentRevision) return false;
      const delivered = await send({ type: 'context.update', context: snapshot });
      if (delivered) sentRevision = snapshot.revision;
      return delivered;
    }

    function queueContextRefresh() {
      if (contextRefreshScheduled || !sessionIsLive()) return;
      contextRefreshScheduled = true;
      schedule(async () => {
        contextRefreshScheduled = false;
        if (!sessionIsLive()) return;
        try { await sendContext(getSnapshot()); }
        catch (error) { onError?.(error, { source: 'context-update' }); }
      });
    }

    async function sendToolResult(callId, result) {
      const delivered = await send({ type: 'tool.result', callId: callId == null ? null : String(callId), result });
      if (delivered && result?.status === 'confirmation_required') emitState(STATES.AWAITING_CONFIRMATION, { callId: callId == null ? null : String(callId) });
      return delivered;
    }

    async function failActiveSession(error, metadata = {}) {
      ++generation;
      const activeConnection = connection;
      connection = null;
      unsubscribeContext?.();
      unsubscribeContext = null;
      contextRefreshScheduled = false;
      sessionId = null;
      sentRevision = -1;
      onError?.(error, metadata);
      emitState(STATES.ERROR, metadata);
      try { await activeConnection?.close?.(); }
      catch (closeError) { onError?.(closeError, { source: 'transport-close-after-error' }); }
    }

    async function handleToolCall(event, activeGeneration) {
      if (activeGeneration !== generation || !sessionIsLive()) return;
      const callId = event?.callId ?? event?.id ?? null;
      let args = event?.arguments ?? event?.args ?? {};
      if (typeof args === 'string') {
        try { args = JSON.parse(args); }
        catch {
          await sendToolResult(callId, { ok: false, status: 'invalid_arguments', errors: ['arguments must be valid JSON'] });
          return;
        }
      }
      if (typeof toolRegistry?.execute !== 'function') {
        await sendToolResult(callId, { ok: false, status: 'tools_unavailable' });
        return;
      }
      const result = await toolRegistry.execute({
        id: callId,
        name: event?.name,
        arguments: args,
        contextRevision: event?.contextRevision
      }, { sessionId });
      if (activeGeneration !== generation) return;
      await sendToolResult(callId, result);
      if (result?.ok && (result.status === 'completed' || result.status === 'rolled_back')) {
        const next = await refreshContext(`tool:${event?.name || 'unknown'}`);
        await sendContext(next);
        return;
      }
      /* A stale rejection has to come with the context that would not be stale.

         The kernel deliberately refuses a call whose `contextRevision` is not the current
         one: a model acting on a screen the user has already moved on from is exactly the
         class of mistake the revision exists to catch, and that gate stays. But the
         refusal used to be the end of it. Nothing pushed the newer context afterwards, so
         a model that fell one revision behind — which happens the first time the user
         touches anything mid-sentence — kept calling with the old number and kept being
         refused, with no way back except guessing to ask for context. The loop was open.

         Sending the current snapshot here closes it: the refusal and the correction arrive
         together, and the retry can succeed. `force` because the coordinator may believe
         this revision was already delivered, which is precisely the state that stranded
         the model in the first place. */
      if (result?.status === 'stale_context') {
        await sendContext(getSnapshot(), { force: true });
      }
    }

    async function handleTransportEvent(event, activeGeneration = generation) {
      if (!event || activeGeneration !== generation) return;
      const type = String(event.type || '');
      // Raw audio and transcript events are deliberately handled by the transport/presentation
      // boundary. The coordinator neither stores them nor republishes their contents.
      if (type === 'audio' || type === 'audio.delta' || type === 'transcript' || type === 'transcript.delta') return;
      if (type === 'tool.call' || type === 'tool_call') {
        await handleToolCall(event, activeGeneration);
      } else if (type === 'context.request' || type === 'context_request') {
        const next = await refreshContext('model-request');
        await sendContext(next, { force: true });
      } else if (type === 'session.ended' || type === 'session_ended') {
        await finishStop({ closeTransport: false });
      } else if (type === 'error') {
        const error = new Error('Realtime transport reported an error');
        await failActiveSession(error, { source: 'transport-event', code: event.code || null });
      } else {
        const requestedState = type === 'session.state' || type === 'session_state'
          ? String(event.state || '')
          : type;
        if (LIVE_STATES.has(requestedState)) emitState(requestedState);
      }
    }

    async function resolveTransport() {
      return typeof getTransport === 'function' ? getTransport() : transport;
    }

    async function start() {
      if (sessionIsLive()) return status();
      if (startPromise) return startPromise;
      if (stopPromise) await stopPromise;
      const activeGeneration = ++generation;
      startPromise = (async () => {
        let selectedTransport;
        try { selectedTransport = await resolveTransport(); }
        catch (error) {
          onError?.(error, { source: 'transport-resolution' });
          emitState(STATES.DISABLED);
          return status();
        }
        if (!selectedTransport || typeof selectedTransport.connect !== 'function') {
          emitState(STATES.DISABLED);
          return status();
        }
        transport = selectedTransport;
        sessionId = String(createSessionId());
        sentRevision = -1;
        emitState(STATES.CONNECTING);
        try {
          const currentContext = await refreshContext('session-start');
          const opened = await selectedTransport.connect({
            sessionId,
            instructions: resolveInstructions(),
            context: currentContext,
            tools: describeTools(),
            onEvent: event => { void handleTransportEvent(event, activeGeneration); }
          });
          if (activeGeneration !== generation) {
            await opened?.close?.();
            return status();
          }
          connection = opened || selectedTransport;
          if (!connection || typeof connection.send !== 'function') throw new Error('Realtime transport connection must expose send()');
          sentRevision = currentContext.revision;
          unsubscribeContext = context?.subscribe?.(() => queueContextRefresh()) || null;
          emitState(STATES.LISTENING);
          return status();
        } catch (error) {
          connection = null;
          sessionId = null;
          onError?.(error, { source: 'transport-connect' });
          emitState(STATES.ERROR);
          return status();
        }
      })();
      try { return await startPromise; }
      finally { startPromise = null; }
    }

    async function finishStop({ closeTransport = true } = {}) {
      if (stopPromise) return stopPromise;
      if (state === STATES.IDLE || state === STATES.DISABLED) return status();
      ++generation;
      emitState(STATES.STOPPING);
      const activeConnection = connection;
      connection = null;
      unsubscribeContext?.();
      unsubscribeContext = null;
      contextRefreshScheduled = false;
      stopPromise = (async () => {
        if (closeTransport) {
          try { await activeConnection?.close?.(); }
          catch (error) { onError?.(error, { source: 'transport-close' }); }
        }
        sessionId = null;
        sentRevision = -1;
        emitState(STATES.IDLE);
        return status();
      })();
      try { return await stopPromise; }
      finally { stopPromise = null; }
    }

    async function stop() {
      if (startPromise) await startPromise;
      return finishStop();
    }

    /* The user answered a held action. Tell the model what they said and hand back the
       context the outcome may have changed, then leave `awaiting_confirmation` — a session
       that stays in that state after the question has been answered is a session that has
       stopped listening. Called by the application, never by a transport event: approval
       comes from a person, not from the conversation. */
    async function reportConfirmation(result, callId = result?.callId ?? null) {
      if (!sessionIsLive()) return false;
      const delivered = await send({ type: 'tool.result', callId: callId == null ? null : String(callId), result });
      if (state === STATES.AWAITING_CONFIRMATION) emitState(STATES.LISTENING);
      if (result?.ok) {
        const next = await refreshContext(`confirmation:${result.tool || 'unknown'}`);
        await sendContext(next, { force: true });
      }
      return delivered;
    }

    return Object.freeze({
      start,
      stop,
      subscribe,
      getStatus: status,
      getSessionId: () => sessionId,
      refreshContext: async () => sendContext(await refreshContext('app-request'), { force: true }),
      sendToolResult,
      reportConfirmation,
      handleTransportEvent: event => handleTransportEvent(event, generation)
    });
  }

  return Object.freeze({ STATES, createRealtimeSessionCoordinator });
});
