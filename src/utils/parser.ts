import type { ParsedQuestionDraft, ParseResult, QuestionType, UnparsedLine } from '../types';

/**
 * Strict convention parser for Physiotherapy question sets:
 *
 * Q1. Which muscle flexes the elbow?
 * A) Biceps brachii
 * B) Triceps brachii
 * C) Deltoid
 * D) Brachialis
 * ANSWER: A
 * TYPE: MCQ
 * EXPLANATION: Optional rationale
 */
export function parseQuestionText(rawText: string): ParseResult {
  const lines = rawText.replace(/\r\n/g, '\n').split('\n');
  const questions: ParsedQuestionDraft[] = [];
  const unparsedLines: UnparsedLine[] = [];
  const warnings: string[] = [];

  let current: {
    startLine: number;
    stemLines: string[];
    options: Array<{ letter: string; text: string }>;
    answer?: string;
    type?: QuestionType;
    explanation?: string;
    points?: number;
    rawLines: string[];
  } | null = null;

  const flushCurrent = () => {
    if (!current) return;
    const stem = current.stemLines.join(' ').trim();
    if (!stem) {
      unparsedLines.push({
        lineNumber: current.startLine,
        text: current.rawLines.join(' | '),
        reason: 'Question block has empty stem.',
      });
      current = null;
      return;
    }

    let inferredType: QuestionType = current.type || 'MCQ';
    if (!current.type) {
      if (current.options.length === 0) {
        const ansUpper = (current.answer || '').trim().toUpperCase();
        if (ansUpper === 'TRUE' || ansUpper === 'FALSE') {
          inferredType = 'TRUE_FALSE';
        } else {
          inferredType = 'FILL_BLANK';
        }
      } else if ((current.answer || '').includes(',')) {
        inferredType = 'MULTI_ANSWER';
      } else {
        inferredType = 'MCQ';
      }
    }

    let options = current.options.map((o) => o.text.trim());
    if (inferredType === 'TRUE_FALSE' && options.length === 0) {
      options = ['True', 'False'];
    }

    let blockWarning: string | undefined;
    if (!current.answer || !current.answer.trim()) {
      blockWarning = 'Missing ANSWER line — please specify correct answer before saving.';
      warnings.push(`Question near line ${current.startLine}: missing ANSWER.`);
    } else if ((inferredType === 'MCQ' || inferredType === 'MULTI_ANSWER') && options.length < 2) {
      blockWarning = 'Fewer than 2 answer options parsed.';
      warnings.push(`Question near line ${current.startLine}: fewer than 2 options.`);
    }

    questions.push({
      tempId: `draft_${questions.length + 1}_${current.startLine}`,
      type: inferredType,
      stem,
      options,
      correctAnswer: (current.answer || '').trim(),
      explanation: current.explanation?.trim() || undefined,
      typoTolerant: true,
      points: current.points || 1,
      sourceLines: current.rawLines.join('\n'),
      warning: blockWarning,
    });
    current = null;
  };

  for (let i = 0; i < lines.length; i++) {
    const lineNum = i + 1;
    const line = lines[i].trim();
    if (!line) {
      continue;
    }

    const qMatch = line.match(/^Q\d*[.:)]\s*(.+)$/i);
    if (qMatch) {
      flushCurrent();
      current = {
        startLine: lineNum,
        stemLines: [qMatch[1].trim()],
        options: [],
        rawLines: [line],
      };
      continue;
    }

    if (!current) {
      unparsedLines.push({
        lineNumber: lineNum,
        text: line,
        reason: 'Line appeared outside a Q1. / Q2. question block.',
      });
      continue;
    }

    current.rawLines.push(line);

    const optMatch = line.match(/^([A-H])[).:]\s*(.+)$/i);
    if (optMatch) {
      current.options.push({
        letter: optMatch[1].toUpperCase(),
        text: optMatch[2].trim(),
      });
      continue;
    }

    const ansMatch = line.match(/^ANSWER\s*:\s*(.+)$/i);
    if (ansMatch) {
      current.answer = ansMatch[1].trim();
      continue;
    }

    const typeMatch = line.match(/^TYPE\s*:\s*([A-Z_]+)$/i);
    if (typeMatch) {
      const t = typeMatch[1].toUpperCase();
      if (t === 'MCQ' || t === 'TRUE_FALSE' || t === 'MULTI_ANSWER' || t === 'FILL_BLANK' || t === 'NUMERIC') {
        current.type = t;
      } else {
        unparsedLines.push({
          lineNumber: lineNum,
          text: line,
          reason: `Unsupported TYPE "${t}". Expected MCQ, TRUE_FALSE, MULTI_ANSWER, or FILL_BLANK.`,
        });
      }
      continue;
    }

    const expMatch = line.match(/^EXPLANATION\s*:\s*(.+)$/i);
    if (expMatch) {
      current.explanation = expMatch[1].trim();
      continue;
    }

    const ptsMatch = line.match(/^POINTS\s*:\s*(\d+(?:\.\d+)?)$/i);
    if (ptsMatch) {
      current.points = Number(ptsMatch[1]);
      continue;
    }

    // If options haven't started yet and no ANSWER yet, treat as continuation of stem
    if (current.options.length === 0 && !current.answer) {
      current.stemLines.push(line);
    } else {
      unparsedLines.push({
        lineNumber: lineNum,
        text: line,
        reason: 'Could not match option (A)), ANSWER:, TYPE:, or EXPLANATION: syntax.',
      });
    }
  }

  flushCurrent();

  return { questions, unparsedLines, warnings };
}

export function levenshteinDistance(a: string, b: string): number {
  const s = a.toLowerCase().trim();
  const t = b.toLowerCase().trim();
  if (s === t) return 0;
  if (!s.length) return t.length;
  if (!t.length) return s.length;

  const dp: number[][] = Array.from({ length: s.length + 1 }, () => new Array(t.length + 1).fill(0));
  for (let i = 0; i <= s.length; i++) dp[i][0] = i;
  for (let j = 0; j <= t.length; j++) dp[0][j] = j;

  for (let i = 1; i <= s.length; i++) {
    for (let j = 1; j <= t.length; j++) {
      const cost = s[i - 1] === t[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  return dp[s.length][t.length];
}

export function gradeQuestionResponse(
  question: { type: QuestionType; correctAnswer: string; typoTolerant: boolean; points: number },
  studentAnswer: string
): { isCorrect: boolean; awardedPoints: number } {
  const ans = (studentAnswer || '').trim();
  const key = (question.correctAnswer || '').trim();
  if (!ans) return { isCorrect: false, awardedPoints: 0 };

  switch (question.type) {
    case 'MCQ': {
      const isCorrect = ans.toUpperCase() === key.toUpperCase();
      return { isCorrect, awardedPoints: isCorrect ? question.points : 0 };
    }
    case 'TRUE_FALSE': {
      const isCorrect = ans.toUpperCase() === key.toUpperCase();
      return { isCorrect, awardedPoints: isCorrect ? question.points : 0 };
    }
    case 'MULTI_ANSWER': {
      const expectedSet = new Set(
        key
          .split(',')
          .map((x) => x.trim().toUpperCase())
          .filter(Boolean)
      );
      const actualSet = new Set(
        ans
          .split(',')
          .map((x) => x.trim().toUpperCase())
          .filter(Boolean)
      );
      const isCorrect =
        expectedSet.size > 0 &&
        expectedSet.size === actualSet.size &&
        Array.from(expectedSet).every((item) => actualSet.has(item));
      return { isCorrect, awardedPoints: isCorrect ? question.points : 0 };
    }
    case 'FILL_BLANK': {
      const accepted = key
        .split('|')
        .map((v) => v.trim().toLowerCase())
        .filter(Boolean);
      const normAns = ans.toLowerCase();
      const isCorrect = accepted.some((variant) => {
        if (normAns === variant) return true;
        if (question.typoTolerant && variant.length >= 4) {
          return levenshteinDistance(normAns, variant) <= 1;
        }
        return false;
      });
      return { isCorrect, awardedPoints: isCorrect ? question.points : 0 };
    }
    case 'NUMERIC': {
      const numAns = Number(ans);
      const numKey = Number(key);
      const isCorrect = !Number.isNaN(numAns) && !Number.isNaN(numKey) && Math.abs(numAns - numKey) <= 0.01;
      return { isCorrect, awardedPoints: isCorrect ? question.points : 0 };
    }
    default:
      return { isCorrect: false, awardedPoints: 0 };
  }
}
