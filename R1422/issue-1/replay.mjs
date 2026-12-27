// Node 24.24.0, no packages. Run in its own process (fixed clock).
import assert from 'node:assert/strict'
import { openPage } from './page.mjs'
import { withDesk, isolatedHost } from './offline.mjs'

Date.now = () => 1800000000000
let serial = 0
const uuid = () => '00000000-0000-4000-8000-' + String(++serial).padStart(12, '0')
const emit = record => console.log(JSON.stringify(record))
const checkMessages = process.argv.includes('--check-messages')
const wrongMessages = []

// The controls come from renderRooms(), checkin() and 打开发卡(). No direct
// calls to the preparation/confirmation handlers and no injected card state.
async function exercise(scene, variant, fetch, result) {
  const { document, byId, scene: activeScene } = await openPage(fetch, uuid)
  const checkin = scene === 'checkin'
  const button = document.querySelector(checkin ? '[data-db-checkin]' : '[data-db-issue]')
  assert.equal(checkin ? button.dataset.dbCheckin : button.dataset.dbIssue, '176')
  assert.ok(await button.fire('click'))
  assert.equal(byId('preview-dialog').open, true)
  assert.equal(byId('dialog-title').textContent, checkin ? '101 · 入住登记' : '101 · 客人卡发卡')
  if (checkin) {
    byId('db-guest').value = 'fixture'
    byId('db-arrival').value = '2027-01-15T15:00'
    byId('db-departure').value = '2027-01-15T16:10'
    assert.equal(byId('dialog-confirm').textContent, '保存入住登记')
    assert.ok(await byId('dialog-confirm').fire('click'))
  }
  const prepare = byId('db-issue-prepare')
  if (variant === 'readonly' || variant === 'unchanged') {
    assert.equal(prepare, null)
    assert.equal(byId('db-issue-card-body'), null)
    assert.equal(byId('dialog-confirm').textContent, variant === 'readonly' ? '刷新房态核对' : '完成')
    result.message = byId('dialog-body').firstElementChild.textContent
    result.confirm = 'unreached'
    return
  }

  assert.equal(activeScene(), scene)
  assert.ok(await prepare.fire('click'))
  assert.equal(prepare.isConnected, false, 'must check the newly rendered panel')
  const controls = byId('db-issue-card-body').querySelectorAll('button')
  const confirmations = controls.filter(b => b.textContent === '确认房锁与单房策略')
  for (const id of ['db-evidence-confirm', 'db-evidence-consent', 'db-issue-explicit-read', 'db-issue-confirm']) {
    assert.equal(byId(id), null, id)
  }
  result.message = byId('instant-record').firstElementChild.textContent
  if (variant === 'normal') {
    assert.equal(confirmations.length, 1)
    assert.equal(confirmations[0].disabled, true)
    assert.ok(confirmations[0].onclick == null)
    assert.equal(await confirmations[0].fire('click'), false)
    assert.equal(byId('db-issue-prepare'), null)
    result.confirm = 'disabled'
  } else {
    assert.equal(confirmations.length, 0)
    assert.ok(byId('db-issue-prepare'))
    result.confirm = 'absent'
  }
}

// Expected wire result, message, and how far the real preparation path gets.
const cases = [
  ['checkin', 'readonly', 403, 'query_only_route_disabled', /仅支持查询|当前账号无此操作权限/],
  ['checkin', 'unchanged', undefined, undefined, /房态待核对/],
  ...['checkin', 'room'].flatMap(scene => [
    [scene, 'normal', 200, 'prepared', /准备完成，当前仅可预览/],
    [scene, 'plus-1ms', 200, 'prepared', /有效期与当前住单不一致/]
  ]),
  ['room', 'no-port', 403, 'trusted_room_policy_sources_unavailable', /未能核实发卡条件/],
  ['room', 'no-stay', 403, 'not_checked_in', /没有有效住单/],
  ['room', 'no-permission', 403, 'op_not_permitted', /当前员工没有发卡权限/],
  ['room', 'stale', 403, 'evidence_context_changed', /核对住单和版本|evidence_context_changed/]
]

for (const [scene, variant, http, reply, message] of cases) {
  const r = await withDesk(scene, variant, (fetch, result) => exercise(scene, variant, fetch, result))
  const { calls: c } = r
  const save = Number(scene === 'checkin')
  const reachesPreview = Number(!['readonly', 'unchanged'].includes(variant))
  const prepares = Number(http === 200)
  assert.deepEqual([r.http, r.reply], [http, reply])
  assert.match(r.message, message)
  assert.equal(r.executionEnabled, prepares ? false : undefined)
  assert.deepEqual([c.readiness, c.login, c.rooms, c.transition, c.preview, c.desk],
    [1, 1, 1 + Number(save && variant !== 'readonly'), save, reachesPreview, reachesPreview])
  assert.deepEqual([c.select, c.prepare, c.mapping, c.evidence, c.current, c.register, c.review],
    [1, 1, 1, 1, 4, 1, 1].map(n => n * prepares))
  assert.deepEqual([c.session, c.touch, c.audit], [2, 1, 1].map(n => n * reachesPreview))
  if (prepares) assert.deepEqual([c.role, c.room, c.stay, c.block], [6, 6, 4, 1])
  if (http === 403 && reachesPreview) {
    assert.equal(r.deskReason, variant === 'no-port' ? 'evidence_source_not_configured' : reply)
  }
  if (checkMessages && ['readonly', 'stale'].includes(variant)) {
    const expected = variant === 'readonly' ? '仅支持查询' : '核对住单和版本'
    if (!r.message.includes(expected) || /账号.*权限/.test(r.message)) {
      wrongMessages.push({ scene, variant, expected, actual: r.message })
    }
  }
  emit({ scene, variant, ...r })
}

// Insert one bridge configuration so only a single flag changes per step.
// This is a standalone call, never a continuation of a UI request.
for (const [bindingOnly, allowPhysicalExecution] of [[true, false], [false, false], [false, true]]) {
  const { host, adapter, forbidden } = isolatedHost(bindingOnly, allowPhysicalExecution)
  const reason = allowPhysicalExecution ? 'prewrite-scope-contract-unverified-no-send' : 'physical-card-execution-disabled'
  let prepares = 0, observed
  try {
    await assert.rejects(async () => {
      prepares++
      await adapter.prepare({ hotelId: 53, roomId: 176, actorId: 2, sessionId: 3, operationId: uuid() })
    }, error => { observed = error.message; return observed === reason })
    assert.equal(prepares, 1)
    for (const [name, count] of Object.entries(forbidden)) assert.equal(count, 0, name)
    emit({ scene: 'host-only', bindingOnly, allowPhysicalExecution, prepares, reason: observed, forbidden })
  } finally { host.close() }
}
assert.deepEqual(wrongMessages, [], 'misleading refusal messages')
