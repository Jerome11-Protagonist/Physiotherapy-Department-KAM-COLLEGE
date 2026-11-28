import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, ClipboardList, Edit3, FileUp, Plus, Search, Sparkles, Trash2 } from 'lucide-react';
import type { DataService } from '../../services/dataService';
import type { ParsedQuestionDraft, Question, QuestionType, UnparsedLine } from '../../types';
import { parseQuestionText } from '../../utils/parser';

interface QuestionBankPanelProps {
  dataService: DataService;
  moduleId: string;
  questions: Question[];
  highlightQuestionId?: string | null;
  onRefresh: () => Promise<void>;
  onCreateAssessmentFromBank: (type: 'quiz' | 'test', questionIds: string[]) => void;
}

const SAMPLE_PASTE = `Q1. Which muscle is primarily responsible for abduction of the shoulder from 15° to 90°?
A) Supraspinatus
B) Middle deltoid
C) Pectoralis major
D) Teres major
ANSWER: B
TYPE: MCQ
EXPLANATION: Supraspinatus initiates the first 15°, while middle deltoid drives abduction up to 90°.

Q2. The radial nerve runs in the spiral groove of the humerus.
ANSWER: TRUE
TYPE: TRUE_FALSE`;

export const QuestionBankPanel: React.FC<QuestionBankPanelProps> = ({
  dataService,
  moduleId,
  questions,
  highlightQuestionId,
  onRefresh,
  onCreateAssessmentFromBank,
}) => {
  const [rawText, setRawText] = useState('');
  const [drafts, setDrafts] = useState<ParsedQuestionDraft[]>([]);
  const [unparsed, setUnparsed] = useState<UnparsedLine[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [parsingAi, setParsingAi] = useState(false);
  const [savingDrafts, setSavingDrafts] = useState(false);

  // Bank filtering & selection for 1-click Quiz / Test setup
  const [bankSearch, setBankSearch] = useState('');
  const [bankTypeFilter, setBankTypeFilter] = useState<'ALL' | QuestionType>('ALL');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // Manual single-question creation / editing
  const [editingId, setEditingId] = useState<string | null>(null);
  const [qType, setQType] = useState<QuestionType>('MCQ');
  const [stem, setStem] = useState('');
  const [optionsText, setOptionsText] = useState('Option A\nOption B\nOption C\nOption D');
  const [correctAnswer, setCorrectAnswer] = useState('A');
  const [explanation, setExplanation] = useState('');
  const [typoTolerant, setTypoTolerant] = useState(true);
  const [points, setPoints] = useState(1);

  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    setSelectedIds([]);
  }, [moduleId]);

  useEffect(() => {
    const validIds = new Set(questions.map((q) => q.id));
    setSelectedIds((prev) => prev.filter((id) => validIds.has(id)));
  }, [questions]);

  useEffect(() => {
    if (highlightQuestionId) {
      const target = questions.find((q) => q.id === highlightQuestionId);
      if (target) {
        setEditingId(target.id);
        setQType(target.type);
        setStem(target.stem);
        setOptionsText(target.options.join('\n'));
        setCorrectAnswer(target.correctAnswer);
        setExplanation(target.explanation || '');
        setTypoTolerant(target.typoTolerant);
        setPoints(target.points);
      }
    }
  }, [highlightQuestionId, questions]);

  const handleStrictParse = () => {
    setError('');
    setNotice('');
    const res = parseQuestionText(rawText);
    setDrafts(res.questions);
    setUnparsed(res.unparsedLines);
    setWarnings(res.warnings);
  };

  const handleDocxUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setNotice('');
    try {
      const res = await dataService.parseDocxFile(file);
      setRawText(res.rawText);
      setDrafts(res.questions);
      setUnparsed(res.unparsedLines);
      setWarnings(res.warnings);
      setNotice(`Extracted ${res.questions.length} question(s) from ${file.name}. Review below before saving.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Word upload parse failed');
    } finally {
      e.target.value = '';
    }
  };

  const handleGeminiParse = async () => {
    if (!rawText.trim()) {
      setError('Paste or upload document text first before running Gemini Smart Parse.');
      return;
    }
    setError('');
    setNotice('');
    setParsingAi(true);
    try {
      const aiDrafts = await dataService.parseWithGemini(rawText);
      setDrafts(aiDrafts);
      setUnparsed([]);
      setWarnings(['AI-parsed questions loaded into review screen. Mandatory tutor review required before saving.']);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gemini parsing failed');
    } finally {
      setParsingAi(false);
    }
  };

  const handleSaveDrafts = async () => {
    if (drafts.length === 0) return;
    setSavingDrafts(true);
    setError('');
    try {
      await dataService.addQuestions(
        moduleId,
        drafts.map((d) => ({
          type: d.type,
          stem: d.stem,
          options: d.options,
          correctAnswer: d.correctAnswer,
          explanation: d.explanation,
          typoTolerant: d.typoTolerant,
          points: d.points,
        }))
      );
      setDrafts([]);
      setUnparsed([]);
      setWarnings([]);
      setRawText('');
      setNotice(`Saved ${drafts.length} reviewed question(s) to the module bank.`);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save questions');
    } finally {
      setSavingDrafts(false);
    }
  };

  const handleSaveSingle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (qType === 'MATCHING' || qType === 'IMAGE_LABEL') {
      setError('Matching and Image-labelling questions are flagged for Phase 2 (coming soon).');
      return;
    }
    setError('');
    setNotice('');
    const opts =
      qType === 'TRUE_FALSE'
        ? ['True', 'False']
        : qType === 'FILL_BLANK' || qType === 'NUMERIC'
          ? []
          : optionsText
              .split('\n')
              .map((s) => s.trim())
              .filter(Boolean);

    try {
      if (editingId) {
        await dataService.updateQuestion(editingId, {
          type: qType,
          stem,
          options: opts,
          correctAnswer,
          explanation,
          typoTolerant,
          points,
        });
        setNotice('Question updated in bank.');
        setEditingId(null);
      } else {
        await dataService.addQuestions(moduleId, [
          { type: qType, stem, options: opts, correctAnswer, explanation, typoTolerant, points },
        ]);
        setNotice('Added question to module bank.');
      }
      setStem('');
      setExplanation('');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed');
    }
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

      {/* Bulk Paste / .docx Upload / Gemini Smart Parse */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-bold text-slate-900">Import & Parse Question Set</h3>
              <p className="text-xs text-slate-500">
                Paste formatted text, upload a Word (.docx) file, or use Gemini AI for messy documents.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setRawText(SAMPLE_PASTE)}
              className="text-xs font-medium text-teal-700 hover:underline cursor-pointer"
            >
              Load Sample Syntax
            </button>
          </div>

          <textarea
            rows={8}
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
            placeholder={`Q1. Which muscle flexes the elbow?\nA) Biceps brachii\nB) Triceps brachii\nANSWER: A\nTYPE: MCQ`}
            className="w-full p-3.5 rounded-xl border border-slate-300 font-mono text-xs leading-relaxed focus:outline-none focus:ring-2 focus:ring-teal-600"
          />

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handleStrictParse}
              className="min-h-[44px] px-4 rounded-lg bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800 cursor-pointer"
            >
              Parse Text
            </button>

            <label className="inline-flex items-center gap-2 min-h-[44px] px-4 rounded-lg border border-slate-300 bg-white text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer">
              <FileUp className="w-4 h-4 text-teal-700" />
              <span>Upload .docx</span>
              <input type="file" accept=".docx" onChange={handleDocxUpload} className="hidden" />
            </label>

            <button
              type="button"
              disabled={parsingAi}
              onClick={handleGeminiParse}
              className="inline-flex items-center gap-2 min-h-[44px] px-4 rounded-lg border border-teal-700 bg-teal-50 text-sm font-semibold text-teal-900 hover:bg-teal-100 disabled:opacity-50 cursor-pointer"
            >
              <Sparkles className="w-4 h-4" />
              <span>{parsingAi ? 'Parsing with Gemini...' : 'Smart Parse with Gemini'}</span>
            </button>
          </div>

          {/* Highlighted Unparsed Lines */}
          {(unparsed.length > 0 || warnings.length > 0) && (
            <div className="p-4 rounded-xl bg-amber-50 border border-amber-300 space-y-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-amber-900">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>Unparsed Lines & Parser Warnings ({unparsed.length})</span>
              </div>
              {warnings.map((w, idx) => (
                <p key={idx} className="text-xs text-amber-900">
                  • {w}
                </p>
              ))}
              {unparsed.length > 0 && (
                <div className="space-y-1.5 max-h-40 overflow-y-auto pt-1">
                  {unparsed.map((u, idx) => (
                    <div key={idx} className="p-2 rounded bg-amber-100/80 border border-amber-300 text-xs font-mono">
                      <span className="font-bold text-amber-950">Line {u.lineNumber}:</span> {u.text}
                      <div className="text-[11px] font-sans text-amber-900 mt-0.5">Reason: {u.reason}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Manual / Edit Single Question */}
        <form onSubmit={handleSaveSingle} className="lg:col-span-5 rounded-2xl border border-slate-200 bg-white p-5 space-y-3.5">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-bold text-slate-900">
              {editingId ? 'Revise Question' : 'Add Single Question'}
            </h3>
            {editingId && (
              <button
                type="button"
                onClick={() => {
                  setEditingId(null);
                  setStem('');
                }}
                className="text-xs text-slate-500 hover:underline cursor-pointer"
              >
                Cancel Edit
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Question Type</label>
              <select
                value={qType}
                onChange={(e) => setQType(e.target.value as QuestionType)}
                className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 text-sm bg-white"
              >
                <option value="MCQ">MCQ (Single)</option>
                <option value="TRUE_FALSE">True / False</option>
                <option value="MULTI_ANSWER">Multiple Answer</option>
                <option value="FILL_BLANK">Fill in the Blank</option>
                <option value="NUMERIC">Numeric (Phase 3)</option>
                <option value="MATCHING">Matching (Phase 2 — Coming Soon)</option>
                <option value="IMAGE_LABEL">Image Labelling (Phase 2 — Coming Soon)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Points</label>
              <input
                type="number"
                min={0.5}
                step={0.5}
                value={points}
                onChange={(e) => setPoints(Number(e.target.value))}
                className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 font-mono text-sm"
              />
            </div>
          </div>

          {(qType === 'MATCHING' || qType === 'IMAGE_LABEL') && (
            <div className="p-3 rounded-lg bg-slate-100 border border-slate-300 text-xs text-slate-700">
              <strong>Phase 2 — Coming Soon:</strong> Matching pairs and interactive anatomical image-labelling pins are
              scheduled for Phase 2. Select MCQ, True/False, Multiple Answer, or Fill-in-the-Blank for active assessments.
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Question Stem</label>
            <textarea
              rows={2}
              required
              value={stem}
              onChange={(e) => setStem(e.target.value)}
              className="w-full p-2.5 rounded-lg border border-slate-300 text-sm"
            />
          </div>

          {(qType === 'MCQ' || qType === 'MULTI_ANSWER') && (
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Options (one per line, A, B, C, D)</label>
              <textarea
                rows={4}
                value={optionsText}
                onChange={(e) => setOptionsText(e.target.value)}
                className="w-full p-2.5 rounded-lg border border-slate-300 font-mono text-xs"
              />
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Correct Answer{' '}
              <span className="text-slate-400">
                ({qType === 'FILL_BLANK' ? 'pipe-separated e.g. patella | kneecap' : qType === 'MULTI_ANSWER' ? 'e.g. A,C,D' : 'e.g. A or TRUE'})
              </span>
            </label>
            <input
              type="text"
              required
              value={correctAnswer}
              onChange={(e) => setCorrectAnswer(e.target.value)}
              className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 font-mono text-sm"
            />
          </div>

          {qType === 'FILL_BLANK' && (
            <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={typoTolerant}
                onChange={(e) => setTypoTolerant(e.target.checked)}
                className="rounded border-slate-300 text-teal-700"
              />
              <span>Accept minor spelling typos (Levenshtein distance ≤ 1)</span>
            </label>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Explanation (shown during feedback)</label>
            <input
              type="text"
              value={explanation}
              onChange={(e) => setExplanation(e.target.value)}
              className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 text-sm"
            />
          </div>

          <button
            type="submit"
            className="w-full min-h-[44px] rounded-lg bg-teal-700 text-white text-sm font-semibold hover:bg-teal-800 flex items-center justify-center gap-2 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>{editingId ? 'Save Question Changes' : 'Add to Question Bank'}</span>
          </button>
        </form>
      </div>

      {/* Editable Review Screen for Parsed Drafts */}
      {drafts.length > 0 && (
        <div className="rounded-2xl border-2 border-teal-600 bg-white p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Mandatory Tutor Review ({drafts.length} Parsed Questions)
              </h3>
              <p className="text-xs text-slate-600">Inspect, edit stems or answers, then save to the module bank.</p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setDrafts([])}
                className="min-h-[40px] px-3 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 cursor-pointer"
              >
                Discard
              </button>
              <button
                type="button"
                disabled={savingDrafts}
                onClick={handleSaveDrafts}
                className="min-h-[40px] px-4 rounded-lg bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800 cursor-pointer"
              >
                {savingDrafts ? 'Saving...' : `Confirm & Save All (${drafts.length})`}
              </button>
            </div>
          </div>

          <div className="space-y-3 max-h-[420px] overflow-y-auto pr-1">
            {drafts.map((d, idx) => (
              <div key={d.tempId} className="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-teal-800 font-mono">
                    Draft #{idx + 1} · {d.type}
                  </span>
                  <button
                    type="button"
                    onClick={() => setDrafts(drafts.filter((_, i) => i !== idx))}
                    className="text-xs text-red-700 hover:underline cursor-pointer"
                  >
                    Remove
                  </button>
                </div>
                {d.warning && <p className="text-xs text-amber-800 font-medium">{d.warning}</p>}
                <input
                  type="text"
                  value={d.stem}
                  onChange={(e) => {
                    const next = [...drafts];
                    next[idx] = { ...d, stem: e.target.value };
                    setDrafts(next);
                  }}
                  className="w-full min-h-[38px] px-3 rounded-lg border border-slate-300 bg-white text-sm font-medium"
                />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div>
                    <label className="text-[11px] text-slate-500">Correct Answer</label>
                    <input
                      type="text"
                      value={d.correctAnswer}
                      onChange={(e) => {
                        const next = [...drafts];
                        next[idx] = { ...d, correctAnswer: e.target.value };
                        setDrafts(next);
                      }}
                      className="w-full min-h-[36px] px-2.5 rounded border border-slate-300 bg-white font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-slate-500">Options (comma or pipe preview)</label>
                    <input
                      type="text"
                      value={d.options.join(' | ')}
                      onChange={(e) => {
                        const next = [...drafts];
                        next[idx] = {
                          ...d,
                          options: e.target.value
                            .split('|')
                            .map((s) => s.trim())
                            .filter(Boolean),
                        };
                        setDrafts(next);
                      }}
                      className="w-full min-h-[36px] px-2.5 rounded border border-slate-300 bg-white text-xs"
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Existing Module Question Bank Table + 1-Click Quiz / Test Builder */}
      {(() => {
        const searchLower = bankSearch.trim().toLowerCase();
        const filteredQuestions = questions.filter((q) => {
          if (bankTypeFilter !== 'ALL' && q.type !== bankTypeFilter) return false;
          if (!searchLower) return true;
          return (
            q.stem.toLowerCase().includes(searchLower) ||
            q.tags.some((t) => t.toLowerCase().includes(searchLower))
          );
        });
        const activeIds =
          selectedIds.length > 0 ? selectedIds : filteredQuestions.map((q) => q.id);
        const activeMarks = questions
          .filter((q) => activeIds.includes(q.id))
          .reduce((acc, q) => acc + Number(q.points || 1), 0);

        return (
          <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 space-y-3">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div>
                  <h3 className="text-base font-semibold text-slate-900">
                    Module Question Bank ({questions.length})
                  </h3>
                  <p className="text-xs text-slate-500">
                    {selectedIds.length > 0
                      ? `${selectedIds.length} question(s) selected (${activeMarks} marks) — ready to launch a Quiz or Test.`
                      : `Select specific questions below, or create a Quiz/Test using all ${filteredQuestions.length} matching questions (${activeMarks} marks).`}
                  </p>
                </div>

                {questions.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={activeIds.length === 0}
                      onClick={() => onCreateAssessmentFromBank('quiz', activeIds)}
                      className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 rounded-lg bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800 disabled:opacity-50 cursor-pointer"
                    >
                      <ClipboardList className="w-4 h-4" />
                      <span>
                        Set Quiz ({activeIds.length} qns · {activeMarks} pts)
                      </span>
                    </button>
                    <button
                      type="button"
                      disabled={activeIds.length === 0}
                      onClick={() => onCreateAssessmentFromBank('test', activeIds)}
                      className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                    >
                      <ClipboardList className="w-4 h-4" />
                      <span>
                        Set Test ({activeIds.length} qns · {activeMarks} pts)
                      </span>
                    </button>
                  </div>
                )}
              </div>

              {questions.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <div className="relative flex-1 min-w-[200px]">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-3" />
                    <input
                      type="text"
                      value={bankSearch}
                      onChange={(e) => setBankSearch(e.target.value)}
                      placeholder="Search question text or tags..."
                      className="w-full min-h-[38px] pl-8 pr-3 rounded-lg border border-slate-300 text-xs focus:outline-none focus:ring-2 focus:ring-teal-600"
                    />
                  </div>
                  <select
                    aria-label="Filter question type"
                    value={bankTypeFilter}
                    onChange={(e) => setBankTypeFilter(e.target.value as 'ALL' | QuestionType)}
                    className="min-h-[38px] px-2.5 rounded-lg border border-slate-300 bg-white text-xs"
                  >
                    <option value="ALL">All Types</option>
                    <option value="MCQ">MCQ</option>
                    <option value="TRUE_FALSE">True / False</option>
                    <option value="MULTI_ANSWER">Multiple Answer</option>
                    <option value="FILL_BLANK">Fill in Blank</option>
                  </select>
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedIds(
                        selectedIds.length === filteredQuestions.length && filteredQuestions.length > 0
                          ? []
                          : filteredQuestions.map((q) => q.id)
                      )
                    }
                    className="min-h-[38px] px-3 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    {selectedIds.length === filteredQuestions.length && filteredQuestions.length > 0
                      ? 'Clear Selection'
                      : `Select Filtered (${filteredQuestions.length})`}
                  </button>
                </div>
              )}
            </div>

            <div className="divide-y divide-slate-100">
              {filteredQuestions.map((q, idx) => {
                const checked = selectedIds.includes(q.id);
                return (
                  <div
                    key={q.id}
                    className={`p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3 hover:bg-slate-50/70 ${
                      checked ? 'bg-teal-50/40' : ''
                    }`}
                  >
                    <label className="flex items-start gap-3 min-w-0 flex-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => {
                          if (e.target.checked) setSelectedIds([...selectedIds, q.id]);
                          else setSelectedIds(selectedIds.filter((id) => id !== q.id));
                        }}
                        className="mt-1 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                      />
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 font-mono">
                          <span className="font-semibold text-teal-800">{q.type}</span>
                          <span>·</span>
                          <span>{q.points} pt(s)</span>
                          {q.difficulty && (
                            <>
                              <span>·</span>
                              <span className="capitalize">{q.difficulty}</span>
                            </>
                          )}
                          <span>·</span>
                          <span>Ans: {q.correctAnswer}</span>
                        </div>
                        <p className="text-sm font-medium text-slate-900">
                          {idx + 1}. {q.stem}
                        </p>
                        {q.options.length > 0 && (
                          <p className="text-xs text-slate-600">
                            {q.options.map((o, i) => `${String.fromCharCode(65 + i)}) ${o}`).join(' · ')}
                          </p>
                        )}
                      </div>
                    </label>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(q.id);
                          setQType(q.type);
                          setStem(q.stem);
                          setOptionsText(q.options.join('\n'));
                          setCorrectAnswer(q.correctAnswer);
                          setExplanation(q.explanation || '');
                          setTypoTolerant(q.typoTolerant);
                          setPoints(q.points);
                        }}
                        className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-slate-600 hover:bg-slate-200/70 cursor-pointer"
                        aria-label="Edit question"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await dataService.deleteQuestion(q.id);
                          await onRefresh();
                        }}
                        className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-red-600 hover:bg-red-50 cursor-pointer"
                        aria-label="Delete question"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
              {questions.length === 0 && (
                <div className="p-8 text-center text-sm text-slate-500">No questions in this module bank yet.</div>
              )}
              {questions.length > 0 && filteredQuestions.length === 0 && (
                <div className="p-8 text-center text-sm text-slate-500">No questions match your search or type filter.</div>
              )}
            </div>
          </div>
        );
      })()}
    </div>
  );
};
