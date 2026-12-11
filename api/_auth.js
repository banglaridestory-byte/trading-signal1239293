import crypto from 'crypto'
import { getDb } from './_db.js'

export const ADMIN_EMAIL = 'admin@thesecretxau.xyz'
export const ADMIN_PASSWORD = 'Amiya@1919'
export const ADMIN_NAME = 'Admin'

export function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase()
}

export function hashPassword(password) {
  // scrypt hash stored as salt:hash
  const salt = crypto.randomBytes(16).toString('hex')
  const hash = crypto.scryptSync(String(password), salt, 64).toString('hex')
  return `scrypt$${salt}$${hash}`
}

export function verifyPassword(password, stored) {
  if (!stored || typeof stored !== 'string') return false
  const parts = stored.split('$')
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false
  const [, salt, hash] = parts
  const candidate = crypto.scryptSync(String(password), salt, 64).toString('hex')
  try {
    return crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(candidate, 'hex'))
  } catch {
    return false
  }
}

export function makeToken() {
  return crypto.randomBytes(32).toString('hex')
}

export function publicUser(u) {
  return {
    id: String(u._id),
    name: u.name,
    email: u.email,
    role: u.role,
    status: u.status,
    createdAt: u.createdAt,
  }
}

export async function ensureAdmin(db) {
  const users = db.collection('users')
  const email = ADMIN_EMAIL
  const existing = await users.findOne({ email })
  if (!existing) {
    await users.insertOne({
      name: ADMIN_NAME,
      email,
      passwordHash: hashPassword(ADMIN_PASSWORD),
      role: 'admin',
      status: 'approved',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    })
    return
  }
  // Enforce admin flags; ensure password works for the configured admin password.
  const updates = {}
  if (existing.role !== 'admin') updates.role = 'admin'
  if (existing.status !== 'approved') updates.status = 'approved'
  if (existing.name !== ADMIN_NAME && !existing.name) updates.name = ADMIN_NAME
  if (!verifyPassword(ADMIN_PASSWORD, existing.passwordHash)) {
    updates.passwordHash = hashPassword(ADMIN_PASSWORD)
  }
  // Downgrade safety is handled elsewhere; here we only ensure admin account.
  if (Object.keys(updates).length > 0) {
    updates.updatedAt = Date.now()
    await users.updateOne({ _id: existing._id }, { $set: updates })
  }
}

export async function getUserFromRequest(req, db) {
  const auth = req.headers.authorization || ''
  const m = auth.match(/^Bearer\s+(.+)$/i)
  if (!m) return null
  const token = m[1].trim()
  if (!token) return null
  const sessions = db.collection('sessions')
  const session = await sessions.findOne({ token })
  if (!session) return null
  // Optional expiry: 30 days
  const maxAge = 30 * 24 * 60 * 60 * 1000
  if (session.createdAt && (Date.now() - session.createdAt > maxAge)) {
    await sessions.deleteOne({ _id: session._id }).catch(() => {})
    return null
  }
  const users = db.collection('users')
  const user = await users.findOne({ _id: session.userId })
  if (!user) return null
  if (user.status !== 'approved') return null
  return user
}
