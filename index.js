/**
 * Host half of the MiniMax M Plan quota plugin.
 *
 * The Host process owns the subscription key and performs every quota call.
 * The browser only receives non-secret quota state over authenticated same-origin
 * endpoints. Queries are request-completion, empty-data and click driven; there
 * is no periodic polling.
 */

import { randomUUID } from 'node:crypto'

import {
  assertResponseSize,
  DEFAULT_CREDENTIAL_REF,
  errorCodeForHttpStatus,
  MIN_REFRESH_INTERVAL_MS,
  parseQuotaResponse,
  QUOTA_ENDPOINT,
  QUOTA_REQUEST_TIMEOUT_MS,
  QuotaQueryError,
  RefreshScheduler,
  isCredentialRefName,
} from './lib/quota-core.js'

export const name = 'minimax-mplan-usage'
export const inject = ['webServer', 'llm']

const PROVIDER = 'minimax-cn'
const ROUTE_PREFIX = '/__dsh-minimax-usage'
const STATE_ROUTE = `${ROUTE_PREFIX}/state`
const EVENTS_ROUTE = `${ROUTE_PREFIX}/events`
const REFRESH_ROUTE = `${ROUTE_PREFIX}/refresh`
const HEARTBEAT_MS = 20_000
const API_KEY_PATTERN = /^[\x21-\x7e]+$/

const CONTENT_TYPE_JSON = 'application/json; charset=utf-8'
const CONTENT_TYPE_EVENTS = 'text/event-stream; charset=utf-8'

/** @param {import('node:http').IncomingMessage} req */
function methodOf(req) {
  return (req.method ?? 'GET').toUpperCase()
}

/**
 * @param {import('node:http').ServerResponse} res
 * @param {number} status
 * @param {unknown} body
 * @param {boolean} [headOnly]
 */
function respondJson(res, status, body, headOnly = false) {
  const payload = JSON.stringify(body)
  res.writeHead(status, {
    'content-type': CONTENT_TYPE_JSON,
    'cache-control': 'no-store',
    'content-length': String(Buffer.byteLength(payload)),
    'x-content-type-options': 'nosniff',
  })
  res.end(headOnly ? undefined : payload)
}

/** @param {import('node:http').ServerResponse} res */
function respondMethodNotAllowed(res) {
  res.writeHead(405, {
    allow: 'GET, HEAD, POST',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  })
  res.end()
}

/**
 * Wrap a model stream so the quota refresh is requested only after the stream
 * has settled. Chunks, errors and cancellation keep flowing unchanged.
 * @param {AsyncIterable<unknown>} stream
 * @param {() => void} onSettled
 * @returns {AsyncIterable<unknown>}
 */
function observeStreamSettlement(stream, onSettled) {
  return (async function* wrapped() {
    try {
      for await (const chunk of stream) yield chunk
    } finally {
      onSettled()
    }
  })()
}

/**
 * @param {unknown} cause
 * @returns {{ code: string, message: string, at: number }}
 */
function publicError(cause) {
  if (cause instanceof QuotaQueryError) {
    return { code: cause.code, message: cause.message, at: Date.now() }
  }
  return { code: 'unknown', message: 'M Plan quota query failed', at: Date.now() }
}

/**
 * @param {import('@deepseek-ai/cordis').Context} ctx
 */
export function apply(ctx) {
  const instanceId = randomUUID()
  const lifetime = new AbortController()
  const clients = new Set()
  let disposed = false
  let version = 0
  let snapshot = null
  let error = null
  let autoNoDataRequested = false

  const scheduler = new RefreshScheduler({
    intervalMs: MIN_REFRESH_INTERVAL_MS,
    execute: runQuery,
    onChange: () => publish(),
    onError: () => {
      // Query failures are represented in the public state. An unexpected
      // scheduler-level failure is deliberately not logged with request data.
      if (!disposed) publish()
    },
  })

  function currentDefaultProvider() {
    try {
      const selection = ctx.get('agentDefaultModel')?.currentSelection?.()
      return typeof selection?.provider === 'string' && selection.provider.length > 0
        ? selection.provider
        : null
    } catch {
      return null
    }
  }

  function buildState() {
    return {
      instanceId,
      version,
      defaultProvider: currentDefaultProvider(),
      snapshot,
      error,
      loading: scheduler.running,
      pending: scheduler.pending,
      pendingRemainingMs: scheduler.pendingDelayMs(),
    }
  }

  function publish() {
    if (disposed) return
    version += 1
    if (clients.size === 0) return
    const frame = `data: ${JSON.stringify(buildState())}\n\n`
    for (const client of clients) {
      if (client.res.destroyed || client.res.writableEnded) continue
      try {
        client.res.write(frame)
      } catch {
        // The response close handler owns removal from the set.
      }
    }
  }

  function resolveCredentialRef() {
    let entry
    try {
      entry = ctx.llm.listConfigurableProviders().find(provider => provider.provider === PROVIDER)
    } catch {
      entry = undefined
    }
    try {
      const settings = ctx.get('settings')
      const namespace = entry?.settingsNs
      const settingsPath = entry?.settingsPath
      if (
        typeof namespace === 'string'
        && Array.isArray(settingsPath)
        && typeof settings?.describe === 'function'
      ) {
        const descriptor = settings.describe({ redactSecrets: true })
          .find(candidate => candidate?.ns === namespace)
        let profile = descriptor?.value
        for (const segment of settingsPath) {
          if (
            profile === null
            || typeof profile !== 'object'
            || typeof segment !== 'string'
            || !Object.hasOwn(profile, segment)
          ) {
            profile = undefined
            break
          }
          profile = profile[segment]
        }
        const configured = profile?.apiKeyEnv
        if (isCredentialRefName(configured)) return configured
      }
    } catch {
      // Fall through to the installed provider's native auth metadata.
    }
    try {
      const native = entry?.nativeAuth?.env?.[0]
      if (isCredentialRefName(native)) return native
    } catch {
      // Fall through to the known built-in provider reference.
    }
    return DEFAULT_CREDENTIAL_REF
  }

  async function resolveApiKey() {
    const ref = resolveCredentialRef()
    const credentials = ctx.get('credentials')
    let raw
    if (credentials !== undefined) {
      try {
        raw = (await credentials.resolve(ref))?.value
      } catch {
        throw new QuotaQueryError('credential_unavailable', 'The MiniMax subscription key could not be read')
      }
    } else {
      raw = process.env[ref]
    }
    if (typeof raw !== 'string' || raw.trim() === '') {
      throw new QuotaQueryError('missing_credential', 'No MiniMax subscription key is available')
    }
    const key = raw.trim()
    if (!API_KEY_PATTERN.test(key)) {
      throw new QuotaQueryError('invalid_credential', 'The MiniMax subscription key format is not valid')
    }
    return key
  }

  async function fetchQuota(apiKey) {
    const timeout = new AbortController()
    const timer = setTimeout(() => timeout.abort(), QUOTA_REQUEST_TIMEOUT_MS)
    const signal = AbortSignal.any([lifetime.signal, timeout.signal])
    try {
      let response
      try {
        response = await fetch(QUOTA_ENDPOINT, {
          method: 'GET',
          headers: {
            authorization: `Bearer ${apiKey}`,
            accept: 'application/json',
          },
          redirect: 'error',
          signal,
        })
      } catch (cause) {
        if (timeout.signal.aborted) {
          throw new QuotaQueryError('timeout', 'The M Plan quota query timed out')
        }
        if (lifetime.signal.aborted) {
          throw new QuotaQueryError('aborted', 'The M Plan quota query was cancelled')
        }
        throw new QuotaQueryError('network', 'Could not reach the M Plan quota service', { cause })
      }

      if (response.status === 401 || response.status === 403 || response.status === 429) {
        throw new QuotaQueryError(
          errorCodeForHttpStatus(response.status),
          'The M Plan quota service rejected the request',
          { status: response.status },
        )
      }
      if (!response.ok) {
        throw new QuotaQueryError(
          'http_error',
          `The M Plan quota service returned HTTP ${response.status}`,
          { status: response.status },
        )
      }

      let text
      try {
        text = await response.text()
      } catch (cause) {
        if (timeout.signal.aborted) {
          throw new QuotaQueryError('timeout', 'The M Plan quota query timed out')
        }
        if (lifetime.signal.aborted) {
          throw new QuotaQueryError('aborted', 'The M Plan quota query was cancelled')
        }
        throw new QuotaQueryError('network', 'Could not read the M Plan quota response', { cause })
      }
      assertResponseSize(text)
      let payload
      try {
        payload = JSON.parse(text)
      } catch {
        throw new QuotaQueryError('invalid_response', 'M Plan quota response is not valid JSON')
      }
      return parseQuotaResponse(payload)
    } finally {
      clearTimeout(timer)
    }
  }

  async function runQuery() {
    if (disposed) return
    try {
      const apiKey = await resolveApiKey()
      const quota = await fetchQuota(apiKey)
      if (disposed) return
      snapshot = { fetchedAt: Date.now(), ...quota }
      error = null
      autoNoDataRequested = false
    } catch (cause) {
      if (disposed) return
      error = publicError(cause)
    }
  }

  function handleState(req, res) {
    const method = methodOf(req)
    if (method !== 'GET' && method !== 'HEAD') {
      respondMethodNotAllowed(res)
      return
    }
    respondJson(res, 200, buildState(), method === 'HEAD')
  }

  function handleEvents(req, res) {
    if (methodOf(req) !== 'GET') {
      respondMethodNotAllowed(res)
      return
    }
    res.writeHead(200, {
      'content-type': CONTENT_TYPE_EVENTS,
      'cache-control': 'no-cache, no-store, no-transform',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
      'x-content-type-options': 'nosniff',
    })
    res.flushHeaders?.()
    res.write('retry: 3000\n\n')

    const client = { res, heartbeat: null }
    const cleanup = () => {
      if (!clients.delete(client)) return
      if (client.heartbeat !== null) {
        clearInterval(client.heartbeat)
        client.heartbeat = null
      }
    }
    clients.add(client)
    client.res.on('close', cleanup)
    client.res.on('error', cleanup)
    client.heartbeat = setInterval(() => {
      if (client.res.destroyed || client.res.writableEnded) return
      try {
        client.res.write(': keep-alive\n\n')
      } catch {
        cleanup()
      }
    }, HEARTBEAT_MS)
    client.heartbeat.unref?.()

    if (!client.res.destroyed && !client.res.writableEnded) {
      client.res.write(`data: ${JSON.stringify(buildState())}\n\n`)
    }
  }

  function handleRefresh(req, res) {
    if (methodOf(req) !== 'POST') {
      respondMethodNotAllowed(res)
      return
    }
    let reason
    try {
      reason = new URL(req.url ?? '/', 'http://dsh.local').searchParams.get('reason')
    } catch {
      respondJson(res, 400, { ok: false, error: 'invalid_request' })
      return
    }
    if (reason === 'click') {
      scheduler.request()
    } else if (reason === 'no-data') {
      if (snapshot === null && !autoNoDataRequested) {
        autoNoDataRequested = true
        scheduler.request()
      }
    } else {
      respondJson(res, 400, { ok: false, error: 'invalid_reason' })
      return
    }
    respondJson(res, 202, { ok: true })
  }

  ctx.effect(() => () => {
    disposed = true
    lifetime.abort()
    scheduler.dispose()
    for (const client of clients) {
      if (client.heartbeat !== null) clearInterval(client.heartbeat)
      try {
        client.res.end()
      } catch {
        // The connection is already gone.
      }
    }
    clients.clear()
  }, 'minimax-usage: runtime cleanup')

  ctx.on('llm/stream', (options, next) => {
    if (options?.provider !== PROVIDER) return next()
    const stream = next()
    return observeStreamSettlement(stream, () => {
      scheduler.request()
    })
  }, { global: true })

  // The default provider is the fallback selection for a blank ordinary
  // session. Re-publish non-secret state when Settings changes it.
  ctx.on('settings/document-updated', () => {
    if (!disposed) publish()
  }, { global: true })

  ctx.effect(
    () => ctx.webServer.register({ kind: 'exact', path: STATE_ROUTE, auth: 'required', handler: handleState }),
    'minimax-usage: state route',
  )
  ctx.effect(
    () => ctx.webServer.register({ kind: 'exact', path: EVENTS_ROUTE, auth: 'required', handler: handleEvents }),
    'minimax-usage: event route',
  )
  ctx.effect(
    () => ctx.webServer.register({ kind: 'exact', path: REFRESH_ROUTE, auth: 'required', handler: handleRefresh }),
    'minimax-usage: refresh route',
  )
}
