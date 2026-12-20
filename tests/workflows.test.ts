// Release-gate contract (audit F10, F13, F14, F15): both release workflows prove the tagged commit passed exactly what CI runs
// (by reading its green result, or by running CI when there is none), CI runs every check this repository has, and the image
// build refuses an inline script. A check removed from CI (or a release path that skips it) fails here.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

// The repository root, a reader for files relative to it, and the workflow and scripts under test.
const root = join(import.meta.dirname, '..')
const read = (p: string) => readFileSync(join(root, p), 'utf8')

const ci = read('.github/workflows/node-ci.yml')
const scripts = (JSON.parse(read('package.json')) as { scripts: Record<string, string> }).scripts

// CI runs every check this repository has, with actions pinned by commit hash.
describe('CI (node-ci.yml)', () => {
  it('is callable by the release workflows', () => {
    expect(ci).toMatch(/workflow_call:/)
  })

  it.each([
    'npx mw-audit-gate',
    'npx mw-sync --check',
    'npm audit signatures',
    'npm run type-check',
    'npm run lint:css',
    'npm run lint:js',
    'npm run lint:html',
    'npm test',
    'npm run build',
    'npm run check:csp',
    'npm run check:licenses',
    'bash scripts/smoke.sh',
    'scan-type: fs',
  ])('runs %s', (step) => {
    expect(ci).toContain(step)
  })

  // The browser tests are the fleet's reusable workflow (web-foundation, FU-0025), pinned by a full commit hash like every action, run with the newer npm this app builds with.
  it('runs the browser tests through the fleet reusable workflow, pinned by commit hash', () => {
    expect(ci).toMatch(/uses: meddleware-hq\/web-foundation\/\.github\/workflows\/browser-tests\.yml@[0-9a-f]{40} # a commit of meddleware-hq\/web-foundation/)
    expect(ci).toMatch(/upgrade-npm: true/)
  })

  it('runs every script it names (no --if-present on a script that exists)', () => {
    for (const [, name] of ci.matchAll(/npm run ([\w:-]+)/g)) expect(scripts, name).toHaveProperty(name!)
    expect(ci).not.toContain('--if-present')
  })

  it('verifies signatures with an npm client that can read current attestations', () => {
    const upgrade = ci.indexOf('npm install -g npm@11.20.0')
    expect(upgrade).toBeGreaterThan(-1)
    expect(upgrade).toBeLessThan(ci.indexOf('npm audit signatures'))
  })

  it('pins every third-party action by full commit SHA', () => {
    const uses = [...ci.matchAll(/uses:\s*(\S+)/g)].map((m) => m[1]!)
    expect(uses.length).toBeGreaterThan(0)
    for (const u of uses) expect(u).toMatch(/@[0-9a-f]{40}$/)
  })
})

// Both release workflows prove CI passed on the tagged commit before anything is built or published: the verify job reads the green
// result of node-ci.yml for that commit, and a fallback job runs the full CI workflow when there is no such result.
describe('release workflows', () => {
  it.each(['.github/workflows/docker-publish.yml', '.github/workflows/npm-publish.yml'])(
    '%s reads the green CI result of the tagged commit',
    (file) => {
      expect(read(file)).toMatch(/verify:\n(?:\s+.*\n)*?\s+uses: meddleware-hq\/web-foundation\/\.github\/workflows\/require-green-ci\.yml@[0-9a-f]{40}/)
    },
  )

  it.each(['.github/workflows/docker-publish.yml', '.github/workflows/npm-publish.yml'])(
    '%s runs the full CI workflow when there is no green result, and publishes only after either proved the commit',
    (file) => {
      const text = read(file)
      expect(text).toMatch(/\n  ci:\n(?:\s+.*\n)*?\s+uses: \.\/\.github\/workflows\/node-ci\.yml/)
      expect(text).toContain("needs.verify.outputs.green == 'true' || needs.ci.result == 'success'")
    },
  )
})

// The image build refuses an inline script and runs unprivileged.
describe('Dockerfile', () => {
  it('fails the image build on an inline script', () => {
    expect(read('Dockerfile')).toMatch(/RUN npx mw-check-csp-inline "\${CSP}" dist/)
  })

  it('runs as the unprivileged user', () => {
    expect(read('Dockerfile')).toMatch(/^USER 65534:65534$/m)
  })
})
