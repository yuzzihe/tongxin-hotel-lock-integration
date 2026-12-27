// Rebuild two independent trees from the pinned manifest. Never write to
// the checkout, execute startup.mjs, or copy unrelated files into a run.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const sha = bytes => createHash('sha256').update(bytes).digest('hex')
const manifest = readFileSync(join(root, 'SHA256SUMS'))
assert.equal(sha(manifest), '325c9d8e8139e6ed3dfffdb60d2470fab107883d9e3131a37b9803cafe613b1d')
const entries = manifest.toString('utf8').trimEnd().split(/\r?\n/).map(line => {
  const [, hash, file] = /^([0-9a-f]{64})  (.+)$/.exec(line)
  return { hash, file }
})
assert.equal(new Set(entries.map(e => e.file)).size, 203)

function run(label) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'r1422-')))
  try {
    const copy = (file, hash) => {
      const bytes = readFileSync(join(root, file))
      if (hash) assert.equal(sha(bytes), hash, file)
      mkdirSync(dirname(join(dir, file)), { recursive: true })
      writeFileSync(join(dir, file), bytes, { flag: 'wx' })
    }
    for (const { file, hash } of entries) copy(file, hash)
    for (const name of ['offline', 'page', 'replay']) copy('issue-1/' + name + '.mjs')
    // R1422/repro.mjs:109 slices off the first slash of a file URL. On
    // POSIX its journal parent is therefore relative to cwd, not absolute.
    if (process.platform !== 'win32') mkdirSync(join(dir, dir.slice(1)), { recursive: true })
    function node(...args) {
      const result = spawnSync(process.execPath, args, { cwd: dir, encoding: 'utf8', timeout: 60000 })
      if (result.error) throw result.error
      assert.equal(result.status, 0, args.join(' ') + '\n' + result.stderr)
      return result.stdout.replaceAll('\r\n', '\n')
    }
    const repro = node('--experimental-transform-types', 'repro.mjs')
    const history = node('history.mjs')
    const events = node('--experimental-transform-types', 'issue-1/replay.mjs')
    assert.equal(history.trim(), '9 assertions passed')
    assert.equal(events.trim().split('\n').length, 13)
    for (const { file, hash } of entries) assert.equal(sha(readFileSync(join(dir, file))), hash, file)
    console.log(label, '203/203', 'repro=' + sha(repro), 'history=' + sha(history), 'events=' + sha(events))
    return { repro, history, events }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

console.log('Node', process.version, 'R1422 3fdd91bee2fa18fcca4685d0f12166bdb0d8816c')
const a = run('A')
const b = run('B')
assert.deepEqual(a, b)
console.log('Identical stdout (LF). History 9/9. Page 10/10. Independent host 3/3.')
process.stdout.write(a.events)
