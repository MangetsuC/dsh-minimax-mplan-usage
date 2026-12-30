import test from 'node:test'
import assert from 'node:assert/strict'

import { apply } from '../index.js'

const SAMPLE = {
  model_remains: [{
    model_name: 'general',
    current_interval_used_percent: '8%',
    current_interval_total_percent: '100%',
    current_interval_status: 1,
    end_time: 1796731215319,
    current_weekly_used_percent: '19%',
    current_weekly_total_percent: '100%',
    current_weekly_status: 1,
    weekly_end_time: 1797274352477,
  }],
  base_resp: { status_code: 0, status_msg: 'success' },
}

function makeHarness(options = {}) {
  const routes = new Map()
  const listeners = new Map()
  const disposers = []
  const fetches = []
  const originalFetch = globalThis.fetch
  let credentialRefSeen = null
  const settingsDescribeCalls = []
  const resolvableRefs = new Set(options.resolvableRefs ?? ['MINIMAX_CN_API_KEY'])

  const ctx = {
    webServer: {
      register(route) {
        routes.set(route.path, route)
        return () => {
          routes.delete(route.path)
        }
      },
    },
    llm: {
      listConfigurableProviders() {
        return [{
          provider: 'minimax-cn',
          settingsNs: 'llm-pi-ai',
          settingsPath: ['providers', 'minimax-cn'],
          nativeAuth: { env: ['MINIMAX_CN_API_KEY'] },
        }]
      },
    },
    get(name) {
      if (name === 'credentials') {
        return {
          resolve(ref) {
            credentialRefSeen = ref
            return Promise.resolve(resolvableRefs.has(ref)
              ? { value: 'test-subscription-key', source: 'test' }
              : undefined)
          },
        }
      }
      if (name === 'agentDefaultModel') {
        return { currentSelection: () => ({ provider: 'minimax-cn', model: 'MiniMax-M2.7' }) }
      }
      if (name === 'settings') {
        return {
          describe(describeOptions) {
            settingsDescribeCalls.push(describeOptions)
            return [{
              ns: 'llm-pi-ai',
              value: {
                providers: {
                  'minimax-cn': options.configuredRef === undefined
                    ? {}
                    : { apiKeyEnv: options.configuredRef },
                },
              },
            }]
          },
        }
      }
      return undefined
    },
    on(event, listener) {
      const entries = listeners.get(event) ?? []
      entries.push(listener)
      listeners.set(event, entries)
      return () => {
        const index = entries.indexOf(listener)
        if (index !== -1) entries.splice(index, 1)
      }
    },
    effect(callback) {
      const disposable = callback()
      if (typeof disposable === 'function') disposers.push(disposable)
      return disposable
    },
  }

  globalThis.fetch = async (url, init) => {
    fetches.push({
      url: String(url),
      method: init?.method,
      authorization: init?.headers?.authorization,
      redirect: init?.redirect,
    })
    return new Response(JSON.stringify(SAMPLE), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })
  }

  apply(ctx)

  return {
    ctx,
    routes,
    listeners,
    fetches,
    settingsDescribeCalls,
    credentialRefSeen: () => credentialRefSeen,
    async call(path, method = 'GET', url = path) {
      const route = routes.get(path)
      assert.ok(route, `route ${path} registered`)
      let body = ''
      let statusCode = 0
      const headers = {}
      const res = {
        destroyed: false,
        writableEnded: false,
        writeHead(status, values = {}) {
          statusCode = status
          Object.assign(headers, values)
          return this
        },
        write(chunk) {
          body += String(chunk)
          return true
        },
        end(chunk) {
          if (chunk !== undefined) body += String(chunk)
          this.writableEnded = true
        },
        flushHeaders() {},
        on() {},
      }
      await route.handler({ method, url }, res)
      return {
        status: statusCode,
        headers,
        get body() {
          return body
        },
        res,
      }
    },
    async state() {
      const response = await this.call('/__dsh-minimax-usage/state')
      return JSON.parse(response.body)
    },
    async cleanup() {
      for (const dispose of disposers.reverse()) {
        try {
          await dispose()
        } catch {
          // A fake route/test has nothing more to clean.
        }
      }
      globalThis.fetch = originalFetch
    },
  }
}

async function waitFor(predicate, timeoutMs = 500) {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    if (await predicate()) return
    if (Date.now() > deadline) throw new Error('timed out waiting for test state')
    await new Promise(resolve => setTimeout(resolve, 5))
  }
}

test('host plugin moves from empty state to quota data through the no-data route', async () => {
  const harness = makeHarness()
  try {
    const initial = await harness.state()
    assert.equal(initial.snapshot, null)
    assert.equal(initial.defaultProvider, 'minimax-cn')
    assert.equal(harness.fetches.length, 0)

    const accepted = await harness.call(
      '/__dsh-minimax-usage/refresh',
      'POST',
      '/__dsh-minimax-usage/refresh?reason=no-data',
    )
    assert.equal(accepted.status, 202)

    await waitFor(async () => (await harness.state()).snapshot !== null)
    const state = await harness.state()
    assert.equal(state.snapshot.weekly.remainingPercent, 81)
    assert.equal(state.loading, false)
    assert.equal(harness.fetches.length, 1)
    assert.equal(harness.credentialRefSeen(), 'MINIMAX_CN_API_KEY')
    assert.equal(harness.fetches[0].url, 'https://api.minimax.cn/backend/account/token_plan/remains_percent')
    assert.equal(harness.fetches[0].method, 'GET')
    assert.equal(harness.fetches[0].authorization, 'Bearer test-subscription-key')
    assert.equal(harness.fetches[0].redirect, 'error')

    const duplicateAuto = await harness.call(
      '/__dsh-minimax-usage/refresh',
      'POST',
      '/__dsh-minimax-usage/refresh?reason=no-data',
    )
    assert.equal(duplicateAuto.status, 202)
    await new Promise(resolve => setTimeout(resolve, 20))
    assert.equal(harness.fetches.length, 1)
  } finally {
    await harness.cleanup()
  }
})

test('host plugin requests quota only after a minimax stream settles', async () => {
  const harness = makeHarness()
  try {
    await harness.call(
      '/__dsh-minimax-usage/refresh',
      'POST',
      '/__dsh-minimax-usage/refresh?reason=no-data',
    )
    await waitFor(async () => (await harness.state()).snapshot !== null)
    const callsBefore = harness.fetches.length
    const listener = harness.listeners.get('llm/stream')[0]
    assert.equal(typeof listener, 'function')

    let released = false
    const chunks = []
    const stream = listener(
      { provider: 'minimax-cn' },
      () => (async function* source() {
        try {
          yield { type: 'text-delta', text: 'a' }
          yield { type: 'text-delta', text: 'b' }
        } finally {
          released = true
        }
      })(),
    )
    // Creating the wrapper must not trigger a request; only settlement does.
    assert.equal(harness.fetches.length, callsBefore)
    for await (const chunk of stream) chunks.push(chunk)
    assert.equal(chunks.length, 2)
    assert.equal(released, true)

    const state = await harness.state()
    assert.equal(harness.fetches.length, callsBefore)
    assert.equal(state.pending, true)
    assert.equal(typeof state.pendingRemainingMs, 'number')
    assert.ok(state.pendingRemainingMs > 0)
    assert.ok(state.pendingRemainingMs <= 60_000)
  } finally {
    await harness.cleanup()
  }
})

test('host plugin reads the minimax-cn credential reference from live settings', async () => {
  const harness = makeHarness({
    configuredRef: 'CUSTOM_MINIMAX_KEY',
    resolvableRefs: ['CUSTOM_MINIMAX_KEY'],
  })
  try {
    await harness.call(
      '/__dsh-minimax-usage/refresh',
      'POST',
      '/__dsh-minimax-usage/refresh?reason=no-data',
    )
    await waitFor(async () => (await harness.state()).snapshot !== null)
    assert.equal(harness.credentialRefSeen(), 'CUSTOM_MINIMAX_KEY')
    assert.equal(harness.fetches[0].authorization, 'Bearer test-subscription-key')
    assert.equal(harness.settingsDescribeCalls.length, 1)
    assert.equal(harness.settingsDescribeCalls[0].redactSecrets, true)
  } finally {
    await harness.cleanup()
  }
})

test('host plugin streams the pending countdown to connected clients', async () => {
  const harness = makeHarness()
  try {
    const events = await harness.call('/__dsh-minimax-usage/events')
    assert.equal(events.status, 200)
    assert.match(events.headers['content-type'], /^text\/event-stream/)
    assert.match(events.body, /"snapshot":null/)

    await harness.call(
      '/__dsh-minimax-usage/refresh',
      'POST',
      '/__dsh-minimax-usage/refresh?reason=no-data',
    )
    const lastFrame = () => {
      const frames = events.body
        .split('\n\n')
        .filter(frame => frame.startsWith('data: '))
      return JSON.parse(frames.at(-1).slice('data: '.length))
    }
    await waitFor(async () => lastFrame().snapshot !== null)

    await harness.call(
      '/__dsh-minimax-usage/refresh',
      'POST',
      '/__dsh-minimax-usage/refresh?reason=click',
    )
    await waitFor(async () => lastFrame().pending === true)
    const frame = lastFrame()
    assert.equal(typeof frame.pendingRemainingMs, 'number')
    assert.ok(frame.pendingRemainingMs > 0)
    assert.ok(frame.pendingRemainingMs <= 60_000)
  } finally {
    await harness.cleanup()
  }
})

test('host plugin ignores streams for other providers', async () => {
  const harness = makeHarness()
  try {
    const listener = harness.listeners.get('llm/stream')[0]
    const stream = listener(
      { provider: 'deepseek' },
      () => (async function* source() {
        yield { type: 'text-delta', text: 'a' }
      })(),
    )
    for await (const chunk of stream) assert.equal(chunk.type, 'text-delta')
    await new Promise(resolve => setTimeout(resolve, 20))
    const state = await harness.state()
    assert.equal(state.pending, false)
    assert.equal(state.loading, false)
    assert.equal(harness.fetches.length, 0)
  } finally {
    await harness.cleanup()
  }
})
