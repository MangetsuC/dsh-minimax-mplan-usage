window.__ModuleLoader__.load({
  id: 'dsh-minimax-mplan-usage',
  factory(require) {
    const React = require('react')
    // Provided by DSH's shared client baseline (the ui-primitives row).
    const { Tooltip } = require('@deepseek-ai/dsh-client-ui-primitives/client')
    const h = React.createElement
    const {
      useEffect,
      useId,
      useRef,
      useState,
      useSyncExternalStore,
    } = React

    const NS = 'minimaxUsage'
    const PROVIDER = 'minimax-cn'
    const ROUTE_PREFIX = '/__dsh-minimax-usage'
    const STATE_URL = `${ROUTE_PREFIX}/state`
    const EVENTS_URL = `${ROUTE_PREFIX}/events`
    const REFRESH_URL = `${ROUTE_PREFIX}/refresh`
    const SLOT_ID = 'minimax-mplan-quota'

    const EN = {
      'aria.weekly': 'M Plan weekly quota, {percent}% remaining',
      'aria.noData': 'M Plan weekly quota, no data',
      'title': 'M Plan quota',
      'tooltip': 'M Plan weekly quota',
      'updating': 'Updating…',
      'scheduledUpdate': '(scheduled in {seconds}s)',
      'refresh': 'Refresh',
      'noData': 'No quota data yet',
      'fiveHour': '5-hour window',
      'weekly': 'Weekly window',
      'used': 'Used {percent}%',
      'remaining': 'Remaining {percent}%',
      'resets': 'Resets {time}',
      'notApplicable': 'Not applicable',
      'unavailable': 'Unavailable',
      'updated': 'Last updated {time}',
      'error.missing_credential': 'No MiniMax subscription key is available.',
      'error.invalid_credential': 'The MiniMax subscription key format is not valid.',
      'error.invalid_key': 'The current key cannot query M Plan quota.',
      'error.permission': 'The current key has no permission to query M Plan quota.',
      'error.rate_limited': 'The quota service is rate limiting requests.',
      'error.http_error': 'The quota service returned an error.',
      'error.network': 'Could not reach the quota service.',
      'error.timeout': 'The quota query timed out.',
      'error.invalid_response': 'The quota service returned an unexpected response.',
      'error.api_error': 'The quota service reported an error.',
      'error.credential_unavailable': 'The MiniMax subscription key could not be read.',
      'error.aborted': 'The quota query was cancelled.',
      'error.unknown': 'Quota query failed.',
    }

    const ZH = {
      'aria.weekly': 'M Plan 周额度，剩余 {percent}%',
      'aria.noData': 'M Plan 周额度，暂无数据',
      'title': 'M Plan 额度',
      'tooltip': 'M Plan 周额度',
      'updating': '正在更新…',
      'scheduledUpdate': '（计划 {seconds}s 后更新）',
      'refresh': '刷新',
      'noData': '暂无额度数据',
      'fiveHour': '5 小时窗口',
      'weekly': '周窗口',
      'used': '已用 {percent}%',
      'remaining': '剩余 {percent}%',
      'resets': '{time} 重置',
      'notApplicable': '当前档位不适用',
      'unavailable': '暂不可用',
      'updated': '上次更新于 {time}',
      'error.missing_credential': '未找到可用的 MiniMax 订阅 Key。',
      'error.invalid_credential': 'MiniMax 订阅 Key 的格式不可用。',
      'error.invalid_key': '当前 Key 无法查询 M Plan 额度。',
      'error.permission': '当前 Key 没有 M Plan 额度查询权限。',
      'error.rate_limited': '额度服务暂时限流。',
      'error.http_error': '额度服务返回了错误。',
      'error.network': '无法连接额度服务。',
      'error.timeout': '额度查询超时。',
      'error.invalid_response': '额度服务返回了无法识别的数据。',
      'error.api_error': '额度服务返回了业务错误。',
      'error.credential_unavailable': '无法读取 MiniMax 订阅 Key。',
      'error.aborted': '额度查询已取消。',
      'error.unknown': '额度查询失败。',
    }

    const STYLES = `
      .dsh-minimax-usage-anchor {
        display: inline-flex;
        min-width: 0;
        font-size: calc(var(--dsh-content-font-size-secondary, 13px) - 1px);
        line-height: calc(20px + var(--dsh-content-font-delta-secondary, 0px));
      }
      .dsh-minimax-usage-button {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        box-sizing: border-box;
        max-width: 100%;
        padding: 1px 8px;
        border: 0;
        border-radius: var(--dsw-radius-sm);
        background: transparent;
        color: var(--dsw-alias-label-tertiary);
        font: inherit;
        font-variant-numeric: tabular-nums;
        line-height: inherit;
        white-space: nowrap;
        cursor: pointer;
      }
      .dsh-minimax-usage-button[aria-expanded="true"] {
        background: var(--dsw-alias-interactive-bg-hover);
        color: var(--dsw-alias-label-secondary);
      }
      @media (hover: hover) {
        .dsh-minimax-usage-button:hover {
          background: var(--dsw-alias-interactive-bg-hover);
          color: var(--dsw-alias-label-secondary);
        }
      }
      .dsh-minimax-usage-button:focus-visible {
        outline: 2px solid var(--dsw-alias-state-business-primary);
        outline-offset: 2px;
      }
      .dsh-minimax-usage-track {
        flex: none;
        width: 30px;
        height: 5px;
        overflow: hidden;
        border-radius: 999px;
        background: var(--dsw-alias-border-l3);
      }
      .dsh-minimax-usage-fill {
        display: block;
        height: 100%;
        border-radius: 999px;
        background: var(--dsw-alias-label-tertiary);
      }
      .dsh-minimax-usage-value {
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .dsh-minimax-usage-panel {
        position: fixed;
        z-index: 1100;
        box-sizing: border-box;
        width: min(276px, calc(100vw - 24px));
        padding: 12px;
        border: 0;
        border-radius: var(--dsw-radius-lg);
        background: var(--dsw-specific-menu);
        backdrop-filter: var(--dsw-menu-backdrop-filter);
        --dsw-elevation-stroke-color: var(--dsw-alias-border-l1);
        box-shadow: var(--dsw-elevation-prominent);
        font-size: 12px;
        line-height: 20px;
        color: var(--dsw-alias-label-secondary);
        cursor: default;
        max-width: calc(100vw - 24px);
        max-height: calc(100dvh - 12px - max(12px, var(--dsh-frame-overlay-top, 12px)));
        overflow-x: hidden;
        overflow-y: auto;
        --dsh-scrollbar-thumb: var(--dsw-alias-scrollbar-bg-l2);
        --dsh-scrollbar-thumb-hover: var(--dsw-alias-scrollbar-hover-l2);
        position-area: none;
        top: max(12px, var(--dsh-frame-overlay-top, 12px));
        bottom: calc(anchor(top) + 8px);
        left: anchor(left);
        right: 12px;
        position-try-fallbacks: --dsh-minimax-usage-window, --dsh-minimax-usage-opposite, --dsh-minimax-usage-wide-opposite, --dsh-minimax-usage-tall, --dsh-minimax-usage-viewport;
        align-self: end;
        justify-self: start;
        height: fit-content;
        min-height: 0;
        margin: 0;
      }
      .dsh-minimax-usage-panel:focus {
        outline: none;
      }
      .dsh-minimax-usage-panel-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        font-weight: 500;
        color: var(--dsw-alias-label-primary);
      }
      .dsh-minimax-usage-status {
        color: var(--dsw-alias-label-tertiary);
        font-weight: 400;
      }
      .dsh-minimax-usage-header-actions {
        display: flex;
        align-items: center;
        gap: 8px;
      }
      .dsh-minimax-usage-refresh {
        padding: 2px 4px;
        margin: -2px -4px -2px 0;
        border: 0;
        border-radius: var(--dsw-radius-sm);
        background: transparent;
        color: var(--dsw-alias-label-tertiary);
        font: inherit;
        font-size: 11px;
        line-height: 16px;
        white-space: nowrap;
        cursor: pointer;
      }
      @media (hover: hover) {
        .dsh-minimax-usage-refresh:hover {
          background: var(--dsw-alias-interactive-bg-hover);
          color: var(--dsw-alias-label-secondary);
        }
      }
      .dsh-minimax-usage-refresh:focus-visible {
        outline: 2px solid var(--dsw-alias-state-business-primary);
        outline-offset: 2px;
      }
      .dsh-minimax-usage-window {
        padding: 6px 0;
      }
      .dsh-minimax-usage-window + .dsh-minimax-usage-window {
        border-top: 1px solid var(--dsw-alias-border-l1);
      }
      .dsh-minimax-usage-window-head {
        display: flex;
        align-items: baseline;
        justify-content: space-between;
        gap: 12px;
      }
      .dsh-minimax-usage-window-label {
        color: var(--dsw-alias-label-secondary);
      }
      .dsh-minimax-usage-window-remaining {
        color: var(--dsw-alias-label-primary);
        font-weight: 500;
        font-variant-numeric: tabular-nums;
      }
      .dsh-minimax-usage-window-meta {
        display: flex;
        justify-content: space-between;
        gap: 8px;
        margin-top: 2px;
        color: var(--dsw-alias-label-tertiary);
        font-size: 11px;
        line-height: 16px;
      }
      .dsh-minimax-usage-footer {
        margin-top: 6px;
        padding-top: 8px;
        border-top: 1px solid var(--dsw-alias-border-l1);
        color: var(--dsw-alias-label-tertiary);
        font-size: 11px;
        line-height: 16px;
      }
      .dsh-minimax-usage-countdown {
        margin-left: 4px;
      }
      .dsh-minimax-usage-error {
        margin-top: 4px;
        color: var(--dsw-alias-label-secondary);
      }
      @position-try --dsh-minimax-usage-window {
        position-area: none;
        top: max(12px, var(--dsh-frame-overlay-top, 12px));
        bottom: calc(anchor(top) + 8px);
        left: 12px;
        right: 12px;
        margin: 0;
        align-self: safe end;
        justify-self: safe end;
      }
      @position-try --dsh-minimax-usage-opposite {
        top: calc(anchor(bottom) + 8px);
        bottom: 12px;
        align-self: start;
      }
      @position-try --dsh-minimax-usage-wide-opposite {
        top: calc(anchor(bottom) + 8px);
        bottom: 12px;
        left: 12px;
        right: 12px;
        align-self: start;
        justify-self: safe end;
      }
      @position-try --dsh-minimax-usage-tall {
        position-area: none;
        top: max(12px, var(--dsh-frame-overlay-top, 12px));
        bottom: 12px;
        left: anchor(left);
        right: 12px;
        margin: 0;
        align-self: safe start;
        justify-self: start;
      }
      @position-try --dsh-minimax-usage-viewport {
        position-area: none;
        inset: max(12px, var(--dsh-frame-overlay-top, 12px)) 12px 12px;
        margin: 0;
        align-self: safe start;
        justify-self: safe end;
      }
    `

    const ERROR_KEYS = new Set([
      'missing_credential',
      'invalid_credential',
      'invalid_key',
      'permission',
      'rate_limited',
      'http_error',
      'network',
      'timeout',
      'invalid_response',
      'api_error',
      'credential_unavailable',
      'aborted',
      'unknown',
    ])

    function finiteOrNull(value) {
      return typeof value === 'number' && Number.isFinite(value) ? value : null
    }

    function normalizeWindow(value) {
      if (!value || typeof value !== 'object') return null
      return {
        status: finiteOrNull(value.status) ?? 1,
        usedPercent: finiteOrNull(value.usedPercent),
        totalPercent: finiteOrNull(value.totalPercent),
        remainingPercent: finiteOrNull(value.remainingPercent),
        endTime: finiteOrNull(value.endTime),
      }
    }

    function normalizeSnapshot(value) {
      if (!value || typeof value !== 'object') return null
      return {
        fetchedAt: finiteOrNull(value.fetchedAt),
        fiveHour: normalizeWindow(value.fiveHour),
        weekly: normalizeWindow(value.weekly),
      }
    }

    function normalizeError(value) {
      if (!value || typeof value !== 'object' || typeof value.code !== 'string') return null
      return {
        code: value.code,
        message: typeof value.message === 'string' ? value.message : '',
        at: finiteOrNull(value.at),
      }
    }

    function createBridge() {
      let disposed = false
      let eventSource = null
      let instanceId = null
      let lastVersion = -1
      const listeners = new Set()
      let state = {
        loaded: false,
        defaultProvider: null,
        snapshot: null,
        error: null,
        loading: false,
        pending: false,
        pendingRemainingMs: null,
        receivedAt: 0,
      }

      function emit(next) {
        state = next
        for (const listener of [...listeners]) {
          try {
            listener()
          } catch {
            // A broken renderer must not stop state delivery to other entries.
          }
        }
      }

      function applyRaw(raw) {
        if (!raw || typeof raw !== 'object') return
        const rawInstance = typeof raw.instanceId === 'string' ? raw.instanceId : null
        const rawVersion = finiteOrNull(raw.version)
        if (rawInstance !== null && rawInstance !== instanceId) {
          instanceId = rawInstance
          lastVersion = -1
        }
        if (rawVersion !== null) {
          if (rawInstance !== null && rawVersion < lastVersion) return
          lastVersion = rawVersion
        }
        emit({
          loaded: true,
          defaultProvider: typeof raw.defaultProvider === 'string' ? raw.defaultProvider : null,
          snapshot: normalizeSnapshot(raw.snapshot),
          error: normalizeError(raw.error),
          loading: raw.loading === true,
          pending: raw.pending === true,
          pendingRemainingMs: finiteOrNull(raw.pendingRemainingMs),
          receivedAt: performance.now(),
        })
      }

      async function fetchState() {
        try {
          const response = await fetch(STATE_URL, {
            method: 'GET',
            credentials: 'same-origin',
            cache: 'no-store',
            headers: { accept: 'application/json' },
          })
          if (!response.ok) return
          applyRaw(await response.json())
        } catch {
          // The event stream is the continuing source; a failed initial read
          // is intentionally silent.
        }
      }

      function openEvents() {
        if (eventSource !== null || typeof EventSource !== 'function') return
        try {
          const source = new EventSource(EVENTS_URL, { withCredentials: true })
          source.onmessage = event => {
            try {
              applyRaw(JSON.parse(event.data))
            } catch {
              // Ignore malformed frames; EventSource reconnects on transport errors.
            }
          }
          source.onerror = () => {
            // EventSource reconnects by itself; no quota request is involved here.
          }
          eventSource = source
        } catch {
          eventSource = null
        }
      }

      function start() {
        if (disposed) return
        openEvents()
        void fetchState()
      }

      async function request(reason) {
        if (disposed) return
        try {
          await fetch(`${REFRESH_URL}?reason=${encodeURIComponent(reason)}`, {
            method: 'POST',
            credentials: 'same-origin',
            cache: 'no-store',
          })
        } catch {
          // Display only: a failed trigger never opens a warning.
        }
      }

      function subscribe(listener) {
        listeners.add(listener)
        return () => {
          listeners.delete(listener)
        }
      }

      function getSnapshot() {
        return state
      }

      function dispose() {
        disposed = true
        if (eventSource !== null) {
          eventSource.close()
          eventSource = null
        }
        listeners.clear()
      }

      return {
        start,
        request,
        subscribe,
        getSnapshot,
        dispose,
      }
    }

    function percent(value) {
      return typeof value === 'number' && Number.isFinite(value)
        ? Math.min(100, Math.max(0, Math.round(value)))
        : null
    }

    function percentText(value) {
      const valueText = percent(value)
      return valueText === null ? '—' : `${valueText}%`
    }

    function formatDateTime(value) {
      if (typeof value !== 'number' || !Number.isFinite(value)) return null
      try {
        return new Intl.DateTimeFormat(undefined, {
          month: 'short',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        }).format(new Date(value))
      } catch {
        try {
          return new Date(value).toLocaleString()
        } catch {
          return null
        }
      }
    }

    function errorKey(errorValue) {
      return errorValue && ERROR_KEYS.has(errorValue.code)
        ? `error.${errorValue.code}`
        : 'error.unknown'
    }

    function statusText(t, state) {
      if (state.loading) return t('updating')
      return null
    }

    function queuedSeconds(state, now) {
      if (!state.pending || state.loading || state.pendingRemainingMs === null) return null
      const elapsed = Math.max(0, now - state.receivedAt)
      return Math.max(0, Math.ceil((state.pendingRemainingMs - elapsed) / 1000))
    }

    function renderWindow(t, label, windowValue) {
      if (windowValue === null) {
        return h(
          'div',
          { className: 'dsh-minimax-usage-window' },
          h(
            'div',
            { className: 'dsh-minimax-usage-window-head' },
            h('span', { className: 'dsh-minimax-usage-window-label' }, label),
            h('span', { className: 'dsh-minimax-usage-window-remaining' }, t('unavailable')),
          ),
        )
      }
      if (windowValue.status === 3) {
        return h(
          'div',
          { className: 'dsh-minimax-usage-window' },
          h(
            'div',
            { className: 'dsh-minimax-usage-window-head' },
            h('span', { className: 'dsh-minimax-usage-window-label' }, label),
            h('span', { className: 'dsh-minimax-usage-window-remaining' }, t('notApplicable')),
          ),
        )
      }
      const remaining = percent(windowValue.remainingPercent)
      const used = percent(windowValue.usedPercent)
      const resetAt = formatDateTime(windowValue.endTime)
      return h(
        'div',
        { className: 'dsh-minimax-usage-window' },
        h(
          'div',
          { className: 'dsh-minimax-usage-window-head' },
          h('span', { className: 'dsh-minimax-usage-window-label' }, label),
          h(
            'span',
            { className: 'dsh-minimax-usage-window-remaining' },
            remaining === null ? t('unavailable') : t('remaining', { percent: remaining }),
          ),
        ),
        h(
          'div',
          { className: 'dsh-minimax-usage-window-meta' },
          h('span', null, used === null ? '' : t('used', { percent: used })),
          resetAt === null ? null : h('span', null, t('resets', { time: resetAt })),
        ),
      )
    }

    function QuotaWidget({ bridge, state, t, useDocumentPortal }) {
      const [open, setOpen] = useState(false)
      const rootRef = useRef(null)
      const buttonRef = useRef(null)
      const panelRef = useRef(null)
      const autoRequested = useRef(false)
      const [clockNow, setClockNow] = useState(() => performance.now())
      const Portal = useDocumentPortal()
      const anchorName = `--dsh-minimax-usage-${useId().replace(/[^\w-]/g, '')}`

      const weekly = state.snapshot?.weekly ?? null
      const weeklyRemaining = weekly !== null && weekly.status !== 3
        ? percent(weekly.remainingPercent)
        : null
      const valueText = weeklyRemaining === null ? '—' : `${weeklyRemaining}%`
      const accessibleLabel = weeklyRemaining === null
        ? t('aria.noData')
        : t('aria.weekly', { percent: weeklyRemaining })

      useEffect(() => {
        if (!state.loaded) return
        if (state.snapshot !== null) {
          autoRequested.current = false
          return
        }
        if (autoRequested.current) return
        autoRequested.current = true
        void bridge.request('no-data')
      }, [state.loaded, state.snapshot])

      useEffect(() => {
        if (!open) return undefined
        const dismissOutside = event => {
          if (rootRef.current?.contains(event.target)) return
          if (panelRef.current?.contains(event.target)) return
          setOpen(false)
        }
        const dismissOnEscape = event => {
          if (event.key === 'Escape') {
            setOpen(false)
            buttonRef.current?.focus()
          }
        }
        const dismissOnOutsideClick = event => {
          if (rootRef.current?.contains(event.target)) return
          if (panelRef.current?.contains(event.target)) return
          setOpen(false)
        }
        document.addEventListener('pointerdown', dismissOutside, true)
        document.addEventListener('keydown', dismissOnEscape)
        document.addEventListener('click', dismissOnOutsideClick, true)
        return () => {
          document.removeEventListener('pointerdown', dismissOutside, true)
          document.removeEventListener('keydown', dismissOnEscape)
          document.removeEventListener('click', dismissOnOutsideClick, true)
        }
      }, [open])

      useEffect(() => {
        if (!open) return
        panelRef.current?.focus()
      }, [open])

      const queued = state.pending && !state.loading && state.pendingRemainingMs !== null
      useEffect(() => {
        if (!open || !queued) return undefined
        setClockNow(performance.now())
        const timer = setInterval(() => setClockNow(performance.now()), 250)
        return () => clearInterval(timer)
      }, [open, queued, state.pendingRemainingMs, state.receivedAt])

      const scheduledSeconds = queuedSeconds(state, clockNow)

      const toggle = () => {
        if (!open) void bridge.request('click')
        setOpen(!open)
      }

      const card = open
        ? h(
            Portal,
            null,
            h(
              'div',
              {
                ref: panelRef,
                className: 'dsh-minimax-usage-panel',
                role: 'dialog',
                'aria-label': t('title'),
                tabIndex: -1,
                'aria-busy': state.loading || state.pending ? true : undefined,
                style: { positionAnchor: anchorName },
                onClick: () => {
                  // The requirement makes a click on the opened card trigger
                  // one more quota request through the shared scheduler.
                  void bridge.request('click')
                },
              },
              h(
                'div',
                { className: 'dsh-minimax-usage-panel-header' },
                h('span', null, t('title')),
                h(
                  'span',
                  { className: 'dsh-minimax-usage-header-actions' },
                  statusText(t, state) === null
                    ? null
                    : h(
                        'span',
                        {
                          className: 'dsh-minimax-usage-status',
                          role: 'status',
                          'aria-live': 'polite',
                        },
                        statusText(t, state),
                      ),
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'dsh-minimax-usage-refresh',
                      onClick: event => {
                        event.stopPropagation()
                        void bridge.request('click')
                      },
                    },
                    t('refresh'),
                  ),
                ),
              ),
              renderWindow(t, t('fiveHour'), state.snapshot?.fiveHour ?? null),
              renderWindow(t, t('weekly'), weekly),
              h(
                'div',
                { className: 'dsh-minimax-usage-footer' },
                state.snapshot === null
                  ? (state.error ? null : t('noData'))
                  : t('updated', { time: formatDateTime(state.snapshot.fetchedAt) ?? '—' }),
                scheduledSeconds === null
                  ? null
                  : h(
                      'span',
                      {
                        className: 'dsh-minimax-usage-countdown',
                        role: 'timer',
                        'aria-live': 'off',
                      },
                      t('scheduledUpdate', { seconds: scheduledSeconds }),
                    ),
                state.error === null
                  ? null
                  : h(
                      'div',
                      {
                        className: 'dsh-minimax-usage-error',
                        role: 'status',
                        'aria-live': 'polite',
                      },
                      t(errorKey(state.error)),
                    ),
              ),
            ),
          )
        : null

      return h(
        React.Fragment,
        null,
        h('style', { key: 'styles' }, STYLES),
        h(
          'span',
          {
            ref: rootRef,
            className: 'dsh-minimax-usage-anchor',
            style: { anchorName },
          },
          h(
            Tooltip,
            {
              label: accessibleLabel,
              side: 'top',
              portal: true,
              delayMs: 200,
              disabled: open,
            },
            h(
              'button',
              {
                ref: buttonRef,
                type: 'button',
                className: 'dsh-minimax-usage-button',
                'aria-label': accessibleLabel,
                'aria-haspopup': 'dialog',
                'aria-expanded': open,
                onClick: toggle,
              },
              h(
                'span',
                { className: 'dsh-minimax-usage-track', 'aria-hidden': true },
                h('span', {
                  className: 'dsh-minimax-usage-fill',
                  style: { width: `${weeklyRemaining ?? 0}%` },
                }),
              ),
              h('span', { className: 'dsh-minimax-usage-value' }, valueText),
            ),
          ),
        ),
        card,
      )
    }

    function createEntry(bridge) {
      function MinimaxQuotaEntry(props) {
        const projection = props.useProjection('modelSelection')
        const subagent = props.useSession(session => session.subagent)
        const state = useSyncExternalStore(bridge.subscribe, bridge.getSnapshot)
        const projectionReady = projection !== undefined
        const selectedProvider = projectionReady ? projection?.next?.provider : undefined
        const fallbackProvider = projectionReady && (subagent === null || subagent === undefined)
          ? state.defaultProvider
          : null
        const provider = selectedProvider ?? fallbackProvider
        if (provider !== PROVIDER) return null
        return h(QuotaWidget, {
          bridge,
          state,
          t: props.t,
          useDocumentPortal: props.useDocumentPortal,
        })
      }
      return MinimaxQuotaEntry
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, 'en', EN), 'minimax-usage: English dictionary')
        ctx.effect(() => ctx.locale.register(NS, 'zh', ZH), 'minimax-usage: Chinese dictionary')

        const bridge = createBridge()
        bridge.start()
        ctx.effect(() => () => bridge.dispose(), 'minimax-usage: state bridge')

        const Entry = createEntry(bridge)
        ctx.slots.inject('conversation.composer.dock', () => ctx.slots.register({
          name: 'conversation.composer.dock',
          id: SLOT_ID,
          order: -1,
          locale: NS,
        }, Entry))
      },
    }
  },
})
