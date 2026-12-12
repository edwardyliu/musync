import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  activateUpdate,
  isStandalone,
  registerServiceWorker,
  requestPersistentStorage,
  SKIP_WAITING_MESSAGE,
  SW_URL,
  unregisterServiceWorkers,
} from '@/lib/pwa'

type Listener = () => void

/** Minimal EventTarget-ish stub for ServiceWorker / ServiceWorkerRegistration. */
function emitter<T extends object>(props: T) {
  const listeners = new Map<string, Listener[]>()
  return Object.assign(props, {
    addEventListener: (type: string, fn: Listener) =>
      listeners.set(type, [...(listeners.get(type) ?? []), fn]),
    emit: (type: string) => listeners.get(type)?.forEach((fn) => fn()),
  })
}

function stubServiceWorker(registration: object, controller: object | null = {}) {
  const container = emitter({
    controller,
    register: vi.fn().mockResolvedValue(registration),
    getRegistrations: vi.fn().mockResolvedValue([registration]),
  })
  vi.stubGlobal('navigator', { ...navigator, serviceWorker: container })
  vi.stubGlobal('isSecureContext', true)
  return container
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('ui/src/lib/pwa', () => {
  it('detects iOS and display-mode standalone', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: false }))
    expect(isStandalone()).toBe(false)

    vi.stubGlobal('matchMedia', () => ({ matches: true }))
    expect(isStandalone()).toBe(true)

    vi.stubGlobal('matchMedia', () => ({ matches: false }))
    vi.stubGlobal('navigator', { ...navigator, standalone: true })
    expect(isStandalone()).toBe(true)
  })

  it('skips registration without service worker support or a secure context', async () => {
    const onUpdateReady = vi.fn()
    expect(await registerServiceWorker({ onUpdateReady })).toBeUndefined()

    stubServiceWorker(emitter({ waiting: null, installing: null, update: vi.fn() }))
    vi.stubGlobal('isSecureContext', false)
    expect(await registerServiceWorker({ onUpdateReady })).toBeUndefined()
  })

  it('registers /sw.js and reports waiting and newly installed workers', async () => {
    const waiting = { postMessage: vi.fn() }
    const installing = emitter({ state: 'installing' })
    const registration = emitter({
      waiting,
      installing: null as unknown,
      update: vi.fn().mockResolvedValue(undefined),
    })
    const container = stubServiceWorker(registration)
    const onUpdateReady = vi.fn()

    await registerServiceWorker({ onUpdateReady })
    expect(container.register).toHaveBeenCalledWith(SW_URL, { scope: '/', updateViaCache: 'none' })
    expect(onUpdateReady).toHaveBeenCalledWith(waiting)

    registration.installing = installing
    registration.emit('updatefound')
    installing.state = 'installed'
    installing.emit('statechange')
    expect(onUpdateReady).toHaveBeenLastCalledWith(installing)
  })

  it('checks for updates when the app returns to the foreground (throttled)', async () => {
    vi.useFakeTimers()
    const registration = emitter({
      waiting: null,
      installing: null,
      update: vi.fn().mockRejectedValue(new Error('offline')),
    })
    stubServiceWorker(registration, null)
    await registerServiceWorker({ onUpdateReady: vi.fn() })

    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
    document.dispatchEvent(new Event('visibilitychange'))
    expect(registration.update).not.toHaveBeenCalled()

    vi.advanceTimersByTime(31 * 60_000)
    document.dispatchEvent(new Event('visibilitychange'))
    expect(registration.update).toHaveBeenCalledTimes(1)

    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    vi.advanceTimersByTime(31 * 60_000)
    document.dispatchEvent(new Event('visibilitychange'))
    expect(registration.update).toHaveBeenCalledTimes(1)
    vi.useRealTimers()
  })

  it('activates a waiting worker and reloads once on controller change', () => {
    const container = stubServiceWorker({})
    const reload = vi.fn()
    vi.stubGlobal('location', { ...window.location, reload })
    const waiting = { postMessage: vi.fn() } as unknown as ServiceWorker

    activateUpdate(waiting)
    expect(waiting.postMessage).toHaveBeenCalledWith(SKIP_WAITING_MESSAGE)
    container.emit('controllerchange')
    container.emit('controllerchange')
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('unregisters workers in development', async () => {
    const registration = { unregister: vi.fn().mockResolvedValue(true) }
    stubServiceWorker(registration)
    await unregisterServiceWorkers()
    expect(registration.unregister).toHaveBeenCalled()
  })

  it('requests persistent storage without ever throwing', async () => {
    vi.stubGlobal('navigator', { ...navigator, storage: undefined })
    expect(await requestPersistentStorage()).toBe(false)

    vi.stubGlobal('navigator', {
      ...navigator,
      storage: { persisted: vi.fn().mockResolvedValue(true), persist: vi.fn() },
    })
    expect(await requestPersistentStorage()).toBe(true)

    const persist = vi.fn().mockResolvedValue(true)
    vi.stubGlobal('navigator', {
      ...navigator,
      storage: { persisted: vi.fn().mockResolvedValue(false), persist },
    })
    expect(await requestPersistentStorage()).toBe(true)
    expect(persist).toHaveBeenCalled()

    vi.stubGlobal('navigator', {
      ...navigator,
      storage: { persisted: vi.fn().mockRejectedValue(new Error('denied')), persist },
    })
    expect(await requestPersistentStorage()).toBe(false)
  })
})
