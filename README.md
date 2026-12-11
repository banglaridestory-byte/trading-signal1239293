# Trading Signals & Performance Journal

A lightweight, mobile-responsive trading signals and performance journal web app built with **React + Vite** and a sleek **AMOLED black** theme. Data is stored in **browser localStorage** (no database, no backend).

## Features

- **Auth (localStorage)**
  - Login / Register screens
  - **First registered account becomes Admin automatically**
  - New accounts are **Pending** until the Admin approves them
  - Pending/rejected users cannot log in
- **Day-wise trading calls dashboard**
  - Grouped by day (newest first)
  - Fields: Pair, BUY/SELL, Entry, TP, SL, P/L (R or %), Status
  - Statuses: Entry Active, TP Hit, SL Hit, Cancelled
- **Performance journal & filters**
  - Win/Loss Ratio (%), Total Wins/Losses, Net Profit (R), Net Profit (%)
  - Filters: All, Today, Monthly, Quarterly, Custom Date Range
  - Extra filters: Status and Pair search
- **Admin controls**
  - Add / edit / delete calls
  - Update status and TP/SL
  - Approve / reject / remove users
  - Export/Import calls JSON and full backup
- **PowerShell / CLI helper**
  - Admin panel includes a copy-ready PowerShell script for JSON import/export workflow
  - Lets you prepare or push call updates from your system without a backend

## Tech stack

- React 18 + Vite
- Framer Motion (small animations)
- Plain CSS (AMOLED theme)
- localStorage for persistence

## Local development

```bash
npm install
npm run dev
```

Build for production:

```bash
npm run build
npm run preview
```

## Deploy to Vercel (recommended)

### Option A: Deploy with Vercel Dashboard (GitHub) — easiest

1. **Push this project to GitHub**
   ```bash
   git init
   git add .
   git commit -m "Initial trading signals journal"
   git branch -M main
   git remote add origin https://github.com/<your-username>/<your-repo>.git
   git push -u origin main
   ```

2. **Import into Vercel**
   - Go to https://vercel.com/new
   - Sign in with GitHub
   - Click **Import** on your repository

3. **Confirm the build settings** (Vercel usually auto-detects Vite)
   - **Framework Preset:** Vite
   - **Build Command:** `npm run build`
   - **Output Directory:** `dist`
   - **Install Command:** `npm install`

4. Click **Deploy**. Vercel will build and give you a live URL.

### Option B: Deploy with Vercel CLI

1. Install Vercel CLI:
   ```bash
   npm i -g vercel
   ```
2. Log in:
   ```bash
   vercel login
   ```
3. Deploy from the project folder:
   ```bash
   vercel
   ```
   - Accept the defaults when prompted (Vite project, `npm run build`, output `dist`).
4. Deploy to production:
   ```bash
   vercel --prod
   ```

## PowerShell JSON import/export helper

The app includes the full helper inside **Admin Panel → PowerShell / CLI helper** (with a Copy button).

Typical workflow:
1. In the app, go to **Admin Panel → Quick actions → Export calls JSON** (downloads `trading-calls-export-YYYY-MM-DD.json`).
2. Rename/move it to `calls-export.json` next to your PowerShell script (or update the path in the script).
3. Run the script to add/upsert calls:
   ```powershell
   # Save the script from the app as update-calls.ps1, then run:
   powershell -ExecutionPolicy Bypass -File .\update-calls.ps1
   ```
4. In the app, go to **Admin Panel → Import JSON → Import calls JSON** and select the updated file.

> Note: Because the app uses localStorage (no backend), "pushing" updates from your system is done via the JSON export/import workflow.

## Data & security notes

- This app is **localStorage-only** by design (no external DB/backend).
- Auth is for basic local access control and demo use. Passwords are obfuscated locally but **not secure for real production authentication**.
- Data is stored per browser/device. Use **Export full backup** to move data between browsers/devices.
- Clearing browser site data will remove local data unless you have a backup.

## Project structure

```text
.
├── index.html
├── package.json
├── vite.config.js
└── src/
    ├── main.jsx
    ├── App.jsx
    └── styles.css
```
