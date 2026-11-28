import React, { useCallback, useEffect, useState } from 'react';
import { BookOpen, CheckCircle2, Plus } from 'lucide-react';
import type { DataService } from '../services/dataService';
import type { AcademicSemester, AcademicYear, Assessment, Module, Question, RubricTemplate, User } from '../types';
import { QuestionBankPanel } from './tutor/QuestionBankPanel';
import { AssessmentAuthoringPanel, type DraftAssessmentIntent } from './tutor/AssessmentAuthoringPanel';
import { GradingAndGradebookPanel } from './tutor/GradingAndGradebookPanel';
import { AnalyticsAndRosterPanel } from './tutor/AnalyticsAndRosterPanel';

interface TutorWorkspaceProps {
  dataService: DataService;
  user: User;
  activeTab: 'author' | 'questions' | 'gradebook' | 'analytics' | 'roster';
  onChangeTab: (tab: 'author' | 'questions' | 'gradebook' | 'analytics' | 'roster') => void;
}

export const TutorWorkspace: React.FC<TutorWorkspaceProps> = ({
  dataService,
  user,
  activeTab,
  onChangeTab,
}) => {
  const [modules, setModules] = useState<Module[]>([]);
  const [yearFilter, setYearFilter] = useState<'all' | AcademicYear>('all');
  const [semFilter, setSemFilter] = useState<'all' | AcademicSemester>('all');
  const [selectedModuleId, setSelectedModuleId] = useState<string>('');
  const [questions, setQuestions] = useState<Question[]>([]);
  const [assessments, setAssessments] = useState<Assessment[]>([]);
  const [rubrics, setRubrics] = useState<RubricTemplate[]>([]);
  const [highlightQuestionId, setHighlightQuestionId] = useState<string | null>(null);
  const [draftAssessmentIntent, setDraftAssessmentIntent] = useState<DraftAssessmentIntent | null>(null);

  // Admin-only quick module creation
  const [showCreateMod, setShowCreateMod] = useState(false);
  const [newModCode, setNewModCode] = useState('');
  const [newModName, setNewModName] = useState('');
  const [newModYear, setNewModYear] = useState<AcademicYear>(1);
  const [newModSem, setNewModSem] = useState<AcademicSemester>(1);
  const [newModDesc, setNewModDesc] = useState('');

  // Tutor "Choose Modules from Admin List" catalog picker
  const [showCatalogPicker, setShowCatalogPicker] = useState(false);
  const [catalogModules, setCatalogModules] = useState<Module[]>([]);
  const [pickedModuleIds, setPickedModuleIds] = useState<string[]>([]);
  const [catalogYearFilter, setCatalogYearFilter] = useState<'all' | AcademicYear>('all');
  const [catalogSemFilter, setCatalogSemFilter] = useState<'all' | AcademicSemester>('all');
  const [savingSelection, setSavingSelection] = useState(false);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const isAdmin = user.role === 'admin';

  const loadModules = useCallback(async () => {
    try {
      const mods = await dataService.getModules();
      setModules(mods);
      if (mods.length > 0 && (!selectedModuleId || !mods.some((m) => m.id === selectedModuleId))) {
        setSelectedModuleId(mods[0].id);
      } else if (mods.length === 0) {
        setSelectedModuleId('');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load modules');
    } finally {
      setLoading(false);
    }
  }, [dataService, selectedModuleId]);

  useEffect(() => {
    loadModules();
  }, [loadModules]);

  const openCatalogPicker = useCallback(async () => {
    setError('');
    setNotice('');
    try {
      const [allCatalog, mine] = await Promise.all([dataService.getModuleCatalog(), dataService.getModules()]);
      setCatalogModules(allCatalog);
      setPickedModuleIds(mine.map((m) => m.id));
      setShowCatalogPicker(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load department module list');
    }
  }, [dataService]);

  // If tutor has 0 modules assigned yet, load catalog list automatically so they can pick immediately
  useEffect(() => {
    if (!loading && !isAdmin && modules.length === 0 && !showCatalogPicker) {
      openCatalogPicker();
    }
  }, [loading, isAdmin, modules.length, showCatalogPicker, openCatalogPicker]);

  const loadModuleWorkspace = useCallback(async () => {
    if (!selectedModuleId) return;
    try {
      const [qList, aList, rList] = await Promise.all([
        dataService.getQuestions(selectedModuleId),
        dataService.getAssessments(selectedModuleId),
        dataService.getRubrics(selectedModuleId),
      ]);
      setQuestions(qList);
      setAssessments(aList);
      setRubrics(rList);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load module resources');
    }
  }, [dataService, selectedModuleId]);

  useEffect(() => {
    loadModuleWorkspace();
  }, [loadModuleWorkspace]);

  const selectedModule = modules.find((m) => m.id === selectedModuleId) || null;
  const visibleModules = modules
    .filter((m) => (yearFilter === 'all' ? true : m.academicYear === yearFilter))
    .filter((m) => (semFilter === 'all' ? true : m.semester === semFilter));

  const applyModuleFilters = (nextYear: 'all' | AcademicYear, nextSem: 'all' | AcademicSemester) => {
    setYearFilter(nextYear);
    setSemFilter(nextSem);
    const matching = modules
      .filter((m) => (nextYear === 'all' ? true : m.academicYear === nextYear))
      .filter((m) => (nextSem === 'all' ? true : m.semester === nextSem));
    if (matching.length > 0 && !matching.some((m) => m.id === selectedModuleId)) {
      setSelectedModuleId(matching[0].id);
      setDraftAssessmentIntent(null);
    }
  };

  const handleCreateModule = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      const res = await dataService.createModule({
        code: newModCode,
        name: newModName,
        academicYear: newModYear,
        semester: newModSem,
        description: newModDesc,
      });
      setNewModCode('');
      setNewModName('');
      setNewModDesc('');
      setShowCreateMod(false);
      setYearFilter('all');
      setSemFilter('all');
      await loadModules();
      setSelectedModuleId(res.id);
      setNotice(`Created Year ${newModYear} Semester ${newModSem === 2 ? 'II' : 'I'} module.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create module');
    }
  };

  const handleSaveCatalogSelection = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSelection(true);
    setError('');
    setNotice('');
    try {
      await dataService.selectTutorModules(pickedModuleIds);
      setShowCatalogPicker(false);
      await loadModules();
      setNotice(`Updated your teaching list (${pickedModuleIds.length} module(s) selected).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update your selected modules');
    } finally {
      setSavingSelection(false);
    }
  };

  const handleAdminChangeModuleSchedule = async (nextYear: AcademicYear, nextSem: AcademicSemester) => {
    if (!selectedModule || !isAdmin) return;
    setError('');
    try {
      await dataService.updateModule(selectedModule.id, { academicYear: nextYear, semester: nextSem });
      await loadModules();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update module year/semester');
    }
  };

  if (loading) {
    return <div className="h-48 rounded-2xl bg-slate-200 animate-pulse" />;
  }

  return (
    <div className="space-y-6">
      {/* Header & Module Switcher */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-slate-500">
            <span>
              {isAdmin ? 'Administrator · Tutor View' : 'Module Tutor'} · {user.fullName}
            </span>
            {selectedModule && isAdmin && (
              <>
                <span aria-hidden="true">·</span>
                <select
                  aria-label="Selected module academic year"
                  value={selectedModule.academicYear}
                  onChange={(e) =>
                    handleAdminChangeModuleSchedule(Number(e.target.value) as AcademicYear, selectedModule.semester)
                  }
                  className="px-1.5 py-0.5 rounded border border-slate-300 bg-white text-xs font-semibold text-teal-800 cursor-pointer"
                >
                  <option value={1}>Year 1</option>
                  <option value={2}>Year 2</option>
                  <option value={3}>Year 3</option>
                </select>
                <select
                  aria-label="Selected module semester"
                  value={selectedModule.semester}
                  onChange={(e) =>
                    handleAdminChangeModuleSchedule(selectedModule.academicYear, Number(e.target.value) as AcademicSemester)
                  }
                  className="px-1.5 py-0.5 rounded border border-slate-300 bg-white text-xs font-semibold text-teal-800 cursor-pointer"
                >
                  <option value={1}>Semester I</option>
                  <option value={2}>Semester II</option>
                </select>
              </>
            )}
          </div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">
            {selectedModule
              ? `Year ${selectedModule.academicYear} · Semester ${selectedModule.semester === 2 ? 'II' : 'I'} · ${selectedModule.code} — ${selectedModule.name}`
              : 'Select Modules from Department List'}
          </h1>
        </div>

        <div className="flex flex-col lg:items-end gap-2">
          {/* 3-Year & Semester I/II Filters */}
          <div className="flex flex-wrap items-center gap-2 self-start lg:self-end">
            <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100">
              {(['all', 1, 2, 3] as const).map((yr) => {
                const count = yr === 'all' ? modules.length : modules.filter((m) => m.academicYear === yr).length;
                return (
                  <button
                    key={String(yr)}
                    type="button"
                    onClick={() => applyModuleFilters(yr, semFilter)}
                    className={`min-h-[32px] px-2.5 rounded-md text-xs font-medium whitespace-nowrap cursor-pointer ${
                      yearFilter === yr ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {yr === 'all' ? `All Years (${count})` : `Year ${yr} (${count})`}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100">
              {(['all', 1, 2] as const).map((sem) => (
                <button
                  key={String(sem)}
                  type="button"
                  onClick={() => applyModuleFilters(yearFilter, sem)}
                  className={`min-h-[32px] px-2.5 rounded-md text-xs font-medium whitespace-nowrap cursor-pointer ${
                    semFilter === sem ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {sem === 'all' ? 'Sem I & II' : sem === 1 ? 'Sem I' : 'Sem II'}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {visibleModules.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => {
                  setSelectedModuleId(m.id);
                  setDraftAssessmentIntent(null);
                }}
                className={`min-h-[40px] px-3.5 rounded-lg text-sm font-medium whitespace-nowrap shrink-0 cursor-pointer ${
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
            {visibleModules.length === 0 && modules.length > 0 && (
              <span className="text-xs text-slate-500 px-2">No modules match this Year/Semester filter.</span>
            )}

            {isAdmin ? (
              <button
                type="button"
                onClick={() => {
                  if (!showCreateMod) {
                    if (yearFilter !== 'all') setNewModYear(yearFilter);
                    if (semFilter !== 'all') setNewModSem(semFilter);
                  }
                  setShowCreateMod(!showCreateMod);
                }}
                className="inline-flex items-center gap-1 min-h-[40px] px-3 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>New Module</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  if (showCatalogPicker) setShowCatalogPicker(false);
                  else openCatalogPicker();
                }}
                className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 rounded-lg border border-teal-700 bg-teal-50 text-xs font-semibold text-teal-900 hover:bg-teal-100 cursor-pointer"
              >
                <BookOpen className="w-4 h-4" />
                <span>{showCatalogPicker ? 'Close Module List' : 'Choose Modules'}</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {error && <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800">{error}</div>}
      {notice && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-800 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* Tutor: Choose Modules from Admin-Created Department List */}
      {showCatalogPicker && (
        <form onSubmit={handleSaveCatalogSelection} className="rounded-2xl border-2 border-teal-600 bg-white p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 pb-3">
            <div>
              <h3 className="text-base font-bold text-slate-900">Choose Your Modules from Department List</h3>
              <p className="text-xs text-slate-600">
                Modules are created by the Administrator for Years 1–3 (Semester I & Semester II). Tick the modules you teach.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <select
                aria-label="Filter catalog by year"
                value={catalogYearFilter}
                onChange={(e) =>
                  setCatalogYearFilter(e.target.value === 'all' ? 'all' : (Number(e.target.value) as AcademicYear))
                }
                className="min-h-[36px] px-2.5 rounded-lg border border-slate-300 bg-white text-xs"
              >
                <option value="all">All Years</option>
                <option value={1}>Year 1</option>
                <option value={2}>Year 2</option>
                <option value={3}>Year 3</option>
              </select>
              <select
                aria-label="Filter catalog by semester"
                value={catalogSemFilter}
                onChange={(e) =>
                  setCatalogSemFilter(e.target.value === 'all' ? 'all' : (Number(e.target.value) as AcademicSemester))
                }
                className="min-h-[36px] px-2.5 rounded-lg border border-slate-300 bg-white text-xs"
              >
                <option value="all">Sem I & II</option>
                <option value={1}>Semester I</option>
                <option value={2}>Semester II</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 max-h-72 overflow-y-auto p-1">
            {catalogModules
              .filter(
                (m) =>
                  (catalogYearFilter === 'all' || m.academicYear === catalogYearFilter) &&
                  (catalogSemFilter === 'all' || m.semester === catalogSemFilter)
              )
              .map((m) => {
                const checked = pickedModuleIds.includes(m.id);
                return (
                  <label
                    key={m.id}
                    className={`flex items-start gap-2.5 p-3 rounded-xl border text-xs cursor-pointer transition-colors ${
                      checked ? 'border-teal-600 bg-teal-50/50' : 'border-slate-200 bg-slate-50 hover:bg-slate-100/70'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) => {
                        if (e.target.checked) setPickedModuleIds([...pickedModuleIds, m.id]);
                        else setPickedModuleIds(pickedModuleIds.filter((id) => id !== m.id));
                      }}
                      className="mt-0.5 rounded border-slate-300 text-teal-700"
                    />
                    <div className="min-w-0">
                      <p className="font-mono text-[11px] font-bold text-teal-800">
                        Year {m.academicYear} · Sem {m.semester === 2 ? 'II' : 'I'} · {m.code}
                      </p>
                      <p className="font-semibold text-slate-900 mt-0.5">{m.name}</p>
                    </div>
                  </label>
                );
              })}
            {catalogModules.length === 0 && (
              <p className="col-span-full text-sm text-slate-500 py-4 text-center">
                No modules have been created by the Administrator yet.
              </p>
            )}
          </div>

          <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-200">
            <span className="text-xs text-slate-600">
              Selected: <strong className="font-mono text-teal-800">{pickedModuleIds.length}</strong> module(s)
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setShowCatalogPicker(false)}
                className="min-h-[40px] px-3 rounded-lg border border-slate-300 text-xs font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingSelection}
                className="min-h-[40px] px-4 rounded-lg bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800 disabled:opacity-50 cursor-pointer"
              >
                {savingSelection ? 'Saving...' : 'Save Selected Modules'}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Admin-Only Quick Create Module Form */}
      {isAdmin && showCreateMod && (
        <form onSubmit={handleCreateModule} className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
          <h3 className="text-sm font-bold text-slate-900">Create New Physiotherapy Module (Admin)</h3>
          <div className="grid grid-cols-1 sm:grid-cols-5 gap-3">
            <select
              aria-label="Module Academic Year"
              value={newModYear}
              onChange={(e) => setNewModYear(Number(e.target.value) as AcademicYear)}
              className="min-h-[42px] px-3 rounded-lg border border-slate-300 bg-white text-sm font-medium"
            >
              <option value={1}>Year 1</option>
              <option value={2}>Year 2</option>
              <option value={3}>Year 3</option>
            </select>
            <select
              aria-label="Module Semester"
              value={newModSem}
              onChange={(e) => setNewModSem(Number(e.target.value) as AcademicSemester)}
              className="min-h-[42px] px-3 rounded-lg border border-slate-300 bg-white text-sm font-medium"
            >
              <option value={1}>Semester I</option>
              <option value={2}>Semester II</option>
            </select>
            <input
              type="text"
              required
              placeholder="Module Code (e.g. PT201)"
              value={newModCode}
              onChange={(e) => setNewModCode(e.target.value)}
              className="min-h-[42px] px-3 rounded-lg border border-slate-300 font-mono text-sm uppercase"
            />
            <input
              type="text"
              required
              placeholder="Module Title (e.g. Kinesiology)"
              value={newModName}
              onChange={(e) => setNewModName(e.target.value)}
              className="sm:col-span-2 min-h-[42px] px-3 rounded-lg border border-slate-300 text-sm"
            />
          </div>
          <input
            type="text"
            placeholder="Brief module description (optional)"
            value={newModDesc}
            onChange={(e) => setNewModDesc(e.target.value)}
            className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 text-sm"
          />
          <div className="flex gap-2">
            <button
              type="submit"
              className="min-h-[40px] px-4 rounded-lg bg-teal-700 text-white text-xs font-semibold cursor-pointer"
            >
              Create Module
            </button>
            <button
              type="button"
              onClick={() => setShowCreateMod(false)}
              className="min-h-[40px] px-3 rounded-lg border border-slate-300 text-xs font-medium cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {selectedModule && (
        <>
          {activeTab === 'author' && (
            <AssessmentAuthoringPanel
              dataService={dataService}
              moduleId={selectedModule.id}
              questions={questions}
              rubrics={rubrics}
              assessments={assessments}
              draftIntent={draftAssessmentIntent}
              onClearDraftIntent={() => setDraftAssessmentIntent(null)}
              onGoToQuestionBank={() => onChangeTab('questions')}
              onRefresh={loadModuleWorkspace}
            />
          )}

          {activeTab === 'questions' && (
            <QuestionBankPanel
              dataService={dataService}
              moduleId={selectedModule.id}
              questions={questions}
              highlightQuestionId={highlightQuestionId}
              onRefresh={loadModuleWorkspace}
              onCreateAssessmentFromBank={(targetType, questionIds) => {
                setDraftAssessmentIntent({
                  type: targetType,
                  questionIds,
                  key: Date.now(),
                });
                onChangeTab('author');
              }}
            />
          )}

          {activeTab === 'gradebook' && (
            <GradingAndGradebookPanel
              dataService={dataService}
              module={selectedModule}
              assessments={assessments}
              rubrics={rubrics}
              onRefreshModule={loadModules}
            />
          )}

          {(activeTab === 'analytics' || activeTab === 'roster') && (
            <AnalyticsAndRosterPanel
              dataService={dataService}
              moduleId={selectedModule.id}
              mode={activeTab}
              onReviseQuestion={(qId) => {
                setHighlightQuestionId(qId);
                onChangeTab('questions');
              }}
            />
          )}
        </>
      )}
    </div>
  );
};
