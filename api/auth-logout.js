import { getDb, json } from './_db.js'

export default async function handler(req, res) {
  if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed' })
  try {
    const auth = req.headers.authorization || ''
    const m = auth.match(/^Bearer\s+(.+)$/i)
    if (m) {
      const token = m[1].trim()
      if (token) {
        const db = await getDb()
        await db.collection('sessions').deleteOne({ token })
      }
    }
    return json(res, 200, { ok: true })
  } catch (err) {
    console.error('logout error', err)
    return json(res, 500, { error: 'Server error.' })
  }
}
