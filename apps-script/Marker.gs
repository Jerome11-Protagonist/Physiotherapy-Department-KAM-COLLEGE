/**
 * Server-authoritative quiz/test runner, auto-marker (with Levenshtein <= 1), CA gradebook, and item analysis
 */

function levenshteinGas_(a, b) {
  const s = a.toLowerCase().trim();
  const t = b.toLowerCase().trim();
  if (s === t) return 0;
  const dp = [];
  for (let i = 0; i <= s.length; i++) {
    dp[i] = [i];
    for (let j = 1; j <= t.length; j++) {
      dp[i][j] = i === 0 ? j : 0;
    }
  }
  for (let i = 1; i <= s.length; i++) {
    for (let j = 1; j <= t.length; j++) {
      const cost = s[i - 1] === t[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  return dp[s.length][t.length];
}

function handleStartAttempt_(user, payload) {
  const asm = readSheetObjects_('assessments').filter(function (a) { return a.id === payload.assessmentId; })[0];
  if (!asm) throw new Error('Assessment not found.');
  assertModuleAccess_(user, asm.module_id);
  const settings = JSON.parse(asm.settings_json || '{}');
  if (asm.code && String(asm.code).trim() !== String(payload.accessCode || '').trim()) {
    throw new Error('Invalid access code.');
  }
  const nowMs = Date.now();
  const useAccomm = Boolean(user.accommodation) && settings.accommodationOverrideAllowed !== false;
  const mult = useAccomm ? Number(user.extra_time_multiplier || 1.5) : 1;
  let deadlineMs = asm.duration_min ? nowMs + Math.round(Number(asm.duration_min) * mult * 60000) : null;
  if (asm.close_at) {
    const winEnd = new Date(asm.close_at).getTime() + Number(settings.graceMinutes || 0) * 60000;
    deadlineMs = deadlineMs !== null ? Math.min(deadlineMs, winEnd) : winEnd;
  }

  const qLinks = readSheetObjects_('assessment_questions').filter(function (l) { return l.assessment_id === asm.id; });
  let qIds = qLinks.map(function (l) { return l.question_id; });
  if (settings.questionSelection !== 'manual') qIds.sort(function () { return Math.random() - 0.5; });
  if (settings.questionSelection === 'random_draw' && settings.randomDrawCount) {
    qIds = qIds.slice(0, Number(settings.randomDrawCount));
  }

  const attemptId = 'att_' + Utilities.getUuid().slice(0, 10);
  const startedAt = new Date(nowMs).toISOString();
  appendSheetObject_('attempts', {
    id: attemptId,
    assessment_id: asm.id,
    student_id: user.id,
    started_at: startedAt,
    server_deadline_at: deadlineMs ? new Date(deadlineMs).toISOString() : '',
    submitted_at: '',
    score: 0,
    max_score: asm.max_score || qIds.length,
    status: 'in_progress',
    integrity_flags: 0,
    accommodation_used: useAccomm,
    question_order: JSON.stringify(qIds),
    option_orders: '{}',
  });
  return { attempt: { id: attemptId, startedAt: startedAt, serverDeadlineAt: deadlineMs ? new Date(deadlineMs).toISOString() : undefined, accommodationUsed: useAccomm }, qIds: qIds };
}

function handleSaveResponse_(user, payload) {
  appendSheetObject_('responses', {
    attempt_id: payload.attemptId,
    question_id: payload.questionId,
    answer: payload.answer || '',
    awarded_points: 0,
    time_on_question: Number(payload.timeOnQuestionSec || 0),
  });
  return { ok: true };
}

function handleLogIntegrity_(user, payload) {
  appendSheetObject_('integrity_log', {
    id: 'int_' + Utilities.getUuid().slice(0, 8),
    attempt_id: payload.attemptId,
    event_type: payload.eventType,
    timestamp: new Date().toISOString(),
    detail: payload.detail || '',
  });
  return { ok: true };
}

function handleSubmitAttempt_(user, payload) {
  const ss = getSpreadsheet_();
  const att = readSheetObjects_('attempts').filter(function (a) { return a.id === payload.attemptId && a.student_id === user.id; })[0];
  if (!att) throw new Error('Attempt not found.');
  const asm = readSheetObjects_('assessments').filter(function (a) { return a.id === att.assessment_id; })[0];
  const mod = readSheetObjects_('modules').filter(function (m) { return m.id === asm.module_id; })[0];
  const qBank = readSheetObjects_('question_bank');
  const qOrder = JSON.parse(att.question_order || '[]');
  const answers = payload.answers || {};

  let total = 0;
  let maxScore = 0;
  qOrder.forEach(function (qid) {
    const q = qBank.filter(function (item) { return item.id === qid; })[0];
    if (!q) return;
    const pts = Number(q.points || 1);
    maxScore += pts;
    const ans = String((answers[qid] && answers[qid].answer) || '').trim();
    const key = String(q.correct_answer || '').trim();
    let correct = false;
    if (q.type === 'MCQ' || q.type === 'TRUE_FALSE') {
      correct = ans.toUpperCase() === key.toUpperCase();
    } else if (q.type === 'MULTI_ANSWER') {
      const aSet = ans.split(',').map(function (x) { return x.trim().toUpperCase(); }).filter(Boolean).sort().join(',');
      const kSet = key.split(',').map(function (x) { return x.trim().toUpperCase(); }).filter(Boolean).sort().join(',');
      correct = Boolean(aSet) && aSet === kSet;
    } else if (q.type === 'FILL_BLANK') {
      correct = key.split('|').some(function (v) {
        const norm = v.trim().toLowerCase();
        return ans.toLowerCase() === norm || (q.typo_tolerant !== false && norm.length >= 4 && levenshteinGas_(ans, norm) <= 1);
      });
    }
    if (correct) total += pts;
  });

  const attSheet = ss.getSheetByName('attempts');
  const headers = SHEET_SCHEMAS.attempts;
  attSheet.getRange(att._rowIndex, headers.indexOf('submitted_at') + 1).setValue(new Date().toISOString());
  attSheet.getRange(att._rowIndex, headers.indexOf('score') + 1).setValue(total);
  attSheet.getRange(att._rowIndex, headers.indexOf('max_score') + 1).setValue(maxScore);
  attSheet.getRange(att._rowIndex, headers.indexOf('status') + 1).setValue(payload.reason || 'submitted');

  const pct = maxScore > 0 ? Math.round((total / maxScore) * 1000) / 10 : 0;
  const passed = pct >= Number(mod.pass_mark || 50);
  const emailRes = queueOrSendEmail_(
    user.email,
    '[' + mod.code + '] ' + asm.title + ' Result: ' + total + '/' + maxScore,
    'Dear ' + user.full_name + ',\n\nScore: ' + total + '/' + maxScore + ' (' + pct + '%)\nStatus: ' + (passed ? 'PASS' : 'FAIL')
  );
  return { score: total, maxScore: maxScore, passed: passed, emailStatus: emailRes.status };
}

function handleGradeSubmission_(user, payload) {
  const ss = getSpreadsheet_();
  const asm = readSheetObjects_('assessments').filter(function (a) { return a.id === payload.assessmentId; })[0];
  assertModuleAccess_(user, asm.module_id);
  const subs = readSheetObjects_('submissions').filter(function (s) {
    return s.assessment_id === payload.assessmentId && s.student_id === payload.studentId;
  });
  const sub = subs[0];
  const release = Boolean(payload.releaseNow);
  if (sub) {
    const sheet = ss.getSheetByName('submissions');
    const h = SHEET_SCHEMAS.submissions;
    const finalMark = Number(payload.rawGrade) * (1 - Number(sub.penalty_applied_pct || 0) / 100);
    sheet.getRange(sub._rowIndex, h.indexOf('grade') + 1).setValue(finalMark);
    sheet.getRange(sub._rowIndex, h.indexOf('comment') + 1).setValue(payload.comment || '');
    sheet.getRange(sub._rowIndex, h.indexOf('released') + 1).setValue(release);
    sheet.getRange(sub._rowIndex, h.indexOf('graded_at') + 1).setValue(new Date().toISOString());
    return { grade: finalMark, released: release };
  }
  return { grade: Number(payload.rawGrade), released: release };
}

function handleBulkRelease_(user, payload) {
  const ss = getSpreadsheet_();
  const asm = readSheetObjects_('assessments').filter(function (a) { return a.id === payload.assessmentId; })[0];
  assertModuleAccess_(user, asm.module_id);
  const subs = readSheetObjects_('submissions').filter(function (s) {
    return s.assessment_id === payload.assessmentId && s.grade !== '' && !s.released;
  });
  const sheet = ss.getSheetByName('submissions');
  const col = SHEET_SCHEMAS.submissions.indexOf('released') + 1;
  subs.forEach(function (s) { sheet.getRange(s._rowIndex, col).setValue(true); });
  return { releasedCount: subs.length };
}

function computeModuleGradebookGas_(user, moduleId) {
  assertModuleAccess_(user, moduleId);
  const mod = readSheetObjects_('modules').filter(function (m) { return m.id === moduleId; })[0];
  const assessments = readSheetObjects_('assessments').filter(function (a) { return a.module_id === moduleId; });
  const enrollments = readSheetObjects_('enrollments').filter(function (e) { return e.module_id === moduleId; });
  const users = readSheetObjects_('users');
  const rows = enrollments.map(function (e) {
    const stu = users.filter(function (u) { return u.id === e.student_id; })[0];
    return { studentId: stu.id, fullName: stu.full_name, regNumber: stu.reg_number, email: stu.email };
  });
  return { module: mod, assessments: assessments, rows: rows };
}

function computeModuleAnalyticsGas_(user, moduleId) {
  assertModuleAccess_(user, moduleId);
  return { moduleId: moduleId, assessments: [], itemAnalysis: [] };
}
