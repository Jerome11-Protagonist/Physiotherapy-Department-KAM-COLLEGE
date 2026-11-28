import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Bell,
  Camera,
  CheckCircle2,
  ClipboardCheck,
  FileText,
  Megaphone,
  Upload,
  Video,
} from 'lucide-react';
import type { DataService } from '../services/dataService';
import type { AcademicSemester, AcademicYear, Announcement, Assessment, GradebookRow, Module, NotificationItem, Submission, User } from '../types';
import { getAssessmentStatus, StatusLabel } from './StatusLabel';
import { QuizTestRunner } from './QuizTestRunner';

interface StudentDashboardProps {
  dataService: DataService;
  user: User;
  activeTab: 'tasks' | 'grades' | 'notices';
}

export const StudentDashboard: React.FC<StudentDashboardProps> = ({ dataService, user, activeTab }) => {
  const [modules, setModules] = useState<Module[]>([]);
  const [yearFilter, setYearFilter] = useState<'all' | AcademicYear>('all');
  const [semFilter, setSemFilter] = useState<'all' | AcademicSemester>('all');
  const [selectedModuleId, setSelectedModuleId] = useState<string>('');
  const [assessments, setAssessments] = useState<Assessment[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [myGradeRow, setMyGradeRow] = useState<GradebookRow | null>(null);
  const [filter, setFilter] = useState<'all' | 'open' | 'upcoming' | 'closed'>('all');

  const [activeQuiz, setActiveQuiz] = useState<Assessment | null>(null);
  const [activeSubTask, setActiveSubTask] = useState<Assessment | null>(null);
  const [mySubmission, setMySubmission] = useState<Submission | null>(null);
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [textNotes, setTextNotes] = useState('');
  const [submittingFile, setSubmittingFile] = useState(false);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const loadModulesAndNotifs = useCallback(async () => {
    try {
      const [mods, notifs] = await Promise.all([dataService.getModules(), dataService.getNotifications()]);
      setModules(mods);
      setNotifications(notifs);
      if (mods.length > 0 && !selectedModuleId) {
        setSelectedModuleId(mods[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load enrolled modules');
    } finally {
      setLoading(false);
    }
  }, [dataService, selectedModuleId]);

  useEffect(() => {
    loadModulesAndNotifs();
  }, [loadModulesAndNotifs]);

  const loadModuleData = useCallback(async () => {
    if (!selectedModuleId) return;
    setError('');
    try {
      const [asms, anns, gb] = await Promise.all([
        dataService.getAssessments(selectedModuleId),
        dataService.getAnnouncements(selectedModuleId),
        dataService.getGradebook(selectedModuleId),
      ]);
      setAssessments(asms);
      setAnnouncements(anns);
      setMyGradeRow(gb.rows[0] || null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load module details');
    }
  }, [dataService, selectedModuleId]);

  useEffect(() => {
    loadModuleData();
  }, [loadModuleData]);

  const selectedModule = modules.find((m) => m.id === selectedModuleId) || null;

  const openAssignmentOrPractical = async (asm: Assessment) => {
    setActiveSubTask(asm);
    setUploadFile(null);
    setTextNotes('');
    setError('');
    setSuccessMsg('');
    try {
      const sub = await dataService.getMySubmission(asm.id);
      setMySubmission(sub);
      if (sub?.textNotes) setTextNotes(sub.textNotes);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load submission status');
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] || null;
    setError('');
    if (!file || !activeSubTask) {
      setUploadFile(null);
      return;
    }
    if (activeSubTask.type === 'practical' && activeSubTask.settings.practicalMode === 'video_upload') {
      const ext = file.name.split('.').pop()?.toLowerCase() || '';
      if (ext !== 'mp4' && ext !== 'mov') {
        setError('Practical videos must be in MP4 or MOV format.');
        e.target.value = '';
        return;
      }
      if (file.size > 100 * 1024 * 1024) {
        setError(`Selected video is ${(file.size / (1024 * 1024)).toFixed(1)} MB, which exceeds the 100 MB limit.`);
        e.target.value = '';
        return;
      }
    }
    setUploadFile(file);
  };

  const handleFileSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSubTask) return;
    setSubmittingFile(true);
    setError('');
    setSuccessMsg('');
    try {
      const res = await dataService.submitAssessmentFile(activeSubTask.id, uploadFile, textNotes);
      setSuccessMsg(
        res.lateFlag
          ? `Submitted (marked LATE: ${res.lateDays} day(s) after deadline${
              res.penaltyPct > 0 ? `, -${res.penaltyPct}% penalty` : ''
            }).`
          : 'Submission uploaded successfully.'
      );
      const updated = await dataService.getMySubmission(activeSubTask.id);
      setMySubmission(updated);
      await loadModuleData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setSubmittingFile(false);
    }
  };

  if (activeQuiz && selectedModule) {
    return (
      <QuizTestRunner
        dataService={dataService}
        assessment={activeQuiz}
        user={user}
        passMark={selectedModule.passMark}
        onExit={() => {
          setActiveQuiz(null);
          loadModuleData();
          loadModulesAndNotifs();
        }}
      />
    );
  }

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-12 w-64 rounded-xl bg-slate-200 animate-pulse" />
        <div className="h-40 rounded-2xl bg-slate-200 animate-pulse" />
      </div>
    );
  }

  if (modules.length === 0) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center space-y-2">
        <h2 className="text-lg font-semibold text-slate-900">No Enrolled Modules Yet</h2>
        <p className="text-sm text-slate-600 max-w-md mx-auto">
          Ask your Physiotherapy module tutor to enrol your Registration Number ({user.regNumber || user.email}) into a
          module.
        </p>
      </div>
    );
  }

  const filteredAssessments = assessments.filter((a) => {
    const st = getAssessmentStatus(a);
    if (filter === 'open') return st === 'Open';
    if (filter === 'upcoming') return st === 'Upcoming';
    if (filter === 'closed') return st === 'Closed';
    return true;
  });

  const visibleModules = modules
    .filter((m) => (yearFilter === 'all' ? true : m.academicYear === yearFilter))
    .filter((m) => (semFilter === 'all' ? true : m.semester === semFilter));
  const hasMultipleYears = new Set(modules.map((m) => m.academicYear)).size > 1;
  const hasMultipleSems = new Set(modules.map((m) => m.semester)).size > 1;

  const applyFilters = (nextYear: 'all' | AcademicYear, nextSem: 'all' | AcademicSemester) => {
    setYearFilter(nextYear);
    setSemFilter(nextSem);
    const matching = modules
      .filter((m) => (nextYear === 'all' ? true : m.academicYear === nextYear))
      .filter((m) => (nextSem === 'all' ? true : m.semester === nextSem));
    if (matching.length > 0 && !matching.some((m) => m.id === selectedModuleId)) {
      setSelectedModuleId(matching[0].id);
      setActiveSubTask(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Module Selector Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <p className="text-xs font-medium text-slate-500">
            Student · Year {user.yearOfStudy || 1} · <span className="font-mono">{user.regNumber || user.email}</span>
            {user.accommodation && ' · Accommodation Enabled'}
          </p>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 mt-0.5">
            {selectedModule
              ? `Year ${selectedModule.academicYear} · Semester ${selectedModule.semester === 2 ? 'II' : 'I'} · ${selectedModule.code} — ${selectedModule.name}`
              : 'My Modules'}
          </h1>
        </div>

        <div className="flex flex-col sm:items-end gap-2">
          {(hasMultipleYears || hasMultipleSems) && (
            <div className="flex flex-wrap items-center gap-2">
              {hasMultipleYears && (
                <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100">
                  {(['all', 1, 2, 3] as const).map((yr) => (
                    <button
                      key={String(yr)}
                      type="button"
                      onClick={() => applyFilters(yr, semFilter)}
                      className={`min-h-[32px] px-2.5 rounded-md text-xs font-medium cursor-pointer ${
                        yearFilter === yr ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                      }`}
                    >
                      {yr === 'all' ? 'All Years' : `Year ${yr}`}
                    </button>
                  ))}
                </div>
              )}
              {hasMultipleSems && (
                <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100">
                  {(['all', 1, 2] as const).map((sem) => (
                    <button
                      key={String(sem)}
                      type="button"
                      onClick={() => applyFilters(yearFilter, sem)}
                      className={`min-h-[32px] px-2.5 rounded-md text-xs font-medium cursor-pointer ${
                        semFilter === sem ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                      }`}
                    >
                      {sem === 'all' ? 'Sem I & II' : sem === 1 ? 'Sem I' : 'Sem II'}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          <div className="flex items-center gap-2 overflow-x-auto">
            {visibleModules.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => {
                  setSelectedModuleId(m.id);
                  setActiveSubTask(null);
                }}
                className={`min-h-[42px] px-4 rounded-lg text-sm font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  m.id === selectedModuleId
                    ? 'bg-teal-700 text-white'
                    : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                <span className="font-mono text-xs opacity-80 mr-1.5">
                  Y{m.academicYear}·S{m.semester === 2 ? 'II' : 'I'}
                </span>
                {m.code}
              </button>
            ))}
          </div>
        </div>
      </div>

      {error && (
        <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* ==================== TASKS TAB ==================== */}
      {activeTab === 'tasks' && !activeSubTask && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(['all', 'open', 'upcoming', 'closed'] as const).map((tabKey) => (
                <button
                  key={tabKey}
                  type="button"
                  onClick={() => setFilter(tabKey)}
                  className={`min-h-[38px] px-3 rounded-md text-xs font-medium capitalize transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    filter === tabKey ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tabKey}
                </button>
              ))}
            </div>
            {myGradeRow?.finalCaPct !== null && myGradeRow?.finalCaPct !== undefined && (
              <div className="text-sm text-slate-700 font-medium">
                Current Module CA:{' '}
                <span className="font-mono font-bold tabular-nums text-teal-800">{myGradeRow.finalCaPct}%</span>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {filteredAssessments.map((asm) => {
              const st = getAssessmentStatus(asm);
              const scoreObj = myGradeRow?.scores[asm.id];
              return (
                <div
                  key={asm.id}
                  className="rounded-2xl border border-slate-200 bg-white p-5 flex flex-col justify-between gap-4"
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                      <span className="uppercase font-semibold text-slate-700">{asm.type}</span>
                      <StatusLabel status={scoreObj?.released && scoreObj.score !== null ? 'Released' : st} />
                    </div>
                    <h3 className="text-base font-bold text-slate-900">{asm.title}</h3>
                    <p className="text-sm text-slate-600 line-clamp-2">{asm.instructions}</p>

                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 pt-1">
                      <span>Max {asm.maxScore} marks</span>
                      {asm.durationMin && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">{asm.durationMin} min timer</span>
                        </>
                      )}
                      {asm.closeAt && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>Due {new Date(asm.closeAt).toLocaleDateString()}</span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-3">
                    {scoreObj && scoreObj.score !== null && scoreObj.released ? (
                      <div className="text-sm font-mono font-bold tabular-nums text-slate-900">
                        {scoreObj.score}/{scoreObj.maxScore} ({scoreObj.percentage}%)
                      </div>
                    ) : (
                      <span className="text-xs text-slate-500">
                        {asm.accessCode ? 'Access code required' : 'No code required'}
                      </span>
                    )}

                    {asm.type === 'quiz' || asm.type === 'test' ? (
                      <button
                        type="button"
                        onClick={() => setActiveQuiz(asm)}
                        className="min-h-[44px] px-4 py-2 rounded-lg bg-teal-700 text-white text-sm font-semibold hover:bg-teal-800 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        {st === 'Open' ? 'Open Assessment' : 'View Attempts'}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => openAssignmentOrPractical(asm)}
                        className="min-h-[44px] px-4 py-2 rounded-lg bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        {asm.type === 'practical' ? 'View Practical' : 'Submit / View'}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}

            {filteredAssessments.length === 0 && (
              <div className="md:col-span-2 rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
                No assessments match this filter.
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================== ASSIGNMENT / PRACTICAL DETAIL VIEW ==================== */}
      {activeTab === 'tasks' && activeSubTask && (
        <div className="max-w-3xl rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 space-y-6">
          <div className="flex items-center justify-between gap-4 border-b border-slate-200 pb-4">
            <div>
              <p className="text-xs font-semibold text-teal-700 uppercase">{activeSubTask.type}</p>
              <h2 className="text-xl font-bold text-slate-900 mt-1">{activeSubTask.title}</h2>
            </div>
            <button
              type="button"
              onClick={() => setActiveSubTask(null)}
              className="min-h-[44px] px-3.5 rounded-lg border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Back
            </button>
          </div>

          <p className="text-sm text-slate-700 whitespace-pre-line">{activeSubTask.instructions}</p>

          <div className="flex flex-wrap gap-4 text-xs text-slate-600 bg-slate-50 p-3.5 rounded-xl border border-slate-200">
            <span>Max Score: {activeSubTask.maxScore}</span>
            {activeSubTask.closeAt && <span>Deadline: {new Date(activeSubTask.closeAt).toLocaleString()}</span>}
            <span>
              Late Policy:{' '}
              {activeSubTask.settings.latePolicy === 'hard_cutoff'
                ? 'Blocked after deadline'
                : activeSubTask.settings.latePolicy === 'late_penalty'
                  ? `-${activeSubTask.settings.latePenaltyPerDayPct}% per day`
                  : 'Accepted & flagged LATE'}
            </span>
          </div>

          {successMsg && (
            <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-800 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{successMsg}</span>
            </div>
          )}

          {mySubmission && (
            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-2 text-sm">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-slate-900">Your Submission Status</span>
                <StatusLabel status={mySubmission.released ? 'Released' : mySubmission.lateFlag ? 'Late' : 'Open'} />
              </div>
              <p className="text-xs text-slate-600">
                Submitted: {new Date(mySubmission.submittedAt).toLocaleString()}
                {mySubmission.fileName && ` · File: ${mySubmission.fileName}`}
              </p>
              {mySubmission.released && mySubmission.grade !== undefined && (
                <div className="pt-2 border-t border-slate-200 space-y-2">
                  <p className="font-mono font-bold text-teal-800">
                    Released Grade: {mySubmission.grade} / {mySubmission.maxScore}
                  </p>
                  {mySubmission.comment && <p className="text-slate-700">Tutor Comment: {mySubmission.comment}</p>}
                  {mySubmission.rubricScores && mySubmission.rubricScores.length > 0 && (
                    <div className="space-y-1 pt-1">
                      {mySubmission.rubricScores.map((r) => (
                        <div key={r.criterionId} className="flex justify-between text-xs text-slate-700">
                          <span>
                            {r.title} {r.comment ? `(${r.comment})` : ''}
                          </span>
                          <span className="font-mono font-semibold">
                            {r.awardedPoints}/{r.maxPoints}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {activeSubTask.type === 'practical' &&
          activeSubTask.settings.practicalMode !== 'video_upload' ? (
            <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <ClipboardCheck className="w-4 h-4 text-teal-700" />
                <span>
                  {activeSubTask.settings.practicalMode === 'osce_checklist'
                    ? 'In-Person OSCE Station Checklist'
                    : 'In-Person Tutor Observation Practical'}
                </span>
              </div>
              <p className="text-xs text-slate-600">
                No file upload required. Your tutor observes your clinical technique in person and enters rubric/checklist
                scores directly.
              </p>
              {activeSubTask.settings.osceStations && (
                <ul className="divide-y divide-slate-100 border border-slate-200 rounded-lg text-xs">
                  {activeSubTask.settings.osceStations.map((st, idx) => (
                    <li key={st.id} className="px-3 py-2 flex justify-between gap-2">
                      <span>
                        {idx + 1}. {st.label}
                      </span>
                      <span className="font-mono font-semibold shrink-0">{st.maxPoints} pts</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : (
            <form onSubmit={handleFileSubmit} className="space-y-4">
              {activeSubTask.type === 'practical' && activeSubTask.settings.practicalMode === 'video_upload' && (
                <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2">
                  <Video className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    Accepted formats: <strong>MP4 or MOV</strong> · Maximum file size: <strong>100 MB</strong>. Keep
                    departmental storage/Drive quota in mind by trimming videos to the demonstrated technique.
                  </span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="flex items-center justify-center gap-2 min-h-[52px] px-4 rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 hover:bg-slate-100 text-sm font-medium text-slate-700 cursor-pointer">
                  <Upload className="w-4 h-4 text-teal-700" />
                  <span>
                    {activeSubTask.type === 'practical' ? 'Select Video (MP4/MOV)' : 'Upload Word / PDF / Image'}
                  </span>
                  <input
                    type="file"
                    accept={
                      activeSubTask.type === 'practical' ? '.mp4,.mov,video/mp4,video/quicktime' : '.docx,.doc,.pdf,.jpg,.jpeg,.png'
                    }
                    onChange={handleFileChange}
                    className="hidden"
                  />
                </label>

                {activeSubTask.type === 'assignment' && (
                  <label className="flex items-center justify-center gap-2 min-h-[52px] px-4 rounded-xl border border-teal-700 bg-teal-50 hover:bg-teal-100 text-sm font-semibold text-teal-900 cursor-pointer">
                    <Camera className="w-4 h-4" />
                    <span>Capture Handwritten Photo</span>
                    <input
                      type="file"
                      accept="image/*"
                      capture="environment"
                      onChange={handleFileChange}
                      className="hidden"
                    />
                  </label>
                )}
              </div>

              {uploadFile && (
                <div className="text-xs font-mono text-slate-700 bg-slate-100 px-3 py-2 rounded-lg">
                  Selected: {uploadFile.name} ({(uploadFile.size / (1024 * 1024)).toFixed(2)} MB)
                </div>
              )}

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Student Notes (optional)</label>
                <textarea
                  rows={3}
                  value={textNotes}
                  onChange={(e) => setTextNotes(e.target.value)}
                  placeholder="Add clinical summary notes or comments for your tutor..."
                  className="w-full p-3 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>

              <button
                type="submit"
                disabled={submittingFile}
                className="w-full sm:w-auto min-h-[48px] px-6 py-2.5 rounded-lg bg-teal-700 text-white text-sm font-semibold hover:bg-teal-800 disabled:opacity-50 cursor-pointer"
              >
                {submittingFile ? 'Uploading...' : 'Submit Work'}
              </button>
            </form>
          )}
        </div>
      )}

      {/* ==================== GRADES & PROGRESS TAB ==================== */}
      {activeTab === 'grades' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-5">
              <p className="text-xs text-slate-500">Module Continuous Assessment</p>
              <p className="text-3xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                {myGradeRow?.finalCaPct !== null && myGradeRow?.finalCaPct !== undefined
                  ? `${myGradeRow.finalCaPct}%`
                  : '—'}
              </p>
              <p className="text-xs text-slate-500 mt-1">
                Method: {selectedModule?.caMethod} · Pass mark: {selectedModule?.passMark}%
              </p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-5">
              <p className="text-xs text-slate-500">Module Standing</p>
              <div className="mt-2">
                {myGradeRow?.passed === true ? (
                  <StatusLabel status="Pass" />
                ) : myGradeRow?.passed === false ? (
                  <StatusLabel status="Fail" />
                ) : (
                  <span className="text-sm text-slate-500">Pending marks</span>
                )}
              </div>
              {myGradeRow?.overrideReason && (
                <p className="text-xs text-amber-700 mt-2">Tutor Override: {myGradeRow.overrideReason}</p>
              )}
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-5">
              <p className="text-xs text-slate-500">Completed Tasks</p>
              <p className="text-3xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                {myGradeRow
                  ? Object.values(myGradeRow.scores).filter((s) => s.score !== null).length
                  : 0}{' '}
                / {assessments.length}
              </p>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900">Assessment Breakdown</h3>
              <FileText className="w-4 h-4 text-slate-400" />
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 text-xs text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Assessment</th>
                    <th className="px-4 py-3 font-semibold">Type</th>
                    <th className="px-4 py-3 font-semibold text-right">Score</th>
                    <th className="px-4 py-3 font-semibold text-right">Percentage</th>
                    <th className="px-4 py-3 font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {assessments.map((a) => {
                    const s = myGradeRow?.scores[a.id];
                    const showScore = s && s.score !== null && s.released;
                    return (
                      <tr key={a.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3 font-medium text-slate-900">{a.title}</td>
                        <td className="px-4 py-3 uppercase text-xs text-slate-600">{a.type}</td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums">
                          {showScore ? `${s.score} / ${s.maxScore}` : '—'}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold">
                          {showScore && s.percentage !== null ? `${s.percentage}%` : '—'}
                        </td>
                        <td className="px-4 py-3">
                          {s?.lateFlag ? (
                            <StatusLabel status="Late" />
                          ) : showScore ? (
                            <StatusLabel status="Released" />
                          ) : (
                            <StatusLabel status={getAssessmentStatus(a)} />
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ==================== NOTICES & ANNOUNCEMENTS TAB ==================== */}
      {activeTab === 'notices' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
              <Megaphone className="w-4 h-4 text-teal-700" />
              <h3 className="text-base font-semibold text-slate-900">Module Announcements</h3>
            </div>
            <div className="space-y-3">
              {announcements.map((ann) => (
                <div key={ann.id} className="p-4 rounded-xl bg-slate-50 border border-slate-200/80 space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                    <span className="font-semibold text-slate-800">{ann.authorName}</span>
                    <span>{new Date(ann.createdAt).toLocaleDateString()}</span>
                  </div>
                  <p className="font-semibold text-slate-900 text-sm">{ann.title}</p>
                  <p className="text-sm text-slate-700">{ann.message}</p>
                </div>
              ))}
              {announcements.length === 0 && <p className="text-sm text-slate-500">No announcements yet.</p>}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <Bell className="w-4 h-4 text-teal-700" />
                <h3 className="text-base font-semibold text-slate-900">Notification Inbox</h3>
              </div>
              <button
                type="button"
                onClick={async () => {
                  await dataService.markNotificationRead();
                  loadModulesAndNotifs();
                }}
                className="text-xs font-medium text-teal-700 hover:underline cursor-pointer"
              >
                Mark all read
              </button>
            </div>
            <div className="divide-y divide-slate-100">
              {notifications.map((n) => (
                <div key={n.id} className={`py-3 space-y-1 ${n.read ? 'opacity-70' : ''}`}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-slate-900">{n.title}</span>
                    <span className="text-[11px] text-slate-500 font-mono">
                      {new Date(n.createdAt).toLocaleDateString()}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600">{n.message}</p>
                </div>
              ))}
              {notifications.length === 0 && <p className="text-sm text-slate-500">No notifications yet.</p>}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
