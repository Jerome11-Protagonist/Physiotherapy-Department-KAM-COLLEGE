import React, { useCallback, useEffect, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  Copy,
  DatabaseBackup,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  Mail,
  Pencil,
  Plus,
  RefreshCw,
  Settings,
  ShieldCheck,
  Trash2,
  Users,
} from 'lucide-react';
import type { DataService } from '../services/dataService';
import type { AcademicSemester, AcademicYear, AppSettings, AuditLogEntry, EmailQueueItem, Module, User } from '../types';

interface AdminConsoleProps {
  dataService: DataService;
}

export const AdminConsole: React.FC<AdminConsoleProps> = ({ dataService }) => {
  const [users, setUsers] = useState<User[]>([]);
  const [modules, setModules] = useState<Module[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [emailQueue, setEmailQueue] = useState<EmailQueueItem[]>([]);
  const [backups, setBackups] = useState<Array<{ id: string; filename: string; created_at: string; size_bytes: number; trigger_type: string }>>([]);
  const [settings, setSettings] = useState<AppSettings | null>(null);

  const [section, setSection] = useState<'users' | 'modules' | 'settings' | 'emails' | 'audit'>('users');
  const [resetUser, setResetUser] = useState<User | null>(null);
  const [resetPw, setResetPw] = useState('');
  const [showTutorCode, setShowTutorCode] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);

  // Admin Module Creation & Filtering (Years 1-3, Semesters I & II)
  const [modYearFilter, setModYearFilter] = useState<'all' | AcademicYear>('all');
  const [modSemFilter, setModSemFilter] = useState<'all' | AcademicSemester>('all');
  const [newModYear, setNewModYear] = useState<AcademicYear>(1);
  const [newModSem, setNewModSem] = useState<AcademicSemester>(1);
  const [newModCode, setNewModCode] = useState('');
  const [newModName, setNewModName] = useState('');
  const [newModDesc, setNewModDesc] = useState('');
  const [newModPassMark, setNewModPassMark] = useState(50);

  // Admin Module Edit & Delete confirmation state
  const [editingModId, setEditingModId] = useState<string | null>(null);
  const [editModYear, setEditModYear] = useState<AcademicYear>(1);
  const [editModSem, setEditModSem] = useState<AcademicSemester>(1);
  const [editModCode, setEditModCode] = useState('');
  const [editModName, setEditModName] = useState('');
  const [editModDesc, setEditModDesc] = useState('');
  const [editModPassMark, setEditModPassMark] = useState(50);
  const [confirmDeleteModId, setConfirmDeleteModId] = useState<string | null>(null);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadOverview = useCallback(async () => {
    try {
      const [ov, mods] = await Promise.all([dataService.getAdminOverview(), dataService.getModules()]);
      setUsers(ov.users);
      setAuditLogs(ov.auditLogs);
      setEmailQueue(ov.emailQueue);
      setBackups(ov.backups);
      setSettings(ov.settings);
      setModules(mods);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load admin console');
    } finally {
      setLoading(false);
    }
  }, [dataService]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    setError('');
    setNotice('');
    try {
      await dataService.adminUpdateSettings(settings);
      setNotice('System configuration saved.');
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update settings');
    }
  };

  const handleRotateTutorCode = async () => {
    setError('');
    setNotice('');
    try {
      const res = await dataService.rotateTutorCode();
      setShowTutorCode(true);
      setNotice(`Generated new Tutor Access Code: ${res.code}`);
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not rotate tutor code');
    }
  };

  const handleCopyTutorCode = async () => {
    const code = settings?.tutorRegistrationCode || '';
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      setShowTutorCode(true);
    }
  };

  const handleTriggerBackup = async () => {
    setError('');
    setNotice('');
    try {
      const bak = await dataService.triggerBackup();
      setNotice(`Backup snapshot created: ${bak.filename} (${(bak.sizeBytes / 1024).toFixed(1)} KB).`);
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Backup failed');
    }
  };

  const handleFullExport = async () => {
    try {
      const blob = await dataService.downloadFullExport();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `physio_ca_weekly_export_${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Export failed');
    }
  };

  if (loading) {
    return <div className="h-48 rounded-2xl bg-slate-200 animate-pulse" />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <p className="text-xs font-medium text-teal-700">Department Oversight & Governance</p>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 mt-0.5">Administrator Console</h1>
        </div>

        <div className="flex flex-wrap gap-1 p-1 rounded-xl bg-slate-100">
          {(
            [
              { id: 'users', label: 'Users & Approvals' },
              { id: 'modules', label: `Modules (${modules.length})` },
              { id: 'settings', label: 'Settings & Backups' },
              { id: 'emails', label: 'Email Queue' },
              { id: 'audit', label: 'Audit Log' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSection(t.id)}
              className={`min-h-[38px] px-3 rounded-lg text-xs font-semibold cursor-pointer ${
                section === t.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {error && <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800">{error}</div>}
      {notice && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-800 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* ==================== USERS & TUTOR APPROVALS ==================== */}
      {section === 'users' && (
        <div className="space-y-4">
          {settings && (
            <div className="rounded-2xl border border-teal-200 bg-teal-50/60 p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                  <KeyRound className="w-4 h-4 text-teal-700" />
                  <span>Tutor Self-Registration Access Code</span>
                </div>
                <p className="text-xs text-slate-600">
                  {settings.requireTutorCode
                    ? 'Protected: new tutors must enter this confidential code on the Tutor Sign Up form.'
                    : 'Unprotected: access code requirement is currently disabled in Settings.'}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="px-3 py-2 rounded-lg bg-white border border-teal-200 font-mono text-sm font-bold text-slate-900 min-w-[140px] text-center">
                  {showTutorCode ? settings.tutorRegistrationCode || 'Not set' : '••••••••••••'}
                </div>
                <button
                  type="button"
                  onClick={() => setShowTutorCode(!showTutorCode)}
                  className="inline-flex items-center gap-1 min-h-[38px] px-3 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  {showTutorCode ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  <span>{showTutorCode ? 'Hide' : 'Reveal'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleCopyTutorCode}
                  className="inline-flex items-center gap-1 min-h-[38px] px-3 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>{copiedCode ? 'Copied' : 'Copy'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleRotateTutorCode}
                  className="inline-flex items-center gap-1 min-h-[38px] px-3 rounded-lg bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Generate New</span>
                </button>
              </div>
            </div>
          )}

          <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center gap-2">
              <Users className="w-4 h-4 text-teal-700" />
              <h3 className="text-base font-bold text-slate-900">All Registered Accounts ({users.length})</h3>
            </div>
          <div className="divide-y divide-slate-100">
            {users.map((u) => (
              <div key={u.id} className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-slate-900 text-sm">{u.fullName}</span>
                    <span className="text-xs font-mono uppercase text-teal-800">{u.role}</span>
                    <span className="text-xs font-mono text-slate-500">· {u.status}</span>
                  </div>
                  <p className="text-xs font-mono text-slate-500">
                    {u.email} {u.regNumber ? `· ${u.regNumber}` : ''}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {u.status === 'pending_approval' && (
                    <button
                      type="button"
                      onClick={async () => {
                        await dataService.adminUpdateUser(u.id, { status: 'active' });
                        setNotice(`Approved ${u.fullName}.`);
                        await loadOverview();
                      }}
                      className="min-h-[36px] px-3 rounded-lg bg-teal-700 text-white text-xs font-semibold cursor-pointer"
                    >
                      Approve Tutor
                    </button>
                  )}

                  {u.role === 'student' && (
                    <select
                      aria-label="Academic year"
                      value={u.yearOfStudy || 1}
                      onChange={async (e) => {
                        await dataService.adminUpdateUser(u.id, {
                          yearOfStudy: Number(e.target.value) as AcademicYear,
                        });
                        await loadOverview();
                      }}
                      className="min-h-[36px] px-2 rounded-lg border border-slate-300 text-xs bg-white font-medium"
                    >
                      <option value={1}>Year 1</option>
                      <option value={2}>Year 2</option>
                      <option value={3}>Year 3</option>
                    </select>
                  )}

                  {u.role === 'tutor' && (
                    <div className="flex flex-wrap items-center gap-1.5 text-xs">
                      <span className="text-slate-500">Modules:</span>
                      {modules.map((m) => {
                        const assigned = u.moduleIds.includes(m.id);
                        return (
                          <button
                            key={m.id}
                            type="button"
                            onClick={async () => {
                              const nextIds = assigned
                                ? u.moduleIds.filter((id) => id !== m.id)
                                : [...u.moduleIds, m.id];
                              await dataService.adminUpdateUser(u.id, { moduleIds: nextIds });
                              await loadOverview();
                            }}
                            className={`min-h-[32px] px-2 rounded border font-mono cursor-pointer ${
                              assigned
                                ? 'bg-teal-50 border-teal-600 text-teal-900 font-semibold'
                                : 'bg-white border-slate-300 text-slate-500'
                            }`}
                          >
                            Y{m.academicYear}·S{m.semester === 2 ? 'II' : 'I'}·{m.code}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      setResetUser(u);
                      setResetPw('');
                    }}
                    className="inline-flex items-center gap-1 min-h-[36px] px-2.5 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 cursor-pointer"
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                    <span>Reset PW</span>
                  </button>

                  <select
                    value={u.status}
                    onChange={async (e) => {
                      await dataService.adminUpdateUser(u.id, { status: e.target.value as User['status'] });
                      await loadOverview();
                    }}
                    className="min-h-[36px] px-2 rounded-lg border border-slate-300 text-xs bg-white"
                  >
                    <option value="active">Active</option>
                    <option value="pending_approval">Pending Approval</option>
                    <option value="disabled">Disabled</option>
                  </select>
                </div>
              </div>
            ))}
          </div>
          </div>
        </div>
      )}

      {/* ==================== MODULES CATALOG (YEARS 1–3 · SEMESTERS I & II) ==================== */}
      {section === 'modules' && (
        <div className="space-y-6">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setError('');
              setNotice('');
              try {
                await dataService.createModule({
                  code: newModCode,
                  name: newModName,
                  academicYear: newModYear,
                  semester: newModSem,
                  description: newModDesc,
                  passMark: newModPassMark,
                });
                setNotice(
                  `Created Year ${newModYear} Semester ${newModSem === 2 ? 'II' : 'I'} module ${newModCode.toUpperCase()}. Tutors can now choose it from the list.`
                );
                setNewModCode('');
                setNewModName('');
                setNewModDesc('');
                await loadOverview();
              } catch (err) {
                setError(err instanceof Error ? err.message : 'Could not create module');
              }
            }}
            className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4"
          >
            <div>
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <Plus className="w-4 h-4 text-teal-700" />
                <span>Create Department Module (Year 1–3 · Semester I / II)</span>
              </h3>
              <p className="text-xs text-slate-600 mt-0.5">
                All department modules are created here by the Administrator. Tutors select the modules they teach from this list.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-6 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Academic Year</label>
                <select
                  value={newModYear}
                  onChange={(e) => setNewModYear(Number(e.target.value) as AcademicYear)}
                  className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 bg-white text-sm font-medium"
                >
                  <option value={1}>Year 1</option>
                  <option value={2}>Year 2</option>
                  <option value={3}>Year 3</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Semester</label>
                <select
                  value={newModSem}
                  onChange={(e) => setNewModSem(Number(e.target.value) as AcademicSemester)}
                  className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 bg-white text-sm font-medium"
                >
                  <option value={1}>Semester I</option>
                  <option value={2}>Semester II</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Module Code</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. PT102"
                  value={newModCode}
                  onChange={(e) => setNewModCode(e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 font-mono text-sm uppercase"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-600 mb-1">Module Title</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Kinesiology & Biomechanics"
                  value={newModName}
                  onChange={(e) => setNewModName(e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Pass Mark (%)</label>
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={newModPassMark}
                  onChange={(e) => setNewModPassMark(Number(e.target.value))}
                  className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 font-mono text-sm"
                />
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-3">
              <input
                type="text"
                placeholder="Brief module description (optional)"
                value={newModDesc}
                onChange={(e) => setNewModDesc(e.target.value)}
                className="flex-1 min-h-[42px] px-3 rounded-lg border border-slate-300 text-sm"
              />
              <button
                type="submit"
                className="min-h-[42px] px-5 rounded-lg bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800 cursor-pointer whitespace-nowrap"
              >
                Create Module
              </button>
            </div>
          </form>

          <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <BookOpen className="w-4 h-4 text-teal-700" />
                <h3 className="text-base font-bold text-slate-900">Department Module List ({modules.length})</h3>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100">
                  {(['all', 1, 2, 3] as const).map((yr) => (
                    <button
                      key={String(yr)}
                      type="button"
                      onClick={() => setModYearFilter(yr)}
                      className={`min-h-[32px] px-2.5 rounded-md text-xs font-medium cursor-pointer ${
                        modYearFilter === yr ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                      }`}
                    >
                      {yr === 'all' ? 'All Years' : `Year ${yr}`}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100">
                  {(['all', 1, 2] as const).map((sem) => (
                    <button
                      key={String(sem)}
                      type="button"
                      onClick={() => setModSemFilter(sem)}
                      className={`min-h-[32px] px-2.5 rounded-md text-xs font-medium cursor-pointer ${
                        modSemFilter === sem ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                      }`}
                    >
                      {sem === 'all' ? 'All Semesters' : sem === 1 ? 'Semester I' : 'Semester II'}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="divide-y divide-slate-100">
              {modules
                .filter((m) => (modYearFilter === 'all' ? true : m.academicYear === modYearFilter))
                .filter((m) => (modSemFilter === 'all' ? true : m.semester === modSemFilter))
                .map((m) => {
                  const assignedTutorNames = users
                    .filter((u) => u.role === 'tutor' && (m.tutorIds.includes(u.id) || u.moduleIds.includes(m.id)))
                    .map((u) => u.fullName);
                  const isEditing = editingModId === m.id;
                  const isConfirmingDelete = confirmDeleteModId === m.id;

                  if (isEditing) {
                    return (
                      <form
                        key={m.id}
                        onSubmit={async (e) => {
                          e.preventDefault();
                          setError('');
                          setNotice('');
                          try {
                            await dataService.updateModule(m.id, {
                              code: editModCode.trim().toUpperCase(),
                              name: editModName.trim(),
                              description: editModDesc.trim(),
                              academicYear: editModYear,
                              semester: editModSem,
                              passMark: editModPassMark,
                            });
                            setNotice(`Updated module ${editModCode.trim().toUpperCase()}.`);
                            setEditingModId(null);
                            await loadOverview();
                          } catch (err) {
                            setError(err instanceof Error ? err.message : 'Could not update module');
                          }
                        }}
                        className="p-4 bg-teal-50/40 space-y-3"
                      >
                        <div className="grid grid-cols-1 sm:grid-cols-6 gap-2.5">
                          <div>
                            <label className="block text-[11px] font-medium text-slate-600 mb-1">Academic Year</label>
                            <select
                              value={editModYear}
                              onChange={(e) => setEditModYear(Number(e.target.value) as AcademicYear)}
                              className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-300 bg-white text-xs font-medium"
                            >
                              <option value={1}>Year 1</option>
                              <option value={2}>Year 2</option>
                              <option value={3}>Year 3</option>
                            </select>
                          </div>
                          <div>
                            <label className="block text-[11px] font-medium text-slate-600 mb-1">Semester</label>
                            <select
                              value={editModSem}
                              onChange={(e) => setEditModSem(Number(e.target.value) as AcademicSemester)}
                              className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-300 bg-white text-xs font-medium"
                            >
                              <option value={1}>Semester I</option>
                              <option value={2}>Semester II</option>
                            </select>
                          </div>
                          <div>
                            <label className="block text-[11px] font-medium text-slate-600 mb-1">Code</label>
                            <input
                              type="text"
                              required
                              value={editModCode}
                              onChange={(e) => setEditModCode(e.target.value)}
                              className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-300 bg-white font-mono text-xs uppercase"
                            />
                          </div>
                          <div className="sm:col-span-2">
                            <label className="block text-[11px] font-medium text-slate-600 mb-1">Module Title</label>
                            <input
                              type="text"
                              required
                              value={editModName}
                              onChange={(e) => setEditModName(e.target.value)}
                              className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-300 bg-white text-xs"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-medium text-slate-600 mb-1">Pass Mark (%)</label>
                            <input
                              type="number"
                              min={1}
                              max={100}
                              value={editModPassMark}
                              onChange={(e) => setEditModPassMark(Number(e.target.value))}
                              className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-300 bg-white font-mono text-xs"
                            />
                          </div>
                        </div>

                        <div className="flex flex-col sm:flex-row gap-2">
                          <input
                            type="text"
                            placeholder="Module description (optional)"
                            value={editModDesc}
                            onChange={(e) => setEditModDesc(e.target.value)}
                            className="flex-1 min-h-[38px] px-2.5 rounded-lg border border-slate-300 bg-white text-xs"
                          />
                          <div className="flex items-center gap-2">
                            <button
                              type="submit"
                              className="min-h-[38px] px-4 rounded-lg bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800 cursor-pointer"
                            >
                              Save Changes
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingModId(null)}
                              className="min-h-[38px] px-3 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      </form>
                    );
                  }

                  return (
                    <div key={m.id} className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-slate-500">
                          <span className="font-bold text-teal-800">
                            Year {m.academicYear} · Semester {m.semester === 2 ? 'II' : 'I'}
                          </span>
                          <span>·</span>
                          <span className="font-semibold text-slate-800">{m.code}</span>
                          <span>·</span>
                          <span>Pass {m.passMark}%</span>
                        </div>
                        <p className="text-sm font-semibold text-slate-900">{m.name}</p>
                        {m.description && <p className="text-xs text-slate-600">{m.description}</p>}
                        <p className="text-xs text-slate-500">
                          Tutors:{' '}
                          {assignedTutorNames.length > 0 ? assignedTutorNames.join(', ') : 'Unassigned (awaiting tutor selection)'}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <select
                          aria-label={`Year for ${m.code}`}
                          value={m.academicYear}
                          onChange={async (e) => {
                            setError('');
                            setNotice('');
                            try {
                              await dataService.updateModule(m.id, {
                                academicYear: Number(e.target.value) as AcademicYear,
                              });
                              setNotice(`Moved ${m.code} to Year ${e.target.value}.`);
                              await loadOverview();
                            } catch (err) {
                              setError(err instanceof Error ? err.message : 'Could not update year');
                            }
                          }}
                          className="min-h-[36px] px-2.5 rounded-lg border border-slate-300 bg-white text-xs font-medium"
                        >
                          <option value={1}>Year 1</option>
                          <option value={2}>Year 2</option>
                          <option value={3}>Year 3</option>
                        </select>
                        <select
                          aria-label={`Semester for ${m.code}`}
                          value={m.semester}
                          onChange={async (e) => {
                            setError('');
                            setNotice('');
                            try {
                              const semVal = Number(e.target.value) as AcademicSemester;
                              await dataService.updateModule(m.id, { semester: semVal });
                              setNotice(`Moved ${m.code} to Semester ${semVal === 2 ? 'II' : 'I'}.`);
                              await loadOverview();
                            } catch (err) {
                              setError(err instanceof Error ? err.message : 'Could not update semester');
                            }
                          }}
                          className="min-h-[36px] px-2.5 rounded-lg border border-slate-300 bg-white text-xs font-medium"
                        >
                          <option value={1}>Semester I</option>
                          <option value={2}>Semester II</option>
                        </select>
                        <button
                          type="button"
                          onClick={() => {
                            setConfirmDeleteModId(null);
                            setEditingModId(m.id);
                            setEditModYear(m.academicYear);
                            setEditModSem(m.semester);
                            setEditModCode(m.code);
                            setEditModName(m.name);
                            setEditModDesc(m.description || '');
                            setEditModPassMark(m.passMark);
                          }}
                          className="inline-flex items-center gap-1 min-h-[36px] px-2.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                          aria-label={`Edit module ${m.code}`}
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          <span>Edit</span>
                        </button>
                        {isConfirmingDelete ? (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={async () => {
                                setError('');
                                setNotice('');
                                try {
                                  await dataService.deleteModule(m.id);
                                  setConfirmDeleteModId(null);
                                  setNotice(`Deleted module ${m.code}.`);
                                  await loadOverview();
                                } catch (err) {
                                  setError(err instanceof Error ? err.message : 'Could not delete module');
                                }
                              }}
                              className="min-h-[36px] px-2.5 rounded-lg bg-red-600 text-white text-xs font-semibold hover:bg-red-700 cursor-pointer"
                            >
                              Confirm Delete
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteModId(null)}
                              className="min-h-[36px] px-2 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-600 cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingModId(null);
                              setConfirmDeleteModId(m.id);
                            }}
                            className="inline-flex items-center gap-1 min-h-[36px] px-2.5 rounded-lg border border-slate-300 text-red-600 hover:bg-red-50 text-xs font-medium cursor-pointer"
                            aria-label={`Delete module ${m.code}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Delete</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              {modules.filter(
                (m) =>
                  (modYearFilter === 'all' || m.academicYear === modYearFilter) &&
                  (modSemFilter === 'all' || m.semester === modSemFilter)
              ).length === 0 && (
                <div className="p-8 text-center text-sm text-slate-500">
                  No modules found for this Year / Semester filter. Create one above.
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ==================== SETTINGS & BACKUPS ==================== */}
      {section === 'settings' && settings && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form onSubmit={handleSaveSettings} className="lg:col-span-7 rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
            <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Settings className="w-4 h-4 text-teal-700" />
              <span>Department Security & Policy Settings</span>
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">College Name</label>
                <input
                  type="text"
                  value={settings.collegeName}
                  onChange={(e) => setSettings({ ...settings, collegeName: e.target.value })}
                  className="w-full min-h-[40px] px-3 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Department Name</label>
                <input
                  type="text"
                  value={settings.departmentName}
                  onChange={(e) => setSettings({ ...settings, departmentName: e.target.value })}
                  className="w-full min-h-[40px] px-3 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Inactivity Auto-Logout (min)</label>
                <input
                  type="number"
                  min={5}
                  max={180}
                  value={settings.inactivityTimeoutMin}
                  onChange={(e) => setSettings({ ...settings, inactivityTimeoutMin: Number(e.target.value) })}
                  className="w-full min-h-[40px] px-3 rounded-lg border border-slate-300 font-mono text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Daily Email Quota Cap</label>
                <input
                  type="number"
                  min={10}
                  max={2000}
                  value={settings.dailyEmailQuotaLimit}
                  onChange={(e) => setSettings({ ...settings, dailyEmailQuotaLimit: Number(e.target.value) })}
                  className="w-full min-h-[40px] px-3 rounded-lg border border-slate-300 font-mono text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Tutor Registration Access Code (min 6 chars)
                </label>
                <div className="flex gap-2">
                  <input
                    type={showTutorCode ? 'text' : 'password'}
                    minLength={6}
                    value={settings.tutorRegistrationCode || ''}
                    onChange={(e) => setSettings({ ...settings, tutorRegistrationCode: e.target.value.toUpperCase() })}
                    className="flex-1 min-h-[40px] px-3 rounded-lg border border-slate-300 font-mono text-sm uppercase"
                  />
                  <button
                    type="button"
                    onClick={handleRotateTutorCode}
                    className="min-h-[40px] px-3 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    Rotate
                  </button>
                </div>
              </div>
            </div>

            <div className="space-y-2.5 pt-2">
              <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.requireTutorCode}
                  onChange={(e) => setSettings({ ...settings, requireTutorCode: e.target.checked })}
                  className="rounded border-slate-300 text-teal-700"
                />
                <span>Require Admin Access Code for tutor self-registration</span>
              </label>
              <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.requireTutorApproval}
                  onChange={(e) => setSettings({ ...settings, requireTutorApproval: e.target.checked })}
                  className="rounded border-slate-300 text-teal-700"
                />
                <span>Require admin approval for new tutor self-registrations</span>
              </label>
              <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.requireEmailVerification}
                  onChange={(e) => setSettings({ ...settings, requireEmailVerification: e.target.checked })}
                  className="rounded border-slate-300 text-teal-700"
                />
                <span>Require email verification token on registration</span>
              </label>
            </div>

            <button
              type="submit"
              className="min-h-[44px] px-5 rounded-lg bg-teal-700 text-white text-sm font-semibold hover:bg-teal-800 cursor-pointer"
            >
              Save System Settings
            </button>
          </form>

          <div className="lg:col-span-5 rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
            <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <DatabaseBackup className="w-4 h-4 text-teal-700" />
              <span>Daily Backups & Weekly Full Export</span>
            </h3>
            <p className="text-xs text-slate-600">
              Automated snapshots run every 24 hours. Trigger an immediate SQLite/Sheet backup or download a full JSON
              archive of all database records and file listings.
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleTriggerBackup}
                className="inline-flex items-center gap-1.5 min-h-[42px] px-4 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 cursor-pointer"
              >
                <DatabaseBackup className="w-4 h-4" />
                <span>Run Backup Now</span>
              </button>
              <button
                type="button"
                onClick={handleFullExport}
                className="inline-flex items-center gap-1.5 min-h-[42px] px-4 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>Full Archive Export</span>
              </button>
            </div>

            <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl max-h-56 overflow-y-auto">
              {backups.map((b) => (
                <div key={b.id} className="px-3 py-2 text-xs flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-mono font-medium text-slate-800 truncate">{b.filename}</p>
                    <p className="text-slate-500">
                      {b.trigger_type} · {new Date(b.created_at).toLocaleString()}
                    </p>
                  </div>
                  <span className="font-mono text-slate-600 shrink-0">{(b.size_bytes / 1024).toFixed(1)} KB</span>
                </div>
              ))}
              {backups.length === 0 && (
                <p className="p-4 text-xs text-slate-500 text-center">No backup snapshots recorded yet.</p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ==================== EMAIL QUEUE & QUOTA MONITOR ==================== */}
      {section === 'emails' && (
        <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Mail className="w-4 h-4 text-teal-700" />
              <h3 className="text-base font-bold text-slate-900">
                Email Notification Queue ({settings?.emailsSentToday ?? 0} / {settings?.dailyEmailQuotaLimit ?? 100} sent
                today)
              </h3>
            </div>
            <button
              type="button"
              onClick={async () => {
                const res = await dataService.retryEmailQueue();
                setNotice(`Processed ${res.processed} queued/deferred email(s).`);
                await loadOverview();
              }}
              className="inline-flex items-center gap-1.5 min-h-[38px] px-3 rounded-lg border border-slate-300 text-xs font-semibold text-slate-800 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Retry Deferred</span>
            </button>
          </div>
          <div className="divide-y divide-slate-100 max-h-[520px] overflow-y-auto">
            {emailQueue.map((e) => (
              <div key={e.id} className="p-4 space-y-1">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-mono font-semibold text-slate-900">{e.recipientEmail || (e as unknown as { recipient_email: string }).recipient_email}</span>
                  <span className="font-mono uppercase text-teal-800">{e.status}</span>
                </div>
                <p className="text-sm font-medium text-slate-900">{e.subject}</p>
                <p className="text-xs text-slate-600 whitespace-pre-line line-clamp-3">{e.body}</p>
              </div>
            ))}
            {emailQueue.length === 0 && <p className="p-8 text-center text-sm text-slate-500">No emails queued yet.</p>}
          </div>
        </div>
      )}

      {/* ==================== AUDIT LOG ==================== */}
      {section === 'audit' && (
        <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-teal-700" />
            <h3 className="text-base font-bold text-slate-900">System Audit Log (Last 100 Events)</h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">Timestamp</th>
                  <th className="px-4 py-2.5 font-semibold">Actor</th>
                  <th className="px-4 py-2.5 font-semibold">Action</th>
                  <th className="px-4 py-2.5 font-semibold">Target</th>
                  <th className="px-4 py-2.5 font-semibold">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {auditLogs.map((l) => (
                  <tr key={l.id}>
                    <td className="px-4 py-2.5 font-mono text-slate-500 whitespace-nowrap">
                      {new Date(l.timestamp).toLocaleString()}
                    </td>
                    <td className="px-4 py-2.5 font-medium text-slate-900">{(l as unknown as { actor_name?: string }).actor_name || l.actorName}</td>
                    <td className="px-4 py-2.5 font-mono font-semibold text-teal-800">{l.action}</td>
                    <td className="px-4 py-2.5 font-mono text-slate-700">{l.target}</td>
                    <td className="px-4 py-2.5 text-slate-600">{l.details}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Admin Password Reset Modal */}
      {resetUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await dataService.resetStudentPassword(resetUser.id, resetPw);
              setNotice(`Password reset for ${resetUser.fullName}.`);
              setResetUser(null);
            }}
            className="w-full max-w-sm rounded-2xl bg-white border border-slate-200 p-6 space-y-4 shadow-xl"
          >
            <h3 className="text-base font-bold text-slate-900">Reset User Password</h3>
            <p className="text-xs text-slate-600">{resetUser.fullName} ({resetUser.email})</p>
            <input
              type="password"
              required
              minLength={8}
              placeholder="New password (min 8 chars)"
              value={resetPw}
              onChange={(e) => setResetPw(e.target.value)}
              className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 text-sm"
            />
            <div className="flex gap-2 justify-end">
              <button
                type="button"
                onClick={() => setResetUser(null)}
                className="min-h-[40px] px-3 rounded-lg border border-slate-300 text-xs cursor-pointer"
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
