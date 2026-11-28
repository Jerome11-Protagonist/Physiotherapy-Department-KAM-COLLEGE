# Physiotherapy Department Continuous Assessment (CA) Web System — Setup Guide

This guide covers both deployment modes:
- **Mode A (Cloud, Zero Sign-Ups):** Google Apps Script + Google Sheets + Google Drive + MailApp
- **Mode B (Local / Offline Demo / Backup):** Node.js + Express + SQLite

---

## Mode A: Google Apps Script Cloud Deployment

### Step 1: Create the Google Sheet Database
1. Sign into the Physiotherapy Department Google account (`drive.google.com`).
2. Click **New → Google Sheets → Blank spreadsheet**.
3. Rename the spreadsheet (top-left) to **`Physiotherapy CA Database`**.
4. *[Screenshot cue: Top browser address bar showing `https://docs.google.com/spreadsheets/d/<SPREADSHEET_ID>/edit`]* — copy `<SPREADSHEET_ID>` for reference.

### Step 2: Create the Apps Script Project & Enable Drive API
1. Inside the spreadsheet, click **Extensions → Apps Script**.
2. Rename the Apps Script project to **`PhysioAssess CA`**.
3. In the left sidebar next to **Services**, click **`+`**.
4. Select **Drive API**, choose version **`v3`**, identifier **`Drive`**, and click **Add**. *(Required for automatic `.docx` → Google Docs → text extraction.)*

### Step 3: Add Server & Frontend Files
1. Replace the default `Code.gs` with `/apps-script/Code.gs`.
2. Click **`+` → Script** to create `Parser.gs`, `Marker.gs`, and `BackupAndTriggers.gs`, pasting each file from `/apps-script/`.
3. Enable `appsscript.json` via **Project Settings → Show "appsscript.json" manifest file in editor**, and paste `/apps-script/appsscript.json`.
4. Create an HTML file named `Index` (`Index.html`). Build the single-page bundle locally (`npm run build`) and embed the compiled UI into `Index.html`.

### Step 4: Initialize Sheets & Optional Gemini API Key
1. In the Apps Script toolbar dropdown, select **`setupSheetsAndProperties`** and click **Run**.
2. Authorize the requested Drive, Sheets, and Mail permissions when prompted.
3. Verify that all tabs (`users`, `modules`, `enrollments`, `question_bank`, `assessments`, `assessment_questions`, `attempts`, `responses`, `submissions`, `rubrics`, `ca_overrides`, `announcements`, `notifications`, `audit_log`, `integrity_log`, `email_queue`) appear in your Google Sheet.
4. *(Optional AI Parsing)* Open **Project Settings → Script Properties → Add script property**:
   - Property: `GEMINI_API_KEY`
   - Value: your Google AI Studio Gemini key

### Step 5: Deploy as Web App & Claim First Admin
1. Click **Deploy → New deployment**.
2. Click the gear icon → **Web app**.
3. Set:
   - **Execute as:** `Me`
   - **Who has access:** `Anyone` *(Students use the app's own login; no Google account required.)*
4. Click **Deploy** and copy the Web App URL.
5. Open the Web App URL, complete the **First-Run Department Setup** form to create the Administrator account and seed the `PT101` demo module.

### Step 6: Install Daily Backup & Reminder Triggers
1. Return to the Apps Script editor.
2. Select **`installDailyTriggers`** and click **Run** once.
3. This schedules:
   - Daily spreadsheet backup into Drive folder `PhysioCA_Daily_Backups/<YYYY-MM-DD>` at 02:00.
   - Deferred email queue retries every 6 hours.
   - 24-hour deadline reminders every 12 hours.

---

## Mode B: Local Node.js + Express + SQLite Installation

1. Install **Node.js 22 LTS** or newer.
2. Clone or copy the repository folder to the department computer.
3. Install dependencies:
   ```bash
   npm install
   ```
4. *(Optional)* Create `.env` from `.env.example` and add `GEMINI_API_KEY` if you want AI parsing for unstructured Word documents.
5. Start the server:
   - Development: `npm run dev`
   - Production: `npm run build && npm start`
6. Open `http://localhost:3000` in Chrome, Edge, or Safari on any device on the local network.
   - Database stored in `data/physio_ca.sqlite`
   - Uploaded files stored in `uploads/`
   - Automated & manual snapshots stored in `backups/`
