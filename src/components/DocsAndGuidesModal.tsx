import React, { useState } from 'react';
import { BookOpen, FileCode2, GraduationCap, Printer, Wrench, X } from 'lucide-react';

type DocTab = 'student' | 'tutor' | 'setup';

export const DocsAndGuidesModal: React.FC<{ onClose: () => void; initialTab?: DocTab }> = ({
  onClose,
  initialTab = 'student',
}) => {
  const [tab, setTab] = useState<DocTab>(initialTab);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-3 sm:p-6">
      <div className="w-full max-w-4xl max-h-[92vh] flex flex-col rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between gap-4 px-5 py-4 border-b border-slate-200 bg-slate-50 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <BookOpen className="w-5 h-5 text-teal-700 shrink-0" />
            <h2 className="text-base sm:text-lg font-semibold text-slate-900 truncate">
              Department Guides & Deployment Manual
            </h2>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              <span className="hidden sm:inline">Print Guide</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-200/70 cursor-pointer"
              aria-label="Close guides"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="flex items-center gap-1 px-5 py-2.5 border-b border-slate-200 bg-white overflow-x-auto no-print">
          <button
            type="button"
            onClick={() => setTab('student')}
            className={`inline-flex items-center gap-2 min-h-[40px] px-3.5 py-1.5 rounded-lg text-sm font-medium whitespace-nowrap shrink-0 cursor-pointer ${
              tab === 'student' ? 'bg-teal-700 text-white' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <GraduationCap className="w-4 h-4" />
            Student Quick-Start
          </button>
          <button
            type="button"
            onClick={() => setTab('tutor')}
            className={`inline-flex items-center gap-2 min-h-[40px] px-3.5 py-1.5 rounded-lg text-sm font-medium whitespace-nowrap shrink-0 cursor-pointer ${
              tab === 'tutor' ? 'bg-teal-700 text-white' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Wrench className="w-4 h-4" />
            Tutor User Guide
          </button>
          <button
            type="button"
            onClick={() => setTab('setup')}
            className={`inline-flex items-center gap-2 min-h-[40px] px-3.5 py-1.5 rounded-lg text-sm font-medium whitespace-nowrap shrink-0 cursor-pointer ${
              tab === 'setup' ? 'bg-teal-700 text-white' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <FileCode2 className="w-4 h-4" />
            Apps Script & Local Setup Guide
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 sm:p-8 space-y-6 text-sm text-slate-700 leading-relaxed print-sheet">
          {tab === 'student' && (
            <div className="space-y-6">
              <div className="border-b border-slate-200 pb-4">
                <p className="text-xs font-semibold text-teal-700 uppercase tracking-wider">One-Page Quick-Start</p>
                <h3 className="text-xl font-bold text-slate-900 mt-1">
                  Physiotherapy Student Continuous Assessment Guide
                </h3>
                <p className="text-slate-600 mt-1">
                  Ordinary Diploma in Physiotherapy · Installable on Android, iPhone, and Desktop
                </p>
              </div>

              {/* Illustrated SVG workflow */}
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                <svg viewBox="0 0 760 120" className="w-full h-auto" role="img" aria-label="Student 4-step workflow diagram">
                  <rect x="8" y="14" width="166" height="92" rx="10" fill="#ffffff" stroke="#cbd5e1" />
                  <text x="24" y="42" fontSize="12" fontWeight="700" fill="#0f766e">01. Register & Install</text>
                  <text x="24" y="64" fontSize="11" fill="#475569">Use College Email &</text>
                  <text x="24" y="80" fontSize="11" fill="#475569">Reg No. Add to Home.</text>

                  <path d="M180 60 L202 60" stroke="#0f766e" strokeWidth="2" markerEnd="url(#arr)" />

                  <rect x="206" y="14" width="166" height="92" rx="10" fill="#ffffff" stroke="#cbd5e1" />
                  <text x="222" y="42" fontSize="12" fontWeight="700" fill="#0f766e">02. Open Module Task</text>
                  <text x="222" y="64" fontSize="11" fill="#475569">Check Open tasks &</text>
                  <text x="222" y="80" fontSize="11" fill="#475569">enter Tutor Access Code.</text>

                  <path d="M378 60 L400 60" stroke="#0f766e" strokeWidth="2" />

                  <rect x="404" y="14" width="166" height="92" rx="10" fill="#ffffff" stroke="#cbd5e1" />
                  <text x="420" y="42" fontSize="12" fontWeight="700" fill="#0f766e">03. Stay On Screen</text>
                  <text x="420" y="64" fontSize="11" fill="#475569">Do not switch apps.</text>
                  <text x="420" y="80" fontSize="11" fill="#475569">Auto-submits at 00:00.</text>

                  <path d="M576 60 L598 60" stroke="#0f766e" strokeWidth="2" />

                  <rect x="602" y="14" width="150" height="92" rx="10" fill="#ffffff" stroke="#cbd5e1" />
                  <text x="618" y="42" fontSize="12" fontWeight="700" fill="#0f766e">04. Review & CA</text>
                  <text x="618" y="64" fontSize="11" fill="#475569">Email + in-app score</text>
                  <text x="618" y="80" fontSize="11" fill="#475569">& module CA tracker.</text>
                </svg>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="space-y-2">
                  <h4 className="font-semibold text-slate-900">1. Installing on Your Phone</h4>
                  <p>
                    <strong>Android Chrome:</strong> Tap the <strong>Install App</strong> button in the header (or Chrome menu → Install app).
                  </p>
                  <p>
                    <strong>iPhone / iPad Safari:</strong> Tap the <strong>Share</strong> icon, then select <strong>Add to Home Screen</strong>.
                  </p>
                </div>
                <div className="space-y-2">
                  <h4 className="font-semibold text-slate-900">2. Taking Timed Quizzes & Tests</h4>
                  <p>
                    Enter the access code provided by your tutor. Keep your screen active — switching apps, pressing Back, or exiting fullscreen logs an integrity notice.
                  </p>
                  <p>
                    Students with approved <strong>Accommodation Mode</strong> receive extended time and screen-reader/zoom access automatically.
                  </p>
                </div>
                <div className="space-y-2">
                  <h4 className="font-semibold text-slate-900">3. Assignments & Handwritten Photos</h4>
                  <p>
                    Upload Word (.docx), PDF, or snap a clear photo of handwritten diagrams directly using the mobile camera button before the deadline.
                  </p>
                </div>
                <div className="space-y-2">
                  <h4 className="font-semibold text-slate-900">4. Practicals & OSCE Videos</h4>
                  <p>
                    When uploading practical technique videos, ensure the file is MP4 or MOV and under <strong>100 MB</strong>. For in-person OSCE stations, your tutor records rubric scores live.
                  </p>
                </div>
              </div>
            </div>
          )}

          {tab === 'tutor' && (
            <div className="space-y-6">
              <div className="border-b border-slate-200 pb-4">
                <p className="text-xs font-semibold text-teal-700 uppercase tracking-wider">One-Page Tutor Handbook</p>
                <h3 className="text-xl font-bold text-slate-900 mt-1">
                  Tutor Assessment Authoring, Grading & Analytics Guide
                </h3>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                <svg viewBox="0 0 760 120" className="w-full h-auto" role="img" aria-label="Tutor workflow diagram">
                  <rect x="8" y="14" width="166" height="92" rx="10" fill="#ffffff" stroke="#cbd5e1" />
                  <text x="24" y="42" fontSize="12" fontWeight="700" fill="#0f766e">01. Enrol Roster</text>
                  <text x="24" y="64" fontSize="11" fill="#475569">Add students via CSV</text>
                  <text x="24" y="80" fontSize="11" fill="#475569">or Reg No. Set flags.</text>

                  <path d="M180 60 L202 60" stroke="#0f766e" strokeWidth="2" />

                  <rect x="206" y="14" width="166" height="92" rx="10" fill="#ffffff" stroke="#cbd5e1" />
                  <text x="222" y="42" fontSize="12" fontWeight="700" fill="#0f766e">02. Parse & Preview</text>
                  <text x="222" y="64" fontSize="11" fill="#475569">Upload .docx or paste.</text>
                  <text x="222" y="80" fontSize="11" fill="#475569">Review & Preview live.</text>

                  <path d="M378 60 L400 60" stroke="#0f766e" strokeWidth="2" />

                  <rect x="404" y="14" width="166" height="92" rx="10" fill="#ffffff" stroke="#cbd5e1" />
                  <text x="420" y="42" fontSize="12" fontWeight="700" fill="#0f766e">03. Grade & Release</text>
                  <text x="420" y="64" fontSize="11" fill="#475569">Rubrics, OSCE, hold</text>
                  <text x="420" y="80" fontSize="11" fill="#475569">or bulk release grades.</text>

                  <path d="M576 60 L598 60" stroke="#0f766e" strokeWidth="2" />

                  <rect x="602" y="14" width="150" height="92" rx="10" fill="#ffffff" stroke="#cbd5e1" />
                  <text x="618" y="42" fontSize="12" fontWeight="700" fill="#0f766e">04. Gradebook & CA</text>
                  <text x="618" y="64" fontSize="11" fill="#475569">Weighted/Avg CA, CSV</text>
                  <text x="618" y="80" fontSize="11" fill="#475569">& PDF Mark Sheets.</text>
                </svg>
              </div>

              <div className="space-y-3">
                <h4 className="font-semibold text-slate-900">Word (.docx) & Paste Convention</h4>
                <pre className="p-3.5 rounded-lg bg-slate-900 text-slate-100 font-mono text-xs overflow-x-auto">
{`Q1. Which muscle flexes the elbow?
A) Biceps brachii
B) Triceps brachii
C) Deltoid
D) Brachialis
ANSWER: A
TYPE: MCQ
EXPLANATION: Primary elbow flexor in supination.`}
                </pre>
                <p>
                  Supported types: <code>MCQ</code>, <code>TRUE_FALSE</code> (<code>ANSWER: TRUE</code>),{' '}
                  <code>MULTI_ANSWER</code> (<code>ANSWER: A,C,D</code>), and <code>FILL_BLANK</code> (pipe-separated
                  variants like <code>patella | kneecap</code> with optional Levenshtein distance ≤ 1 typo tolerance). For messy documents, click{' '}
                  <strong>Smart Parse with Gemini</strong> and review every item before saving.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="space-y-2">
                  <h4 className="font-semibold text-slate-900">Gradebook & CA Calculation</h4>
                  <p>
                    Configure per-module CA calculation as <strong>Weighted</strong> (weights must sum to 100%),{' '}
                    <strong>Simple Average</strong>, or <strong>Manual</strong>. Overrides require a mandatory audit reason.
                  </p>
                </div>
                <div className="space-y-2">
                  <h4 className="font-semibold text-slate-900">Item Analysis Flags</h4>
                  <p>
                    Questions answered correctly by &gt;90% are flagged <strong>Too Easy</strong>; &lt;30% are flagged{' '}
                    <strong>Too Hard</strong>; heavily split distractors or negative discrimination are flagged{' '}
                    <strong>Possibly Ambiguous</strong> with a direct link to revise in the Question Bank.
                  </p>
                </div>
              </div>
            </div>
          )}

          {tab === 'setup' && (
            <div className="space-y-5">
              <div className="border-b border-slate-200 pb-4">
                <p className="text-xs font-semibold text-teal-700 uppercase tracking-wider">Deployment Architecture</p>
                <h3 className="text-xl font-bold text-slate-900 mt-1">
                  Google Apps Script (Cloud) & Local Node/SQLite Setup Guide
                </h3>
                <p className="text-slate-600 mt-1">
                  All repository deliverables are included in <code>/apps-script/</code> and <code>/docs/SETUP_GUIDE.md</code>.
                </p>
              </div>

              <div className="space-y-3">
                <h4 className="font-semibold text-slate-900">Option A: Google Apps Script + Sheets + Drive (Zero-Cost Cloud)</h4>
                <ol className="list-decimal list-inside space-y-2">
                  <li>
                    <strong>Create Google Sheet:</strong> Open Google Sheets, create a blank workbook named{' '}
                    <em>Physiotherapy CA Database</em>, and copy its Spreadsheet ID from the URL.
                  </li>
                  <li>
                    <strong>Open Apps Script:</strong> Go to <strong>Extensions → Apps Script</strong>. Enable the{' '}
                    <strong>Drive API</strong> advanced service (Services + → Drive API v3) for automatic <code>.docx</code> text extraction.
                  </li>
                  <li>
                    <strong>Copy Server Files:</strong> Paste <code>apps-script/Code.gs</code>, <code>Parser.gs</code>,{' '}
                    <code>Marker.gs</code>, <code>BackupAndTriggers.gs</code>, and <code>appsscript.json</code> into the project.
                  </li>
                  <li>
                    <strong>Run Initializer:</strong> Select <code>setupSheetsAndProperties</code> in the toolbar and click{' '}
                    <strong>Run</strong> to create all 13 entity tabs (<code>users</code> through <code>integrity_log</code>).
                  </li>
                  <li>
                    <strong>Optional Gemini Key:</strong> In <strong>Project Settings → Script Properties</strong>, add{' '}
                    <code>GEMINI_API_KEY</code> for AI parsing of unstructured Word documents.
                  </li>
                  <li>
                    <strong>Deploy Web App:</strong> Click <strong>Deploy → New deployment → Web app</strong>. Set{' '}
                    <em>Execute as: Me</em> and <em>Who has access: Anyone</em> (students sign in with the app&apos;s own credentials, no Google login needed).
                  </li>
                  <li>
                    <strong>Daily Backup & Reminders Trigger:</strong> Run <code>installDailyTriggers()</code> once to schedule automated daily spreadsheet backups to Drive and 24-hour deadline reminders.
                  </li>
                </ol>
              </div>

              <div className="space-y-3 pt-3 border-t border-slate-200">
                <h4 className="font-semibold text-slate-900">Option B: Local Mode (Node.js + Express + SQLite)</h4>
                <ol className="list-decimal list-inside space-y-2">
                  <li>Ensure Node.js 22+ is installed on the department server or Windows/macOS laptop.</li>
                  <li>
                    Run <code>npm install</code> then <code>npm run dev</code> (or <code>npm run build && npm start</code>).
                  </li>
                  <li>
                    The identical React UI detects the Express API automatically via <code>DataService</code>, persisting all data in{' '}
                    <code>data/physio_ca.sqlite</code>, files in <code>uploads/</code>, and backups in <code>backups/</code>.
                  </li>
                </ol>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
