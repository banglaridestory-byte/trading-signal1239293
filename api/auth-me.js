import { getDb, json } from './_db.js'
import { ensureAdmin, getUserFromRequest, publicUser } from './_auth.js'

export default async function handler(req, res) {
  if (req.method !== 'GET') return json(res, 405, { error: 'Method not allowed' })
  try {
    const db = await getDb()
    await ensureAdmin(db)
    const user = await getUserFromRequest(req, db)
    if (!user) return json(res, 401, { error: 'Not authenticated.' })
    return json(res, 200, { ok: true, user: publicUser(user) })
  } catch (err) {
    console.error('me error', err)
    return json(res, 500, { error: 'Server error.' })
  }
}
