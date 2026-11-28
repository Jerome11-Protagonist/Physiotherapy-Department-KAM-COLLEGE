import { GoogleGenAI, Type } from '@google/genai';
import fs from 'node:fs';
import path from 'node:path';
import { db, DB_PATH, BACKUPS_ROOT, makeId } from './db.ts';
import { getSetting } from './auth.ts';
import { gradeQuestionResponse } from '../src/utils/parser.ts';
import type {
  Assessment,
  AssessmentSettings,
  CAWeights,
  GradebookAssessmentScore,
  GradebookRow,
  ItemAnalysisEntry,
  ModuleAnalytics,
  ParsedQuestionDraft,
  Question,
} from '../src/types.ts';

export function queueEmail(recipientEmail: string, subject: string, body: string): { status: string; id: string } {
  const limit = Number(getSetting('dailyEmailQuotaLimit', '100')) || 100;
  const todayPrefix = new Date().toISOString().slice(0, 10);
  const countRow = db
    .prepare("SELECT COUNT(*) as cnt FROM email_queue WHERE status = 'sent' AND created_at LIKE ?")
    .get(`${todayPrefix}%`) as { cnt: number };

  const id = makeId('eml');
  const now = new Date().toISOString();

  if (countRow.cnt >= limit) {
    db.prepare(
      'INSERT INTO email_queue (id, recipient_email, subject, body, status, created_at, error) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).run(
      id,
      recipientEmail,
      subject,
      body,
      'quota_deferred',
      now,
      `Daily quota (${limit}/day) reached; queued for next batch window.`
    );
    return { status: 'quota_deferred', id };
  }

  // Local mode records email immediately as sent in the department outbox log
  db.prepare(
    'INSERT INTO email_queue (id, recipient_email, subject, body, status, created_at, sent_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).run(id, recipientEmail, subject, body, 'sent', now, now);
  return { status: 'sent', id };
}

export function createNotification(
  userId: string,
  type: 'task' | 'reminder' | 'grade' | 'announcement' | 'system',
  title: string,
  message: string
): void {
  db.prepare(
    'INSERT INTO notifications (id, user_id, type, title, message, read, created_at) VALUES (?, ?, ?, ?, ?, 0, ?)'
  ).run(makeId('ntf'), userId, type, title, message, new Date().toISOString());
}

export function createBackupSnapshot(triggerType: 'manual' | 'daily_auto'): {
  id: string;
  filename: string;
  sizeBytes: number;
  createdAt: string;
} {
  const now = new Date();
  const stamp = now.toISOString().replace(/[:.]/g, '-');
  const filename = `physio_ca_backup_${stamp}.sqlite`;
  const destPath = path.join(BACKUPS_ROOT, filename);
  fs.copyFileSync(DB_PATH, destPath);
  const stats = fs.statSync(destPath);
  const id = makeId('bak');
  db.prepare('INSERT INTO backups (id, filename, created_at, size_bytes, trigger_type) VALUES (?, ?, ?, ?, ?)').run(
    id,
    filename,
    now.toISOString(),
    stats.size,
    triggerType
  );
  return { id, filename, sizeBytes: stats.size, createdAt: now.toISOString() };
}

export async function parseWithGemini(rawText: string): Promise<ParsedQuestionDraft[]> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in server secrets.');
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: `Extract physiotherapy assessment questions from the messy text below. Normalize each into MCQ, TRUE_FALSE, MULTI_ANSWER, or FILL_BLANK.\n\nRules:\n- For MCQ: options array of strings, correctAnswer is single letter A/B/C/D.\n- For TRUE_FALSE: options ["True","False"], correctAnswer is TRUE or FALSE.\n- For MULTI_ANSWER: options array, correctAnswer is comma-separated letters like "A,C".\n- For FILL_BLANK: options [], correctAnswer is accepted answer(s) separated by " | ".\n\nTEXT:\n${rawText.slice(0, 24000)}`,
    config: {
      systemInstruction:
        'You are an academic assessment parser for an Ordinary Diploma Physiotherapy department. Preserve exact clinical accuracy.',
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            type: { type: Type.STRING, description: 'MCQ, TRUE_FALSE, MULTI_ANSWER, or FILL_BLANK' },
            stem: { type: Type.STRING },
            options: { type: Type.ARRAY, items: { type: Type.STRING } },
            correctAnswer: { type: Type.STRING },
            explanation: { type: Type.STRING },
            points: { type: Type.NUMBER },
          },
          required: ['type', 'stem', 'options', 'correctAnswer'],
        },
      },
    },
  });

  const parsed = JSON.parse((response.text ?? '[]').trim()) as Array<{
    type: string;
    stem: string;
    options?: string[];
    correctAnswer: string;
    explanation?: string;
    points?: number;
  }>;

  return parsed.map((item, idx) => {
    const validTypes = ['MCQ', 'TRUE_FALSE', 'MULTI_ANSWER', 'FILL_BLANK'];
    const normType = validTypes.includes(item.type) ? (item.type as ParsedQuestionDraft['type']) : 'MCQ';
    return {
      tempId: `gemini_${Date.now()}_${idx}`,
      type: normType,
      stem: item.stem || '',
      options: normType === 'TRUE_FALSE' ? ['True', 'False'] : item.options || [],
      correctAnswer: item.correctAnswer || '',
      explanation: item.explanation || '',
      typoTolerant: true,
      points: item.points && item.points > 0 ? item.points : 1,
      sourceLines: 'Parsed via Gemini AI',
      warning: !item.correctAnswer ? 'Please verify correct answer.' : undefined,
    };
  });
}

export function mapQuestionRow(row: Record<string, unknown>): Question {
  return {
    id: String(row.id),
    moduleId: String(row.module_id),
    type: row.type as Question['type'],
    stem: String(row.stem),
    options: JSON.parse(String(row.options || '[]')),
    correctAnswer: String(row.correct_answer),
    explanation: row.explanation ? String(row.explanation) : undefined,
    mediaUrl: row.media_url ? String(row.media_url) : undefined,
    difficulty: (row.difficulty as Question['difficulty']) || 'medium',
    tags: JSON.parse(String(row.tags || '[]')),
    typoTolerant: Boolean(row.typo_tolerant),
    points: Number(row.points || 1),
    createdAt: String(row.created_at),
  };
}

export function mapAssessmentRow(row: Record<string, unknown>): Assessment {
  const qRows = db
    .prepare('SELECT question_id FROM assessment_questions WHERE assessment_id = ? ORDER BY sort_order ASC')
    .all(String(row.id)) as Array<{ question_id: string }>;
  const settings = JSON.parse(String(row.settings_json || '{}')) as AssessmentSettings;
  return {
    id: String(row.id),
    moduleId: String(row.module_id),
    type: row.type as Assessment['type'],
    title: String(row.title),
    instructions: String(row.instructions || ''),
    settings: {
      questionSelection: settings.questionSelection || 'fixed_shuffled',
      randomDrawCount: settings.randomDrawCount,
      shuffleAnswers: settings.shuffleAnswers !== undefined ? settings.shuffleAnswers : true,
      graceMinutes: Number(settings.graceMinutes || 0),
      maxAttempts: Number(settings.maxAttempts || 1),
      attemptsScoringRule: settings.attemptsScoringRule || 'highest',
      answerReviewPolicy: settings.answerReviewPolicy || 'after_close',
      accommodationOverrideAllowed: settings.accommodationOverrideAllowed !== undefined ? settings.accommodationOverrideAllowed : true,
      latePolicy: settings.latePolicy || 'hard_cutoff',
      latePenaltyPerDayPct: Number(settings.latePenaltyPerDayPct ?? 10),
      rubricId: settings.rubricId,
      holdGradesUntilBulkRelease: Boolean(settings.holdGradesUntilBulkRelease),
      promptFileUrl: settings.promptFileUrl,
      practicalMode: settings.practicalMode,
      osceStations: settings.osceStations,
      oscePassThresholdPct: settings.oscePassThresholdPct,
    },
    openAt: row.open_at ? String(row.open_at) : undefined,
    closeAt: row.close_at ? String(row.close_at) : undefined,
    durationMin: row.duration_min !== null && row.duration_min !== undefined ? Number(row.duration_min) : undefined,
    accessCode: row.code ? String(row.code) : undefined,
    status: row.status as Assessment['status'],
    questionIds: qRows.map((r) => r.question_id),
    maxScore: Number(row.max_score || 0),
    createdAt: String(row.created_at),
  };
}

export function finalizeQuizAttempt(attemptId: string, reason: 'submitted' | 'auto_submitted'): {
  score: number;
  maxScore: number;
  passed: boolean;
  emailStatus: string;
} {
  const attempt = db.prepare('SELECT * FROM attempts WHERE id = ?').get(attemptId) as Record<string, unknown> | undefined;
  if (!attempt) throw new Error('Attempt not found.');
  if (attempt.status !== 'in_progress') {
    const modRow = db
      .prepare('SELECT m.pass_mark FROM modules m JOIN assessments a ON a.module_id = m.id WHERE a.id = ?')
      .get(String(attempt.assessment_id)) as { pass_mark: number } | undefined;
    const pct = Number(attempt.max_score) > 0 ? (Number(attempt.score) / Number(attempt.max_score)) * 100 : 0;
    return {
      score: Number(attempt.score),
      maxScore: Number(attempt.max_score),
      passed: pct >= (modRow?.pass_mark ?? 50),
      emailStatus: 'already_processed',
    };
  }

  const assessmentRow = db.prepare('SELECT * FROM assessments WHERE id = ?').get(String(attempt.assessment_id)) as Record<string, unknown>;
  const assessment = mapAssessmentRow(assessmentRow);
  const modRow = db.prepare('SELECT * FROM modules WHERE id = ?').get(assessment.moduleId) as Record<string, unknown>;
  const studentRow = db.prepare('SELECT * FROM users WHERE id = ?').get(String(attempt.student_id)) as Record<string, unknown>;

  const questionOrder: string[] = JSON.parse(String(attempt.question_order || '[]'));
  const optionOrders: Record<string, number[]> = JSON.parse(String(attempt.option_orders || '{}'));
  const respRows = db.prepare('SELECT * FROM responses WHERE attempt_id = ?').all(attemptId) as Array<Record<string, unknown>>;
  const respMap = new Map(respRows.map((r) => [String(r.question_id), r]));

  let totalScore = 0;
  let maxScore = 0;
  const feedbackLines: string[] = [];

  const updateResp = db.prepare('UPDATE responses SET awarded_points = ? WHERE attempt_id = ? AND question_id = ?');

  for (let i = 0; i < questionOrder.length; i++) {
    const qId = questionOrder[i];
    const qRow = db.prepare('SELECT * FROM question_bank WHERE id = ?').get(qId) as Record<string, unknown> | undefined;
    if (!qRow) continue;
    const q = mapQuestionRow(qRow);
    const aqRow = db
      .prepare('SELECT points FROM assessment_questions WHERE assessment_id = ? AND question_id = ?')
      .get(assessment.id, qId) as { points: number } | undefined;
    const pts = aqRow ? Number(aqRow.points) : q.points;
    maxScore += pts;

    const resp = respMap.get(qId);
    const rawAns = resp ? String(resp.answer || '') : '';

    // If options were shuffled, map shuffled option letters back to canonical letters for grading
    let canonicalAns = rawAns;
    if ((q.type === 'MCQ' || q.type === 'MULTI_ANSWER') && optionOrders[qId] && rawAns) {
      const perm = optionOrders[qId];
      const letters = rawAns
        .split(',')
        .map((l) => l.trim().toUpperCase())
        .filter(Boolean);
      const mapped = letters.map((letter) => {
        const displayIdx = letter.charCodeAt(0) - 65;
        const origIdx = perm[displayIdx] !== undefined ? perm[displayIdx] : displayIdx;
        return String.fromCharCode(65 + origIdx);
      });
      canonicalAns = mapped.join(',');
    }

    const graded = gradeQuestionResponse({ ...q, points: pts }, canonicalAns);
    totalScore += graded.awardedPoints;

    if (resp) {
      updateResp.run(graded.awardedPoints, attemptId, qId);
    } else {
      db.prepare('INSERT INTO responses (attempt_id, question_id, answer, awarded_points, time_on_question) VALUES (?, ?, ?, ?, 0)').run(
        attemptId,
        qId,
        '',
        0
      );
    }

    feedbackLines.push(
      `Q${i + 1}: ${q.stem}\nYour Answer: ${rawAns || '(blank)'} | Correct Answer: ${q.correctAnswer} | Score: ${graded.awardedPoints}/${pts}${
        q.explanation ? `\nExplanation: ${q.explanation}` : ''
      }`
    );
  }

  const now = new Date().toISOString();
  db.prepare('UPDATE attempts SET submitted_at = ?, score = ?, max_score = ?, status = ? WHERE id = ?').run(
    now,
    totalScore,
    maxScore,
    reason,
    attemptId
  );

  const passMark = Number(modRow?.pass_mark ?? 50);
  const pct = maxScore > 0 ? Math.round((totalScore / maxScore) * 1000) / 10 : 0;
  const passed = pct >= passMark;

  const canReviewNow =
    assessment.settings.answerReviewPolicy === 'after_submit' ||
    (assessment.settings.answerReviewPolicy === 'after_close' &&
      assessment.closeAt &&
      new Date(assessment.closeAt).getTime() <= Date.now());

  const emailSubject = `[${String(modRow.code)}] ${assessment.title} — Result: ${totalScore}/${maxScore} (${pct}%)`;
  let emailBody = `Dear ${String(studentRow.full_name)},\n\nYour ${assessment.type} "${assessment.title}" in ${String(modRow.code)} ${String(modRow.name)} has been marked.\n\nScore: ${totalScore} / ${maxScore} (${pct}%)\nStatus: ${
    passed ? 'PASS' : 'FAIL'
  } (Pass mark: ${passMark}%)\nSubmission mode: ${reason === 'auto_submitted' ? 'Auto-submitted on timer expiry' : 'Submitted'}\n`;

  if (canReviewNow) {
    emailBody += `\n--- Detailed Feedback & Correct Answers ---\n\n${feedbackLines.join('\n\n')}\n`;
  } else {
    emailBody += `\nAnswer review policy (${assessment.settings.answerReviewPolicy.replace('_', ' ')}): detailed answers will be visible when permitted by your tutor.\n`;
  }

  const emailRes = queueEmail(String(studentRow.email), emailSubject, emailBody);
  createNotification(
    String(studentRow.id),
    'grade',
    `${assessment.title} marked`,
    `Score: ${totalScore}/${maxScore} (${pct}%) — ${passed ? 'PASS' : 'FAIL'}.`
  );

  return { score: totalScore, maxScore, passed, emailStatus: emailRes.status };
}

export function computeModuleGradebook(moduleId: string): {
  module: Record<string, unknown>;
  assessments: Assessment[];
  rows: GradebookRow[];
} {
  const modRow = db.prepare('SELECT * FROM modules WHERE id = ?').get(moduleId) as Record<string, unknown> | undefined;
  if (!modRow) throw new Error('Module not found.');

  const assessmentRows = db
    .prepare('SELECT * FROM assessments WHERE module_id = ? ORDER BY created_at ASC')
    .all(moduleId) as Array<Record<string, unknown>>;
  const assessments = assessmentRows.map(mapAssessmentRow);

  const students = db
    .prepare(
      `SELECT u.* FROM users u
       JOIN enrollments e ON e.student_id = u.id
       WHERE e.module_id = ?
       ORDER BY u.full_name ASC`
    )
    .all(moduleId) as Array<Record<string, unknown>>;

  const overrides = db.prepare('SELECT * FROM ca_overrides WHERE module_id = ?').all(moduleId) as Array<Record<string, unknown>>;
  const overrideMap = new Map(overrides.map((o) => [String(o.student_id), o]));

  const caMethod = String(modRow.ca_method || 'weighted');
  const caWeights: CAWeights = JSON.parse(String(modRow.ca_weights || '{"quiz":25,"test":35,"assignment":20,"practical":20}'));
  const passMark = Number(modRow.pass_mark || 50);

  const rows: GradebookRow[] = students.map((s) => {
    const studentId = String(s.id);
    const scores: Record<string, GradebookAssessmentScore> = {};
    const categoryBuckets: Record<'quiz' | 'test' | 'assignment' | 'practical', number[]> = {
      quiz: [],
      test: [],
      assignment: [],
      practical: [],
    };
    const allPcts: number[] = [];

    for (const a of assessments) {
      if (a.type === 'quiz' || a.type === 'test') {
        const attempts = db
          .prepare("SELECT * FROM attempts WHERE assessment_id = ? AND student_id = ? AND status != 'in_progress' ORDER BY submitted_at ASC")
          .all(a.id, studentId) as Array<Record<string, unknown>>;

        let finalScore: number | null = null;
        let maxScore = a.maxScore || 0;
        let flags = 0;

        if (attempts.length > 0) {
          flags = attempts.reduce((acc, at) => acc + Number(at.integrity_flags || 0), 0);
          maxScore = Number(attempts[0].max_score || a.maxScore || 0);
          const vals = attempts.map((at) => Number(at.score || 0));
          if (a.settings.attemptsScoringRule === 'latest') {
            finalScore = vals[vals.length - 1];
          } else if (a.settings.attemptsScoringRule === 'average') {
            finalScore = Math.round((vals.reduce((acc, v) => acc + v, 0) / vals.length) * 100) / 100;
          } else {
            finalScore = Math.max(...vals);
          }
        }

        const pct = finalScore !== null && maxScore > 0 ? Math.round((finalScore / maxScore) * 1000) / 10 : null;
        if (pct !== null) {
          categoryBuckets[a.type].push(pct);
          allPcts.push(pct);
        }
        scores[a.id] = {
          assessmentId: a.id,
          title: a.title,
          type: a.type,
          score: finalScore,
          maxScore,
          percentage: pct,
          lateFlag: false,
          released: true,
          attemptCount: attempts.length,
          integrityFlags: flags,
        };
      } else {
        const sub = db
          .prepare('SELECT * FROM submissions WHERE assessment_id = ? AND student_id = ?')
          .get(a.id, studentId) as Record<string, unknown> | undefined;
        const grade = sub && sub.grade !== null && sub.grade !== undefined ? Number(sub.grade) : null;
        const maxScore = sub ? Number(sub.max_score || a.maxScore || 100) : a.maxScore;
        const pct = grade !== null && maxScore > 0 ? Math.round((grade / maxScore) * 1000) / 10 : null;
        if (pct !== null) {
          categoryBuckets[a.type].push(pct);
          allPcts.push(pct);
        }
        scores[a.id] = {
          assessmentId: a.id,
          title: a.title,
          type: a.type,
          score: grade,
          maxScore,
          percentage: pct,
          lateFlag: sub ? Boolean(sub.late_flag) : false,
          released: sub ? Boolean(sub.released) : false,
          attemptCount: sub ? 1 : 0,
          integrityFlags: 0,
        };
      }
    }

    let computedCaPct: number | null = null;
    if (allPcts.length > 0 && caMethod !== 'manual') {
      if (caMethod === 'average') {
        computedCaPct = Math.round((allPcts.reduce((acc, v) => acc + v, 0) / allPcts.length) * 10) / 10;
      } else {
        let weightedSum = 0;
        let activeWeightSum = 0;
        (['quiz', 'test', 'assignment', 'practical'] as const).forEach((cat) => {
          const vals = categoryBuckets[cat];
          const w = Number(caWeights[cat] || 0);
          if (vals.length > 0 && w > 0) {
            const catAvg = vals.reduce((acc, v) => acc + v, 0) / vals.length;
            weightedSum += catAvg * w;
            activeWeightSum += w;
          }
        });
        if (activeWeightSum > 0) {
          computedCaPct = Math.round((weightedSum / activeWeightSum) * 10) / 10;
        }
      }
    }

    const ov = overrideMap.get(studentId);
    const overrideCaPct = ov ? Number(ov.override_ca_pct) : null;
    const finalCaPct = overrideCaPct !== null ? overrideCaPct : computedCaPct;

    return {
      studentId,
      fullName: String(s.full_name),
      regNumber: String(s.reg_number || ''),
      email: String(s.email),
      accommodation: Boolean(s.accommodation),
      scores,
      computedCaPct,
      overrideCaPct,
      overrideReason: ov ? String(ov.reason) : undefined,
      finalCaPct,
      passed: finalCaPct !== null ? finalCaPct >= passMark : null,
    };
  });

  return { module: modRow, assessments, rows };
}

export function computeModuleAnalytics(moduleId: string): ModuleAnalytics {
  const { module: modRow, assessments, rows } = computeModuleGradebook(moduleId);
  const passMark = Number(modRow.pass_mark || 50);

  const assessmentStats = assessments.map((a) => {
    const pcts = rows
      .map((r) => r.scores[a.id]?.percentage)
      .filter((p): p is number => p !== null && p !== undefined);

    const buckets = [
      { label: '0-29%', count: 0 },
      { label: '30-49%', count: 0 },
      { label: '50-69%', count: 0 },
      { label: '70-89%', count: 0 },
      { label: '90-100%', count: 0 },
    ];
    for (const p of pcts) {
      if (p < 30) buckets[0].count++;
      else if (p < 50) buckets[1].count++;
      else if (p < 70) buckets[2].count++;
      else if (p < 90) buckets[3].count++;
      else buckets[4].count++;
    }

    const avg = pcts.length ? Math.round((pcts.reduce((x, y) => x + y, 0) / pcts.length) * 10) / 10 : 0;
    const highest = pcts.length ? Math.max(...pcts) : 0;
    const lowest = pcts.length ? Math.min(...pcts) : 0;
    const passCount = pcts.filter((p) => p >= passMark).length;
    const passRate = pcts.length ? Math.round((passCount / pcts.length) * 1000) / 10 : 0;

    return {
      assessmentId: a.id,
      title: a.title,
      type: a.type,
      completionCount: pcts.length,
      enrolledCount: rows.length,
      averagePct: avg,
      highestPct: highest,
      lowestPct: lowest,
      passRatePct: passRate,
      distributionBuckets: buckets,
    };
  });

  // Item analysis across questions in this module
  const qRows = db.prepare('SELECT * FROM question_bank WHERE module_id = ?').all(moduleId) as Array<Record<string, unknown>>;
  const itemAnalysis: ItemAnalysisEntry[] = [];

  for (const qRow of qRows) {
    const q = mapQuestionRow(qRow);
    const respRows = db
      .prepare(
        `SELECT r.*, at.score as attempt_score, at.max_score as attempt_max
         FROM responses r
         JOIN attempts at ON at.id = r.attempt_id
         WHERE r.question_id = ? AND at.status != 'in_progress'`
      )
      .all(q.id) as Array<Record<string, unknown>>;

    if (respRows.length === 0) continue;

    let correctCount = 0;
    let totalTime = 0;
    const dist: Record<string, number> = {};
    const topCorrectPcts: number[] = [];
    const wrongPcts: number[] = [];

    for (const r of respRows) {
      const ans = String(r.answer || '(blank)').trim() || '(blank)';
      dist[ans] = (dist[ans] || 0) + 1;
      totalTime += Number(r.time_on_question || 0);
      const isRight = Number(r.awarded_points || 0) > 0;
      const attemptPct = Number(r.attempt_max) > 0 ? Number(r.attempt_score) / Number(r.attempt_max) : 0;
      if (isRight) {
        correctCount++;
        topCorrectPcts.push(attemptPct);
      } else {
        wrongPcts.push(attemptPct);
      }
    }

    const correctPct = Math.round((correctCount / respRows.length) * 1000) / 10;
    const avgTimeSec = Math.round(totalTime / respRows.length);

    const flags: ItemAnalysisEntry['flags'] = [];
    if (correctPct > 90) flags.push('TOO_EASY');
    if (correctPct < 30) flags.push('TOO_HARD');

    // Ambiguity check: either negative discrimination (students scoring lower overall got it right more than top students)
    // OR two options are split almost evenly (>=35% each)
    const sortedCounts = Object.values(dist).sort((a, b) => b - a);
    const splitAmbiguity =
      sortedCounts.length >= 2 &&
      sortedCounts[0] / respRows.length >= 0.32 &&
      sortedCounts[1] / respRows.length >= 0.32 &&
      correctPct >= 30 &&
      correctPct <= 70;
    const avgCorrectStudentScore = topCorrectPcts.length
      ? topCorrectPcts.reduce((a, b) => a + b, 0) / topCorrectPcts.length
      : 0;
    const avgWrongStudentScore = wrongPcts.length ? wrongPcts.reduce((a, b) => a + b, 0) / wrongPcts.length : 0;
    const negativeDiscrim = topCorrectPcts.length >= 2 && wrongPcts.length >= 2 && avgWrongStudentScore > avgCorrectStudentScore;

    if (splitAmbiguity || negativeDiscrim) {
      flags.push('POSSIBLY_AMBIGUOUS');
    }

    itemAnalysis.push({
      questionId: q.id,
      stem: q.stem,
      type: q.type,
      attemptsCount: respRows.length,
      correctPct,
      avgTimeSec,
      optionDistribution: dist,
      flags,
    });
  }

  return {
    moduleId,
    assessments: assessmentStats,
    itemAnalysis,
  };
}
