import { MongoClient } from 'mongodb'

const uri = process.env.MONGODB_URI
const dbName = process.env.MONGODB_DB || 'trading_signals'

if (!uri) {
  // Don't throw at import time in every context; handlers will return a clear error.
  console.warn('MONGODB_URI is not set')
}

let cached = global._mongoCached
if (!cached) {
  cached = global._mongoCached = { client: null, promise: null }
}

export async function getDb() {
  if (!uri) {
    throw new Error('Missing MONGODB_URI environment variable')
  }
  if (cached.client) {
    return cached.client.db(dbName)
  }
  if (!cached.promise) {
    cached.promise = MongoClient.connect(uri, {
      maxPoolSize: 5,
    }).then((client) => {
      cached.client = client
      return client
    })
  }
  const client = await cached.promise
  return client.db(dbName)
}

export function json(res, status, body) {
  res.status(status).setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.end(JSON.stringify(body))
}

export async function readBody(req) {
  if (req.body && typeof req.body === 'object') return req.body
  const chunks = []
  for await (const chunk of req) chunks.push(chunk)
  const raw = Buffer.concat(chunks).toString('utf8') || '{}'
  try { return JSON.parse(raw) } catch { return {} }
}
