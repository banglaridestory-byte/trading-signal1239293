import { getDb, json, readBody } from './_db.js'
import { ensureAdmin, hashPassword, normalizeEmail, publicUser, ADMIN_EMAIL } from './_auth.js'

export default async function handler(req, res) {
  if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed' })
  try {
    const body = await readBody(req)
    const name = String(body.name || '').trim()
    const email = normalizeEmail(body.email)
    const password = String(body.password || '')

    if (!name) return json(res, 400, { error: 'Please enter your name.' })
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json(res, 400, { error: 'Please enter a valid email address.' })
    if (password.length < 6) return json(res, 400, { error: 'Password must be at least 6 characters.' })
    if (email === ADMIN_EMAIL) return json(res, 403, { error: 'This email is reserved for the admin account. Please sign in instead.' })

    const db = await getDb()
    await ensureAdmin(db)
    const users = db.collection('users')
    await users.createIndex({ email: 1 }, { unique: true }).catch(() => {})

    const existing = await users.findOne({ email })
    if (existing) return json(res, 409, { error: 'An account with this email already exists.' })

    const doc = {
      name,
      email,
      passwordHash: hashPassword(password),
      role: 'member',
      status: 'pending',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    }
    const result = await users.insertOne(doc)
    return json(res, 201, {
      ok: true,
      message: 'Account created. Your account is pending admin approval before you can log in.',
      user: publicUser({ ...doc, _id: result.insertedId }),
    })
  } catch (err) {
    console.error('register error', err)
    if (String(err?.message || '').includes('E11000')) {
      return json(res, 409, { error: 'An account with this email already exists.' })
    }
    return json(res, 500, { error: 'Server error. Please try again.' })
  }
}
