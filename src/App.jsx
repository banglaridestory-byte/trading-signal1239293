import React, { useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'

/* ----------------------------- Constants/Utils ----------------------------- */
const SESSION_TOKEN_KEY = 'tsj_v1_token'
const ADMIN_EMAIL = 'admin@thesecretxau.xyz'

const STATUS = {
  ACTIVE: 'Entry Active',
  TP: 'TP Hit',
  SL: 'SL Hit',
  CANCELLED: 'Cancelled',
}

async function api(path, { method = 'GET', body, token } = {}) {
  const res = await fetch(path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  const payload = await res.json().catch(() => ({}))
  if (!res.ok) {
    const err = new Error(payload.error || `Request failed (${res.status})`)
    err.status = res.status
    err.payload = payload
    throw err
  }
  return payload
}

function uid(prefix = 'id') {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`
}

function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase()
}

function fmtDate(iso) {
  if (!iso) return '-'
  const d = new Date(iso + 'T00:00:00')
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })
}

function fmtDateShort(iso) {
  if (!iso) return '-'
  const d = new Date(iso + 'T00:00:00')
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

function todayISO() {
  const d = new Date()
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

function toNumber(v) {
  if (v === '' || v === null || v === undefined) return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

function fmtNum(n) {
  if (n === null || n === undefined || n === '') return '-'
  const num = Number(n)
  if (!Number.isFinite(num)) return String(n)
  // keep up to 6 decimals but trim trailing zeros
  const s = Math.abs(num) >= 1 ? num.toFixed(4) : num.toFixed(6)
  return s.replace(/\.?0+$/, '')
}

function getPL(call) {
  // Prefer manual pnlR / pnlPercent if provided; otherwise compute from prices when possible.
  const pnlR = toNumber(call.pnlR)
  const pnlPercent = toNumber(call.pnlPercent)
  const hasManual = pnlR !== null || pnlPercent !== null
  if (hasManual) {
    return { pnlR, pnlPercent, source: 'manual' }
  }

  const entry = toNumber(call.entry)
  const tp = toNumber(call.tp)
  const sl = toNumber(call.sl)
  const dir = call.direction === 'SELL' ? -1 : 1

  if (call.status === STATUS.TP && entry !== null && tp !== null && entry !== 0) {
    const pct = ((tp - entry) / entry) * 100 * dir
    let r = null
    if (sl !== null && entry !== sl) {
      const risk = Math.abs(entry - sl)
      const reward = Math.abs(tp - entry)
      r = reward / risk
    }
    return { pnlR: r !== null ? round2(r) : null, pnlPercent: round2(pct), source: 'auto' }
  }

  if (call.status === STATUS.SL && entry !== null && sl !== null && entry !== 0) {
    const pct = ((sl - entry) / entry) * 100 * dir
    return { pnlR: -1, pnlPercent: round2(pct), source: 'auto' }
  }

  // Active/cancelled or insufficient data
  return { pnlR: null, pnlPercent: null, source: 'none' }
}

function round2(n) {
  return Math.round(n * 100) / 100
}

function outcomeOf(call) {
  if (call.status === STATUS.TP) return 'win'
  if (call.status === STATUS.SL) return 'loss'
  return 'neutral'
}

function isWithinRange(dateISO, range, customStart, customEnd) {
  if (!dateISO) return false
  const d = new Date(dateISO + 'T00:00:00')
  if (Number.isNaN(d.getTime())) return false
  const now = new Date()
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate())

  if (range === 'all') return true
  if (range === 'today') {
    return d.getTime() === startOfToday.getTime()
  }
  if (range === 'monthly') {
    return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth()
  }
  if (range === 'quarterly') {
    const qNow = Math.floor(now.getMonth() / 3)
    const qD = Math.floor(d.getMonth() / 3)
    return d.getFullYear() === now.getFullYear() && qD === qNow
  }
  if (range === 'custom') {
    const s = customStart ? new Date(customStart + 'T00:00:00') : null
    const e = customEnd ? new Date(customEnd + 'T23:59:59') : null
    if (s && d < s) return false
    if (e && d > e) return false
    return true
  }
  return true
}

function computeStats(calls) {
  let wins = 0
  let losses = 0
  let neutral = 0
  let netR = 0
  let netPct = 0
  let rCount = 0
  let pctCount = 0

  for (const c of calls) {
    const o = outcomeOf(c)
    if (o === 'win') wins++
    else if (o === 'loss') losses++
    else neutral++

    const pl = getPL(c)
    if (pl.pnlR !== null) { netR += pl.pnlR; rCount++ }
    if (pl.pnlPercent !== null) { netPct += pl.pnlPercent; pctCount++ }
  }
  const decided = wins + losses
  const winRate = decided > 0 ? (wins / decided) * 100 : 0
  return {
    total: calls.length,
    wins,
    losses,
    neutral,
    decided,
    winRate,
    netR,
    netPct,
    rCount,
    pctCount,
  }
}

function groupByDay(calls) {
  const map = new Map()
  for (const c of calls) {
    const key = c.date || 'unknown'
    if (!map.has(key)) map.set(key, [])
    map.get(key).push(c)
  }
  // sort days desc
  const days = Array.from(map.entries()).sort((a, b) => (a[0] < b[0] ? 1 : a[0] > b[0] ? -1 : 0))
  // sort calls within day by createdAt desc
  return days.map(([date, items]) => ({
    date,
    items: items.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)),
  }))
}

function badgeClassForStatus(status) {
  switch (status) {
    case STATUS.TP: return 'badge-status-tp'
    case STATUS.SL: return 'badge-status-sl'
    case STATUS.CANCELLED: return 'badge-status-cancelled'
    default: return 'badge-status-active'
  }
}

function statusLabel(status) {
  switch (status) {
    case STATUS.TP: return 'TP Hit'
    case STATUS.SL: return 'SL Hit'
    case STATUS.CANCELLED: return 'Cancelled'
    default: return 'Entry Active'
  }
}

function downloadText(filename, text) {
  const blob = new Blob([text], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

function sampleCalls() {
  const t = todayISO()
  const y = new Date(); y.setDate(y.getDate() - 1)
  const yISO = `${y.getFullYear()}-${String(y.getMonth() + 1).padStart(2,'0')}-${String(y.getDate()).padStart(2,'0')}`
  return [
    { id: uid('call'), date: t, pair: 'XAUUSD', direction: 'BUY', entry: 2345.5, tp: 2360, sl: 2338, status: STATUS.TP, pnlR: 2, pnlPercent: 0.62, notes: 'London session breakout', createdAt: Date.now() },
    { id: uid('call'), date: t, pair: 'EURUSD', direction: 'SELL', entry: 1.0845, tp: 1.081, sl: 1.0865, status: STATUS.ACTIVE, pnlR: null, pnlPercent: null, notes: '', createdAt: Date.now() - 1000 },
    { id: uid('call'), date: yISO, pair: 'BTCUSD', direction: 'BUY', entry: 67500, tp: 69000, sl: 66800, status: STATUS.SL, pnlR: -1, pnlPercent: -1.04, notes: 'Fakeout', createdAt: Date.now() - 2000 },
  ]
}

const POWERSHELL_HELPER = `# Trading Signals - JSON import/export helper (PowerShell)
# Use this to prepare or push call updates into the app's localStorage export format.
# 1) Export from the app (Admin > Data Tools > Export JSON) to calls-export.json
# 2) Edit/add calls using the template below, then import back in the app.

$path = ".\\calls-export.json"

# --- Load existing export (or start fresh) ---
if (Test-Path $path) {
  $data = Get-Content $path -Raw | ConvertFrom-Json
} else {
  $data = [PSCustomObject]@{ version = 1; exportedAt = (Get-Date).ToString("o"); calls = @() }
}

# --- Add / upsert a call (edit these values) ---
$newCall = [PSCustomObject]@{
  id         = "call_" + [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
  date       = (Get-Date).ToString("yyyy-MM-dd")   # YYYY-MM-DD
  pair       = "XAUUSD"
  direction  = "BUY"                               # BUY or SELL
  entry      = 2345.50
  tp         = 2360.00
  sl         = 2338.00
  status     = "Entry Active"                      # Entry Active | TP Hit | SL Hit | Cancelled
  pnlR       = $null                               # number or $null (auto-calc for TP/SL when possible)
  pnlPercent = $null                               # number or $null
  notes      = "London session setup"
  createdAt  = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
}

# Replace if same id exists, otherwise append
$existingIndex = -1
for ($i = 0; $i -lt $data.calls.Count; $i++) {
  if ($data.calls[$i].id -eq $newCall.id) { $existingIndex = $i; break }
}
if ($existingIndex -ge 0) { $data.calls[$existingIndex] = $newCall }
else { $data.calls = @($data.calls + $newCall) }

$data.exportedAt = (Get-Date).ToString("o")
$data | ConvertTo-Json -Depth 10 | Set-Content $path -Encoding UTF8

Write-Host "Saved $($data.calls.Count) calls to $path"
Write-Host "Next: In the app, go to Admin > Data Tools > Import JSON and select this file."` 

/* --------------------------------- App --------------------------------- */
export default function App() {
  const [data, setData] = useState({ calls: [] })
  const [authView, setAuthView] = useState('login') // login | register
  const [authError, setAuthError] = useState('')
  const [authNotice, setAuthNotice] = useState('')
  const [authLoading, setAuthLoading] = useState(false)
  const [sessionLoading, setSessionLoading] = useState(true)

  // Auth/session (credentials stored in MongoDB via /api)
  const [token, setToken] = useState(() => localStorage.getItem(SESSION_TOKEN_KEY) || '')
  const [currentUser, setCurrentUser] = useState(null)
  const [adminUsers, setAdminUsers] = useState([])
  const [adminUsersLoading, setAdminUsersLoading] = useState(false)
  const [callsLoading, setCallsLoading] = useState(false)

  // Login/register form state
  const [loginEmail, setLoginEmail] = useState('')
  const [loginPassword, setLoginPassword] = useState('')
  const [regName, setRegName] = useState('')
  const [regEmail, setRegEmail] = useState('')
  const [regPassword, setRegPassword] = useState('')
  const [regPassword2, setRegPassword2] = useState('')

  // UI state
  const [activeTab, setActiveTab] = useState('dashboard') // dashboard | admin
  const [range, setRange] = useState('all') // all|today|monthly|quarterly|custom
  const [customStart, setCustomStart] = useState('')
  const [customEnd, setCustomEnd] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [pairFilter, setPairFilter] = useState('')
  const [showCallModal, setShowCallModal] = useState(false)
  const [editingCall, setEditingCall] = useState(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState(null)
  const [notice, setNotice] = useState('')

  // Restore session from MongoDB-backed auth
  useEffect(() => {
    let cancelled = false
    async function restore() {
      const t = localStorage.getItem(SESSION_TOKEN_KEY) || ''
      if (!t) {
        if (!cancelled) { setSessionLoading(false); setCurrentUser(null); }
        return
      }
      try {
        const res = await api('/api/auth-me', { token: t })
        if (!cancelled) {
          setToken(t)
          setCurrentUser(res.user)
        }
      } catch {
        localStorage.removeItem(SESSION_TOKEN_KEY)
        if (!cancelled) { setToken(''); setCurrentUser(null) }
      } finally {
        if (!cancelled) setSessionLoading(false)
      }
    }
    restore()
    return () => { cancelled = true }
  }, [])

  if (sessionLoading) {
    return (
      <div className="app">
        <div className="auth-wrap">
          <div className="auth-card" style={{ textAlign: 'center' }}>
            <div className="brand-mark" style={{ margin: '0 auto 16px' }}>TS</div>
            <div style={{ color: '#d6d6d6', fontWeight: 600 }}>Loading...</div>
            <div style={{ color: '#777', fontSize: 13, marginTop: 8 }}>Checking session</div>
          </div>
        </div>
      </div>
    )
  }

  const isAdmin = !!currentUser && currentUser.role === 'admin' && normalizeEmail(currentUser.email) === ADMIN_EMAIL
  const pendingUsers = useMemo(() => adminUsers.filter((u) => u.status === 'pending'), [adminUsers])

  const filteredCalls = useMemo(() => {
    return data.calls
      .filter((c) => isWithinRange(c.date, range, customStart, customEnd))
      .filter((c) => (statusFilter === 'all' ? true : c.status === statusFilter))
      .filter((c) => {
        if (!pairFilter.trim()) return true
        return String(c.pair || '').toLowerCase().includes(pairFilter.trim().toLowerCase())
      })
      .sort((a, b) => {
        if (a.date !== b.date) return a.date < b.date ? 1 : -1
        return (b.createdAt || 0) - (a.createdAt || 0)
      })
  }, [data.calls, range, customStart, customEnd, statusFilter, pairFilter])

  const stats = useMemo(() => computeStats(filteredCalls), [filteredCalls])
  const dayGroups = useMemo(() => groupByDay(filteredCalls), [filteredCalls])

  function showNotice(msg) {
    setNotice(msg)
    window.clearTimeout(showNotice._t)
    showNotice._t = window.setTimeout(() => setNotice(''), 2600)
  }

  /* ------------------------------ Auth actions ------------------------------ */
  async function handleRegister(e) {
    e.preventDefault()
    setAuthError('')
    setAuthNotice('')
    const name = regName.trim()
    const email = normalizeEmail(regEmail)
    const password = regPassword
    const password2 = regPassword2

    if (!name) return setAuthError('Please enter your name.')
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return setAuthError('Please enter a valid email address.')
    if (password.length < 6) return setAuthError('Password must be at least 6 characters.')
    if (password !== password2) return setAuthError('Passwords do not match.')
    if (email === ADMIN_EMAIL) return setAuthError('This email is reserved for the admin account. Please sign in instead.')

    setAuthLoading(true)
    try {
      const res = await api('/api/auth-register', { method: 'POST', body: { name, email, password } })
      setAuthView('login')
      setAuthNotice(res.message || 'Account created. Your account is pending admin approval before you can log in.')
      setRegName(''); setRegEmail(''); setRegPassword(''); setRegPassword2('')
      setLoginEmail(email)
    } catch (err) {
      setAuthError(err.message || 'Registration failed.')
    } finally {
      setAuthLoading(false)
    }
  }

  async function handleLogin(e) {
    e.preventDefault()
    setAuthError('')
    setAuthNotice('')
    const email = normalizeEmail(loginEmail)
    const password = loginPassword
    if (!email || !password) return setAuthError('Email and password are required.')

    setAuthLoading(true)
    try {
      const res = await api('/api/auth-login', { method: 'POST', body: { email, password } })
      localStorage.setItem(SESSION_TOKEN_KEY, res.token)
      setToken(res.token)
      setCurrentUser(res.user)
      setLoginPassword('')
      setActiveTab('dashboard')
    } catch (err) {
      setAuthError(err.message || 'Login failed.')
    } finally {
      setAuthLoading(false)
    }
  }

  async function logout() {
    try { if (token) await api('/api/auth-logout', { method: 'POST', token }) } catch {}
    localStorage.removeItem(SESSION_TOKEN_KEY)
    setToken('')
    setCurrentUser(null)
    setAdminUsers([])
    setData({ calls: [] })
    setActiveTab('dashboard')
  }

  async function loadCalls() {
    if (!token) return
    setCallsLoading(true)
    try {
      const res = await api('/api/calls', { token })
      setData({ calls: Array.isArray(res.calls) ? res.calls : [] })
    } catch (err) {
      showNotice(err.message || 'Failed to load calls.')
      if (err.status === 401) {
        localStorage.removeItem(SESSION_TOKEN_KEY)
        setToken('')
        setCurrentUser(null)
      }
    } finally {
      setCallsLoading(false)
    }
  }

  useEffect(() => {
    if (token && currentUser) {
      loadCalls()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, currentUser?.id])

  /* ------------------------------ Admin actions ----------------------------- */
  async function loadAdminUsers() {
    if (!token) return
    setAdminUsersLoading(true)
    try {
      const res = await api('/api/admin-users', { token })
      setAdminUsers(Array.isArray(res.users) ? res.users : [])
    } catch (err) {
      showNotice(err.message || 'Failed to load users.')
      if (err.status === 401 || err.status === 403) {
        // keep session handling simple
      }
    } finally {
      setAdminUsersLoading(false)
    }
  }

  useEffect(() => {
    if (isAdmin) loadAdminUsers()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin, token])

  async function setUserStatus(userId, status) {
    try {
      const action = status === 'approved' ? 'approve' : 'reject'
      await api('/api/admin-users', { method: 'POST', token, body: { action, userId } })
      await loadAdminUsers()
      showNotice(status === 'approved' ? 'User approved. They can now log in.' : 'User rejected.')
    } catch (err) {
      showNotice(err.message || 'Action failed.')
    }
  }

  async function deleteUser(userId) {
    const ok = window.confirm('Remove this user account?')
    if (!ok) return
    try {
      await api('/api/admin-users', { method: 'POST', token, body: { action: 'delete', userId } })
      await loadAdminUsers()
      showNotice('User removed.')
    } catch (err) {
      showNotice(err.message || 'Delete failed.')
    }
  }

  async function upsertCall(call) {
    try {
      if (editingCall) {
        const res = await api('/api/calls', { method: 'PUT', token, body: { ...call, id: editingCall.id } })
        setData((d) => ({ calls: d.calls.map((c) => (c.id === editingCall.id ? res.call : c)) }))
        showNotice('Call updated.')
      } else {
        const res = await api('/api/calls', { method: 'POST', token, body: call })
        setData((d) => ({ calls: [res.call, ...d.calls] }))
        showNotice('Call added.')
      }
      setShowCallModal(false)
      setEditingCall(null)
    } catch (err) {
      window.alert(err.message || 'Failed to save call.')
    }
  }

  async function removeCall(id) {
    try {
      await api(`/api/calls?id=${encodeURIComponent(id)}`, { method: 'DELETE', token })
      setData((d) => ({ calls: d.calls.filter((c) => c.id !== id) }))
      setConfirmDeleteId(null)
      showNotice('Call deleted.')
    } catch (err) {
      window.alert(err.message || 'Failed to delete call.')
    }
  }

  function exportCalls() {
    const payload = {
      version: 1,
      exportedAt: new Date().toISOString(),
      app: 'trading-signals-journal',
      calls: data.calls,
    }
    downloadText(`trading-calls-export-${todayISO()}.json`, JSON.stringify(payload, null, 2))
    showNotice('Calls exported as JSON.')
  }

  function exportAll() {
    const payload = { version: 1, exportedAt: new Date().toISOString(), data }
    downloadText(`trading-journal-backup-${todayISO()}.json`, JSON.stringify(payload, null, 2))
    showNotice('Full backup exported.')
  }

  async function importJSON(file, mode = 'calls') {
    try {
      const text = await file.text()
      const parsed = JSON.parse(text)
      const incoming = mode === 'calls'
        ? (Array.isArray(parsed) ? parsed : (Array.isArray(parsed.calls) ? parsed.calls : null))
        : (Array.isArray(parsed?.data?.calls) ? parsed.data.calls : (Array.isArray(parsed?.calls) ? parsed.calls : null))

      if (!incoming) throw new Error('Invalid file: expected a calls array or backup with calls.')
      const cleaned = incoming.map(normalizeImportedCall).filter(Boolean)
      if (cleaned.length === 0) throw new Error('No valid calls found in the file.')

      let okCount = 0
      for (const c of cleaned) {
        const payload = { ...c }
        delete payload.id // let MongoDB create IDs; avoids invalid ObjectId issues
        await api('/api/calls', { method: 'POST', token, body: payload })
        okCount++
      }
      await loadCalls()
      showNotice(`Imported ${okCount} call(s) to MongoDB.`)
    } catch (err) {
      window.alert(`Import failed: ${err.message || err}`)
    }
  }

  function normalizeImportedCall(raw) {
    if (!raw || typeof raw !== 'object') return null
    const pair = String(raw.pair || '').trim()
    const date = String(raw.date || '').trim()
    if (!pair || !date) return null
    const direction = raw.direction === 'SELL' ? 'SELL' : 'BUY'
    const status = [STATUS.ACTIVE, STATUS.TP, STATUS.SL, STATUS.CANCELLED].includes(raw.status) ? raw.status : STATUS.ACTIVE
    return {
      id: String(raw.id || uid('call')),
      date,
      pair,
      direction,
      entry: toNumber(raw.entry),
      tp: toNumber(raw.tp),
      sl: toNumber(raw.sl),
      status,
      pnlR: toNumber(raw.pnlR),
      pnlPercent: toNumber(raw.pnlPercent),
      notes: String(raw.notes || ''),
      createdAt: Number(raw.createdAt) || Date.now(),
    }
  }

  async function resetWorkspace() {
    const ok = window.confirm('This will delete ALL trading calls from MongoDB. User accounts will remain. Continue?')
    if (!ok) return
    try {
      // delete calls one by one (simple, no bulk endpoint)
      const ids = data.calls.map(c => c.id)
      for (const id of ids) {
        await api(`/api/calls?id=${encodeURIComponent(id)}`, { method: 'DELETE', token })
      }
      setData({ calls: [] })
      showNotice('All calls deleted from MongoDB.')
    } catch (err) {
      window.alert(err.message || 'Failed to reset calls.')
    }
  }

  /* ------------------------------ Render: Auth ------------------------------ */
  if (!currentUser) {
    return (
      <div className="app">
        <div className="auth-wrap">
          <motion.div
            className="auth-card"
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35, ease: 'easeOut' }}
          >
            <div className="auth-brand">
              <div className="brand-mark">TS</div>
              <div>
                <div className="brand-name">Trading Signals</div>
                <div className="brand-sub">PERFORMANCE JOURNAL</div>
              </div>
            </div>

            <div className="auth-tabs">
              <button className={`auth-tab ${authView === 'login' ? 'active' : ''}`} onClick={() => { setAuthView('login'); setAuthError(''); setAuthNotice('') }}>Sign in</button>
              <button className={`auth-tab ${authView === 'register' ? 'active' : ''}`} onClick={() => { setAuthView('register'); setAuthError(''); setAuthNotice('') }}>Create account</button>
            </div>

            {authError && <div className="form-error">{authError}</div>}
            {authNotice && <div className="form-success">{authNotice}</div>}

            {authView === 'login' ? (
              <form onSubmit={handleLogin}>
                <h1 className="auth-title">Welcome back</h1>
                <p className="auth-sub">Sign in to view trading calls and your performance journal.</p>
                <div className="form-group">
                  <label htmlFor="loginEmail">Email</label>
                  <input id="loginEmail" type="email" autoComplete="email" value={loginEmail} onChange={(e) => setLoginEmail(e.target.value)} placeholder="you@example.com" />
                </div>
                <div className="form-group">
                  <label htmlFor="loginPassword">Password</label>
                  <input id="loginPassword" type="password" autoComplete="current-password" value={loginPassword} onChange={(e) => setLoginPassword(e.target.value)} placeholder="Your password" />
                </div>
                <button type="submit" className="btn btn-primary" style={{ width: '100%', marginTop: 8 }} disabled={authLoading}>{authLoading ? 'Signing in...' : 'Sign in'}</button>
              </form>
            ) : (
              <form onSubmit={handleRegister}>
                <h1 className="auth-title">Create account</h1>
                <p className="auth-sub">
                  New accounts need Admin approval before they can sign in.
                </p>
                <div className="form-group">
                  <label htmlFor="regName">Full name</label>
                  <input id="regName" type="text" value={regName} onChange={(e) => setRegName(e.target.value)} placeholder="Your name" />
                </div>
                <div className="form-group">
                  <label htmlFor="regEmail">Email</label>
                  <input id="regEmail" type="email" autoComplete="email" value={regEmail} onChange={(e) => setRegEmail(e.target.value)} placeholder="you@example.com" />
                </div>
                <div className="form-row">
                  <div className="form-group">
                    <label htmlFor="regPassword">Password</label>
                    <input id="regPassword" type="password" autoComplete="new-password" value={regPassword} onChange={(e) => setRegPassword(e.target.value)} placeholder="Min. 6 characters" />
                  </div>
                  <div className="form-group">
                    <label htmlFor="regPassword2">Confirm password</label>
                    <input id="regPassword2" type="password" autoComplete="new-password" value={regPassword2} onChange={(e) => setRegPassword2(e.target.value)} placeholder="Repeat password" />
                  </div>
                </div>
                <button type="submit" className="btn btn-primary" style={{ width: '100%', marginTop: 8 }} disabled={authLoading}>{authLoading ? 'Creating account...' : 'Create account'}</button>
              </form>
            )}

            <p className="auth-note">
              Accounts/credentials and trading calls are saved in MongoDB. After signup, admin must approve your account before you can log in.
            </p>
          </motion.div>
        </div>
      </div>
    )
  }

  /* ---------------------------- Render: Dashboard --------------------------- */
  return (
    <div className="app">
      <div className="shell">
        <header className="topbar">
          <div className="brand">
            <div className="brand-mark">TS</div>
            <div>
              <div className="brand-name">Trading Signals</div>
              <div className="brand-sub">AMOLED JOURNAL</div>
            </div>
          </div>
          <div className="topbar-right">
            {isAdmin && (
              <button className="btn btn-ghost btn-sm" onClick={() => { setActiveTab('admin'); loadAdminUsers(); }}>
                <span style={{ width: 7, height: 7, borderRadius: 99, background: pendingUsers.length > 0 ? '#ffb300' : '#555', boxShadow: pendingUsers.length > 0 ? '0 0 8px rgba(255,179,0,0.8)' : 'none' }} />
                {pendingUsers.length} pending
              </button>
            )}
            <div className="user-pill">
              <div className="avatar">{(currentUser.name || 'U').slice(0, 1)}</div>
              <div className="user-meta">
                <div className="user-name">{currentUser.name}</div>
                <div className="user-role">{currentUser.role}</div>
              </div>
            </div>
            <button className="btn btn-ghost btn-sm" onClick={logout}>Log out</button>
          </div>
        </header>

        <div className="section-tabs">
          <button className={`pill ${activeTab === 'dashboard' ? 'active' : ''}`} onClick={() => setActiveTab('dashboard')}>Dashboard</button>
          {isAdmin && (
            <button className={`pill ${activeTab === 'admin' ? 'active' : ''}`} onClick={() => { setActiveTab('admin'); loadAdminUsers(); }}>
              Admin Panel {pendingUsers.length > 0 ? `(${pendingUsers.length})` : ''}
            </button>
          )}
        </div>

        <AnimatePresence>
          {notice && (
            <motion.div
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              className="form-success"
              style={{ marginBottom: 16 }}
            >
              {notice}
            </motion.div>
          )}
        </AnimatePresence>

        {activeTab === 'dashboard' && (
        <>
          {callsLoading && <div className="text-muted" style={{ marginBottom: 12, fontSize: 13 }}>Syncing calls from MongoDB...</div>}
          <DashboardView
            stats={stats}
            range={range}
            setRange={setRange}
            customStart={customStart}
            setCustomStart={setCustomStart}
            customEnd={customEnd}
            setCustomEnd={setCustomEnd}
            statusFilter={statusFilter}
            setStatusFilter={setStatusFilter}
            pairFilter={pairFilter}
            setPairFilter={setPairFilter}
            dayGroups={dayGroups}
            isAdmin={isAdmin}
            onAdd={() => { setEditingCall(null); setShowCallModal(true) }}
            onEdit={(call) => { setEditingCall(call); setShowCallModal(true) }}
            onDelete={(id) => setConfirmDeleteId(id)}
          />
        </>
        )}

        {activeTab === 'admin' && isAdmin && (
          <AdminView
            users={adminUsers}
            usersLoading={adminUsersLoading}
            calls={data.calls}
            onApprove={(id) => setUserStatus(id, 'approved')}
            onReject={(id) => setUserStatus(id, 'rejected')}
            onDeleteUser={deleteUser}
            onRefreshUsers={loadAdminUsers}
            onAddCall={() => { setEditingCall(null); setShowCallModal(true) }}
            onEditCall={(call) => { setEditingCall(call); setShowCallModal(true) }}
            onDeleteCall={(id) => setConfirmDeleteId(id)}
            onExportCalls={exportCalls}
            onExportAll={exportAll}
            onImportCalls={(file) => importJSON(file, 'calls')}
            onImportBackup={(file) => importJSON(file, 'backup')}
            onReset={resetWorkspace}
          />
        )}

        <AnimatePresence>
          {showCallModal && isAdmin && (
            <CallModal
              key={editingCall ? editingCall.id : 'new'}
              initial={editingCall}
              onClose={() => { setShowCallModal(false); setEditingCall(null) }}
              onSave={(call) => { upsertCall(call) }}
            />
          )}
        </AnimatePresence>

        <AnimatePresence>
          {confirmDeleteId && isAdmin && (
            <ConfirmModal
              title="Delete call?"
              message="This will permanently delete the call from MongoDB."
              confirmLabel="Delete"
              danger
              onCancel={() => setConfirmDeleteId(null)}
              onConfirm={() => { removeCall(confirmDeleteId) }}
            />
          )}
        </AnimatePresence>

        <footer style={{ marginTop: 40, padding: '20px 4px', borderTop: '1px solid #141414', color: '#666', fontSize: 12, display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
          <span>Trading Signals & Journal ? MongoDB Auth + MongoDB Calls</span>
          <span style={{ color: '#4a4a4a' }}>Credentials & calls stored in MongoDB</span>
        </footer>
      </div>
    </div>
  )
}


/* ------------------------------ Dashboard View ----------------------------- */
function DashboardView({
  stats, range, setRange, customStart, setCustomStart, customEnd, setCustomEnd,
  statusFilter, setStatusFilter, pairFilter, setPairFilter, dayGroups,
  isAdmin, onAdd, onEdit, onDelete
}) {
  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.25 }}>
      <div className="stats-grid">
        <StatCard label="Net Profit (R)" value={stats.rCount ? formatSigned(stats.netR, 'R') : '—'} tone={stats.netR > 0 ? 'green' : stats.netR < 0 ? 'red' : 'amber'} note={stats.rCount ? `Across ${stats.rCount} call(s) with R` : 'No R values in range'} />
        <StatCard label="Win Rate" value={stats.decided ? `${round2(stats.winRate)}%` : '—'} tone={stats.winRate >= 50 ? 'green' : stats.decided ? 'red' : 'amber'} note={stats.decided ? `${stats.wins}W / ${stats.losses}L decided` : 'No decided trades yet'} />
        <StatCard label="Total Wins / Losses" value={`${stats.wins} / ${stats.losses}`} tone="blue" note={`${stats.neutral} active/cancelled`} />
        <StatCard label="Net Profit (%)" value={stats.pctCount ? formatSigned(stats.netPct, '%') : '—'} tone={stats.netPct > 0 ? 'green' : stats.netPct < 0 ? 'red' : 'amber'} note={`Based on ${stats.total} call(s) in filter`} />
      </div>

      <div className="filters-bar">
        <div className="filter-group" style={{ flex: '2 1 260px' }}>
          <label>Time range</label>
          <div className="filter-pills">
            {[
              ['all', 'All'],
              ['today', 'Today'],
              ['monthly', 'Monthly'],
              ['quarterly', 'Quarterly'],
              ['custom', 'Custom'],
            ].map(([val, label]) => (
              <button key={val} className={`pill ${range === val ? 'active' : ''}`} onClick={() => setRange(val)}>{label}</button>
            ))}
          </div>
        </div>

        {range === 'custom' && (
          <>
            <div className="filter-group small">
              <label htmlFor="startDate">From</label>
              <input id="startDate" type="date" value={customStart} onChange={(e) => setCustomStart(e.target.value)} />
            </div>
            <div className="filter-group small">
              <label htmlFor="endDate">To</label>
              <input id="endDate" type="date" value={customEnd} onChange={(e) => setCustomEnd(e.target.value)} />
            </div>
          </>
        )}

        <div className="filter-group small">
          <label htmlFor="statusFilter">Status</label>
          <select id="statusFilter" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="all">All statuses</option>
            <option value={STATUS.ACTIVE}>Entry Active</option>
            <option value={STATUS.TP}>TP Hit</option>
            <option value={STATUS.SL}>SL Hit</option>
            <option value={STATUS.CANCELLED}>Cancelled</option>
          </select>
        </div>

        <div className="filter-group small">
          <label htmlFor="pairFilter">Pair</label>
          <input id="pairFilter" type="text" placeholder="e.g. XAUUSD" value={pairFilter} onChange={(e) => setPairFilter(e.target.value)} />
        </div>

        {isAdmin && (
          <div className="filter-group small" style={{ flex: '0 0 auto', minWidth: 'auto' }}>
            <label>&nbsp;</label>
            <button className="btn btn-primary" onClick={onAdd}>+ Add call</button>
          </div>
        )}
      </div>

      <div className="card-header" style={{ marginBottom: 14, padding: '0 2px' }}>
        <div>
          <h2 className="card-title" style={{ fontSize: 18 }}>Day-wise calls</h2>
          <p className="card-sub">Grouped by trading day. Newest first.</p>
        </div>
        <div className="text-muted" style={{ fontSize: 12 }}>{filteredCallsCount(dayGroups)} call(s) shown</div>
      </div>

      {dayGroups.length === 0 ? (
        <div className="empty-state">
          <div className="empty-icon">◌</div>
          <div className="empty-title">No calls in this view</div>
          <div className="empty-text">
            {isAdmin ? 'Add a trading call to get started, or adjust your filters.' : 'No calls match the current filters.'}
          </div>
          {isAdmin && <div style={{ marginTop: 16 }}><button className="btn btn-primary btn-sm" onClick={onAdd}>Add your first call</button></div>}
        </div>
      ) : (
        <div>
          {dayGroups.map((group, idx) => (
            <DayGroup key={group.date} group={group} index={idx} isAdmin={isAdmin} onEdit={onEdit} onDelete={onDelete} />
          ))}
        </div>
      )}
    </motion.div>
  )
}

function filteredCallsCount(dayGroups) {
  return dayGroups.reduce((n, g) => n + g.items.length, 0)
}

function formatSigned(value, suffix) {
  const n = Number(value)
  if (!Number.isFinite(n)) return '—'
  const sign = n > 0 ? '+' : ''
  if (suffix === '%') return `${sign}${round2(n)}%`
  if (suffix === 'R') return `${sign}${round2(n)}R`
  return `${sign}${round2(n)}`
}

function StatCard({ label, value, tone = 'amber', note }) {
  return (
    <motion.div
      className="stat-card"
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25 }}
    >
      <div className="stat-label">
        <span className={`stat-dot ${tone}`} />
        {label}
      </div>
      <div className={`stat-value ${tone}`}>{value}</div>
      {note && <div className="stat-note">{note}</div>}
    </motion.div>
  )
}

function DayGroup({ group, index, isAdmin, onEdit, onDelete }) {
  const stats = computeStats(group.items)
  return (
    <motion.section
      className="day-group"
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25, delay: Math.min(index * 0.03, 0.2) }}
    >
      <div className="day-header">
        <div className="day-title">
          <span>{fmtDate(group.date)}</span>
          <span className="day-date">· {group.items.length} call{group.items.length === 1 ? '' : 's'}</span>
        </div>
        <div className="day-line" />
        <div className="day-summary">
          <span className="pos">{stats.wins}W</span>
          <span style={{ color: '#444' }}> / </span>
          <span className="neg">{stats.losses}L</span>
          {stats.rCount > 0 && (
            <span style={{ marginLeft: 10, color: stats.netR >= 0 ? 'var(--green)' : 'var(--red)' }}>
              {formatSigned(stats.netR, 'R')}
            </span>
          )}
        </div>
      </div>
      <div className="calls-list">
        {group.items.map((call) => (
          <CallCard key={call.id} call={call} isAdmin={isAdmin} onEdit={onEdit} onDelete={onDelete} />
        ))}
      </div>
    </motion.section>
  )
}

function CallCard({ call, isAdmin, onEdit, onDelete }) {
  const pl = getPL(call)
  const plDisplay = pl.pnlR !== null
    ? formatSigned(pl.pnlR, 'R')
    : (pl.pnlPercent !== null ? formatSigned(pl.pnlPercent, '%') : '—')
  const plTone = (pl.pnlR ?? pl.pnlPercent ?? 0) > 0 ? 'pos' : ((pl.pnlR ?? pl.pnlPercent ?? 0) < 0 ? 'neg' : 'muted')
  const dirClass = call.direction === 'SELL' ? 'badge-sell' : 'badge-buy'

  return (
    <div className="call-card">
      <div className="call-pair">
        <div className="pair-icon">{(call.pair || '??').slice(0, 2).toUpperCase()}</div>
        <div style={{ minWidth: 0 }}>
          <div className="pair-name">{call.pair}</div>
          <div className="pair-meta">
            <span className={`badge ${dirClass}`}>{call.direction}</span>
            <span className={`badge ${badgeClassForStatus(call.status)}`}>{statusLabel(call.status)}</span>
          </div>
        </div>
      </div>

      <div className="call-metrics">
        <Metric label="Entry" value={fmtNum(call.entry)} />
        <Metric label="Take Profit" value={fmtNum(call.tp)} />
        <Metric label="Stop Loss" value={fmtNum(call.sl)} />
        <Metric label="P/L" value={plDisplay} tone={plTone} />
      </div>

      <div className="call-actions">
        {call.notes ? <span className="text-muted" style={{ fontSize: 11, maxWidth: 220, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={call.notes}>{call.notes}</span> : null}
        {isAdmin && (
          <>
            <button className="btn btn-ghost btn-sm" onClick={() => onEdit(call)}>Edit</button>
            <button className="btn btn-danger btn-sm" onClick={() => onDelete(call.id)}>Delete</button>
          </>
        )}
      </div>
    </div>
  )
}

function Metric({ label, value, tone }) {
  return (
    <div className="metric">
      <span className="metric-label">{label}</span>
      <span className={`metric-value ${tone || ''}`}>{value}</span>
    </div>
  )
}


/* -------------------------------- Admin View ------------------------------- */
function AdminView({
  users, usersLoading, calls,
  onApprove, onReject, onDeleteUser, onRefreshUsers,
  onAddCall, onEditCall, onDeleteCall,
  onExportCalls, onExportAll, onImportCalls, onImportBackup, onReset,
}) {
  const [importMode, setImportMode] = useState('calls') // calls | backup
  const fileRef = useRef(null)
  const pending = users.filter((u) => u.status === 'pending')
  const approved = users.filter((u) => u.status === 'approved')
  const rejected = users.filter((u) => u.status === 'rejected')

  function triggerImport(mode) {
    setImportMode(mode)
    // allow re-selecting same file
    if (fileRef.current) fileRef.current.value = ''
    fileRef.current?.click()
  }

  function handleFile(e) {
    const file = e.target.files && e.target.files[0]
    if (!file) return
    if (importMode === 'backup') onImportBackup(file)
    else onImportCalls(file)
    e.target.value = ''
  }

  function copyHelper() {
    navigator.clipboard?.writeText(POWERSHELL_HELPER).then(() => {
      window.alert('PowerShell helper copied to clipboard.')
    }).catch(() => {
      window.alert('Could not copy automatically. Please copy it manually from the block.')
    })
  }

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.25 }}>
      <div className="admin-grid">
        <div className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">User approvals</h2>
              <p className="card-sub">New account requests appear here. Approve to allow login, reject to block. Only admin@thesecretxau.xyz has admin access.</p>
            </div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <button className="btn btn-ghost btn-sm" onClick={onRefreshUsers}>{usersLoading ? 'Refreshing...' : 'Refresh'}</button>
              <span className="status-pill pending">{pending.length} pending</span>
            </div>
          </div>

          {usersLoading ? (
            <div className="text-muted" style={{ fontSize: 13 }}>Loading users...</div>
          ) : users.length === 0 ? (
            <div className="text-muted" style={{ fontSize: 13 }}>No users yet.</div>
          ) : (
            <div className="user-list">
              {pending.length > 0 && (
                <>
                  <div style={{ fontSize: 11, color: 'var(--muted)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.06em', marginBottom: 4 }}>Pending</div>
                  {pending.map((u) => (
                    <UserRow key={u.id} user={u} onApprove={onApprove} onReject={onReject} onDeleteUser={onDeleteUser} />
                  ))}
                </>
              )}

              {approved.length > 0 && (
                <>
                  <div style={{ fontSize: 11, color: 'var(--muted)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.06em', marginTop: pending.length ? 10 : 0, marginBottom: 4 }}>Approved</div>
                  {approved.map((u) => (
                    <UserRow key={u.id} user={u} onApprove={onApprove} onReject={onReject} onDeleteUser={onDeleteUser} />
                  ))}
                </>
              )}

              {rejected.length > 0 && (
                <>
                  <div style={{ fontSize: 11, color: 'var(--muted)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.06em', marginTop: 10, marginBottom: 4 }}>Rejected</div>
                  {rejected.map((u) => (
                    <UserRow key={u.id} user={u} onApprove={onApprove} onReject={onReject} onDeleteUser={onDeleteUser} />
                  ))}
                </>
              )}
            </div>
          )}
        </div>

        <div className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">Quick actions</h2>
              <p className="card-sub">Manage calls and user approvals. Data is stored in MongoDB.</p>
            </div>
          </div>

          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 18 }}>
            <button className="btn btn-primary" onClick={onAddCall}>+ Add new call</button>
            <button className="btn btn-ghost" onClick={onExportCalls}>Export calls JSON</button>
            <button className="btn btn-ghost" onClick={onExportAll}>Export full backup</button>
          </div>

          <div className="divider" />

          <div>
            <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>Import JSON</div>
            <p className="helper-note" style={{ marginTop: 0 }}>
              Import calls JSON and save them to MongoDB. Backup import also restores calls to MongoDB.
            </p>
            <div className="helper-actions">
              <button className="btn btn-ghost btn-sm" onClick={() => triggerImport('calls')}>Import calls JSON</button>
              <button className="btn btn-ghost btn-sm" onClick={() => triggerImport('backup')}>Import full backup</button>
              <input ref={fileRef} type="file" accept="application/json,.json" style={{ display: 'none' }} onChange={handleFile} />
            </div>
          </div>

          <div className="divider" />

          <div>
            <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6, color: '#ff8a9a' }}>Danger zone</div>
            <p className="helper-note" style={{ marginTop: 0 }}>Deletes all trading calls from MongoDB. User accounts remain.</p>
            <button className="btn btn-danger btn-sm" onClick={onReset}>Delete all calls (MongoDB)</button>
          </div>
        </div>
      </div>

      <div className="card" style={{ marginBottom: 24 }}>
        <div className="card-header">
          <div>
            <h2 className="card-title">Manage calls</h2>
            <p className="card-sub">Edit status/TP/SL or remove calls. Changes are saved to MongoDB.</p>
          </div>
          <span className="text-muted" style={{ fontSize: 12 }}>{calls.length} total</span>
        </div>

        {calls.length === 0 ? (
          <div className="empty-state" style={{ padding: 28 }}>
            <div className="empty-title">No calls yet</div>
            <div className="empty-text">Add your first trading call to populate the dashboard.</div>
          </div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 760 }}>
              <thead>
                <tr style={{ textAlign: 'left', fontSize: 11, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '.05em' }}>
                  <th style={thStyle}>Date</th>
                  <th style={thStyle}>Pair</th>
                  <th style={thStyle}>Side</th>
                  <th style={thStyle}>Entry</th>
                  <th style={thStyle}>TP</th>
                  <th style={thStyle}>SL</th>
                  <th style={thStyle}>Status</th>
                  <th style={thStyle}>P/L</th>
                  <th style={thStyle}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {[...calls].sort((a,b) => (a.date === b.date ? (b.createdAt||0)-(a.createdAt||0) : (a.date < b.date ? 1 : -1))).map((c) => {
                  const pl = getPL(c)
                  const plText = pl.pnlR !== null ? formatSigned(pl.pnlR, 'R') : (pl.pnlPercent !== null ? formatSigned(pl.pnlPercent, '%') : '—')
                  const plColor = (pl.pnlR ?? pl.pnlPercent ?? 0) > 0 ? 'var(--green)' : ((pl.pnlR ?? pl.pnlPercent ?? 0) < 0 ? 'var(--red)' : 'var(--muted)')
                  return (
                    <tr key={c.id} style={{ borderTop: '1px solid #1a1a1a' }}>
                      <td style={tdStyle}><span style={{ whiteSpace: 'nowrap' }}>{fmtDateShort(c.date)}</span></td>
                      <td style={tdStyle}><strong style={{ color: '#f0f0f0' }}>{c.pair}</strong></td>
                      <td style={tdStyle}><span className={`badge ${c.direction === 'SELL' ? 'badge-sell' : 'badge-buy'}`}>{c.direction}</span></td>
                      <td style={tdStyleMono}>{fmtNum(c.entry)}</td>
                      <td style={tdStyleMono}>{fmtNum(c.tp)}</td>
                      <td style={tdStyleMono}>{fmtNum(c.sl)}</td>
                      <td style={tdStyle}><span className={`badge ${badgeClassForStatus(c.status)}`}>{statusLabel(c.status)}</span></td>
                      <td style={{ ...tdStyleMono, color: plColor, fontWeight: 700 }}>{plText}</td>
                      <td style={tdStyle}>
                        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                          <button className="btn btn-ghost btn-sm" onClick={() => onEditCall(c)}>Edit</button>
                          <button className="btn btn-danger btn-sm" onClick={() => onDeleteCall(c.id)}>Delete</button>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="helper-block">
        <div className="card-header" style={{ marginBottom: 4 }}>
          <div>
            <h2 className="card-title">PowerShell / CLI helper (JSON import-export)</h2>
            <p className="card-sub">Prepare or push call updates from your system, then import the JSON in Admin &gt; Data Tools.</p>
          </div>
          <button className="btn btn-ghost btn-sm" onClick={copyHelper}>Copy script</button>
        </div>
        <p className="helper-note">
          Workflow: export calls from this app → run/edit the script to upsert calls → import the updated JSON back.
          This avoids any backend while keeping updates fast from PowerShell.
        </p>
        <pre><code>{POWERSHELL_HELPER}</code></pre>
      </div>
    </motion.div>
  )
}

const thStyle = { padding: '10px 10px', borderBottom: '1px solid #222', fontWeight: 700, whiteSpace: 'nowrap' }
const tdStyle = { padding: '12px 10px', fontSize: 13, color: '#d6d6d6', verticalAlign: 'middle' }
const tdStyleMono = { ...tdStyle, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }

function UserRow({ user, onApprove, onReject, onDeleteUser }) {
  const initials = (user.name || user.email || 'U').slice(0, 1).toUpperCase()
  return (
    <div className="user-row">
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
        <div className="avatar" style={{ width: 34, height: 34 }}>{initials}</div>
        <div className="user-row-info">
          <div className="user-row-name">
            {user.name}
            {user.role === 'admin' && <span style={{ marginLeft: 8, fontSize: 10, color: '#8fd3ff', fontWeight: 700, textTransform: 'uppercase' }}>Admin</span>}
          </div>
          <div className="user-row-meta">{user.email}</div>
        </div>
      </div>
      <div className="user-row-actions">
        <span className={`status-pill ${user.status}`}>{user.status}</span>
        {user.status !== 'approved' && (
          <button className="btn btn-success btn-sm" onClick={() => onApprove(user.id)}>Approve</button>
        )}
        {user.status !== 'rejected' && user.role !== 'admin' && (
          <button className="btn btn-ghost btn-sm" onClick={() => onReject(user.id)}>Reject</button>
        )}
        {user.role !== 'admin' && (
          <button className="btn btn-danger btn-sm" onClick={() => onDeleteUser(user.id)}>Remove</button>
        )}
      </div>
    </div>
  )
}


/* --------------------------------- Modals ---------------------------------- */
function CallModal({ initial, onClose, onSave }) {
  const isEdit = !!initial
  const [form, setForm] = useState(() => ({
    id: initial?.id || uid('call'),
    date: initial?.date || todayISO(),
    pair: initial?.pair || '',
    direction: initial?.direction || 'BUY',
    entry: initial?.entry ?? '',
    tp: initial?.tp ?? '',
    sl: initial?.sl ?? '',
    status: initial?.status || STATUS.ACTIVE,
    pnlR: initial?.pnlR ?? '',
    pnlPercent: initial?.pnlPercent ?? '',
    notes: initial?.notes || '',
    createdAt: initial?.createdAt || Date.now(),
  }))
  const [error, setError] = useState('')

  function set(k, v) { setForm((f) => ({ ...f, [k]: v })) }

  function submit(e) {
    e.preventDefault()
    setError('')
    const pair = form.pair.trim().toUpperCase()
    if (!form.date) return setError('Date is required.')
    if (!pair) return setError('Pair is required (e.g., XAUUSD).')

    const payload = {
      ...form,
      pair,
      entry: toNumber(form.entry),
      tp: toNumber(form.tp),
      sl: toNumber(form.sl),
      pnlR: toNumber(form.pnlR),
      pnlPercent: toNumber(form.pnlPercent),
      notes: String(form.notes || '').trim(),
    }
    onSave(payload)
  }

  return (
    <Modal onClose={onClose} title={isEdit ? 'Edit trading call' : 'Add trading call'} subtitle="Fill in the call details. P/L can be manual or left blank for auto-calc on TP/SL.">
      <form onSubmit={submit}>
        {error && <div className="form-error">{error}</div>}

        <div className="form-row">
          <div className="form-group">
            <label htmlFor="callDate">Date</label>
            <input id="callDate" type="date" value={form.date} onChange={(e) => set('date', e.target.value)} />
          </div>
          <div className="form-group">
            <label htmlFor="callPair">Pair</label>
            <input id="callPair" type="text" placeholder="XAUUSD" value={form.pair} onChange={(e) => set('pair', e.target.value)} />
          </div>
        </div>

        <div className="form-row">
          <div className="form-group">
            <label htmlFor="callDirection">Direction</label>
            <select id="callDirection" value={form.direction} onChange={(e) => set('direction', e.target.value)}>
              <option value="BUY">BUY</option>
              <option value="SELL">SELL</option>
            </select>
          </div>
          <div className="form-group">
            <label htmlFor="callStatus">Status</label>
            <select id="callStatus" value={form.status} onChange={(e) => set('status', e.target.value)}>
              <option value={STATUS.ACTIVE}>Entry Active</option>
              <option value={STATUS.TP}>TP Hit</option>
              <option value={STATUS.SL}>SL Hit</option>
              <option value={STATUS.CANCELLED}>Cancelled</option>
            </select>
          </div>
        </div>

        <div className="form-row three">
          <div className="form-group">
            <label htmlFor="callEntry">Entry price</label>
            <input id="callEntry" type="number" step="any" placeholder="0.00" value={form.entry} onChange={(e) => set('entry', e.target.value)} />
          </div>
          <div className="form-group">
            <label htmlFor="callTP">Take profit (TP)</label>
            <input id="callTP" type="number" step="any" placeholder="0.00" value={form.tp} onChange={(e) => set('tp', e.target.value)} />
          </div>
          <div className="form-group">
            <label htmlFor="callSL">Stop loss (SL)</label>
            <input id="callSL" type="number" step="any" placeholder="0.00" value={form.sl} onChange={(e) => set('sl', e.target.value)} />
          </div>
        </div>

        <div className="form-row">
          <div className="form-group">
            <label htmlFor="callPnlR">P/L (R) <span style={{ color: '#666', fontWeight: 500 }}>(optional)</span></label>
            <input id="callPnlR" type="number" step="any" placeholder="e.g. 2 or -1" value={form.pnlR} onChange={(e) => set('pnlR', e.target.value)} />
          </div>
          <div className="form-group">
            <label htmlFor="callPnlPct">P/L (%) <span style={{ color: '#666', fontWeight: 500 }}>(optional)</span></label>
            <input id="callPnlPct" type="number" step="any" placeholder="e.g. 0.62 or -1.04" value={form.pnlPercent} onChange={(e) => set('pnlPercent', e.target.value)} />
          </div>
        </div>

        <div className="form-group" style={{ marginBottom: 0 }}>
          <label htmlFor="callNotes">Notes <span style={{ color: '#666', fontWeight: 500 }}>(optional)</span></label>
          <textarea id="callNotes" rows={3} placeholder="Setup, session, reason..." value={form.notes} onChange={(e) => set('notes', e.target.value)} style={{ resize: 'vertical', minHeight: 80 }} />
        </div>

        <div className="modal-footer">
          <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn btn-primary">{isEdit ? 'Save changes' : 'Add call'}</button>
        </div>
      </form>
    </Modal>
  )
}

function ConfirmModal({ title, message, confirmLabel = 'Confirm', onConfirm, onCancel, danger }) {
  return (
    <Modal onClose={onCancel} title={title} subtitle={message} maxWidth={460}>
      <div className="modal-footer" style={{ marginTop: 8 }}>
        <button className="btn btn-ghost" onClick={onCancel}>Cancel</button>
        <button className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`} onClick={onConfirm}>{confirmLabel}</button>
      </div>
    </Modal>
  )
}

function Modal({ title, subtitle, children, onClose, maxWidth = 640 }) {
  return (
    <motion.div
      className="modal-overlay"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}
    >
      <motion.div
        className="modal"
        style={{ maxWidth }}
        initial={{ opacity: 0, y: 16, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 10, scale: 0.98 }}
        transition={{ duration: 0.2, ease: 'easeOut' }}
      >
        <div className="modal-header">
          <div>
            <h3 className="modal-title">{title}</h3>
            {subtitle && <p className="modal-sub">{subtitle}</p>}
          </div>
          <button className="btn btn-ghost btn-icon" onClick={onClose} aria-label="Close">✕</button>
        </div>
        {children}
      </motion.div>
    </motion.div>
  )
}
