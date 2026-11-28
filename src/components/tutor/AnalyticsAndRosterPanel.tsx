import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  KeyRound,
  Megaphone,
  ShieldCheck,
  Trash2,
  UserPlus,
} from 'lucide-react';
import type { DataService } from '../../services/dataService';
import type { Announcement, ModuleAnalytics, User } from '../../types';

interface AnalyticsAndRosterPanelProps {
  dataService: DataService;
  moduleId: string;
  mode: 'analytics' | 'roster';
  onReviseQuestion: (questionId: string) => void;
}

export const AnalyticsAndRosterPanel: React.FC<AnalyticsAndRosterPanelProps> = ({
  dataService,
  moduleId,
  mode,
  onReviseQuestion,
}) => {
  const [analytics, setAnalytics] = useState<ModuleAnalytics | null>(null);
  const [students, setStudents] = useState<Array<User & { enrolledAt: string }>>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);

  const [enrollInput, setEnrollInput] = useState('');
  const [annTitle, setAnnTitle] = useState('');
  const [annMessage, setAnnMessage] = useState('');

  const [resetTarget, setResetTarget] = useState<User | null>(null);
  const [newPassword, setNewPassword] = useState('');

  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadData = useCallback(async () => {
    try {
      if (mode === 'analytics') {
        const res = await dataService.getAnalytics(moduleId);
        setAnalytics(res);
      } else {
        const [stList, annList] = await Promise.all([
          dataService.getModuleStudents(moduleId),
          dataService.getAnnouncements(moduleId),
        ]);
        setStudents(stList);
        setAnnouncements(annList);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load data');
    }
  }, [dataService, moduleId, mode]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleEnroll = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    const ids = enrollInput
      .split(/[\n,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (ids.length === 0) return;
    try {
      const res = await dataService.enrollStudents(moduleId, ids);
      setEnrollInput('');
      setNotice(
        `Enrolled ${res.enrolled.length} student(s).${
          res.notFound.length > 0 ? ` Unmatched: ${res.notFound.join(', ')}` : ''
        }`
      );
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Enrolment failed');
    }
  };

  const handleCsvFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setEnrollInput(String(reader.result || ''));
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handlePostAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      const res = await dataService.postAnnouncement(moduleId, annTitle, annMessage);
      setAnnTitle('');
      setAnnMessage('');
      setNotice(`Announcement posted in-app and emailed to ${res.notifiedCount} enrolled student(s).`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not post announcement');
    }
  };

  if (mode === 'analytics') {
    return (
      <div className="space-y-6">
        {error && <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800">{error}</div>}

        <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <BarChart3 className="w-5 h-5 text-teal-700" />
              <h3 className="text-base font-bold text-slate-900">Class Assessment Summary & Distribution</h3>
            </div>
            <span className="text-xs text-slate-500">Phase 2: Cross-semester comparison coming soon</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {analytics?.assessments.map((a) => {
              const maxBucket = Math.max(1, ...a.distributionBuckets.map((b) => b.count));
              return (
                <div key={a.assessmentId} className="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-3">
                  <div>
                    <p className="text-xs uppercase font-semibold text-teal-800">{a.type}</p>
                    <h4 className="text-sm font-bold text-slate-900">{a.title}</h4>
                  </div>
                  <div className="grid grid-cols-4 gap-2 text-xs">
                    <div>
                      <span className="text-slate-500">Avg</span>
                      <div className="font-mono font-bold text-slate-900">{a.averagePct}%</div>
                    </div>
                    <div>
                      <span className="text-slate-500">High / Low</span>
                      <div className="font-mono font-bold text-slate-900">
                        {a.highestPct}/{a.lowestPct}%
                      </div>
                    </div>
                    <div>
                      <span className="text-slate-500">Pass Rate</span>
                      <div className="font-mono font-bold text-emerald-700">{a.passRatePct}%</div>
                    </div>
                    <div>
                      <span className="text-slate-500">Done</span>
                      <div className="font-mono font-bold text-slate-900">
                        {a.completionCount}/{a.enrolledCount}
                      </div>
                    </div>
                  </div>
                  {/* Custom SVG Score Distribution Bar Chart */}
                  <div className="pt-2">
                    <svg viewBox="0 0 300 72" className="w-full h-20">
                      {a.distributionBuckets.map((b, idx) => {
                        const barH = Math.round((b.count / maxBucket) * 42);
                        const x = idx * 60 + 8;
                        const y = 50 - barH;
                        return (
                          <g key={b.label}>
                            <rect x={x} y={y} width="44" height={Math.max(2, barH)} rx="4" fill="#0f766e" fillOpacity={b.count > 0 ? 0.85 : 0.15} />
                            <text x={x + 22} y={Math.max(10, y - 4)} textAnchor="middle" fontSize="9" fill="#0f172a" fontWeight="600">
                              {b.count}
                            </text>
                            <text x={x + 22} y="66" textAnchor="middle" fontSize="8.5" fill="#475569">
                              {b.label}
                            </text>
                          </g>
                        );
                      })}
                    </svg>
                  </div>
                </div>
              );
            })}
            {analytics && analytics.assessments.length === 0 && (
              <p className="text-sm text-slate-500">No assessment data available yet.</p>
            )}
          </div>
        </div>

        {/* Item Analysis */}
        <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200">
            <h3 className="text-base font-bold text-slate-900">Question Item Analysis</h3>
            <p className="text-xs text-slate-500">
              Automatically flags items that are Too Easy (&gt;90% correct), Too Hard (&lt;30% correct), or Possibly
              Ambiguous (split distractors / negative discrimination).
            </p>
          </div>
          <div className="divide-y divide-slate-100">
            {analytics?.itemAnalysis.map((item) => (
              <div key={item.questionId} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <p className="text-sm font-medium text-slate-900">{item.stem}</p>
                  <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 font-mono">
                    <span>{item.attemptsCount} attempt(s)</span>
                    <span>Correct: {item.correctPct}%</span>
                    <span>Avg time: {item.avgTimeSec}s</span>
                  </div>
                  {item.flags.length > 0 && (
                    <div className="flex flex-wrap gap-2 pt-1">
                      {item.flags.map((flag) => (
                        <span
                          key={flag}
                          className={`inline-flex items-center gap-1 text-xs font-semibold ${
                            flag === 'TOO_EASY' ? 'text-amber-700' : 'text-red-700'
                          }`}
                        >
                          <AlertTriangle className="w-3.5 h-3.5" />
                          <span>
                            {flag === 'TOO_EASY'
                              ? 'Too Easy (>90%)'
                              : flag === 'TOO_HARD'
                                ? 'Too Hard (<30%)'
                                : 'Possibly Ambiguous'}
                          </span>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => onReviseQuestion(item.questionId)}
                  className="min-h-[38px] px-3.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Revise in Question Bank
                </button>
              </div>
            ))}
            {analytics && analytics.itemAnalysis.length === 0 && (
              <div className="p-8 text-center text-sm text-slate-500">
                Item analysis populates once students complete quiz or test attempts.
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // ==================== ROSTER & ANNOUNCEMENTS MODE ====================
  return (
    <div className="space-y-6">
      {error && <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800">{error}</div>}
      {notice && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-800 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Enrol Students */}
        <form onSubmit={handleEnroll} className="lg:col-span-6 rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <UserPlus className="w-4 h-4 text-teal-700" />
              <span>Enrol Students</span>
            </h3>
            <label className="text-xs font-medium text-teal-700 hover:underline cursor-pointer">
              Upload CSV
              <input type="file" accept=".csv,.txt" onChange={handleCsvFile} className="hidden" />
            </label>
          </div>
          <p className="text-xs text-slate-500">
            Enter student emails or Registration Numbers separated by commas or new lines.
          </p>
          <textarea
            rows={4}
            value={enrollInput}
            onChange={(e) => setEnrollInput(e.target.value)}
            placeholder="PT/OD/2026/001, student@college.edu"
            className="w-full p-3 rounded-xl border border-slate-300 font-mono text-xs"
          />
          <button
            type="submit"
            className="min-h-[42px] px-4 rounded-lg bg-teal-700 text-white text-sm font-semibold hover:bg-teal-800 cursor-pointer"
          >
            Enrol in Module
          </button>
        </form>

        {/* Post Module Announcement */}
        <form
          onSubmit={handlePostAnnouncement}
          className="lg:col-span-6 rounded-2xl border border-slate-200 bg-white p-5 space-y-4"
        >
          <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <Megaphone className="w-4 h-4 text-teal-700" />
            <span>Post Module Announcement</span>
          </h3>
          <input
            type="text"
            required
            placeholder="Announcement subject"
            value={annTitle}
            onChange={(e) => setAnnTitle(e.target.value)}
            className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 text-sm"
          />
          <textarea
            rows={3}
            required
            placeholder="Message (appears in-app and emails all enrolled students)..."
            value={annMessage}
            onChange={(e) => setAnnMessage(e.target.value)}
            className="w-full p-3 rounded-lg border border-slate-300 text-sm"
          />
          <button
            type="submit"
            className="min-h-[42px] px-4 rounded-lg bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800 cursor-pointer"
          >
            Broadcast Announcement
          </button>
        </form>
      </div>

      {/* Enrolled Roster Table with Accommodation Toggle & Password Reset */}
      <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200">
          <h3 className="text-base font-bold text-slate-900">Enrolled Students ({students.length})</h3>
        </div>
        <div className="divide-y divide-slate-100">
          {students.map((st) => (
            <div key={st.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-slate-900">{st.fullName}</p>
                <p className="text-xs font-mono text-slate-500">
                  {st.regNumber} · {st.email}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    await dataService.toggleAccommodation(st.id, !st.accommodation, st.extraTimeMultiplier || 1.5, moduleId);
                    setNotice(
                      `Accommodation ${!st.accommodation ? 'ENABLED' : 'DISABLED'} for ${st.fullName} (logged in audit trail).`
                    );
                    await loadData();
                  }}
                  className={`inline-flex items-center gap-1.5 min-h-[38px] px-3 rounded-lg border text-xs font-semibold cursor-pointer ${
                    st.accommodation
                      ? 'border-teal-700 bg-teal-50 text-teal-900'
                      : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>{st.accommodation ? `Accommodation ON (${st.extraTimeMultiplier}x)` : 'Accommodation OFF'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setResetTarget(st);
                    setNewPassword('');
                  }}
                  className="inline-flex items-center gap-1 min-h-[38px] px-3 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>Reset PW</span>
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await dataService.unenrollStudent(moduleId, st.id);
                    await loadData();
                  }}
                  className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-red-600 hover:bg-red-50 cursor-pointer"
                  aria-label="Remove student"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Recent Announcements */}
      {announcements.length > 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
          <h4 className="text-sm font-bold text-slate-900">Posted Announcements</h4>
          {announcements.map((a) => (
            <div key={a.id} className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-1">
              <div className="flex justify-between font-semibold text-slate-900">
                <span>{a.title}</span>
                <span className="font-mono text-slate-500">{new Date(a.createdAt).toLocaleDateString()}</span>
              </div>
              <p className="text-slate-700">{a.message}</p>
            </div>
          ))}
        </div>
      )}

      {/* Password Reset Modal */}
      {resetTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setError('');
              try {
                await dataService.resetStudentPassword(resetTarget.id, newPassword, moduleId);
                setNotice(`Password updated for ${resetTarget.fullName}.`);
                setResetTarget(null);
              } catch (err) {
                setError(err instanceof Error ? err.message : 'Password reset failed');
              }
            }}
            className="w-full max-w-sm rounded-2xl bg-white border border-slate-200 p-6 space-y-4 shadow-xl"
          >
            <h3 className="text-base font-bold text-slate-900">Reset Student Password</h3>
            <p className="text-xs text-slate-600">{resetTarget.fullName} ({resetTarget.regNumber})</p>
            <input
              type="password"
              required
              minLength={8}
              placeholder="New password (min 8 characters)"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 text-sm"
            />
            <div className="flex gap-2 justify-end">
              <button
                type="button"
                onClick={() => setResetTarget(null)}
                className="min-h-[40px] px-3 rounded-lg border border-slate-300 text-xs font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="min-h-[40px] px-4 rounded-lg bg-teal-700 text-white text-xs font-semibold cursor-pointer"
              >
                Confirm Reset
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
