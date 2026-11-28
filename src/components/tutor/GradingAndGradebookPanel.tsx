import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  ExternalLink,
  Printer,
  Send,
  ShieldAlert,
  UserCheck,
  X,
} from 'lucide-react';
import type { DataService } from '../../services/dataService';
import type {
  Assessment,
  CAMethod,
  CAWeights,
  GradebookRow,
  Module,
  RubricGradeEntry,
  RubricTemplate,
  Submission,
} from '../../types';
import { StatusLabel } from '../StatusLabel';

interface GradingAndGradebookPanelProps {
  dataService: DataService;
  module: Module;
  assessments: Assessment[];
  rubrics: RubricTemplate[];
  onRefreshModule: () => Promise<void>;
}

export const GradingAndGradebookPanel: React.FC<GradingAndGradebookPanelProps> = ({
  dataService,
  module,
  assessments,
  rubrics,
  onRefreshModule,
}) => {
  const [subTab, setSubTab] = useState<'gradebook' | 'grading'>('gradebook');

  // Gradebook & CA Config state
  const [gbRows, setGbRows] = useState<GradebookRow[]>([]);
  const [gbAssessments, setGbAssessments] = useState<Assessment[]>([]);
  const [caMethod, setCaMethod] = useState<CAMethod>(module.caMethod);
  const [caWeights, setCaWeights] = useState<CAWeights>(module.caWeights);
  const [passMark, setPassMark] = useState<number>(module.passMark);

  // Override modal
  const [overrideTarget, setOverrideTarget] = useState<GradebookRow | null>(null);
  const [overrideVal, setOverrideVal] = useState('');
  const [overrideReason, setOverrideReason] = useState('');

  // Student Drilldown modal
  const [drillStudent, setDrillStudent] = useState<GradebookRow | null>(null);
  const [drillData, setDrillData] = useState<{
    attempts: Array<Record<string, unknown>>;
    integrityMap: Record<string, Array<{ id: string; event_type: string; timestamp: string; detail: string }>>;
    submissions: Array<Record<string, unknown>>;
  } | null>(null);

  // Printable PDF Mark Sheet mode
  const [printPreviewOpen, setPrintPreviewOpen] = useState(false);

  // Grading Queue state
  const gradableAssessments = assessments.filter((a) => a.type === 'assignment' || a.type === 'practical');
  const [selectedGradingId, setSelectedGradingId] = useState<string>(gradableAssessments[0]?.id || '');
  const [submissions, setSubmissions] = useState<Submission[]>([]);
  const [gradingSub, setGradingSub] = useState<Submission | null>(null);
  const [singleMark, setSingleMark] = useState<number>(0);
  const [rubricInputs, setRubricInputs] = useState<RubricGradeEntry[]>([]);
  const [gradeComment, setGradeComment] = useState('');
  const [releaseNow, setReleaseNow] = useState(true);

  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    setCaMethod(module.caMethod);
    setCaWeights(module.caWeights);
    setPassMark(module.passMark);
  }, [module]);

  const loadGradebook = useCallback(async () => {
    try {
      const res = await dataService.getGradebook(module.id);
      setGbRows(res.rows);
      setGbAssessments(res.assessments);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load gradebook');
    }
  }, [dataService, module.id]);

  useEffect(() => {
    loadGradebook();
  }, [loadGradebook]);

  const loadSubmissions = useCallback(async () => {
    if (!selectedGradingId) return;
    try {
      const list = await dataService.getSubmissions(selectedGradingId);
      setSubmissions(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load submissions');
    }
  }, [dataService, selectedGradingId]);

  useEffect(() => {
    const validIds = assessments
      .filter((a) => a.type === 'assignment' || a.type === 'practical')
      .map((a) => a.id);
    if (validIds.length === 0) {
      setSelectedGradingId('');
      setSubmissions([]);
      setGradingSub(null);
    } else if (!validIds.includes(selectedGradingId)) {
      setSelectedGradingId(validIds[0]);
      setGradingSub(null);
    }
  }, [module.id, assessments, selectedGradingId]);

  useEffect(() => {
    if (subTab === 'grading' && selectedGradingId) {
      loadSubmissions();
    }
  }, [subTab, selectedGradingId, loadSubmissions]);

  const activeGradingAsm = gradableAssessments.find((a) => a.id === selectedGradingId) || null;
  const activeRubric = activeGradingAsm?.settings.rubricId
    ? rubrics.find((r) => r.id === activeGradingAsm.settings.rubricId) || null
    : null;

  const openGradeDrawer = (sub: Submission) => {
    setGradingSub(sub);
    setGradeComment(sub.comment || '');
    setReleaseNow(!(activeGradingAsm?.settings.holdGradesUntilBulkRelease ?? false));

    if (activeGradingAsm?.type === 'practical' && activeGradingAsm.settings.practicalMode === 'osce_checklist' && activeGradingAsm.settings.osceStations) {
      const prevMap = new Map((sub.rubricScores || []).map((r) => [r.criterionId, r]));
      const entries: RubricGradeEntry[] = activeGradingAsm.settings.osceStations.map((st) => ({
        criterionId: st.id,
        title: st.label,
        maxPoints: st.maxPoints,
        awardedPoints: prevMap.get(st.id)?.awardedPoints ?? 0,
        comment: prevMap.get(st.id)?.comment ?? '',
      }));
      setRubricInputs(entries);
      setSingleMark(entries.reduce((a, e) => a + e.awardedPoints, 0));
    } else if (activeRubric) {
      const prevMap = new Map((sub.rubricScores || []).map((r) => [r.criterionId, r]));
      const entries: RubricGradeEntry[] = activeRubric.criteria.map((c) => ({
        criterionId: c.id,
        title: c.title,
        maxPoints: c.maxPoints,
        awardedPoints: prevMap.get(c.id)?.awardedPoints ?? 0,
        comment: prevMap.get(c.id)?.comment ?? '',
      }));
      setRubricInputs(entries);
      setSingleMark(entries.reduce((a, e) => a + e.awardedPoints, 0));
    } else {
      setRubricInputs([]);
      setSingleMark(sub.grade ?? 0);
    }
  };

  const handleSaveGrade = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!gradingSub || !activeGradingAsm) return;
    setError('');
    setNotice('');
    try {
      const rawTotal = rubricInputs.length > 0 ? rubricInputs.reduce((acc, r) => acc + Number(r.awardedPoints || 0), 0) : singleMark;
      const res = await dataService.gradeSubmission(activeGradingAsm.id, {
        studentId: gradingSub.studentId,
        rawGrade: rawTotal,
        rubricScores: rubricInputs.length > 0 ? rubricInputs : undefined,
        comment: gradeComment,
        releaseNow,
      });
      setNotice(
        `Saved mark ${res.grade}/${gradingSub.maxScore} for ${gradingSub.studentName} (${
          res.released ? 'Released & emailed' : 'Held for bulk release'
        }).`
      );
      setGradingSub(null);
      await loadSubmissions();
      await loadGradebook();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Grading failed');
    }
  };

  const handleBulkRelease = async () => {
    if (!activeGradingAsm) return;
    setError('');
    try {
      const res = await dataService.bulkReleaseGrades(activeGradingAsm.id);
      setNotice(`Released ${res.releasedCount} held grade(s) and queued student email notifications.`);
      await loadSubmissions();
      await loadGradebook();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Bulk release failed');
    }
  };

  const handleSaveCaConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    if (caMethod === 'weighted') {
      const sum =
        Number(caWeights.quiz) + Number(caWeights.test) + Number(caWeights.assignment) + Number(caWeights.practical);
      if (Math.abs(sum - 100) > 0.01) {
        setError(`Weighted CA categories currently sum to ${sum}%. They must total exactly 100%.`);
        return;
      }
    }
    try {
      await dataService.updateModule(module.id, { caMethod, caWeights, passMark });
      setNotice('Module CA calculation method and pass mark updated.');
      await onRefreshModule();
      await loadGradebook();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update CA config');
    }
  };

  const handleExportCsv = () => {
    const headers = [
      'Registration Number',
      'Full Name',
      'Email',
      ...gbAssessments.map((a) => `${a.title} (/${a.maxScore})`),
      'Computed CA %',
      'Override CA %',
      'Final CA %',
      'Standing',
    ];
    const escape = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = [headers.map(escape).join(',')];

    for (const row of gbRows) {
      const cols = [
        row.regNumber,
        row.fullName,
        row.email,
        ...gbAssessments.map((a) => {
          const s = row.scores[a.id];
          return s && s.score !== null ? `${s.score}${s.lateFlag ? ' (LATE)' : ''}` : '';
        }),
        row.computedCaPct ?? '',
        row.overrideCaPct ?? '',
        row.finalCaPct ?? '',
        row.passed === true ? 'PASS' : row.passed === false ? 'FAIL' : 'PENDING',
      ];
      lines.push(cols.map(escape).join(','));
    }

    const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${module.code}_Gradebook_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const openDrilldown = async (row: GradebookRow) => {
    setDrillStudent(row);
    try {
      const data = await dataService.getStudentDrilldown(row.studentId, module.id);
      setDrillData(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load student drilldown');
    }
  };

  const openAuthenticatedFile = async (fileUrl: string) => {
    try {
      const blobUrl = await dataService.fetchAuthenticatedFileUrl(fileUrl);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.click();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not open file');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100">
          <button
            type="button"
            onClick={() => setSubTab('gradebook')}
            className={`min-h-[40px] px-4 rounded-lg text-xs sm:text-sm font-semibold cursor-pointer ${
              subTab === 'gradebook' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            Module Gradebook & CA
          </button>
          <button
            type="button"
            onClick={() => setSubTab('grading')}
            className={`min-h-[40px] px-4 rounded-lg text-xs sm:text-sm font-semibold cursor-pointer ${
              subTab === 'grading' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            Grading Queue (Assignments & OSCE)
          </button>
        </div>

        {subTab === 'gradebook' && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>Export CSV</span>
            </button>
            <button
              type="button"
              onClick={() => setPrintPreviewOpen(true)}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              <span>PDF Mark Sheet</span>
            </button>
          </div>
        )}
      </div>

      {error && <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800">{error}</div>}
      {notice && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-800 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* ==================== GRADEBOOK VIEW ==================== */}
      {subTab === 'gradebook' && (
        <div className="space-y-6">
          {/* CA Method Configuration */}
          <form onSubmit={handleSaveCaConfig} className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Continuous Assessment (CA) Formula</h3>
                <p className="text-xs text-slate-500">Choose how assessments combine into the final module CA mark.</p>
              </div>
              <button
                type="submit"
                className="min-h-[38px] px-4 rounded-lg bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800 cursor-pointer"
              >
                Apply CA Settings
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-6 gap-3 items-end">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">CA Method</label>
                <select
                  value={caMethod}
                  onChange={(e) => setCaMethod(e.target.value as CAMethod)}
                  className="w-full min-h-[40px] px-3 rounded-lg border border-slate-300 text-sm bg-white"
                >
                  <option value="weighted">Weighted by Category (100%)</option>
                  <option value="average">Simple Average</option>
                  <option value="manual">Manual (store scores only)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Pass Mark %</label>
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={passMark}
                  onChange={(e) => setPassMark(Number(e.target.value))}
                  className="w-full min-h-[40px] px-2.5 rounded-lg border border-slate-300 font-mono text-sm"
                />
              </div>
              {caMethod === 'weighted' && (
                <>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Quiz %</label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={caWeights.quiz}
                      onChange={(e) => setCaWeights({ ...caWeights, quiz: Number(e.target.value) })}
                      className="w-full min-h-[40px] px-2.5 rounded-lg border border-slate-300 font-mono text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Test %</label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={caWeights.test}
                      onChange={(e) => setCaWeights({ ...caWeights, test: Number(e.target.value) })}
                      className="w-full min-h-[40px] px-2.5 rounded-lg border border-slate-300 font-mono text-sm"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">Assign %</label>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={caWeights.assignment}
                        onChange={(e) => setCaWeights({ ...caWeights, assignment: Number(e.target.value) })}
                        className="w-full min-h-[40px] px-2 rounded-lg border border-slate-300 font-mono text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">Prac %</label>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={caWeights.practical}
                        onChange={(e) => setCaWeights({ ...caWeights, practical: Number(e.target.value) })}
                        className="w-full min-h-[40px] px-2 rounded-lg border border-slate-300 font-mono text-sm"
                      />
                    </div>
                  </div>
                </>
              )}
            </div>
          </form>

          {/* Gradebook Matrix Table */}
          <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 text-xs text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Student</th>
                    {gbAssessments.map((a) => (
                      <th key={a.id} className="px-3 py-3 font-semibold text-right whitespace-nowrap">
                        <div className="truncate max-w-[140px]" title={a.title}>
                          {a.title}
                        </div>
                        <div className="text-[11px] font-normal text-slate-500">
                          {a.type} · /{a.maxScore}
                        </div>
                      </th>
                    ))}
                    <th className="px-4 py-3 font-semibold text-right">Final CA</th>
                    <th className="px-4 py-3 font-semibold">Standing</th>
                    <th className="px-4 py-3 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {gbRows.map((row) => (
                    <tr key={row.studentId} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => openDrilldown(row)}
                          className="text-left hover:underline cursor-pointer"
                        >
                          <div className="font-semibold text-slate-900">{row.fullName}</div>
                          <div className="text-xs font-mono text-slate-500">
                            {row.regNumber} {row.accommodation ? '· Accomm.' : ''}
                          </div>
                        </button>
                      </td>
                      {gbAssessments.map((a) => {
                        const s = row.scores[a.id];
                        return (
                          <td key={a.id} className="px-3 py-3 text-right font-mono tabular-nums text-xs">
                            {s && s.score !== null ? (
                              <div>
                                <span className="font-semibold text-slate-900">{s.score}</span>
                                <span className="text-slate-400">/{s.maxScore}</span>
                                {s.lateFlag && <div className="text-[10px] text-amber-700 font-semibold">LATE</div>}
                                {s.integrityFlags > 0 && (
                                  <div className="text-[10px] text-red-700 font-semibold">
                                    {s.integrityFlags} flag(s)
                                  </div>
                                )}
                              </div>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                        );
                      })}
                      <td className="px-4 py-3 text-right font-mono font-bold tabular-nums text-slate-900">
                        {row.finalCaPct !== null ? `${row.finalCaPct}%` : '—'}
                        {row.overrideCaPct !== null && (
                          <div className="text-[10px] font-normal text-amber-700">Override</div>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        {row.passed === true ? (
                          <StatusLabel status="Pass" />
                        ) : row.passed === false ? (
                          <StatusLabel status="Fail" />
                        ) : (
                          <span className="text-xs text-slate-400">Pending</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => {
                            setOverrideTarget(row);
                            setOverrideVal(row.overrideCaPct !== null ? String(row.overrideCaPct) : String(row.finalCaPct ?? ''));
                            setOverrideReason(row.overrideReason || '');
                          }}
                          className="text-xs font-medium text-teal-700 hover:underline mr-3 cursor-pointer"
                        >
                          Override
                        </button>
                        <button
                          type="button"
                          onClick={() => openDrilldown(row)}
                          className="text-xs font-medium text-slate-700 hover:underline cursor-pointer"
                        >
                          Drill-down
                        </button>
                      </td>
                    </tr>
                  ))}
                  {gbRows.length === 0 && (
                    <tr>
                      <td colSpan={gbAssessments.length + 4} className="px-4 py-8 text-center text-sm text-slate-500">
                        No students enrolled in this module yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ==================== GRADING QUEUE VIEW ==================== */}
      {subTab === 'grading' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4">
            <div className="flex-1 min-w-[240px]">
              <label className="block text-xs font-medium text-slate-600 mb-1">Select Assignment or Practical</label>
              <select
                value={selectedGradingId}
                onChange={(e) => {
                  setSelectedGradingId(e.target.value);
                  setGradingSub(null);
                }}
                className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 text-sm bg-white"
              >
                {gradableAssessments.map((a) => (
                  <option key={a.id} value={a.id}>
                    [{a.type.toUpperCase()}] {a.title}
                  </option>
                ))}
              </select>
            </div>

            {activeGradingAsm && (
              <button
                type="button"
                onClick={handleBulkRelease}
                className="inline-flex items-center gap-2 min-h-[42px] px-4 rounded-lg bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800 cursor-pointer mt-4 sm:mt-0"
              >
                <Send className="w-4 h-4" />
                <span>Bulk Release Held Grades</span>
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-6 rounded-2xl border border-slate-200 bg-white divide-y divide-slate-100 overflow-hidden">
              {submissions.map((sub, idx) => (
                <div key={sub.studentId && sub.studentId !== 'null' ? sub.studentId : `sub-row-${idx}`} className="p-4 flex items-center justify-between gap-3 hover:bg-slate-50">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900 truncate">{sub.studentName}</p>
                    <p className="text-xs font-mono text-slate-500">
                      {sub.studentRegNumber}
                      {sub.submittedAt ? ` · ${new Date(sub.submittedAt).toLocaleDateString()}` : ' · No upload'}
                      {sub.lateFlag ? ` · LATE (${sub.lateDays}d)` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    {sub.grade !== undefined ? (
                      <div className="text-right">
                        <span className="font-mono text-sm font-bold text-slate-900">
                          {sub.grade}/{sub.maxScore}
                        </span>
                        <div>
                          <StatusLabel status={sub.released ? 'Released' : 'Graded'} />
                        </div>
                      </div>
                    ) : (
                      <span className="text-xs text-slate-400">Ungraded</span>
                    )}
                    <button
                      type="button"
                      onClick={() => openGradeDrawer(sub)}
                      className="min-h-[38px] px-3 rounded-lg border border-slate-300 text-xs font-semibold text-slate-800 hover:bg-slate-100 cursor-pointer"
                    >
                      Grade
                    </button>
                  </div>
                </div>
              ))}
              {submissions.length === 0 && (
                <div className="p-8 text-center text-sm text-slate-500">Select an assignment or practical above.</div>
              )}
            </div>

            {gradingSub && (
              <form onSubmit={handleSaveGrade} className="lg:col-span-6 rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
                <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
                  <div>
                    <h4 className="text-base font-bold text-slate-900">{gradingSub.studentName}</h4>
                    <p className="text-xs font-mono text-slate-500">{gradingSub.studentRegNumber}</p>
                  </div>
                  {gradingSub.fileUrl && (
                    <button
                      type="button"
                      onClick={() => openAuthenticatedFile(gradingSub.fileUrl!)}
                      className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-lg bg-slate-100 text-xs font-semibold text-slate-800 hover:bg-slate-200 cursor-pointer"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>Open {gradingSub.fileName || 'File'}</span>
                    </button>
                  )}
                </div>

                {gradingSub.textNotes && (
                  <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700">
                    <strong>Student Notes:</strong> {gradingSub.textNotes}
                  </div>
                )}

                {gradingSub.lateFlag && (
                  <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>
                      Submitted {gradingSub.lateDays} day(s) late. Configured penalty ({gradingSub.penaltyAppliedPct}%)
                      will be deducted automatically on save.
                    </span>
                  </div>
                )}

                {rubricInputs.length > 0 ? (
                  <div className="space-y-3">
                    <p className="text-xs font-semibold text-slate-700">
                      Rubric / OSCE Criteria (Total:{' '}
                      <span className="font-mono">
                        {rubricInputs.reduce((a, r) => a + Number(r.awardedPoints || 0), 0)} /{' '}
                        {rubricInputs.reduce((a, r) => a + r.maxPoints, 0)}
                      </span>
                      )
                    </p>
                    {rubricInputs.map((r, idx) => (
                      <div key={r.criterionId} className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-slate-900">{r.title}</span>
                          <div className="flex items-center gap-1.5 font-mono text-xs">
                            <input
                              type="number"
                              min={0}
                              max={r.maxPoints}
                              step={0.5}
                              value={r.awardedPoints}
                              onChange={(e) => {
                                const next = [...rubricInputs];
                                next[idx] = { ...r, awardedPoints: Number(e.target.value) };
                                setRubricInputs(next);
                              }}
                              className="w-16 min-h-[34px] px-2 rounded border border-slate-300 bg-white text-right"
                            />
                            <span className="text-slate-500">/ {r.maxPoints}</span>
                          </div>
                        </div>
                        <input
                          type="text"
                          placeholder="Criterion comment (optional)"
                          value={r.comment}
                          onChange={(e) => {
                            const next = [...rubricInputs];
                            next[idx] = { ...r, comment: e.target.value };
                            setRubricInputs(next);
                          }}
                          className="w-full min-h-[34px] px-2.5 rounded border border-slate-300 bg-white text-xs"
                        />
                      </div>
                    ))}
                  </div>
                ) : (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Mark (out of {gradingSub.maxScore})
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={gradingSub.maxScore}
                      step={0.5}
                      value={singleMark}
                      onChange={(e) => setSingleMark(Number(e.target.value))}
                      className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 font-mono text-sm"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Overall Tutor Feedback</label>
                  <textarea
                    rows={3}
                    value={gradeComment}
                    onChange={(e) => setGradeComment(e.target.value)}
                    className="w-full p-2.5 rounded-lg border border-slate-300 text-sm"
                  />
                </div>

                <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={releaseNow}
                    onChange={(e) => setReleaseNow(e.target.checked)}
                    className="rounded border-slate-300 text-teal-700"
                  />
                  <span>Release grade and email student immediately</span>
                </label>

                <button
                  type="submit"
                  className="w-full min-h-[44px] rounded-lg bg-teal-700 text-white text-sm font-semibold hover:bg-teal-800 cursor-pointer"
                >
                  Save Grade
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      {/* ==================== CA OVERRIDE MODAL ==================== */}
      {overrideTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setError('');
              try {
                await dataService.setCaOverride(
                  module.id,
                  overrideTarget.studentId,
                  overrideVal === '' ? null : Number(overrideVal),
                  overrideReason
                );
                setOverrideTarget(null);
                setNotice('CA override updated and recorded in audit log.');
                await loadGradebook();
              } catch (err) {
                setError(err instanceof Error ? err.message : 'Override failed');
              }
            }}
            className="w-full max-w-md rounded-2xl bg-white border border-slate-200 p-6 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">Override Final CA Mark</h3>
              <button type="button" onClick={() => setOverrideTarget(null)} className="text-slate-500 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-xs text-slate-600">
              Student: <strong>{overrideTarget.fullName}</strong> ({overrideTarget.regNumber}) · Computed CA:{' '}
              {overrideTarget.computedCaPct ?? '—'}%
            </p>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                New Final CA % (leave blank to clear override)
              </label>
              <input
                type="number"
                min={0}
                max={100}
                step={0.1}
                value={overrideVal}
                onChange={(e) => setOverrideVal(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 font-mono text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Mandatory Audit Reason
              </label>
              <textarea
                rows={2}
                required={overrideVal !== ''}
                placeholder="e.g. Medical board approved deferred practical exemption"
                value={overrideReason}
                onChange={(e) => setOverrideReason(e.target.value)}
                className="w-full p-2.5 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <button
              type="submit"
              className="w-full min-h-[44px] rounded-lg bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800 cursor-pointer"
            >
              Save CA Override
            </button>
          </form>
        </div>
      )}

      {/* ==================== STUDENT DRILLDOWN MODAL ==================== */}
      {drillStudent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4">
          <div className="w-full max-w-2xl max-h-[88vh] flex flex-col rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <div>
                <h3 className="text-base font-bold text-slate-900">{drillStudent.fullName}</h3>
                <p className="text-xs font-mono text-slate-500">
                  {drillStudent.regNumber} · {drillStudent.email}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setDrillStudent(null);
                  setDrillData(null);
                }}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-200 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-6 space-y-5 text-sm">
              {!drillData ? (
                <p className="text-slate-500">Loading student audit & attempt history...</p>
              ) : (
                <>
                  <div className="space-y-3">
                    <h4 className="font-semibold text-slate-900 flex items-center gap-2">
                      <ShieldAlert className="w-4 h-4 text-teal-700" />
                      <span>Quiz & Test Attempts + Integrity Logs ({drillData.attempts.length})</span>
                    </h4>
                    {drillData.attempts.map((at, idx) => {
                      const logs = drillData.integrityMap[String(at.id)] || [];
                      return (
                        <div key={String(at.id ?? `att-${idx}`)} className="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-slate-900">{String(at.assessment_title)}</span>
                            <span className="font-mono font-bold text-slate-900">
                              {Number(at.score)}/{Number(at.max_score)} ({String(at.status)})
                            </span>
                          </div>
                          <p className="text-xs text-slate-500">
                            Started: {new Date(String(at.started_at)).toLocaleString()} · Accommodation used:{' '}
                            {at.accommodation_used ? 'YES' : 'NO'}
                          </p>
                          {logs.length > 0 && (
                            <div className="pt-2 border-t border-slate-200 space-y-1">
                              <p className="text-xs font-semibold text-amber-800">
                                Recorded Integrity Events ({logs.length}):
                              </p>
                              {logs.map((l, lIdx) => (
                                <div key={l.id || `log-${lIdx}`} className="text-xs font-mono text-slate-700">
                                  [{new Date(l.timestamp).toLocaleTimeString()}] {l.event_type} — {l.detail}
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                    {drillData.attempts.length === 0 && <p className="text-xs text-slate-500">No quiz/test attempts.</p>}
                  </div>

                  <div className="space-y-3">
                    <h4 className="font-semibold text-slate-900 flex items-center gap-2">
                      <UserCheck className="w-4 h-4 text-teal-700" />
                      <span>Assignments & Practical Submissions ({drillData.submissions.length})</span>
                    </h4>
                    {drillData.submissions.map((s, idx) => (
                      <div key={String(s.id ?? `sub-${idx}`)} className="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-1">
                        <div className="flex justify-between">
                          <span className="font-semibold text-slate-900">{String(s.assessment_title)}</span>
                          <span className="font-mono font-bold">
                            {s.grade !== null ? `${s.grade}/${s.max_score}` : 'Ungraded'}
                          </span>
                        </div>
                        <p className="text-xs text-slate-500">
                          Submitted: {new Date(String(s.submitted_at)).toLocaleString()}
                          {s.late_flag ? ` · LATE (${s.late_days}d, -${s.penalty_applied_pct}%)` : ''}
                        </p>
                        {Boolean(s.comment) && <p className="text-xs text-slate-700">Comment: {String(s.comment)}</p>}
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ==================== BRANDED PRINTABLE PDF MARK SHEET MODAL ==================== */}
      {printPreviewOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 sm:p-6">
          <div className="w-full max-w-4xl max-h-[94vh] flex flex-col rounded-2xl bg-white shadow-2xl overflow-hidden print-sheet">
            <div className="px-6 py-3 border-b border-slate-200 flex items-center justify-between bg-slate-50 no-print">
              <span className="text-sm font-semibold text-slate-900">Printable Official CA Mark Sheet</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 min-h-[38px] px-4 rounded-lg bg-teal-700 text-white text-xs font-semibold cursor-pointer"
                >
                  <Printer className="w-4 h-4" />
                  <span>Print / Save as PDF</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPrintPreviewOpen(false)}
                  className="min-h-[38px] px-3 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-6 sm:p-10 space-y-6 text-slate-900">
              <div className="flex items-center justify-between border-b-2 border-slate-900 pb-4">
                <div className="flex items-center gap-4">
                  <img
                    src="/src/assets/images/physio_dept_emblem_1795896636624.jpg"
                    alt="Department Crest"
                    className="w-14 h-14 object-cover rounded-lg border border-slate-200"
                  />
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wider text-slate-600">
                      College of Allied Health Sciences · Department of Physiotherapy
                    </p>
                    <h2 className="text-xl font-bold">
                      Official Continuous Assessment Mark Sheet — {module.code} {module.name}
                    </h2>
                    <p className="text-xs text-slate-600 mt-0.5">
                      CA Method: {module.caMethod.toUpperCase()} · Pass Mark: {module.passMark}% · Generated:{' '}
                      {new Date().toLocaleDateString()}
                    </p>
                  </div>
                </div>
              </div>

              <table className="w-full text-xs border-collapse border border-slate-300">
                <thead>
                  <tr className="bg-slate-100">
                    <th className="border border-slate-300 px-2.5 py-2 text-left">Reg. Number</th>
                    <th className="border border-slate-300 px-2.5 py-2 text-left">Student Name</th>
                    {gbAssessments.map((a) => (
                      <th key={a.id} className="border border-slate-300 px-2 py-2 text-right">
                        {a.title} (/{a.maxScore})
                      </th>
                    ))}
                    <th className="border border-slate-300 px-2.5 py-2 text-right">Final CA %</th>
                    <th className="border border-slate-300 px-2.5 py-2 text-left">Result</th>
                  </tr>
                </thead>
                <tbody>
                  {gbRows.map((r) => (
                    <tr key={r.studentId}>
                      <td className="border border-slate-300 px-2.5 py-2 font-mono">{r.regNumber}</td>
                      <td className="border border-slate-300 px-2.5 py-2 font-medium">{r.fullName}</td>
                      {gbAssessments.map((a) => {
                        const s = r.scores[a.id];
                        return (
                          <td key={a.id} className="border border-slate-300 px-2 py-2 text-right font-mono">
                            {s && s.score !== null ? s.score : '—'}
                          </td>
                        );
                      })}
                      <td className="border border-slate-300 px-2.5 py-2 text-right font-mono font-bold">
                        {r.finalCaPct !== null ? `${r.finalCaPct}%` : '—'}
                      </td>
                      <td className="border border-slate-300 px-2.5 py-2 font-semibold">
                        {r.passed === true ? 'PASS' : r.passed === false ? 'FAIL' : 'PENDING'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <div className="grid grid-cols-2 gap-8 pt-10 text-xs text-slate-700">
                <div className="border-t border-slate-400 pt-2">
                  Module Tutor Signature & Date
                </div>
                <div className="border-t border-slate-400 pt-2">
                  Head of Physiotherapy Department / Exams Officer Signature
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
