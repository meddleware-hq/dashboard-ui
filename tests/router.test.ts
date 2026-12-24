// The route table is the dashboard's contract with the embedded tools (copy review 2, approved 2026-11-20): Tools at `/`, every tool as a
// tab of the console at `/tools/<id>` (never an iframe), the treasury at `/treasury`, the old addresses redirecting, and no DAO surface while
// governance is retired. The router is the dashboard's own (workspace FU-0231, D211): these tests also pin how it navigates, that it follows
// the back and forward buttons, leaves modified clicks to the browser and stores nothing in the visitor's browser. Mounting is covered by the
// browser spec in e2e/.
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

// The screens are stubbed: these tests pin the router, not what it shows (the real views pull in every tool package).
vi.mock('../src/views/ToolsView.vue', () => ({ default: { name: 'ToolsStub', template: '<p>tools</p>' } }))
vi.mock('../src/views/ToolConsole.vue', () => ({ default: { name: 'ConsoleStub', template: '<p>console</p>' } }))
vi.mock('@meddleware/treasury-ui', () => ({ TreasuryView: { name: 'TreasuryStub', template: '<p>treasury</p>' } }))

// Imported after the mocks are in place.
const { default: router, ROUTES, createDashboardRouter, normalise, resolve } = await import('../src/router/index.js')
const { TOOLS } = await import('../src/tools.js')

/** The record for a path pattern. */
const byPath = (path: string) => ROUTES.find((r) => r.path === path)

// Every test starts at the root with an empty history entry, so the address bar's state does not leak between tests.
beforeEach(() => {
  window.history.replaceState(null, '', '/')
})

// The table: where each address goes.
describe('the route table', () => {
  it('serves Tools at /, the tool console at /tools/:tool and the treasury at /treasury', () => {
    expect(byPath('/')?.name).toBe('tools')
    expect(byPath('/tools/:tool')?.name).toBe('tool')
    expect(byPath('/treasury')?.name).toBe('treasury')
    expect(resolve('/').name).toBe('tools')
    expect(resolve('/tools/sealed-storage')).toMatchObject({ name: 'tool', params: { tool: 'sealed-storage' }, path: '/tools/sealed-storage' })
    expect(resolve('/treasury')).toMatchObject({ name: 'treasury', title: 'Treasury' })
  })

  it('redirects the old addresses: /blockchain and /tools to Tools, each old tool path to its tool', () => {
    expect(resolve('/blockchain').path).toBe('/')
    expect(resolve('/tools').path).toBe('/')
    for (const [path, to] of [
      ['/walrus', '/tools/walrus-storage'],
      ['/walrus-storage', '/tools/walrus-storage'],
      ['/sealed-storage', '/tools/sealed-storage'],
      ['/access-gate', '/tools/access-gate'],
      ['/token-deployer', '/tools/token-issuance'],
      ['/token-issuance', '/tools/token-issuance'],
    ]) {
      expect(resolve(path).path, path).toBe(to)
      expect(resolve(path).name, path).toBe('tool')
    }
  })

  it('sends an unknown tool back to the tool list', () => {
    expect(resolve('/tools/no-such-tool')).toMatchObject({ path: '/', name: 'tools' })
  })

  it('has no DAO route while the DAO view is retired', () => {
    expect(ROUTES.some((r) => r.path.startsWith('/dao'))).toBe(false)
    expect(resolve('/dao').name).toBeUndefined()
  })

  it('resolves every other path to no screen', () => {
    expect(resolve('/no-such-page')).toMatchObject({ name: undefined, component: undefined })
  })

  it('ignores a trailing slash, the query and the fragment when matching', () => {
    expect(normalise('/treasury/?x=1#top')).toBe('/treasury')
    expect(resolve('/treasury/').name).toBe('treasury')
  })

  it('lazy-loads the screens (a tool loads only on navigation) and gives each screen one component', () => {
    for (const r of ROUTES.filter((x) => !x.redirect || x.load)) {
      expect(typeof r.load, r.path).toBe('function')
    }
    // The same screen resolves to the same component object, so a navigation between two tools does not remount the console.
    expect(resolve('/tools/access-gate').component).toBe(resolve('/tools/walrus-storage').component)
  })
})

// Navigation: push, replace, the back and forward buttons, and links.
describe('navigation', () => {
  // A router of its own per test, so the shared one's state does not carry over.
  let r: ReturnType<typeof createDashboardRouter>
  beforeEach(async () => {
    r = createDashboardRouter()
    r.install()
    await r.isReady()
  })
  afterEach(() => vi.restoreAllMocks())

  it('starts at the address the page was opened at, following a redirect with replace and keeping the query', async () => {
    // An old address with a query and a fragment: the redirect must keep both and must not add a history entry.
    window.history.replaceState(null, '', '/walrus?from=old#top')
    const fresh = createDashboardRouter()
    const length = window.history.length
    await fresh.isReady()
    expect(fresh.current.value.path).toBe('/tools/walrus-storage')
    expect(window.location.pathname + window.location.search + window.location.hash).toBe('/tools/walrus-storage?from=old#top')
    expect(window.history.length).toBe(length)
  })

  it('push adds a history entry and shows the screen; pushing the current address adds none', async () => {
    // vue-router added no entry for a push to the current address either; a double click must not need two backs.
    const push = vi.spyOn(window.history, 'pushState')
    await r.push('/treasury')
    expect(r.current.value.name).toBe('treasury')
    expect(window.location.pathname).toBe('/treasury')
    await r.push('/treasury')
    expect(push).toHaveBeenCalledTimes(1)
  })

  it('replace changes the address without a new entry (a tab switch)', async () => {
    const push = vi.spyOn(window.history, 'pushState')
    const replace = vi.spyOn(window.history, 'replaceState')
    await r.push('/tools/walrus-storage')
    await r.replace('/tools/access-gate')
    expect(push).toHaveBeenCalledTimes(1)
    expect(replace).toHaveBeenCalledTimes(1)
    expect(r.current.value.params.tool).toBe('access-gate')
  })

  it('follows the back and forward buttons', async () => {
    // jsdom does not move through history on back(), so the test sets the address the browser would show and fires its event.
    await r.push('/treasury')
    window.history.replaceState(null, '', '/tools/sealed-storage')
    window.dispatchEvent(new PopStateEvent('popstate'))
    await vi.waitFor(() => expect(r.current.value.path).toBe('/tools/sealed-storage'))
  })

  it('keeps the current screen when the next one cannot load, and says why in the console', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    // A fresh copy of the router module whose treasury import fails (loaders are memoised per module, so the shared copy has loaded it).
    vi.resetModules()
    vi.doMock('@meddleware/treasury-ui', () => {
      throw new Error('offline')
    })
    try {
      const fresh = await import('../src/router/index.js')
      const failing = fresh.createDashboardRouter()
      await failing.push('/')
      await failing.push('/treasury')
      expect(failing.current.value.name).toBe('tools')
      expect(error).toHaveBeenCalled()
    } finally {
      vi.doUnmock('@meddleware/treasury-ui')
    }
  })

  it('follows a plain left click in place and leaves a modified click, another button or a new-tab target to the browser', () => {
    const push = vi.spyOn(r, 'push')
    // A click on a fresh anchor (the listener's currentTarget), with the given mouse details; true when the router took it over.
    const click = (init: MouseEventInit, target?: string) => {
      const a = document.createElement('a')
      if (target) a.setAttribute('target', target)
      const e = new MouseEvent('click', { cancelable: true, ...init })
      Object.defineProperty(e, 'currentTarget', { value: a })
      r.follow(e, '/treasury')
      return e.defaultPrevented
    }
    expect(click({ button: 0 })).toBe(true)
    expect(click({ button: 0, ctrlKey: true })).toBe(false)
    expect(click({ button: 0, metaKey: true })).toBe(false)
    expect(click({ button: 0, shiftKey: true })).toBe(false)
    expect(click({ button: 1 })).toBe(false)
    expect(click({ button: 0 }, '_blank')).toBe(false)
    expect(push).toHaveBeenCalledTimes(1)
  })

  it('stores nothing: no Web Storage and no history state (D134)', async () => {
    // Both Storage areas share one prototype, so one spy sees a write to either.
    const set = vi.spyOn(Storage.prototype, 'setItem')
    const push = vi.spyOn(window.history, 'pushState')
    await r.push('/tools/token-issuance')
    await r.replace('/tools/walrus-storage')
    expect(set).not.toHaveBeenCalled()
    expect(window.sessionStorage.length).toBe(0)
    expect(window.localStorage.length).toBe(0)
    for (const call of push.mock.calls) expect(call[0]).toBeNull()
    expect(window.history.state).toBeNull()
  })

  it('writes links with the base path', () => {
    expect(r.href('/treasury')).toBe('/treasury')
    expect(router.href('/')).toBe('/')
  })
})

// The tools are imported from their own packages, lazily, and never embedded in an iframe.
describe('tool mounting', () => {
  const tools = readFileSync(join(import.meta.dirname, '..', 'src', 'tools.ts'), 'utf8')

  it('imports each tool view from its own package, lazily', () => {
    for (const [pkg, exported] of [
      ['@meddleware/walrus-storage-ui', 'WalrusStorageView'],
      ['@meddleware/sealed-storage-ui', 'SealedStorageView'],
      ['@meddleware/access-gate-ui', 'AccessGateView'],
      ['@meddleware/token-issuance-ui', 'TokenIssuanceView'],
    ]) {
      expect(tools).toContain(`import('${pkg}').then((m) => m.${exported})`)
    }
    expect(TOOLS.map((t) => t.id)).toEqual(['walrus-storage', 'sealed-storage', 'access-gate', 'token-issuance'])
  })

  it('never embeds a tool in an iframe', () => {
    const src = ['src/tools.ts', 'src/App.vue', 'src/views/ToolConsole.vue', 'src/views/ToolsView.vue']
      .map((f) => readFileSync(join(import.meta.dirname, '..', f), 'utf8'))
      .join('\n')
    expect(src).not.toMatch(/<iframe/i)
  })

  it('depends on no third-party router (vue-router 5.5+ writes sessionStorage on load: FU-0231)', () => {
    const pkg = JSON.parse(readFileSync(join(import.meta.dirname, '..', 'package.json'), 'utf8')) as Record<string, Record<string, string>>
    expect({ ...pkg.dependencies, ...pkg.devDependencies }).not.toHaveProperty('vue-router')
  })
})
