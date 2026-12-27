// Original R1422 policy, application and routes; only infrastructure and
// synthetic employee / room / private evidence data are supplied by this test.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { createOriginalProductServer } from '../local/local-only-R538/本机酒店配置服务_待审核_20261216.mjs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createOriginalSoftwareCardComposition } from '../local/local-only-R538/原软件实际发卡运行组合_待审核_20261218.mjs'
import { createTongxinProductApp } from '../local/local-only-R538/候选只读副本/app/src/application/createTongxinProduct.ts'
import { createRoomPolicyPreparationPort } from '../local/local-only-R538/候选只读副本/room-policy-preparation-port.mjs'
import { makeInspection } from '../local/local-only-R538/inspection/R537/compose.mjs'
import { scopedHandler } from '../local/local-only-R538/R52-BC/context13/context.mjs'
import { previewOnly } from '../local/local-only-R538/preview-only.mjs'
import { journal } from '../local/local-only-R538/preview-journal.mjs'

const ids = { hotelId: 53, roomId: 176, localIssuerId: 29 }
const occupied = {
  roomId: 176, roomNo: '101', state: 'occupied', revision: 1, stayId: 'fixture',
  guestLabel: 'fixture', arrival: '2027-01-15T07:00:00.000Z', departure: '2027-01-15T08:10:00.000Z'
}
const procedures = 'acquire sendIntent result capture cancel recordReadback closeVerified persistRead'.split(' ')

export function isolatedHost(bindingOnly, allowPhysicalExecution, enablePreparationOnly = false) {
  const forbidden = {}
  const stop = name => {
    forbidden[name] = 0
    return function () { forbidden[name]++; throw Error('unexpected: ' + name) }
  }
  const host = createOriginalSoftwareCardComposition({
    ...ids, bindingOnly, allowPhysicalExecution, enableBindingRead: true, enablePreparationOnly,
    procedureHashes: Object.fromEntries(procedures.map(k => [k, 'a'.repeat(64)])),
    sql: { Transaction: stop('sqlTransaction'), Request: stop('sqlRequest'), ISOLATION_LEVEL: { SERIALIZABLE: 1 } },
    pool: {}, makeReadDevice: stop('device'), readConfirmedMapping: stop('mapping'),
    loginWithLocalMaskedInput: stop('vendorLogin'), request: stop('vendor'), writeRequest: stop('write'),
    linkReceiptInTransaction: stop('receipt'), onBindingObservation: stop('observation')
  })
  const adapter = host.issueHostFactory({
    currentEmployee: stop('employee'), currentEmployeeLease: stop('lease')
  })
  return { host, adapter, forbidden, stop }
}

const base = '/api/hotels/53/'
const previewPath = base + 'room-card/evidence-preview'
const savePath = base + 'frontdesk/transition'
export async function withDesk(scene, variant, exercise) {
  const { host, forbidden, stop } = isolatedHost(true, false, true)
  const calls = {
    readiness: 0, login: 0, rooms: 0, reviews: 0, transition: 0, preview: 0, desk: 0, session: 0, role: 0,
    room: 0, stay: 0, touch: 0, audit: 0, block: 0, select: 0, prepare: 0, mapping: 0, evidence: 0,
    current: 0, register: 0, review: 0
  }
  const result = { calls, forbidden }
  const refuseConfirmation = stop('confirmHTTP')
  const violations = []
  const expiry = new Date(Date.now() + 600000).toISOString()
  const employee = {
    hotel_id: 53, credential_id: 2, session_id: 3, staff_no: 'fixture', expires_at: expiry,
    cred_status: 'active', must_change: false
  }
  const db = {
    async query(sql, args) {
      if (args?.tokenHash && sql.includes('FROM dbo.staff_session')) { calls.session++; return [employee] }
      if (sql.includes('FROM dbo.credential AS c')) {
        calls.role++
        return [{ ...employee, status: 'active', cred_hotel_id: 53, card_type: 'guest', role_template_id: 4,
          allowed_ops: variant === 'no-permission' ? '[]' : '["issue_card"]', need_approval: '[]' }]
      }
      if (sql.includes('FROM dbo.room AS r')) {
        calls.room++
        return [{ room_id: 176, room_no: '101', room_status: 'normal' }]
      }
      if (sql.includes('FROM dbo.room_stay')) {
        calls.stay++
        return variant === 'no-stay' ? [] : [{ stay_id: occupied.stayId, departure_at: occupied.departure,
          frontdesk_revision: variant === 'stale' ? 2 : occupied.revision }]
      }
      violations.push('unexpected SQL')
      throw Error('unexpected SQL')
    },
    async run(sql) {
      if (sql.trim().startsWith('UPDATE dbo.staff_session SET last_seen_at')) calls.touch++
      else if (sql.trim().startsWith('INSERT INTO dbo.audit_log')) calls.audit++
      else { violations.push('unexpected write to mock SQL'); throw Error('unexpected write to mock SQL') }
      return 1
    }
  }
  const currentPrivateBinding = stop('privateBinding')
  const port = createRoomPolicyPreparationPort({
    enabled: true, clock: Date.now,
    async resolveIssuerSelection() {
      calls.mapping++
      return { localIssuerId: 29, currentPrivateBinding }
    },
    async prepareEvidence() {
      calls.evidence++
      return { handle: Object.freeze({}), localDeviceId: 7, expiresAt: Date.now() + 60000 }
    },
    confirmEvidence: stop('confirmEvidence'), resolveTrustedEvidence: stop('resolveEvidence')
  })
  const dir = mkdtempSync(join(tmpdir(), 'issue-1-'))
  const log = journal(dir)
  let operation
  const product = createTongxinProductApp(db, {
    hotelId: 53, hotelCode: 'fixture',
    makeInspection: access => makeInspection({ ...ids, access, live: () => false, inspect: stop('inspect') }),
    issueHost: { prepare: stop('hostPrepare') }, issueReconciliation: { readback: stop('readback') },
    previewBlock(phase, roomId) { calls.block++; return host.previewBlock(phase, roomId) },
    issuerSelectionRead: { async selectedFor(_, identity) { calls.select++; operation = identity.operationId; return 29 } },
    evidencePreparation: variant === 'no-port' ? undefined : {
      async prepare(input) {
        calls.prepare++
        assert.equal(input.operationId, operation)
        const prepared = await port.prepare(input)
        return { ...prepared, assertCurrent() {
          calls.current++
          assert.equal(input.operationId, operation)
          assert.ok(Date.now() < prepared.expiresAt)
        } }
      }
    },
    previewLedger: {
      consumeOnce: stop('consume'),
      async registerIssued(row) { calls.register++; return log.registerIssued(row) },
      async markReviewed(row) { calls.review++; return log.markReviewed(row) }
    }
  })
  const original = product.cardDesk.issueEvidencePreview.bind(product.cardDesk)
  product.cardDesk.issueEvidencePreview = async (...args) => {
    calls.desk++
    try { return await original(...args) }
    catch (e) { result.deskReason = e.reason ?? e.message; throw e }
  }
  const inner = scopedHandler(product.inspectionWrap(product.handler))
  const route = previewOnly(53, (req, res) => {
    if (req.url === previewPath && req.method === 'POST') return inner(req, res)
    violations.push('unexpected downstream route')
    res.writeHead(500).end()
  })
  const app = createOriginalProductServer({
    port: 0, businessHandler: route, loginHotelCode: 'fixture',
    catalog: async () => ({ source: 'C02', hotelName: 'fixture', rooms: [] })
  })
  let room = scene === 'room' ? occupied : { roomId: 176, roomNo: '101', state: 'available', revision: 0 }
  try {
    const address = await app.listen()
    assert.equal(address.address, '127.0.0.1')
    const origin = 'http://127.0.0.1:' + address.port
    async function localFetch(path, options = {}) {
      const method = options.method ?? 'GET'
      if (path === '/api/product/readiness' && method === 'GET') {
        calls.readiness++
        return Response.json({ ready: true, bindingOnly: true })
      }
      if (path === '/api/auth/login' && method === 'POST') {
        calls.login++
        return Response.json({ hotelId: 53, token: 'synthetic_only_fixture', staffNo: 'fixture' })
      }
      if (path === base + 'frontdesk/rooms' && method === 'GET') {
        calls.rooms++
        return Response.json({ items: [room] })
      }
      if (path === base + 'room-card/reviews' && method === 'GET') {
        calls.reviews++
        return Response.json({ items: [] })
      }
      if (path === base + 'room-card/evidence-confirm') return refuseConfirmation()
      if (path === savePath && method === 'POST') {
        calls.transition++
        assert.deepEqual(JSON.parse(options.body), {
          roomId: 176, revision: 0, action: 'checkin', confirmed: true,
          stay: { guestLabel: 'fixture', arrival: '2027-01-15T15:00:00+08:00', departure: '2027-01-15T16:10:00+08:00' }
        })
        // A synthetic business receipt is a separate UI fixture, never a
        // successful transition in the original read-only HTTP configuration.
        if (variant !== 'readonly') {
          room = variant === 'unchanged' ? { ...occupied, revision: 0 } : occupied
          return Response.json({ eventId: 'fixture-event' })
        }
      } else if (path === previewPath && method === 'POST') {
        calls.preview++
        const { requestRef, ...context } = JSON.parse(options.body)
        assert.ok(requestRef)
        assert.deepEqual(context, { roomId: 176, expectedStayId: 'fixture', expectedRevision: 1 })
      } else {
        violations.push('unexpected browser request')
        throw Error('unexpected browser request')
      }
      // The only HTTP client in the test. Both accepted paths are constants.
      const response = await fetch(origin + path, {
        ...options, redirect: 'error', headers: { ...options.headers, Origin: origin }
      })
      const body = await response.json()
      result.http = response.status
      result.reply = body.error ?? body.phase
      if (body.phase === 'prepared') {
        assert.equal(body.expiresAt, occupied.departure)
        result.executionEnabled = body.executionEnabled
        assert.equal(log.lookup(operation).state, 'reviewed')
        if (variant === 'plus-1ms') body.expiresAt = new Date(Date.parse(body.expiresAt) + 1).toISOString()
      }
      return Response.json(body, { status: response.status })
    }
    await exercise(async (...args) => {
      try { return await localFetch(...args) }
      catch (error) { violations.push(error.message); throw error }
    }, result)
    assert.deepEqual(violations, [])
    for (const [name, count] of Object.entries(forbidden)) assert.equal(count, 0, name)
    return result
  } finally {
    app.server.closeAllConnections()
    await app.close()
    port.close()
    host.close()
    rmSync(dir, { recursive: true, force: true })
  }
}
