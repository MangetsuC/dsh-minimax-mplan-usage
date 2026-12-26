import test from 'node:test'
import assert from 'node:assert/strict'

import {
  assertResponseSize,
  errorCodeForHttpStatus,
  MIN_REFRESH_INTERVAL_MS,
  parsePercent,
  parseQuotaResponse,
  QuotaQueryError,
  RefreshScheduler,
} from '../lib/quota-core.js'

const SAMPLE = {
  model_remains: [{
    model_name: 'general',
    current_interval_used_percent: '8%',
    current_interval_total_percent: '100%',
    current_interval_status: 1,
    end_time: 1796731215319,
    remains_time: 1553506,
    current_weekly_used_percent: '19%',
    current_weekly_total_percent: '100%',
    current_weekly_status: 1,
    weekly_end_time: 1797274352477,
    weekly_remains_time: 544690664,
  }],
  base_resp: {
    status_code: 0,
    status_msg: 'success',
  },
}

function clockFixture() {
  let time = 0
  let nextId = 1
  const timers = new Map()
  const flush = async () => {
    for (let i = 0; i < 8; i += 1) await Promise.resolve()
  }
  return {
    now: () => time,
    setTimeout(callback, delay) {
      const id = nextId
      nextId += 1
      timers.set(id, { at: time + delay, callback })
      return id
    },
    clearTimeout(id) {
      timers.delete(id)
    },
    async advance(ms) {
      time += ms
      for (;;) {
        const due = [...timers.entries()]
          .filter(([, timer]) => timer.at <= time)
          .sort((left, right) => left[1].at - right[1].at || left[0] - right[0])[0]
        if (due === undefined) break
        timers.delete(due[0])
        due[1].callback()
        await flush()
      }
      await flush()
    },
    set(ms) {
      time = ms
    },
  }
}

function deferred() {
  let resolve
  let reject
  const promise = new Promise((resolvePromise, rejectPromise) => {
    resolve = resolvePromise
    reject = rejectPromise
  })
  return { promise, resolve, reject }
}

test('parsePercent accepts documented percentage strings and plain numbers', () => {
  assert.equal(parsePercent('8%'), 8)
  assert.equal(parsePercent('8.5 %'), 8.5)
  assert.equal(parsePercent(19), 19)
  assert.equal(parsePercent('not-a-percent'), null)
  assert.equal(parsePercent(undefined), null)
})

test('parseQuotaResponse derives remaining percentages from used values', () => {
  const parsed = parseQuotaResponse(SAMPLE)
  assert.deepEqual(parsed.fiveHour, {
    status: 1,
    usedPercent: 8,
    totalPercent: 100,
    remainingPercent: 92,
    endTime: 1796731215319,
  })
  assert.deepEqual(parsed.weekly, {
    status: 1,
    usedPercent: 19,
    totalPercent: 100,
    remainingPercent: 81,
    endTime: 1797274352477,
  })
})

test('parseQuotaResponse exposes plan windows without a 5-hour limit', () => {
  const payload = structuredClone(SAMPLE)
  payload.model_remains[0].current_interval_status = 3
  payload.model_remains[0].current_interval_used_percent = undefined
  const parsed = parseQuotaResponse(payload)
  assert.equal(parsed.fiveHour.status, 3)
  assert.equal(parsed.fiveHour.usedPercent, null)
  assert.equal(parsed.weekly.remainingPercent, 81)
})

test('parseQuotaResponse rejects a zero-looking HTTP success with a business error', () => {
  assert.throws(
    () => parseQuotaResponse({ model_remains: [], base_resp: { status_code: 1016 } }),
    error => error instanceof QuotaQueryError && error.code === 'invalid_key',
  )
  assert.throws(
    () => parseQuotaResponse({ model_remains: [], base_resp: { status_code: 1003 } }),
    error => error instanceof QuotaQueryError && error.code === 'permission',
  )
  assert.throws(
    () => parseQuotaResponse({ model_remains: [], base_resp: { status_code: 42 } }),
    error => error instanceof QuotaQueryError && error.code === 'api_error',
  )
})

test('parseQuotaResponse rejects missing and malformed windows', () => {
  assert.throws(
    () => parseQuotaResponse({ base_resp: { status_code: 0 }, model_remains: [] }),
    error => error instanceof QuotaQueryError && error.code === 'invalid_response',
  )
  const noWeekly = structuredClone(SAMPLE)
  delete noWeekly.model_remains[0].current_weekly_used_percent
  assert.throws(
    () => parseQuotaResponse(noWeekly),
    error => error instanceof QuotaQueryError && error.code === 'invalid_response',
  )
})

test('response-size and HTTP-status helpers fail safely', () => {
  assert.throws(
    () => assertResponseSize('x'.repeat(512 * 1024 + 1)),
    error => error instanceof QuotaQueryError && error.code === 'invalid_response',
  )
  assert.equal(errorCodeForHttpStatus(401), 'invalid_key')
  assert.equal(errorCodeForHttpStatus(403), 'permission')
  assert.equal(errorCodeForHttpStatus(429), 'rate_limited')
  assert.equal(errorCodeForHttpStatus(500), 'http_error')
})

test('scheduler runs one request at a time and coalesces blocked requests', async () => {
  const clock = clockFixture()
  let calls = 0
  const scheduler = new RefreshScheduler({
    intervalMs: MIN_REFRESH_INTERVAL_MS,
    now: clock.now,
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    execute: async () => {
      calls += 1
    },
  })

  scheduler.request()
  await clock.advance(0)
  assert.equal(calls, 1)

  // Three attempts inside the first cooldown must become one deferred request.
  clock.set(5_000)
  scheduler.request()
  clock.set(20_000)
  scheduler.request()
  clock.set(40_000)
  scheduler.request()
  assert.equal(calls, 1)
  assert.equal(scheduler.pending, true)
  assert.equal(scheduler.pendingDelayMs(), 20_000)

  await clock.advance(20_000)
  assert.equal(calls, 2)
  assert.equal(scheduler.pending, false)
  assert.equal(scheduler.pendingDelayMs(), 0)

  // A new blocked attempt starts a fresh cooldown window.
  clock.set(61_000)
  scheduler.request()
  await clock.advance(58_000)
  assert.equal(calls, 2)
  await clock.advance(2_000)
  assert.equal(calls, 3)
  scheduler.dispose()
})

test('scheduler completes a slow query before running its one deferred request', async () => {
  const clock = clockFixture()
  const first = deferred()
  let calls = 0
  const scheduler = new RefreshScheduler({
    intervalMs: MIN_REFRESH_INTERVAL_MS,
    now: clock.now,
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    execute: () => {
      calls += 1
      if (calls === 1) return first.promise
      return undefined
    },
  })

  scheduler.request()
  assert.equal(calls, 1)
  clock.set(70_000)
  scheduler.request()
  assert.equal(calls, 1)
  first.resolve()
  await clock.advance(0)
  assert.equal(calls, 2)
  assert.equal(scheduler.pending, false)
  scheduler.dispose()
})

test('scheduler does not run on cooldown expiry without a pending request', async () => {
  const clock = clockFixture()
  let calls = 0
  const scheduler = new RefreshScheduler({
    intervalMs: MIN_REFRESH_INTERVAL_MS,
    now: clock.now,
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    execute: () => {
      calls += 1
    },
  })
  scheduler.request()
  assert.equal(scheduler.pendingDelayMs(), 0)
  await clock.advance(59_999)
  assert.equal(calls, 1)
  await clock.advance(1)
  assert.equal(calls, 1)
  scheduler.dispose()
})

test('disposing a scheduler cancels its waiting request', async () => {
  const clock = clockFixture()
  const first = deferred()
  let calls = 0
  const scheduler = new RefreshScheduler({
    intervalMs: MIN_REFRESH_INTERVAL_MS,
    now: clock.now,
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    execute: () => {
      calls += 1
      return first.promise
    },
  })
  scheduler.request()
  clock.set(10)
  scheduler.request()
  scheduler.dispose()
  first.resolve()
  await clock.advance(120_000)
  assert.equal(calls, 1)
})

test('a rejected execute is contained and does not block later requests', async () => {
  const clock = clockFixture()
  let calls = 0
  const scheduler = new RefreshScheduler({
    intervalMs: MIN_REFRESH_INTERVAL_MS,
    now: clock.now,
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    execute: () => {
      calls += 1
      if (calls === 1) return Promise.reject(new Error('test failure'))
    },
  })
  scheduler.request()
  await clock.advance(0)
  assert.equal(scheduler.running, false)
  await clock.advance(60_000)
  scheduler.request()
  await clock.advance(0)
  assert.equal(calls, 2)
  scheduler.dispose()
})
