/**
 * Pure quota parsing and refresh scheduling for the MiniMax M Plan plugin.
 *
 * This module deliberately has no Cordis or network dependencies so the
 * 60-second scheduling contract can be tested without a running DSH process.
 */

export const QUOTA_ENDPOINT =
  'https://api.minimax.cn/backend/account/token_plan/remains_percent'
export const MIN_REFRESH_INTERVAL_MS = 60_000
export const QUOTA_REQUEST_TIMEOUT_MS = 15_000
export const DEFAULT_CREDENTIAL_REF = 'MINIMAX_CN_API_KEY'

const RESPONSE_SIZE_LIMIT = 512 * 1024
const DECIMAL_PERCENT = /^([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*%?$/
const CREDENTIAL_REF_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/
const HTTP_ERROR_STATUSES = {
  401: 'invalid_key',
  403: 'permission',
  429: 'rate_limited',
}

/**
 * A failure safe to expose to the renderer: it carries a stable code and a
 * short message, never a credential or upstream body.
 */
export class QuotaQueryError extends Error {
  constructor(code, message, options = {}) {
    super(message)
    this.name = 'QuotaQueryError'
    this.code = code
    if (options.status !== undefined) this.status = options.status
    if (options.upstreamCode !== undefined) this.upstreamCode = options.upstreamCode
  }
}

/** @param {unknown} value */
function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** @param {unknown} value */
function finiteNumber(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value !== 'string' || value.trim() === '') return null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

/**
 * Parse the percentage strings returned by the M Plan endpoint, for example
 * `"8%"`. A plain number is accepted for forward compatibility.
 * @param {unknown} value
 * @returns {number | null}
 */
export function parsePercent(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value !== 'string') return null
  const match = value.trim().match(DECIMAL_PERCENT)
  if (match === null) return null
  const parsed = Number(match[1])
  return Number.isFinite(parsed) ? parsed : null
}

function clampPercent(value) {
  return Math.min(100, Math.max(0, value))
}

function parseEndTime(value) {
  const parsed = finiteNumber(value)
  return parsed !== null && parsed > 0 ? parsed : null
}

function readWindow(source, fieldNames, required) {
  if (!isRecord(source)) return null
  const used = parsePercent(source[fieldNames.used])
  const total = parsePercent(source[fieldNames.total])
  const statusValue = finiteNumber(source[fieldNames.status])
  const status = statusValue !== null && Number.isInteger(statusValue) ? statusValue : 1
  const endTime = parseEndTime(source[fieldNames.end])

  if (status === 3) {
    return {
      status,
      usedPercent: used === null ? null : clampPercent(used),
      totalPercent: total === null ? null : clampPercent(total),
      remainingPercent: used === null
        ? null
        : clampPercent((total === null ? 100 : clampPercent(total)) - used),
      endTime,
    }
  }
  if (used === null && required) return null
  if (used === null) {
    return total === null && endTime === null
      ? null
      : {
          status,
          usedPercent: null,
          totalPercent: total === null ? null : clampPercent(total),
          remainingPercent: null,
          endTime,
        }
  }

  const normalizedTotal = total === null ? 100 : clampPercent(total)
  return {
    status,
    usedPercent: clampPercent(used),
    totalPercent: normalizedTotal,
    remainingPercent: clampPercent(normalizedTotal - used),
    endTime,
  }
}

/**
 * Parse one successful MiniMax M Plan quota response.
 *
 * The wire format uses used-percent fields despite the endpoint's
 * `remains_percent` name, so the remaining percent is derived here. The
 * `base_resp.status_code` is authoritative even when HTTP status is 200.
 *
 * @param {unknown} payload
 * @returns {{ fiveHour: object | null, weekly: object }}
 */
export function parseQuotaResponse(payload) {
  if (!isRecord(payload) || !isRecord(payload.base_resp)) {
    throw new QuotaQueryError('invalid_response', 'M Plan quota response is malformed')
  }
  const statusCode = finiteNumber(payload.base_resp.status_code)
  if (statusCode === null) {
    throw new QuotaQueryError('invalid_response', 'M Plan quota response has no status code')
  }
  if (statusCode !== 0) {
    if (statusCode === 1016) {
      throw new QuotaQueryError('invalid_key', 'M Plan rejected the subscription key', { upstreamCode: statusCode })
    }
    if (statusCode === 1003) {
      throw new QuotaQueryError('permission', 'The subscription key has no M Plan permission', { upstreamCode: statusCode })
    }
    throw new QuotaQueryError('api_error', 'M Plan quota API returned a business error', { upstreamCode: statusCode })
  }
  if (!Array.isArray(payload.model_remains)) {
    throw new QuotaQueryError('invalid_response', 'M Plan quota response has no quota entries')
  }
  const entries = payload.model_remains.filter(isRecord)
  const general = entries.find(entry => entry.model_name === 'general')
  if (general === undefined) {
    throw new QuotaQueryError('invalid_response', 'M Plan quota response has no general quota pool')
  }

  const fiveHour = readWindow(
    general,
    {
      used: 'current_interval_used_percent',
      total: 'current_interval_total_percent',
      status: 'current_interval_status',
      end: 'end_time',
    },
    false,
  )
  const weekly = readWindow(
    general,
    {
      used: 'current_weekly_used_percent',
      total: 'current_weekly_total_percent',
      status: 'current_weekly_status',
      end: 'weekly_end_time',
    },
    true,
  )
  if (weekly === null) {
    throw new QuotaQueryError('invalid_response', 'M Plan quota response has no weekly window')
  }
  return { fiveHour, weekly }
}

/**
 * Validate the response size before parsing. A fixed HTTPS endpoint is not a
 * reason to let an unexpected body grow without bound.
 * @param {unknown} payload
 */
export function assertResponseSize(payload) {
  if (typeof payload !== 'string') return
  if (payload.length > RESPONSE_SIZE_LIMIT) {
    throw new QuotaQueryError('invalid_response', 'M Plan quota response is too large')
  }
}

export function isCredentialRefName(value) {
  return typeof value === 'string' && CREDENTIAL_REF_NAME.test(value)
}

/** @param {number} status */
export function errorCodeForHttpStatus(status) {
  return HTTP_ERROR_STATUSES[status] ?? 'http_error'
}

/**
 * Run refreshes with one shared minimum interval and a single coalesced
 * pending refresh.
 *
 * The execute callback owns the actual query and must settle on its own. The
 * scheduler starts the next request only after the previous execute promise
 * settles, so quota calls never overlap and pending requests never accumulate
 * beyond one boolean.
 */
export class RefreshScheduler {
  /**
   * @param {object} options
   * @param {() => unknown} options.execute
   * @param {number} [options.intervalMs]
   * @param {() => number} [options.now]
   * @param {(callback: () => void, delay: number) => unknown} [options.setTimeout]
   * @param {(timer: unknown) => void} [options.clearTimeout]
   * @param {() => void} [options.onChange]
   * @param {(error: unknown) => void} [options.onError]
   */
  constructor(options) {
    this.execute = options.execute
    this.intervalMs = options.intervalMs ?? MIN_REFRESH_INTERVAL_MS
    this.now = options.now ?? (() => performance.now())
    this.setTimeout = options.setTimeout ?? ((callback, delay) => setTimeout(callback, delay))
    this.clearTimeout = options.clearTimeout ?? (timer => clearTimeout(timer))
    this.onChange = options.onChange ?? (() => {})
    this.onError = options.onError ?? (() => {})

    this.running = false
    this.pending = false
    this.disposed = false
    this.lastStart = null
    this.timer = null
  }

  #eligible() {
    return this.lastStart === null || this.now() - this.lastStart >= this.intervalMs
  }

  #clearTimer() {
    if (this.timer === null) return
    const timer = this.timer
    this.timer = null
    this.clearTimeout(timer)
  }

  #arm() {
    if (this.disposed || this.running || this.timer !== null || !this.pending) return
    const elapsed = this.lastStart === null ? Infinity : this.now() - this.lastStart
    const delay = Math.max(0, this.intervalMs - elapsed)
    this.timer = this.setTimeout(() => {
      this.timer = null
      this.#maybeRun()
    }, delay)
  }

  #finish() {
    if (this.disposed) return
    this.running = false
    this.onChange()
    this.#maybeRun()
  }

  #start() {
    if (this.disposed || this.running) return
    this.#clearTimer()
    this.pending = false
    this.running = true
    this.lastStart = this.now()
    this.onChange()
    let task
    try {
      task = this.execute()
    } catch (error) {
      this.onError(error)
      task = undefined
    }
    Promise.resolve(task).then(
      () => this.#finish(),
      error => {
        this.onError(error)
        this.#finish()
      },
    )
  }

  #maybeRun() {
    if (this.disposed || this.running || !this.pending) return
    if (!this.#eligible()) {
      this.#arm()
      return
    }
    this.#start()
  }

  /**
   * Milliseconds until a queued refresh is allowed to start. Returns zero when
   * nothing is queued, a refresh is already running, or the cooldown has
   * elapsed and the queued run is about to start.
   */
  pendingDelayMs() {
    if (!this.pending || this.running || this.lastStart === null) return 0
    return Math.max(0, this.intervalMs - Math.max(0, this.now() - this.lastStart))
  }

  /**
   * Ask for one refresh. Calls inside the interval (or while one is running)
   * only set the single pending flag; calls after it starts immediately.
   */
  request() {
    if (this.disposed) return
    if (!this.running && this.#eligible()) {
      this.#start()
      return
    }
    if (!this.pending) {
      this.pending = true
      this.onChange()
    }
    this.#arm()
  }

  /** Cancel a waiting refresh. An in-flight execute callback is left to settle. */
  dispose() {
    this.disposed = true
    this.pending = false
    this.#clearTimer()
  }
}
