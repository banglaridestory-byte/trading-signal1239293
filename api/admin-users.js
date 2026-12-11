import { ObjectId } from 'mongodb'
import { getDb, json, readBody } from './_db.js'
import { ensureAdmin, getUserFromRequest, publicUser, ADMIN_EMAIL } from './_auth.js'

export default async function handler(req, res) {
  try {
    const db = await getDb()
    await ensureAdmin(db)
    const admin = await getUserFromRequest(req, db)
    if (!admin) return json(res, 401, { error: 'Not authenticated.' })
    if (admin.role !== 'admin' || admin.email !== ADMIN_EMAIL) {
      return json(res, 403, { error: 'Admin access required.' })
    }

    const users = db.collection('users')

    if (req.method === 'GET') {
      const list = await users.find({}, { projection: { passwordHash: 0 } }).sort({ createdAt: -1 }).toArray()
      return json(res, 200, { ok: true, users: list.map(publicUser) })
    }

    if (req.method === 'POST') {
      const body = await readBody(req)
      const action = String(body.action || '')
      const userId = String(body.userId || '')
      if (!userId) return json(res, 400, { error: 'userId is required.' })
      let _id
      try { _id = new ObjectId(userId) } catch { return json(res, 400, { error: 'Invalid userId.' }) }

      const target = await users.findOne({ _id })
      if (!target) return json(res, 404, { error: 'User not found.' })
      if (target.email === ADMIN_EMAIL) {
        return json(res, 400, { error: 'Cannot modify the primary admin account.' })
      }

      if (action === 'approve') {
        await users.updateOne({ _id }, { $set: { status: 'approved', role: 'member', updatedAt: Date.now() } })
        return json(res, 200, { ok: true })
      }
      if (action === 'reject') {
        await users.updateOne({ _id }, { $set: { status: 'rejected', role: 'member', updatedAt: Date.now() } })
        // invalidate sessions
        await db.collection('sessions').deleteMany({ userId: _id })
        return json(res, 200, { ok: true })
      }
      if (action === 'delete') {
        await users.deleteOne({ _id })
        await db.collection('sessions').deleteMany({ userId: _id })
        return json(res, 200, { ok: true })
      }
      return json(res, 400, { error: 'Unknown action.' })
    }

    return json(res, 405, { error: 'Method not allowed' })
  } catch (err) {
    console.error('admin-users error', err)
    return json(res, 500, { error: 'Server error.' })
  }
}
