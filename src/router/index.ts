// The dashboard's router: three screens (the tool list, the tool console and the treasury) and the redirects from addresses that earlier
// versions used. The route table below says what each address shows.
//
// It is the dashboard's own, on the browser's History API, instead of vue-router: from 5.5 on vue-router writes `vue-router:scroll` to
// sessionStorage on the first navigation, from its core and whatever the options, and the platform stores nothing before the visitor acts
// (D134, PECR Sch. A1; workspace FU-0231, D211). It keeps what the dashboard used of vue-router and nothing else: a route table, redirects,
// lazy screens, push and replace, the back and forward buttons. It writes no Web Storage and no history state, and it never moves the scroll
// position (the browser restores it on back and forward, as before).
import { defineAsyncComponent, shallowRef, type Component, type Ref } from 'vue'
import { toolById } from '../tools.js'

/** One address the dashboard answers: a screen (`load`) or a redirect (`redirect`), never both. */
export interface RouteRecord {
  /** The address, with `:name` for one path segment (only `/tools/:tool` uses it). */
  path: string
  /** The screen's name, read by the shell to mark the open sidebar item. */
  name?: string
  /** The page title when the screen does not name itself (the tool console names the open tool). */
  title?: string
  /** Load the screen's component, on the first navigation to it only (a tool's dependencies, the Walrus wasm included, load on demand). */
  load?: () => Promise<Component>
  /** Where the address goes instead: a fixed path, or a function of the parameters that returns a path, or nothing to stay. */
  redirect?: string | ((params: Record<string, string>) => string | undefined)
}

/** Where the dashboard is: the path, the matched screen and its parameters (nothing matched for an unknown address). */
export interface RouteLocation {
  /** The path, without the site's base. */
  path: string
  /** The matched screen's name, or undefined when no screen matches. */
  name: string | undefined
  /** The `:name` segments of the matched path. */
  params: Record<string, string>
  /** The matched screen's title, if it has one. */
  title: string | undefined
  /** The matched screen's component (lazy), or undefined when no screen matches. */
  component: Component | undefined
}

// The dashboard (copy review 2, approved 2026-11-20):
//   /             → Tools: the tools available now, a card each.
//   /tools/<id>   → the tool console: every tool as a tab, the address naming the open one.
//   /treasury     → Meddleware's own funds, in public (also linked from the footer).
// Each tool renders inline from its own package (no iframes), sharing the dashboard's wallet through the @meddleware/wallet-adapter
// singleton. Screens are lazy so a tool's dependencies (the Walrus wasm included) load only on navigation.
/** The route table. */
export const ROUTES: readonly RouteRecord[] = [
  { path: '/', name: 'tools', title: 'Tools', load: () => import('../views/ToolsView.vue').then((m) => m.default) },
  // An unknown tool goes back to the tool list; the page title is the open tool's name (App.vue reads it from the tool list).
  {
    path: '/tools/:tool',
    name: 'tool',
    title: 'Tools',
    load: () => import('../views/ToolConsole.vue').then((m) => m.default),
    redirect: (params) => (toolById(params.tool ?? '') ? undefined : '/'),
  },
  { path: '/tools', redirect: '/' },
  { path: '/treasury', name: 'treasury', title: 'Treasury', load: () => import('@meddleware/treasury-ui').then((m) => m.TreasuryView) },
  // DAO is retired from the dashboard until governance is usable: there is no route for it (the dao-ui package is not a dependency).

  // Old addresses: the tools section was /blockchain, and each tool once had its own path.
  { path: '/blockchain', redirect: '/' },
  { path: '/walrus', redirect: '/tools/walrus-storage' },
  { path: '/walrus-storage', redirect: '/tools/walrus-storage' },
  { path: '/sealed-storage', redirect: '/tools/sealed-storage' },
  { path: '/access-gate', redirect: '/tools/access-gate' },
  { path: '/token-deployer', redirect: '/tools/token-issuance' },
  { path: '/token-issuance', redirect: '/tools/token-issuance' },
]

// More redirects than this in one navigation is a loop in the table; the navigation then stops where it is.
const MAX_REDIRECTS = 8

// The site's base path from Vite (`/` for the dashboard), without its trailing slash, so `${BASE}${path}` is the address in the bar.
const BASE = (import.meta.env.BASE_URL ?? '/').replace(/\/$/, '')

// One lazy component per screen, made once, so a screen keeps its identity across navigations (KeepAlive and the tab state rely on it).
const components = new Map<RouteRecord, Component>()
// The loaders, memoised, so preloading a screen before showing it and the async component share one import.
const loaders = new Map<RouteRecord, () => Promise<Component>>()

/** The memoised loader of a screen. */
function loaderOf(record: RouteRecord): (() => Promise<Component>) | undefined {
  if (!record.load) return undefined
  let loader = loaders.get(record)
  if (!loader) {
    // A failed import is forgotten, so the next navigation tries again instead of keeping the failure.
    let pending: Promise<Component> | undefined
    const load = record.load
    loader = () => (pending ??= load().catch((err: unknown) => {
      pending = undefined
      throw err
    }))
    loaders.set(record, loader)
  }
  return loader
}

/** The lazy component of a screen, made on first use. */
function componentOf(record: RouteRecord): Component | undefined {
  const loader = loaderOf(record)
  if (!loader) return undefined
  let component = components.get(record)
  if (!component) {
    component = defineAsyncComponent(loader)
    components.set(record, component)
  }
  return component
}

/** Match a path against one record's pattern; the parameters when it matches, undefined otherwise. */
function matchPath(pattern: string, path: string): Record<string, string> | undefined {
  const want = pattern.split('/')
  const have = path.split('/')
  if (want.length !== have.length) return undefined
  const params: Record<string, string> = {}
  for (const [i, part] of want.entries()) {
    const seg = have[i] ?? ''
    if (part.startsWith(':')) {
      // An empty segment never fills a parameter (`/tools/` is not a tool).
      if (!seg) return undefined
      try {
        params[part.slice(1)] = decodeURIComponent(seg)
      } catch {
        return undefined
      }
    } else if (part !== seg) {
      return undefined
    }
  }
  return params
}

/** The path a visitor asked for, normalised: no base, no query or fragment, no trailing slash except the root. */
export function normalise(path: string): string {
  let p = path.split(/[?#]/, 1)[0] ?? '/'
  if (BASE && (p === BASE || p.startsWith(`${BASE}/`))) p = p.slice(BASE.length)
  if (!p.startsWith('/')) p = `/${p}`
  return p.length > 1 ? p.replace(/\/+$/, '') || '/' : p
}

/** Where a path ends up: redirects followed, then the matched screen, or a location with no screen for an unknown address. */
export function resolve(path: string): RouteLocation {
  let current = normalise(path)
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const hit = ROUTES.map((record) => ({ record, params: matchPath(record.path, current) })).find((m) => m.params)
    if (!hit?.params) return { path: current, name: undefined, params: {}, title: undefined, component: undefined }
    const { record, params } = hit
    const to = typeof record.redirect === 'function' ? record.redirect(params) : record.redirect
    if (to !== undefined && normalise(to) !== current) {
      current = normalise(to)
      continue
    }
    return { path: current, name: record.name, params, title: record.title, component: componentOf(record) }
  }
  return { path: current, name: undefined, params: {}, title: undefined, component: undefined }
}

/** Where the router is before its first navigation: no screen, so nothing is shown until the address the page opened at is resolved. */
const START: RouteLocation = { path: '/', name: undefined, params: {}, title: undefined, component: undefined }

/** The record a resolved location shows, to preload its screen. */
function recordOf(location: RouteLocation): RouteRecord | undefined {
  return ROUTES.find((r) => r.name !== undefined && r.name === location.name)
}

/** The dashboard's router: the current location, navigation, and the plugin that starts it. */
export interface Router {
  /** The current location (reactive). */
  readonly current: Readonly<Ref<RouteLocation>>
  /** The route table, for the tests. */
  readonly routes: readonly RouteRecord[]
  /** The address to put in a link's `href` for a dashboard path. */
  href(path: string): string
  /** Go to a path, adding a history entry (none when it is the current location). Resolves when the screen is shown. */
  push(path: string): Promise<void>
  /** Go to a path, replacing the current history entry (tab switches, so back returns to where the visitor came from). */
  replace(path: string): Promise<void>
  /** Follow a link click in place; a click with a modifier key, another button or to another origin is left to the browser. */
  follow(event: MouseEvent, path: string): void
  /** Resolves once the first location is shown. */
  isReady(): Promise<void>
  /** Vue plugin (`app.use(router)`): show the address the page was opened at and follow the back and forward buttons. Components reach the
   * router through useRoute and useRouter below (one router per page), so the app itself gets nothing. */
  install(): void
}

/** Make the router (one per app; the dashboard has exactly one, exported below). */
export function createDashboardRouter(): Router {
  const current = shallowRef<RouteLocation>(START)
  // Each navigation takes a number; a slower one that finishes after a newer one has started is dropped.
  let seq = 0
  let ready: Promise<void> | undefined
  let listening = false

  /** Load the screen, then show the location and, unless told otherwise, write the address bar. */
  async function go(path: string, mode: 'push' | 'replace' | 'none'): Promise<void> {
    const n = ++seq
    const to = resolve(path)
    const record = recordOf(to)
    try {
      // Load the screen first, so the old one stays until the new one can be shown (as vue-router did).
      if (record) await loaderOf(record)?.()
    } catch (err) {
      // The screen could not load (a network failure on a lazy chunk): stay where we are, and say why in the console.
      console.error('dashboard: the screen could not load', err)
      return
    }
    if (n !== seq) return
    const url = `${BASE}${to.path}`
    // The query and the fragment of the address the visitor opened stay when the path only changes by a redirect.
    const keep = mode === 'none' ? `${window.location.search}${window.location.hash}` : ''
    if (mode === 'push' && to.path !== current.value.path) window.history.pushState(null, '', url)
    else if (mode === 'replace' && to.path !== current.value.path) window.history.replaceState(null, '', url)
    else if (mode === 'none' && normalise(window.location.pathname) !== to.path) window.history.replaceState(null, '', `${url}${keep}`)
    current.value = to
  }

  const router: Router = {
    current,
    routes: ROUTES,
    href: (path) => `${BASE}${normalise(path)}`,
    push: (path) => go(path, 'push'),
    replace: (path) => go(path, 'replace'),
    follow(event, path) {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
      const target = (event.currentTarget as HTMLElement | null)?.getAttribute?.('target')
      if (target && target !== '_self') return
      event.preventDefault()
      void router.push(path)
    },
    isReady: () => (ready ??= go(window.location.pathname, 'none')),
    install() {
      if (!listening) {
        listening = true
        // Back and forward: show the address the browser moved to (a redirect then replaces that entry).
        window.addEventListener('popstate', () => void go(window.location.pathname, 'none'))
      }
      void router.isReady()
    },
  }
  return router
}

/** The one router the app uses. */
const router = createDashboardRouter()
export default router

/** The current location, for a component (reactive; one router per page). */
export function useRoute(): Readonly<Ref<RouteLocation>> {
  return router.current
}

/** The router, for a component that navigates. */
export function useRouter(): Router {
  return router
}
