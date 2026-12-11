import { ObjectId } from 'mongodb'
import { getDb, json, readBody } from './_db.js'
import { ensureAdmin, getUserFromRequest, ADMIN_EMAIL } from './_auth.js'

function cleanCall(doc) {
  return {
    id: String(doc._id),
    date: doc.date || '',
    pair: doc.pair || '',
    direction: doc.direction === 'SELL' ? 'SELL' : 'BUY',
    entry: numOrNull(doc.entry),
    tp: numOrNull(doc.tp),
    sl: numOrNull(doc.sl),
    status: ['Entry Active', 'TP Hit', 'SL Hit', 'Cancelled'].includes(doc.status) ? doc.status : 'Entry Active',
    pnlR: numOrNull(doc.pnlR),
    pnlPercent: numOrNull(doc.pnlPercent),
    notes: typeof doc.notes === 'string' ? doc.notes : '',
    createdAt: Number(doc.createdAt) || Date.now(),
    updatedAt: Number(doc.updatedAt) || Number(doc.createdAt) || Date.now(),
  }
}

function numOrNull(v) {
  if (v === '' || v === null || v === undefined) return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

function pickCallInput(body) {
  const pair = String(body.pair || '').trim().toUpperCase()
  const date = String(body.date || '').trim()
  if (!pair) return { error: 'Pair is required.' }
  if (!date) return { error: 'Date is required.' }
  return {
    value: {
      date,
      pair,
      direction: body.direction === 'SELL' ? 'SELL' : 'BUY',
      entry: numOrNull(body.entry),
      tp: numOrNull(body.tp),
      sl: numOrNull(body.sl),
      status: ['Entry Active', 'TP Hit', 'SL Hit', 'Cancelled'].includes(body.status) ? body.status : 'Entry Active',
      pnlR: numOrNull(body.pnlR),
      pnlPercent: numOrNull(body.pnlPercent),
      notes: String(body.notes || '').trim(),
    }
  }
}

export default async function handler(req, res) {
  try {
    const db = await getDb()
    await ensureAdmin(db)
    const user = await getUserFromRequest(req, db)
    if (!user) return json(res, 401, { error: 'Not authenticated.' })

    const isAdmin = user.role === 'admin' && user.email === ADMIN_EMAIL
    const calls = db.collection('calls')

    if (req.method === 'GET') {
      const list = await calls.find({}).sort({ date: -1, createdAt: -1 }).toArray()
      return json(res, 200, { ok: true, calls: list.map(cleanCall) })
    }

    if (req.method === 'POST') {
      if (!isAdmin) return json(res, 403, { error: 'Admin access required.' })
      const body = await readBody(req)
      const picked = pickCallInput(body)
      if (picked.error) return json(res, 400, { error: picked.error })
      const now = Date.now()
      const doc = { ...picked.value, createdAt: Number(body.createdAt) || now, updatedAt: now }
      const result = await calls.insertOne(doc)
      const saved = await calls.findOne({ _id: result.insertedId })
      return json(res, 201, { ok: true, call: cleanCall(saved) })
    }

    if (req.method === 'PUT') {
      if (!isAdmin) return json(res, 403, { error: 'Admin access required.' })
      const body = await readBody(req)
      const id = String(body.id || '')
      if (!id) return json(res, 400, { error: 'Call id is required.' })
      let _id
      try { _id = new ObjectId(id) } catch { return json(res, 400, { error: 'Invalid call id.' }) }
      const picked = pickCallInput(body)
      if (picked.error) return json(res, 400, { error: picked.error })
      const existing = await calls.findOne({ _id })
      if (!existing) return json(res, 404, { error: 'Call not found.' })
      const update = { ...picked.value, updatedAt: Date.now(), createdAt: Number(existing.createdAt) || Date.now() }
      await calls.updateOne({ _id }, { $set: update })
      const saved = await calls.findOne({ _id })
      return json(res, 200, { ok: true, call: cleanCall(saved) })
    }

    if (req.method === 'DELETE') {
      if (!isAdmin) return json(res, 403, { error: 'Admin access required.' })
      const id = String(req.query?.id || (await readBody(req)).id || '')
      if (!id) return json(res, 400, { error: 'Call id is required.' })
      let _id
      try { _id = new ObjectId(id) } catch { return json(res, 400, { error: 'Invalid call id.' }) }
      await calls.deleteOne({ _id })
      return json(res, 200, { ok: true })
    }

    return json(res, 405, { error: 'Method not allowed' })
  } catch (err) {
    console.error('calls error', err)
    return json(res, 500, { error: 'Server error.' })
  }
}
