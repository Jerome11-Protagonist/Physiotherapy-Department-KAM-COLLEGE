import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Eye, Search, Shuffle, Trash2 } from 'lucide-react';
import type { DataService } from '../../services/dataService';
import type {
  AnswerReviewPolicy,
  Assessment,
  AssessmentType,
  AttemptsScoringRule,
  LatePolicy,
  OSCEStationItem,
  PracticalMode,
  Question,
  QuestionSelectionMode,
  QuestionType,
  RubricTemplate,
} from '../../types';

export interface DraftAssessmentIntent {
  type: 'quiz' | 'test';
  questionIds: string[];
  key: number;
}

interface AssessmentAuthoringPanelProps {
  dataService: DataService;
  moduleId: string;
  questions: Question[];
  rubrics: RubricTemplate[];
  assessments: Assessment[];
  draftIntent?: DraftAssessmentIntent | null;
  onClearDraftIntent?: () => void;
  onGoToQuestionBank?: () => void;
  onRefresh: () => Promise<void>;
}

export const AssessmentAuthoringPanel: React.FC<AssessmentAuthoringPanelProps> = ({
  dataService,
  moduleId,
  questions,
  rubrics,
  assessments,
  draftIntent,
  onClearDraftIntent,
  onGoToQuestionBank,
  onRefresh,
}) => {
  const [type, setType] = useState<AssessmentType>('quiz');
  const [title, setTitle] = useState('');
  const [instructions, setInstructions] = useState('');
  const [openAt, setOpenAt] = useState('');
  const [closeAt, setCloseAt] = useState('');
  const [durationMin, setDurationMin] = useState<number>(20);
  const [accessCode, setAccessCode] = useState('');
  const [maxScore, setMaxScore] = useState(25);

  // §4 Quiz/Test settings (defaults matching spec)
  const [questionSelection, setQuestionSelection] = useState<QuestionSelectionMode>('fixed_shuffled');
  const [randomDrawCount, setRandomDrawCount] = useState(10);
  const [shuffleAnswers, setShuffleAnswers] = useState(true);
  const [graceMinutes, setGraceMinutes] = useState(0);
  const [maxAttempts, setMaxAttempts] = useState(2);
  const [attemptsScoringRule, setAttemptsScoringRule] = useState<AttemptsScoringRule>('highest');
  const [answerReviewPolicy, setAnswerReviewPolicy] = useState<AnswerReviewPolicy>('after_submit');
  const [accommodationOverrideAllowed, setAccommodationOverrideAllowed] = useState(true);
  const [selectedQuestionIds, setSelectedQuestionIds] = useState<string[]>(questions.map((q) => q.id));

  // Question Bank picker filters & quick random pick
  const [qSearch, setQSearch] = useState('');
  const [qTypeFilter, setQTypeFilter] = useState<'ALL' | QuestionType>('ALL');
  const [qDiffFilter, setQDiffFilter] = useState<'ALL' | 'easy' | 'medium' | 'hard'>('ALL');
  const [quickPickCount, setQuickPickCount] = useState(5);

  // §10 Assignment settings
  const [latePolicy, setLatePolicy] = useState<LatePolicy>('late_penalty');
  const [latePenaltyPerDayPct, setLatePenaltyPerDayPct] = useState(10);
  const [rubricId, setRubricId] = useState('');
  const [holdGradesUntilBulkRelease, setHoldGradesUntilBulkRelease] = useState(false);

  // §3.3 Practical settings
  const [practicalMode, setPracticalMode] = useState<PracticalMode>('osce_checklist');
  const [oscePassThresholdPct, setOscePassThresholdPct] = useState(60);
  const [osceStations, setOsceStations] = useState<OSCEStationItem[]>([
    { id: 'st_1', label: 'Patient positioning, consent & infection control', maxPoints: 5 },
    { id: 'st_2', label: 'Anatomical palpation & clinical execution', maxPoints: 10 },
    { id: 'st_3', label: 'Interpretation & documentation', maxPoints: 5 },
  ]);

  // Reusable Rubric Builder
  const [showRubricBuilder, setShowRubricBuilder] = useState(false);
  const [rubricName, setRubricName] = useState('');
  const [rubricCriteria, setRubricCriteria] = useState([
    { id: 'rc_1', title: 'Clinical Accuracy', description: 'Correct anatomical & physiological application', maxPoints: 10 },
    { id: 'rc_2', title: 'Safety & Communication', description: 'Clear patient instructions and contraindication checks', maxPoints: 10 },
  ]);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const lastModuleIdRef = useRef<string>(moduleId);

  const applyQuizTestPreset = (targetType: 'quiz' | 'test') => {
    if (targetType === 'quiz') {
      setDurationMin(20);
      setMaxAttempts(2);
      setAnswerReviewPolicy('after_submit');
    } else {
      setDurationMin(45);
      setMaxAttempts(1);
      setAnswerReviewPolicy('after_close');
    }
  };

  // Keep selectedQuestionIds synced when switching modules or updating the question bank
  useEffect(() => {
    if (lastModuleIdRef.current !== moduleId) {
      lastModuleIdRef.current = moduleId;
      setSelectedQuestionIds(questions.map((q) => q.id));
      setQSearch('');
      setQTypeFilter('ALL');
      setQDiffFilter('ALL');
      setRubricId('');
      return;
    }
    const validIds = new Set(questions.map((q) => q.id));
    setSelectedQuestionIds((prev) => {
      const pruned = prev.filter((id) => validIds.has(id));
      if (pruned.length === 0 && questions.length > 0 && prev.length === 0) {
        return questions.map((q) => q.id);
      }
      return pruned;
    });
  }, [moduleId, questions]);

  // Handle direct 1-click launch from QuestionBankPanel
  useEffect(() => {
    if (!draftIntent) return;
    const validIds = new Set(questions.map((q) => q.id));
    const filtered = draftIntent.questionIds.filter((id) => validIds.has(id));
    const chosen = filtered.length > 0 ? filtered : questions.map((q) => q.id);
    setType(draftIntent.type);
    setSelectedQuestionIds(chosen);
    if (!title.trim()) {
      applyQuizTestPreset(draftIntent.type);
    }
    const pts = questions
      .filter((q) => chosen.includes(q.id))
      .reduce((acc, q) => acc + Number(q.points || 1), 0);
    setNotice(
      `Loaded ${chosen.length} question(s) (${pts} marks) from Question Bank into your new ${draftIntent.type.toUpperCase()}. Enter a title and click Publish.`
    );
    onClearDraftIntent?.();
  }, [draftIntent, questions, title, onClearDraftIntent]);

  const handleCreateRubric = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      const res = await dataService.createRubric(moduleId, rubricName, rubricCriteria);
      setRubricId(res.id);
      setRubricName('');
      setShowRubricBuilder(false);
      setNotice('Reusable rubric template saved.');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create rubric');
    }
  };

  const handlePublish = async (publishStatus: 'published' | 'draft') => {
    setError('');
    setNotice('');
    setSaving(true);
    try {
      const qIds = type === 'quiz' || type === 'test' ? selectedQuestionIds : [];
      if ((type === 'quiz' || type === 'test') && qIds.length === 0) {
        throw new Error('Select at least one question from the Question Bank.');
      }
      await dataService.createAssessment(moduleId, {
        type,
        title,
        instructions,
        openAt: openAt ? new Date(openAt).toISOString() : undefined,
        closeAt: closeAt ? new Date(closeAt).toISOString() : undefined,
        durationMin: type === 'quiz' || type === 'test' ? durationMin : undefined,
        accessCode: type === 'quiz' || type === 'test' ? accessCode : undefined,
        status: publishStatus,
        questionIds: qIds,
        maxScore,
        settings: {
          questionSelection,
          randomDrawCount,
          shuffleAnswers,
          graceMinutes,
          maxAttempts,
          attemptsScoringRule,
          answerReviewPolicy,
          accommodationOverrideAllowed,
          latePolicy,
          latePenaltyPerDayPct,
          rubricId: rubricId || undefined,
          holdGradesUntilBulkRelease,
          practicalMode: type === 'practical' ? practicalMode : undefined,
          osceStations: type === 'practical' && practicalMode === 'osce_checklist' ? osceStations : undefined,
          oscePassThresholdPct: type === 'practical' && practicalMode === 'osce_checklist' ? oscePassThresholdPct : undefined,
        },
      });
      setTitle('');
      setInstructions('');
      setNotice(`${type.toUpperCase()} ${publishStatus === 'published' ? 'published to students' : 'saved as draft'}.`);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save assessment');
    } finally {
      setSaving(false);
    }
  };

  const selectedQuestionsList = questions.filter((q) => selectedQuestionIds.includes(q.id));
  const selectedTotalMarks =
    questionSelection === 'random_draw' && randomDrawCount > 0
      ? selectedQuestionsList
          .slice(0, Math.min(randomDrawCount, selectedQuestionsList.length))
          .reduce((acc, q) => acc + Number(q.points || 1), 0)
      : selectedQuestionsList.reduce((acc, q) => acc + Number(q.points || 1), 0);
  const previewQuestions = selectedQuestionsList.slice(0, 3);

  const searchLower = qSearch.trim().toLowerCase();
  const filteredBankQuestions = questions.filter((q) => {
    if (qTypeFilter !== 'ALL' && q.type !== qTypeFilter) return false;
    if (qDiffFilter !== 'ALL' && (q.difficulty || 'medium') !== qDiffFilter) return false;
    if (!searchLower) return true;
    return (
      q.stem.toLowerCase().includes(searchLower) ||
      q.tags.some((t) => t.toLowerCase().includes(searchLower))
    );
  });

  const handleQuickPickRandom = () => {
    if (filteredBankQuestions.length === 0) return;
    const n = Math.max(1, Math.min(quickPickCount, filteredBankQuestions.length));
    const pool = [...filteredBankQuestions];
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    setSelectedQuestionIds(pool.slice(0, n).map((q) => q.id));
  };

  return (
    <div className="space-y-6">
      {error && <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800">{error}</div>}
      {notice && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-800 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Authoring Controls */}
        <div className="lg:col-span-7 rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 space-y-5">
          <div>
            <h3 className="text-base font-bold text-slate-900">Author New Assessment</h3>
            <p className="text-xs text-slate-500">Pick questions from the Question Bank, or configure an assignment / OSCE.</p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 p-1 rounded-xl bg-slate-100">
            {(['quiz', 'test', 'assignment', 'practical'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => {
                  setType(t);
                  if ((t === 'quiz' || t === 'test') && !title.trim()) {
                    applyQuizTestPreset(t);
                  }
                }}
                className={`min-h-[40px] rounded-lg text-xs font-semibold capitalize cursor-pointer ${
                  type === t ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                }`}
              >
                {t}
              </button>
            ))}
          </div>

          <div className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Assessment Title</label>
              <input
                type="text"
                required
                placeholder="e.g. Week 4 Kinesiology Timed Test"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full min-h-[44px] px-3.5 rounded-lg border border-slate-300 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Instructions for Students</label>
              <textarea
                rows={3}
                value={instructions}
                onChange={(e) => setInstructions(e.target.value)}
                placeholder="Include clinical context, allowed materials, or submission requirements..."
                className="w-full p-3 rounded-lg border border-slate-300 text-sm"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Opens At (optional)</label>
                <input
                  type="datetime-local"
                  value={openAt}
                  onChange={(e) => setOpenAt(e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Closes At / Deadline (optional)</label>
                <input
                  type="datetime-local"
                  value={closeAt}
                  onChange={(e) => setCloseAt(e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 text-xs"
                />
              </div>
            </div>

            {(type === 'quiz' || type === 'test') && (
              <div className="space-y-4 pt-3 border-t border-slate-200">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Access Code</label>
                    <input
                      type="text"
                      placeholder="e.g. PHYSIO26"
                      value={accessCode}
                      onChange={(e) => setAccessCode(e.target.value)}
                      className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 font-mono text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Timer (minutes)</label>
                    <input
                      type="number"
                      min={0}
                      value={durationMin}
                      onChange={(e) => setDurationMin(Number(e.target.value))}
                      className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 font-mono text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Grace Period (min)</label>
                    <input
                      type="number"
                      min={0}
                      value={graceMinutes}
                      onChange={(e) => setGraceMinutes(Number(e.target.value))}
                      className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 font-mono text-sm"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Question Selection</label>
                    <select
                      value={questionSelection}
                      onChange={(e) => setQuestionSelection(e.target.value as QuestionSelectionMode)}
                      className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 text-sm bg-white"
                    >
                      <option value="fixed_shuffled">Shuffle a fixed set (Default)</option>
                      <option value="random_draw">Random draw N from bank</option>
                      <option value="manual">Fixed order chosen below</option>
                    </select>
                  </div>
                  {questionSelection === 'random_draw' && (
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">Draw Count (N)</label>
                      <input
                        type="number"
                        min={1}
                        max={Math.max(1, questions.length)}
                        value={randomDrawCount}
                        onChange={(e) => setRandomDrawCount(Number(e.target.value))}
                        className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 font-mono text-sm"
                      />
                    </div>
                  )}
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Max Attempts & Scoring</label>
                    <div className="flex gap-2">
                      <input
                        type="number"
                        min={1}
                        max={10}
                        value={maxAttempts}
                        onChange={(e) => setMaxAttempts(Number(e.target.value))}
                        className="w-20 min-h-[42px] px-2.5 rounded-lg border border-slate-300 font-mono text-sm"
                      />
                      <select
                        value={attemptsScoringRule}
                        onChange={(e) => setAttemptsScoringRule(e.target.value as AttemptsScoringRule)}
                        className="flex-1 min-h-[42px] px-2.5 rounded-lg border border-slate-300 text-sm bg-white"
                      >
                        <option value="highest">Highest score</option>
                        <option value="latest">Latest score</option>
                        <option value="average">Average score</option>
                      </select>
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Answer Review Policy</label>
                    <select
                      value={answerReviewPolicy}
                      onChange={(e) => setAnswerReviewPolicy(e.target.value as AnswerReviewPolicy)}
                      className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 text-sm bg-white"
                    >
                      <option value="after_close">After assessment closes (Default)</option>
                      <option value="after_submit">Immediately after submit</option>
                      <option value="after_release">After grades released</option>
                      <option value="never">Never</option>
                    </select>
                  </div>
                </div>

                <div className="flex flex-wrap gap-4 text-xs text-slate-700">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={shuffleAnswers}
                      onChange={(e) => setShuffleAnswers(e.target.checked)}
                      className="rounded border-slate-300 text-teal-700"
                    />
                    <span>Shuffle answer choices (Default On)</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={accommodationOverrideAllowed}
                      onChange={(e) => setAccommodationOverrideAllowed(e.target.checked)}
                      className="rounded border-slate-300 text-teal-700"
                    />
                    <span>Honour student accommodation override</span>
                  </label>
                </div>

                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-bold text-slate-900">
                        Select Questions from Question Bank
                      </p>
                      <p className="text-xs text-slate-600">
                        Selected:{' '}
                        <strong className="font-mono text-teal-800">
                          {selectedQuestionIds.length} / {questions.length}
                        </strong>{' '}
                        · Total Marks:{' '}
                        <strong className="font-mono text-teal-800">{selectedTotalMarks} pts</strong>
                      </p>
                    </div>
                    {onGoToQuestionBank && (
                      <button
                        type="button"
                        onClick={onGoToQuestionBank}
                        className="text-xs font-semibold text-teal-700 hover:underline cursor-pointer"
                      >
                        + Add / Import Questions
                      </button>
                    )}
                  </div>

                  {questions.length === 0 ? (
                    <div className="p-4 rounded-lg bg-white border border-slate-200 text-center space-y-2">
                      <p className="text-xs text-slate-600">
                        This module's Question Bank is empty. Add, paste, or upload a Word (.docx) set first.
                      </p>
                      {onGoToQuestionBank && (
                        <button
                          type="button"
                          onClick={onGoToQuestionBank}
                          className="min-h-[38px] px-4 rounded-lg bg-teal-700 text-white text-xs font-semibold cursor-pointer"
                        >
                          Open Question Bank
                        </button>
                      )}
                    </div>
                  ) : (
                    <>
                      {/* Search, Type, Difficulty & Quick Random Pick */}
                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                        <div className="sm:col-span-6 relative">
                          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-3" />
                          <input
                            type="text"
                            value={qSearch}
                            onChange={(e) => setQSearch(e.target.value)}
                            placeholder="Search question text or tags..."
                            className="w-full min-h-[36px] pl-8 pr-2.5 rounded-lg border border-slate-300 bg-white text-xs"
                          />
                        </div>
                        <select
                          aria-label="Filter by question type"
                          value={qTypeFilter}
                          onChange={(e) => setQTypeFilter(e.target.value as 'ALL' | QuestionType)}
                          className="sm:col-span-3 min-h-[36px] px-2 rounded-lg border border-slate-300 bg-white text-xs"
                        >
                          <option value="ALL">All Types</option>
                          <option value="MCQ">MCQ</option>
                          <option value="TRUE_FALSE">True / False</option>
                          <option value="MULTI_ANSWER">Multiple Answer</option>
                          <option value="FILL_BLANK">Fill in Blank</option>
                        </select>
                        <select
                          aria-label="Filter by difficulty"
                          value={qDiffFilter}
                          onChange={(e) => setQDiffFilter(e.target.value as 'ALL' | 'easy' | 'medium' | 'hard')}
                          className="sm:col-span-3 min-h-[36px] px-2 rounded-lg border border-slate-300 bg-white text-xs"
                        >
                          <option value="ALL">All Levels</option>
                          <option value="easy">Easy</option>
                          <option value="medium">Medium</option>
                          <option value="hard">Hard</option>
                        </select>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              const filteredIds = filteredBankQuestions.map((q) => q.id);
                              setSelectedQuestionIds(Array.from(new Set([...selectedQuestionIds, ...filteredIds])));
                            }}
                            className="min-h-[34px] px-2.5 rounded-lg border border-slate-300 bg-white font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
                          >
                            Select Filtered ({filteredBankQuestions.length})
                          </button>
                          <button
                            type="button"
                            onClick={() => setSelectedQuestionIds([])}
                            className="min-h-[34px] px-2.5 rounded-lg border border-slate-300 bg-white font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
                          >
                            Clear
                          </button>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <span className="text-slate-600">Random pick:</span>
                          <input
                            type="number"
                            aria-label="Number of random questions to pick"
                            min={1}
                            max={Math.max(1, filteredBankQuestions.length)}
                            value={quickPickCount}
                            onChange={(e) => setQuickPickCount(Number(e.target.value))}
                            className="w-14 min-h-[34px] px-2 rounded-lg border border-slate-300 bg-white font-mono text-xs text-center"
                          />
                          <button
                            type="button"
                            onClick={handleQuickPickRandom}
                            disabled={filteredBankQuestions.length === 0}
                            className="inline-flex items-center gap-1 min-h-[34px] px-2.5 rounded-lg bg-slate-900 text-white font-semibold hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                          >
                            <Shuffle className="w-3.5 h-3.5" />
                            <span>Pick</span>
                          </button>
                        </div>
                      </div>

                      <div className="max-h-56 overflow-y-auto border border-slate-200 rounded-xl bg-white divide-y divide-slate-100">
                        {filteredBankQuestions.map((q) => {
                          const checked = selectedQuestionIds.includes(q.id);
                          return (
                            <label
                              key={q.id}
                              className={`flex items-start gap-2.5 p-2.5 text-xs hover:bg-slate-50 cursor-pointer ${
                                checked ? 'bg-teal-50/35' : ''
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(e) => {
                                  if (e.target.checked) setSelectedQuestionIds([...selectedQuestionIds, q.id]);
                                  else setSelectedQuestionIds(selectedQuestionIds.filter((id) => id !== q.id));
                                }}
                                className="mt-0.5 rounded border-slate-300 text-teal-700"
                              />
                              <div className="min-w-0 flex-1 space-y-0.5">
                                <div className="flex items-center justify-between gap-2 font-mono text-[11px] text-slate-500">
                                  <span className="font-semibold text-teal-800">
                                    {q.type}
                                    {q.difficulty ? ` · ${q.difficulty}` : ''}
                                  </span>
                                  <span>{q.points} pt(s)</span>
                                </div>
                                <p className="text-slate-800 leading-snug">{q.stem}</p>
                              </div>
                            </label>
                          );
                        })}
                        {filteredBankQuestions.length === 0 && (
                          <div className="p-4 text-center text-xs text-slate-500">
                            No questions match your current filters.
                          </div>
                        )}
                      </div>
                    </>
                  )}
                </div>
              </div>
            )}

            {(type === 'assignment' || type === 'practical') && (
              <div className="space-y-4 pt-3 border-t border-slate-200">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Max Score</label>
                    <input
                      type="number"
                      min={1}
                      value={maxScore}
                      onChange={(e) => setMaxScore(Number(e.target.value))}
                      className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 font-mono text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Late Policy</label>
                    <select
                      value={latePolicy}
                      onChange={(e) => setLatePolicy(e.target.value as LatePolicy)}
                      className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 text-sm bg-white"
                    >
                      <option value="hard_cutoff">Hard cutoff (block late)</option>
                      <option value="late_penalty">Late with daily % penalty</option>
                      <option value="late_flag_only">Accept & flag LATE only</option>
                    </select>
                  </div>
                  {latePolicy === 'late_penalty' && (
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">Penalty % / day</label>
                      <input
                        type="number"
                        min={1}
                        max={50}
                        value={latePenaltyPerDayPct}
                        onChange={(e) => setLatePenaltyPerDayPct(Number(e.target.value))}
                        className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 font-mono text-sm"
                      />
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex-1 min-w-[200px]">
                    <label className="block text-xs font-medium text-slate-700 mb-1">Reusable Rubric Template</label>
                    <select
                      value={rubricId}
                      onChange={(e) => setRubricId(e.target.value)}
                      className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 text-sm bg-white"
                    >
                      <option value="">Single Mark + Comment (No Rubric)</option>
                      {rubrics.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name} ({r.criteria.reduce((a, c) => a + c.maxPoints, 0)} pts)
                        </option>
                      ))}
                    </select>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowRubricBuilder(!showRubricBuilder)}
                    className="mt-5 min-h-[42px] px-3 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    + New Rubric Template
                  </button>
                </div>

                {type === 'practical' && (
                  <div className="space-y-3 p-4 rounded-xl bg-slate-50 border border-slate-200">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">Practical / OSCE Mode</label>
                      <select
                        value={practicalMode}
                        onChange={(e) => setPracticalMode(e.target.value as PracticalMode)}
                        className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 text-sm bg-white"
                      >
                        <option value="video_upload">Video upload (max 100 MB MP4/MOV)</option>
                        <option value="tutor_observation">In-person Tutor Observation Form</option>
                        <option value="osce_checklist">OSCE Station Checklist</option>
                      </select>
                    </div>

                    {practicalMode === 'osce_checklist' && (
                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold text-slate-800">OSCE Checklist Items</span>
                          <span className="text-xs text-slate-600">
                            Pass Threshold:{' '}
                            <input
                              type="number"
                              min={1}
                              max={100}
                              value={oscePassThresholdPct}
                              onChange={(e) => setOscePassThresholdPct(Number(e.target.value))}
                              className="w-14 px-1.5 py-0.5 rounded border border-slate-300 font-mono text-xs"
                            />
                            %
                          </span>
                        </div>
                        {osceStations.map((st, idx) => (
                          <div key={st.id} className="flex gap-2">
                            <input
                              type="text"
                              value={st.label}
                              onChange={(e) => {
                                const next = [...osceStations];
                                next[idx] = { ...st, label: e.target.value };
                                setOsceStations(next);
                              }}
                              className="flex-1 min-h-[38px] px-2.5 rounded border border-slate-300 bg-white text-xs"
                            />
                            <input
                              type="number"
                              min={1}
                              value={st.maxPoints}
                              onChange={(e) => {
                                const next = [...osceStations];
                                next[idx] = { ...st, maxPoints: Number(e.target.value) };
                                setOsceStations(next);
                              }}
                              className="w-16 min-h-[38px] px-2 rounded border border-slate-300 bg-white font-mono text-xs"
                            />
                            <button
                              type="button"
                              onClick={() => setOsceStations(osceStations.filter((_, i) => i !== idx))}
                              className="min-w-[36px] flex items-center justify-center text-red-600 cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        ))}
                        <button
                          type="button"
                          onClick={() =>
                            setOsceStations([
                              ...osceStations,
                              { id: `st_${Date.now()}`, label: 'New clinical step', maxPoints: 5 },
                            ])
                          }
                          className="text-xs font-medium text-teal-700 hover:underline cursor-pointer"
                        >
                          + Add OSCE Step
                        </button>
                      </div>
                    )}
                  </div>
                )}

                <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={holdGradesUntilBulkRelease}
                    onChange={(e) => setHoldGradesUntilBulkRelease(e.target.checked)}
                    className="rounded border-slate-300 text-teal-700"
                  />
                  <span>Hold all grades until bulk release (uncheck for auto-release on grading)</span>
                </label>
              </div>
            )}

            <div className="flex flex-wrap gap-3 pt-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => handlePublish('published')}
                className="min-h-[46px] px-5 rounded-lg bg-teal-700 text-white text-sm font-semibold hover:bg-teal-800 disabled:opacity-50 cursor-pointer"
              >
                {saving ? 'Publishing...' : 'Publish Assessment'}
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => handlePublish('draft')}
                className="min-h-[46px] px-4 rounded-lg border border-slate-300 bg-white text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Save as Draft
              </button>
            </div>
          </div>

          {/* Inline Rubric Template Creator */}
          {showRubricBuilder && (
            <form onSubmit={handleCreateRubric} className="p-4 rounded-xl bg-slate-50 border border-slate-300 space-y-3">
              <h4 className="text-sm font-bold text-slate-900">Create Reusable Rubric Template</h4>
              <input
                type="text"
                required
                placeholder="Rubric name (e.g. Case Study SOAP Note Rubric)"
                value={rubricName}
                onChange={(e) => setRubricName(e.target.value)}
                className="w-full min-h-[40px] px-3 rounded-lg border border-slate-300 bg-white text-sm"
              />
              {rubricCriteria.map((c, idx) => (
                <div key={c.id} className="grid grid-cols-12 gap-2">
                  <input
                    type="text"
                    value={c.title}
                    onChange={(e) => {
                      const next = [...rubricCriteria];
                      next[idx] = { ...c, title: e.target.value };
                      setRubricCriteria(next);
                    }}
                    placeholder="Criterion"
                    className="col-span-5 min-h-[38px] px-2.5 rounded border border-slate-300 bg-white text-xs"
                  />
                  <input
                    type="text"
                    value={c.description}
                    onChange={(e) => {
                      const next = [...rubricCriteria];
                      next[idx] = { ...c, description: e.target.value };
                      setRubricCriteria(next);
                    }}
                    placeholder="Description"
                    className="col-span-5 min-h-[38px] px-2.5 rounded border border-slate-300 bg-white text-xs"
                  />
                  <input
                    type="number"
                    min={1}
                    value={c.maxPoints}
                    onChange={(e) => {
                      const next = [...rubricCriteria];
                      next[idx] = { ...c, maxPoints: Number(e.target.value) };
                      setRubricCriteria(next);
                    }}
                    className="col-span-2 min-h-[38px] px-2 rounded border border-slate-300 bg-white font-mono text-xs"
                  />
                </div>
              ))}
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={() =>
                    setRubricCriteria([
                      ...rubricCriteria,
                      { id: `rc_${Date.now()}`, title: 'New Criterion', description: '', maxPoints: 5 },
                    ])
                  }
                  className="text-xs font-medium text-teal-700 hover:underline cursor-pointer"
                >
                  + Add Criterion
                </button>
                <button
                  type="submit"
                  className="min-h-[38px] px-4 rounded-lg bg-slate-900 text-white text-xs font-semibold cursor-pointer"
                >
                  Save Rubric
                </button>
              </div>
            </form>
          )}
        </div>

        {/* Right: Live Student Preview */}
        <div className="lg:col-span-5 space-y-4">
          <div className="rounded-2xl border border-slate-200 bg-slate-900 text-white p-5 space-y-4">
            <div className="flex items-center gap-2 text-xs font-semibold text-teal-300">
              <Eye className="w-4 h-4" />
              <span>Live Student Mobile Preview</span>
            </div>
            <div className="rounded-2xl bg-white text-slate-900 p-4 space-y-3 shadow-inner">
              <div className="flex items-center justify-between text-[11px] text-slate-500">
                <span className="uppercase font-semibold text-teal-800">{type}</span>
                <span className="font-mono">
                  {type === 'quiz' || type === 'test'
                    ? `${selectedTotalMarks} marks · ${durationMin || 0} min`
                    : `${maxScore} marks`}
                </span>
              </div>
              <h4 className="text-base font-bold text-slate-900">
                {title.trim() || 'Untitled Assessment Preview'}
              </h4>
              <p className="text-xs text-slate-600">
                {instructions.trim() || 'Instructions entered on the left appear here for students.'}
              </p>

              {(type === 'quiz' || type === 'test') && previewQuestions.length > 0 && (
                <div className="pt-2 border-t border-slate-100 space-y-2">
                  <p className="text-[11px] font-semibold text-slate-500">Sample Question Card</p>
                  <p className="text-xs font-medium text-slate-900">{previewQuestions[0].stem}</p>
                  {previewQuestions[0].options.slice(0, 3).map((o, i) => (
                    <div key={i} className="px-2.5 py-1.5 rounded border border-slate-200 text-xs text-slate-700">
                      {String.fromCharCode(65 + i)}) {o}
                    </div>
                  ))}
                </div>
              )}

              {type === 'practical' && practicalMode === 'osce_checklist' && (
                <div className="pt-2 border-t border-slate-100 space-y-1">
                  <p className="text-[11px] font-semibold text-slate-500">OSCE Stations ({oscePassThresholdPct}% pass)</p>
                  {osceStations.map((s) => (
                    <div key={s.id} className="flex justify-between text-xs text-slate-700">
                      <span className="truncate">{s.label}</span>
                      <span className="font-mono shrink-0">{s.maxPoints} pts</span>
                    </div>
                  ))}
                </div>
              )}

              <div className="pt-2">
                <div className="w-full py-2.5 rounded-lg bg-teal-700 text-white text-center text-xs font-semibold">
                  {type === 'quiz' || type === 'test'
                    ? accessCode
                      ? `Enter Code (${accessCode}) & Start`
                      : 'Start Assessment'
                    : type === 'practical'
                      ? practicalMode === 'video_upload'
                        ? 'Upload Video (MP4/MOV)'
                        : 'In-Person Practical View'
                      : 'Upload Work / Camera Photo'}
                </div>
              </div>
            </div>
          </div>

          {/* Existing Assessments Quick Status Toggle */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
            <h4 className="text-sm font-bold text-slate-900">Module Assessments ({assessments.length})</h4>
            <div className="divide-y divide-slate-100">
              {assessments.map((a) => (
                <div key={a.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-900 truncate">{a.title}</p>
                    <p className="text-slate-500 uppercase">
                      {a.type} · {a.status} {a.accessCode ? `· Code: ${a.accessCode}` : ''}
                    </p>
                  </div>
                  <select
                    value={a.status}
                    onChange={async (e) => {
                      await dataService.updateAssessmentStatus(a.id, e.target.value as Assessment['status']);
                      await onRefresh();
                    }}
                    className="min-h-[34px] px-2 rounded border border-slate-300 bg-white text-xs"
                  >
                    <option value="draft">Draft</option>
                    <option value="published">Published</option>
                    <option value="closed">Closed</option>
                  </select>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
