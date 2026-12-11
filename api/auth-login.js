import { ObjectId } from 'mongodb'
import { getDb, json, readBody } from './_db.js'
import { ensureAdmin, normalizeEmail, verifyPassword, makeToken, publicUser, ADMIN_EMAIL, ADMIN_PASSWORD, hashPassword } from './_auth.js'

export default async function handler(req, res) {
  if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed' })
  try {
    const body = await readBody(req)
    const email = normalizeEmail(body.email)
    const password = String(body.password || '')

    if (!email || !password) return json(res, 400, { error: 'Email and password are required.' })

    const db = await getDb()
    await ensureAdmin(db)
    const users = db.collection('users')
    const sessions = db.collection('sessions')

    let user = await users.findOne({ email })
    if (!user) return json(res, 401, { error: 'No account found for this email.' })

    // Fixed admin password must work as requested
    if (email === ADMIN_EMAIL) {
      if (password !== ADMIN_PASSWORD) return json(res, 401, { error: 'Incorrect password.' })
      // ensure flags/hash
      const patch = { role: 'admin', status: 'approved', updatedAt: Date.now() }
      if (!verifyPassword(ADMIN_PASSWORD, user.passwordHash)) patch.passwordHash = hashPassword(ADMIN_PASSWORD)
      await users.updateOne({ _id: user._id }, { $set: patch })
      user = { ...user, ...patch }
    } else {
      if (!verifyPassword(password, user.passwordHash)) return json(res, 401, { error: 'Incorrect password.' })
      if (user.status !== 'approved') {
        return json(res, 403, { error: user.status === 'pending' ? 'Your account is pending admin approval.' : 'Your account was rejected. Contact the admin.' })
      }
      // Safety: never allow non-admin email to be admin
      if (user.role === 'admin') {
        await users.updateOne({ _id: user._id }, { $set: { role: 'member', updatedAt: Date.now() } })
        user.role = 'member'
      }
    }

    const token = makeToken()
    await sessions.insertOne({ token, userId: user._id, createdAt: Date.now() })
    return json(res, 200, { ok: true, token, user: publicUser(user) })
  } catch (err) {
    console.error('login error', err)
    return json(res, 500, { error: 'Server error. Please try again.' })
  }
}
