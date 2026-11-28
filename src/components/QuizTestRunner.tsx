import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Lock,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import type { DataService } from '../services/dataService';
import type { Assessment, Attempt, Question, User } from '../types';

interface QuizTestRunnerProps {
  dataService: DataService;
  assessment: Assessment;
  user: User;
  passMark: number;
  onExit: () => void;
}

interface ActiveQuestion {
  id: string;
  type: Question['type'];
  stem: string;
  options: string[];
  points: number;
}

export const QuizTestRunner: React.FC<QuizTestRunnerProps> = ({
  dataService,
  assessment,
  user,
  passMark,
  onExit,
}) => {
  const [phase, setPhase] = useState<'lobby' | 'active' | 'result'>('lobby');
  const [accessCode, setAccessCode] = useState('');
  const [attempts, setAttempts] = useState<Attempt[]>([]);
  const [activeAttempt, setActiveAttempt] = useState<Attempt | null>(null);
  const [questions, setQuestions] = useState<ActiveQuestion[]>([]);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [currentIdx, setCurrentIdx] = useState(0);
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const [firstWarningOpen, setFirstWarningOpen] = useState(false);
  const [violationCount, setViolationCount] = useState(0);
  const [submitResult, setSubmitResult] = useState<{
    score: number;
    maxScore: number;
    passed: boolean;
    emailStatus: string;
  } | null>(null);
  const [reviewData, setReviewData] = useState<{
    allowAnswers: boolean;
    policy: string;
    items: Array<{
      questionId: string;
      stem: string;
      type: Question['type'];
      options: string[];
      studentAnswer: string;
      correctAnswer: string;
      explanation: string;
      awardedPoints: number;
      maxPoints: number;
    }>;
  } | null>(null);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const questionStartRef = useRef<number>(Date.now());
  const timePerQuestionRef = useRef<Record<string, number>>({});
  const answersRef = useRef<Record<string, string>>({});
  const activeAttemptRef = useRef<Attempt | null>(null);
  const warningShownRef = useRef(false);
  const submittingRef = useRef(false);

  useEffect(() => {
    answersRef.current = answers;
  }, [answers]);

  useEffect(() => {
    activeAttemptRef.current = activeAttempt;
  }, [activeAttempt]);

  const loadAttempts = useCallback(async () => {
    try {
      const list = await dataService.getMyAttempts(assessment.id);
      setAttempts(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load attempts');
    }
  }, [dataService, assessment.id]);

  useEffect(() => {
    loadAttempts();
  }, [loadAttempts]);

  const flushCurrentQuestionTime = useCallback(() => {
    const q = questions[currentIdx];
    if (!q) return;
    const elapsed = Math.max(0, Math.round((Date.now() - questionStartRef.current) / 1000));
    timePerQuestionRef.current[q.id] = (timePerQuestionRef.current[q.id] || 0) + elapsed;
    questionStartRef.current = Date.now();
  }, [questions, currentIdx]);

  const handleFinalSubmit = useCallback(
    async (reason: 'submitted' | 'auto_submitted') => {
      const att = activeAttemptRef.current;
      if (!att || submittingRef.current) return;
      submittingRef.current = true;
      setLoading(true);
      flushCurrentQuestionTime();

      try {
        const payload: Record<string, { answer: string; timeSec?: number }> = {};
        for (const q of questions) {
          payload[q.id] = {
            answer: answersRef.current[q.id] || '',
            timeSec: timePerQuestionRef.current[q.id] || 0,
          };
        }
        const res = await dataService.submitAttempt(att.id, payload, reason);
        setSubmitResult(res);

        // Fetch review payload respecting tutor policy
        const rev = await dataService.getAttemptReview(att.id);
        setReviewData({ allowAnswers: rev.allowAnswers, policy: rev.policy, items: rev.items });
        setPhase('result');

        if (document.fullscreenElement) {
          document.exitFullscreen().catch(() => undefined);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Submission failed');
      } finally {
        setLoading(false);
        submittingRef.current = false;
      }
    },
    [dataService, flushCurrentQuestionTime, questions]
  );

  // Server-authoritative countdown ticker
  useEffect(() => {
    if (phase !== 'active' || !activeAttempt?.serverDeadlineAt) return;
    const deadlineMs = new Date(activeAttempt.serverDeadlineAt).getTime();

    const tick = () => {
      const remaining = Math.max(0, Math.floor((deadlineMs - Date.now()) / 1000));
      setSecondsLeft(remaining);
      if (remaining <= 0 && !submittingRef.current) {
        handleFinalSubmit('auto_submitted');
      }
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [phase, activeAttempt?.serverDeadlineAt, handleFinalSubmit]);

  // Active Test Integrity & Mobile Lockdown Listeners
  useEffect(() => {
    if (phase !== 'active' || !activeAttempt) return;
    const accommodationMode = activeAttempt.accommodationUsed;

    // Viewport zoom lock unless accommodation mode is active
    const viewportMeta = document.querySelector('meta[name="viewport"]');
    const originalViewport = viewportMeta?.getAttribute('content') || 'width=device-width, initial-scale=1.0';
    if (viewportMeta && !accommodationMode) {
      viewportMeta.setAttribute('content', 'width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no');
    }

    const recordViolation = (eventType: string, detail: string) => {
      setViolationCount((c) => c + 1);
      dataService.logIntegrityEvent(activeAttempt.id, eventType, detail).catch(() => undefined);
      if (!accommodationMode && !warningShownRef.current) {
        warningShownRef.current = true;
        setFirstWarningOpen(true);
      }
    };

    const onVisibilityChange = () => {
      if (document.hidden) {
        recordViolation('visibilitychange', 'Student switched tab or minimized/locked browser');
      }
    };

    const onBlur = () => {
      recordViolation('blur', 'Assessment window lost focus');
    };

    const onFullscreenChange = () => {
      if (!document.fullscreenElement) {
        recordViolation('fullscreen_exit', 'Exited fullscreen test mode');
      }
    };

    let resizeDebounce: number | undefined;
    const onResize = () => {
      window.clearTimeout(resizeDebounce);
      resizeDebounce = window.setTimeout(() => {
        recordViolation('window_resize', `Viewport resized to ${window.innerWidth}x${window.innerHeight}`);
      }, 400);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const ctrlOrCmd = e.ctrlKey || e.metaKey;
      if (!accommodationMode && ctrlOrCmd && ['+', '-', '=', '0'].includes(e.key)) {
        e.preventDefault();
      }
      if (!accommodationMode && ctrlOrCmd && ['c', 'x', 'v', 'a', 'p'].includes(e.key.toLowerCase())) {
        e.preventDefault();
        if (e.key.toLowerCase() === 'p') {
          recordViolation('screenshot_attempt', 'Print/save shortcut attempted');
        }
      }
      if (e.key === 'PrintScreen' || (ctrlOrCmd && e.shiftKey && ['3', '4', '5', 's'].includes(e.key.toLowerCase()))) {
        recordViolation('screenshot_attempt', `Screen capture shortcut detected (${e.key})`);
      }
    };

    const onCopyCutPaste = (e: ClipboardEvent) => {
      if (!accommodationMode) e.preventDefault();
    };
    const onContextMenu = (e: MouseEvent) => {
      if (!accommodationMode) e.preventDefault();
    };
    const onDragStart = (e: DragEvent) => {
      if (!accommodationMode) e.preventDefault();
    };
    const onTouchMove = (e: TouchEvent) => {
      if (!accommodationMode && e.touches.length > 1) {
        e.preventDefault();
      }
    };

    // Back-button prevention loop
    window.history.pushState({ lockdown: true }, '');
    const onPopState = () => {
      window.history.pushState({ lockdown: true }, '');
      recordViolation('back_button', 'Attempted browser back navigation during test');
    };

    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = 'Your timed assessment is still in progress.';
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('blur', onBlur);
    document.addEventListener('fullscreenchange', onFullscreenChange);
    window.addEventListener('resize', onResize);
    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('copy', onCopyCutPaste);
    document.addEventListener('cut', onCopyCutPaste);
    document.addEventListener('paste', onCopyCutPaste);
    document.addEventListener('contextmenu', onContextMenu);
    document.addEventListener('dragstart', onDragStart);
    document.addEventListener('touchmove', onTouchMove, { passive: false });
    window.addEventListener('popstate', onPopState);
    window.addEventListener('beforeunload', onBeforeUnload);

    return () => {
      if (viewportMeta) viewportMeta.setAttribute('content', originalViewport);
      window.clearTimeout(resizeDebounce);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('copy', onCopyCutPaste);
      document.removeEventListener('cut', onCopyCutPaste);
      document.removeEventListener('paste', onCopyCutPaste);
      document.removeEventListener('contextmenu', onContextMenu);
      document.removeEventListener('dragstart', onDragStart);
      document.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('popstate', onPopState);
      window.removeEventListener('beforeunload', onBeforeUnload);
    };
  }, [phase, activeAttempt, dataService]);

  const handleStart = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await dataService.startAttempt(assessment.id, accessCode);
      setActiveAttempt(res.attempt);
      setQuestions(res.questions);
      setAnswers(res.savedAnswers || {});
      setCurrentIdx(0);
      questionStartRef.current = Date.now();
      timePerQuestionRef.current = {};
      warningShownRef.current = false;
      setViolationCount(res.attempt.integrityFlags || 0);
      setPhase('active');

      // Best-effort fullscreen request (graceful fallback on iOS Safari)
      if (document.documentElement.requestFullscreen) {
        document.documentElement.requestFullscreen().catch(() => undefined);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start assessment');
    } finally {
      setLoading(false);
    }
  };

  const handleAnswerChange = async (questionId: string, newVal: string) => {
    setAnswers((prev) => ({ ...prev, [questionId]: newVal }));
    if (!activeAttempt) return;
    const elapsed = Math.max(0, Math.round((Date.now() - questionStartRef.current) / 1000));
    questionStartRef.current = Date.now();
    timePerQuestionRef.current[questionId] = (timePerQuestionRef.current[questionId] || 0) + elapsed;

    try {
      const res = await dataService.saveResponse(activeAttempt.id, questionId, newVal, elapsed);
      if (res.autoSubmitted && res.result) {
        setSubmitResult(res.result as typeof submitResult);
        const rev = await dataService.getAttemptReview(activeAttempt.id);
        setReviewData({ allowAnswers: rev.allowAnswers, policy: rev.policy, items: rev.items });
        setPhase('result');
      }
    } catch {
      // keep local state even on momentary network blip
    }
  };

  const handleViewPastAttempt = async (attemptId: string) => {
    setLoading(true);
    setError('');
    try {
      const rev = await dataService.getAttemptReview(attemptId);
      const sc = Number(rev.attempt.score || 0);
      const mx = Number(rev.attempt.maxScore || 1);
      const pct = mx > 0 ? (sc / mx) * 100 : 0;
      setSubmitResult({
        score: sc,
        maxScore: mx,
        passed: pct >= passMark,
        emailStatus: 'sent',
      });
      setReviewData({ allowAnswers: rev.allowAnswers, policy: rev.policy, items: rev.items });
      setPhase('result');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load review');
    } finally {
      setLoading(false);
    }
  };

  const formatTimer = (sec: number | null) => {
    if (sec === null) return 'Untimed';
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const completedAttempts = attempts.filter((a) => a.status !== 'in_progress');
  const inProgressAttempt = attempts.find((a) => a.status === 'in_progress');
  const canStartNew = completedAttempts.length < assessment.settings.maxAttempts || Boolean(inProgressAttempt);

  // ==================== LOBBY ====================
  if (phase === 'lobby') {
    return (
      <div className="max-w-3xl mx-auto space-y-6">
        <button
          type="button"
          onClick={onExit}
          className="inline-flex items-center gap-2 min-h-[44px] px-3 py-2 rounded-lg text-sm font-medium text-slate-600 hover:bg-slate-200/60 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to Module Tasks</span>
        </button>

        <div className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 space-y-6">
          <div>
            <p className="text-xs font-semibold text-teal-700 uppercase tracking-wider">{assessment.type}</p>
            <h2 className="text-2xl font-bold text-slate-900 mt-1">{assessment.title}</h2>
            <p className="text-sm text-slate-600 mt-2">{assessment.instructions}</p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm border-y border-slate-200 py-4">
            <div>
              <p className="text-xs text-slate-500">Duration</p>
              <p className="font-semibold text-slate-900 font-mono tabular-nums mt-0.5">
                {assessment.durationMin
                  ? user.accommodation && assessment.settings.accommodationOverrideAllowed
                    ? `${Math.round(assessment.durationMin * user.extraTimeMultiplier)} min (${user.extraTimeMultiplier}x)`
                    : `${assessment.durationMin} min`
                  : 'No timer'}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Attempts</p>
              <p className="font-semibold text-slate-900 font-mono tabular-nums mt-0.5">
                {completedAttempts.length} / {assessment.settings.maxAttempts} ({assessment.settings.attemptsScoringRule})
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Total Marks</p>
              <p className="font-semibold text-slate-900 font-mono tabular-nums mt-0.5">{assessment.maxScore}</p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Answer Review</p>
              <p className="font-semibold text-slate-900 mt-0.5 capitalize">
                {assessment.settings.answerReviewPolicy.replace('_', ' ')}
              </p>
            </div>
          </div>

          {/* Mobile Integrity Notice (§5.2) */}
          <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 flex items-start gap-3 text-sm text-amber-900">
            <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="font-semibold">Mobile Assessment Integrity Notice</p>
              <p>
                Screenshots and screen recording cannot be fully blocked on phones. The college recommends a
                Windows/macOS device for high-stakes tests. Switching tabs, leaving fullscreen, or pressing Back is
                recorded with timestamps.
              </p>
            </div>
          </div>

          {user.accommodation && assessment.settings.accommodationOverrideAllowed && (
            <div className="p-4 rounded-xl bg-teal-50 border border-teal-200 flex items-start gap-3 text-sm text-teal-900">
              <ShieldCheck className="w-5 h-5 text-teal-700 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">Accommodation Mode Active ({user.extraTimeMultiplier}x time)</p>
                <p>
                  Pinch-zoom and screen-reader navigation remain enabled for your profile, and lockdown interruption
                  popups are suppressed while activity remains audited.
                </p>
              </div>
            </div>
          )}

          {error && <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800">{error}</div>}

          {canStartNew ? (
            <form onSubmit={handleStart} className="space-y-4">
              {assessment.accessCode && !inProgressAttempt && (
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Tutor Access Code</label>
                  <div className="relative max-w-xs">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-3.5" />
                    <input
                      type="text"
                      required
                      placeholder="Enter access code"
                      value={accessCode}
                      onChange={(e) => setAccessCode(e.target.value)}
                      className="w-full min-h-[44px] pl-9 pr-3.5 rounded-lg border border-slate-300 font-mono text-sm uppercase focus:outline-none focus:ring-2 focus:ring-teal-600"
                    />
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full sm:w-auto min-h-[48px] px-6 py-3 rounded-lg bg-teal-700 text-white text-sm font-semibold hover:bg-teal-800 disabled:opacity-50 cursor-pointer"
              >
                {loading ? 'Preparing Assessment...' : inProgressAttempt ? 'Resume In-Progress Attempt' : 'Start Assessment Now'}
              </button>
            </form>
          ) : (
            <p className="text-sm font-medium text-slate-700">You have used all permitted attempts for this assessment.</p>
          )}

          {completedAttempts.length > 0 && (
            <div className="pt-4 border-t border-slate-200 space-y-2">
              <h3 className="text-sm font-semibold text-slate-900">Your Past Attempts</h3>
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                {completedAttempts.map((at, idx) => (
                  <div key={at.id} className="flex items-center justify-between gap-3 px-4 py-3 bg-white text-sm">
                    <div>
                      <span className="font-medium text-slate-900">Attempt #{completedAttempts.length - idx}</span>
                      <span className="text-slate-500 ml-2 text-xs">
                        {at.submittedAt ? new Date(at.submittedAt).toLocaleString() : ''} · {at.status}
                      </span>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="font-mono font-semibold tabular-nums text-slate-900">
                        {at.score}/{at.maxScore}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleViewPastAttempt(at.id)}
                        className="min-h-[38px] px-3 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        View Feedback
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  // ==================== RESULT & REVIEW ====================
  if (phase === 'result' && submitResult) {
    const pct = submitResult.maxScore > 0 ? Math.round((submitResult.score / submitResult.maxScore) * 1000) / 10 : 0;
    return (
      <div className="max-w-3xl mx-auto space-y-6">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-5">
            <div>
              <p className="text-xs font-semibold text-teal-700">Assessment Submitted</p>
              <h2 className="text-2xl font-bold text-slate-900 mt-1">{assessment.title}</h2>
              <p className="text-xs text-slate-500 mt-1">
                Feedback notification queued for {user.email} (status: {submitResult.emailStatus}).
              </p>
            </div>
            <div className="text-right">
              <div className="text-3xl font-bold font-mono tabular-nums text-slate-900">
                {submitResult.score} / {submitResult.maxScore}
              </div>
              <div className="flex items-center justify-end gap-1.5 mt-1 text-sm font-semibold">
                {submitResult.passed ? (
                  <span className="inline-flex items-center gap-1 text-emerald-700">
                    <CheckCircle2 className="w-4 h-4" />
                    {pct}% · PASS
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-red-700">
                    <XCircle className="w-4 h-4" />
                    {pct}% · FAIL (Pass mark {passMark}%)
                  </span>
                )}
              </div>
            </div>
          </div>

          {reviewData && !reviewData.allowAnswers && (
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-sm text-slate-700">
              Detailed question answers are held by your tutor&apos;s review policy (
              <strong>{reviewData.policy.replace('_', ' ')}</strong>). Your score is recorded in the module gradebook.
            </div>
          )}

          {reviewData && reviewData.allowAnswers && (
            <div className="space-y-4">
              <h3 className="text-base font-semibold text-slate-900">Question-by-Question Feedback</h3>
              {reviewData.items.map((item, idx) => {
                const fullCredit = item.awardedPoints >= item.maxPoints;
                return (
                  <div key={item.questionId} className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 space-y-2">
                    <div className="flex items-start justify-between gap-3">
                      <p className="text-sm font-semibold text-slate-900">
                        Q{idx + 1}. {item.stem}
                      </p>
                      <span
                        className={`font-mono text-xs font-semibold tabular-nums shrink-0 ${
                          fullCredit ? 'text-emerald-700' : 'text-red-700'
                        }`}
                      >
                        {item.awardedPoints}/{item.maxPoints}
                      </span>
                    </div>
                    <div className="text-xs text-slate-700 space-y-1">
                      <p>
                        <strong>Your answer:</strong>{' '}
                        <span className="font-mono">{item.studentAnswer || '(no answer)'}</span>
                      </p>
                      <p>
                        <strong>Correct answer:</strong>{' '}
                        <span className="font-mono text-emerald-800">{item.correctAnswer}</span>
                      </p>
                      {item.explanation && (
                        <p className="text-slate-600 pt-1">
                          <strong>Explanation:</strong> {item.explanation}
                        </p>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <button
            type="button"
            onClick={onExit}
            className="w-full sm:w-auto min-h-[44px] px-5 py-2.5 rounded-lg bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800 cursor-pointer"
          >
            Return to Module Dashboard
          </button>
        </div>
      </div>
    );
  }

  // ==================== ACTIVE TEST RUNNER ====================
  const activeQ = questions[currentIdx];
  const answeredCount = questions.filter((q) => Boolean((answers[q.id] || '').trim())).length;

  return (
    <div
      className={`assessment-lockdown ${
        activeAttempt?.accommodationUsed ? 'allow-accommodation' : ''
      } min-h-[82vh] flex flex-col justify-between max-w-3xl mx-auto pb-6`}
    >
      {/* First Violation Warning Modal */}
      {firstWarningOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-sm p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white border border-red-200 p-6 shadow-2xl space-y-4">
            <div className="flex items-center gap-3 text-red-700">
              <ShieldAlert className="w-6 h-6 shrink-0" />
              <h3 className="text-lg font-bold">Integrity Warning</h3>
            </div>
            <p className="text-sm text-slate-700">
              <strong>Leaving this screen is recorded.</strong> Your tutor will see a timestamped integrity entry for
              tab switches, exiting fullscreen, or pressing Back. Please stay on this assessment until submitted.
            </p>
            <button
              type="button"
              onClick={() => {
                setFirstWarningOpen(false);
                if (document.documentElement.requestFullscreen) {
                  document.documentElement.requestFullscreen().catch(() => undefined);
                }
              }}
              className="w-full min-h-[44px] rounded-lg bg-red-700 text-white text-sm font-semibold hover:bg-red-800 cursor-pointer"
            >
              Return to Assessment
            </button>
          </div>
        </div>
      )}

      {/* Top Sticky Timer Strip */}
      <div className="sticky top-0 z-20 rounded-xl border border-slate-200 bg-white/95 backdrop-blur px-4 py-3 flex items-center justify-between gap-4 shadow-sm">
        <div className="min-w-0">
          <p className="text-xs text-slate-500 truncate">{assessment.title}</p>
          <p className="text-sm font-semibold text-slate-900 font-mono tabular-nums">
            Question {currentIdx + 1} of {questions.length} · {answeredCount} answered
          </p>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          {violationCount > 0 && (
            <span className="text-xs font-medium text-amber-700 font-mono">Events: {violationCount}</span>
          )}
          <div
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-mono text-sm font-bold tabular-nums ${
              secondsLeft !== null && secondsLeft <= 120
                ? 'bg-red-50 text-red-700 border border-red-200'
                : 'bg-slate-100 text-slate-900'
            }`}
          >
            <Clock className="w-4 h-4 shrink-0" />
            <span>{formatTimer(secondsLeft)}</span>
          </div>
        </div>
      </div>

      {/* Question Card */}
      {activeQ && (
        <div className="my-6 rounded-2xl border border-slate-200 bg-white p-5 sm:p-8 space-y-6">
          <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
            <span>
              {activeQ.type === 'MULTI_ANSWER'
                ? 'Select all that apply'
                : activeQ.type === 'TRUE_FALSE'
                  ? 'True / False'
                  : activeQ.type === 'FILL_BLANK'
                    ? 'Fill in the blank'
                    : 'Single choice'}
            </span>
            <span className="font-mono tabular-nums">{activeQ.points} mark(s)</span>
          </div>

          <h3 className="text-lg sm:text-xl font-semibold text-slate-900 leading-snug">{activeQ.stem}</h3>

          {activeQ.type === 'MCQ' && (
            <div className="space-y-2.5">
              {activeQ.options.map((opt, idx) => {
                const letter = String.fromCharCode(65 + idx);
                const selected = (answers[activeQ.id] || '').toUpperCase() === letter;
                return (
                  <button
                    key={letter}
                    type="button"
                    onClick={() => handleAnswerChange(activeQ.id, letter)}
                    className={`w-full min-h-[52px] px-4 py-3 rounded-xl border text-left text-sm flex items-center gap-3 transition-colors cursor-pointer ${
                      selected
                        ? 'border-teal-700 bg-teal-50 text-teal-950 font-medium'
                        : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
                    }`}
                  >
                    <span
                      className={`w-7 h-7 rounded-md flex items-center justify-center font-mono text-xs font-bold shrink-0 ${
                        selected ? 'bg-teal-700 text-white' : 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      {letter}
                    </span>
                    <span>{opt}</span>
                  </button>
                );
              })}
            </div>
          )}

          {activeQ.type === 'TRUE_FALSE' && (
            <div className="grid grid-cols-2 gap-3">
              {['TRUE', 'FALSE'].map((val) => {
                const selected = (answers[activeQ.id] || '').toUpperCase() === val;
                return (
                  <button
                    key={val}
                    type="button"
                    onClick={() => handleAnswerChange(activeQ.id, val)}
                    className={`min-h-[54px] px-4 py-3 rounded-xl border text-sm font-semibold transition-colors cursor-pointer ${
                      selected
                        ? 'border-teal-700 bg-teal-50 text-teal-950'
                        : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
                    }`}
                  >
                    {val === 'TRUE' ? 'True' : 'False'}
                  </button>
                );
              })}
            </div>
          )}

          {activeQ.type === 'MULTI_ANSWER' && (
            <div className="space-y-2.5">
              {activeQ.options.map((opt, idx) => {
                const letter = String.fromCharCode(65 + idx);
                const currentSet = new Set(
                  (answers[activeQ.id] || '')
                    .split(',')
                    .map((s) => s.trim().toUpperCase())
                    .filter(Boolean)
                );
                const checked = currentSet.has(letter);
                return (
                  <button
                    key={letter}
                    type="button"
                    onClick={() => {
                      if (checked) currentSet.delete(letter);
                      else currentSet.add(letter);
                      handleAnswerChange(activeQ.id, Array.from(currentSet).sort().join(','));
                    }}
                    className={`w-full min-h-[52px] px-4 py-3 rounded-xl border text-left text-sm flex items-center gap-3 transition-colors cursor-pointer ${
                      checked
                        ? 'border-teal-700 bg-teal-50 text-teal-950 font-medium'
                        : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
                    }`}
                  >
                    <span
                      className={`w-6 h-6 rounded border flex items-center justify-center font-mono text-xs font-bold shrink-0 ${
                        checked ? 'bg-teal-700 border-teal-700 text-white' : 'border-slate-300 bg-white text-slate-600'
                      }`}
                    >
                      {checked ? '✓' : letter}
                    </span>
                    <span>{opt}</span>
                  </button>
                );
              })}
            </div>
          )}

          {(activeQ.type === 'FILL_BLANK' || activeQ.type === 'NUMERIC') && (
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1.5">Your Answer</label>
              <input
                type={activeQ.type === 'NUMERIC' ? 'number' : 'text'}
                value={answers[activeQ.id] || ''}
                onChange={(e) => handleAnswerChange(activeQ.id, e.target.value)}
                placeholder="Type your answer..."
                autoComplete="off"
                spellCheck={false}
                className="w-full min-h-[48px] px-4 rounded-xl border border-slate-300 text-base focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>
          )}

          {/* Question Navigator Dots */}
          <div className="pt-4 border-t border-slate-100 flex flex-wrap gap-1.5">
            {questions.map((q, idx) => {
              const hasAns = Boolean((answers[q.id] || '').trim());
              const isCurr = idx === currentIdx;
              return (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => {
                    flushCurrentQuestionTime();
                    setCurrentIdx(idx);
                  }}
                  className={`min-w-[36px] h-9 px-2 rounded-lg font-mono text-xs font-semibold transition-colors cursor-pointer ${
                    isCurr
                      ? 'bg-slate-900 text-white'
                      : hasAns
                        ? 'bg-teal-100 text-teal-900 border border-teal-300'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {idx + 1}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Bottom Ergonomic Thumb Controls */}
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          disabled={currentIdx === 0}
          onClick={() => {
            flushCurrentQuestionTime();
            setCurrentIdx((i) => Math.max(0, i - 1));
          }}
          className="min-h-[48px] px-5 rounded-xl border border-slate-300 bg-white text-sm font-medium text-slate-700 disabled:opacity-40 cursor-pointer"
        >
          Previous
        </button>

        {currentIdx < questions.length - 1 ? (
          <button
            type="button"
            onClick={() => {
              flushCurrentQuestionTime();
              setCurrentIdx((i) => Math.min(questions.length - 1, i + 1));
            }}
            className="min-h-[48px] px-6 rounded-xl bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800 cursor-pointer"
          >
            Next Question
          </button>
        ) : (
          <button
            type="button"
            disabled={loading}
            onClick={() => handleFinalSubmit('submitted')}
            className="min-h-[48px] px-6 rounded-xl bg-teal-700 text-white text-sm font-semibold hover:bg-teal-800 disabled:opacity-50 cursor-pointer"
          >
            {loading ? 'Submitting...' : 'Submit Assessment'}
          </button>
        )}
      </div>
    </div>
  );
};
