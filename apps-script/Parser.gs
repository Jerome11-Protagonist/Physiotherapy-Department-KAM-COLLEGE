/**
 * Word (.docx) extraction via Drive API + Strict Question Convention Parser + Optional Gemini AI Parser
 */

function parseDocxViaDrive_(payload) {
  const blob = Utilities.newBlob(
    Utilities.base64Decode(payload.base64),
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    payload.fileName || 'questions.docx'
  );
  // Convert .docx to Google Doc using Drive API v3
  const resource = {
    name: 'TempParse_' + Date.now(),
    mimeType: MimeType.GOOGLE_DOCS,
  };
  const created = Drive.Files.create(resource, blob);
  try {
    const doc = DocumentApp.openById(created.id);
    const rawText = doc.getBody().getText();
    const parsed = parseQuestionTextGas_(rawText);
    parsed.rawText = rawText;
    return parsed;
  } finally {
    DriveApp.getFileById(created.id).setTrashed(true);
  }
}

function parseQuestionTextGas_(rawText) {
  const lines = String(rawText || '').replace(/\r\n/g, '\n').split('\n');
  const questions = [];
  const unparsedLines = [];
  const warnings = [];
  let current = null;

  function flush() {
    if (!current) return;
    const stem = current.stemLines.join(' ').trim();
    if (!stem) {
      unparsedLines.push({ lineNumber: current.startLine, text: current.rawLines.join(' | '), reason: 'Empty stem' });
      current = null;
      return;
    }
    let type = current.type || 'MCQ';
    if (!current.type) {
      if (current.options.length === 0) {
        const up = String(current.answer || '').toUpperCase();
        type = (up === 'TRUE' || up === 'FALSE') ? 'TRUE_FALSE' : 'FILL_BLANK';
      } else if (String(current.answer || '').indexOf(',') !== -1) {
        type = 'MULTI_ANSWER';
      }
    }
    let options = current.options.map(function (o) { return o.text; });
    if (type === 'TRUE_FALSE' && !options.length) options = ['True', 'False'];
    if (!current.answer) warnings.push('Question near line ' + current.startLine + ': missing ANSWER.');
    questions.push({
      tempId: 'draft_' + (questions.length + 1),
      type: type,
      stem: stem,
      options: options,
      correctAnswer: current.answer || '',
      explanation: current.explanation || '',
      typoTolerant: true,
      points: current.points || 1,
      sourceLines: current.rawLines.join('\n'),
    });
    current = null;
  }

  lines.forEach(function (raw, idx) {
    const lineNum = idx + 1;
    const line = raw.trim();
    if (!line) return;
    const qm = line.match(/^Q\d*[.:)]\s*(.+)$/i);
    if (qm) {
      flush();
      current = { startLine: lineNum, stemLines: [qm[1].trim()], options: [], rawLines: [line] };
      return;
    }
    if (!current) {
      unparsedLines.push({ lineNumber: lineNum, text: line, reason: 'Outside Q# block' });
      return;
    }
    current.rawLines.push(line);
    const om = line.match(/^([A-H])[).:]\s*(.+)$/i);
    if (om) { current.options.push({ letter: om[1].toUpperCase(), text: om[2].trim() }); return; }
    const am = line.match(/^ANSWER\s*:\s*(.+)$/i);
    if (am) { current.answer = am[1].trim(); return; }
    const tm = line.match(/^TYPE\s*:\s*([A-Z_]+)$/i);
    if (tm) { current.type = tm[1].toUpperCase(); return; }
    const em = line.match(/^EXPLANATION\s*:\s*(.+)$/i);
    if (em) { current.explanation = em[1].trim(); return; }
    if (current.options.length === 0 && !current.answer) {
      current.stemLines.push(line);
    } else {
      unparsedLines.push({ lineNumber: lineNum, text: line, reason: 'Unrecognized directive' });
    }
  });
  flush();
  return { questions: questions, unparsedLines: unparsedLines, warnings: warnings };
}

function parseQuestionsWithGemini_(rawText) {
  const apiKey = PropertiesService.getScriptProperties().getProperty('GEMINI_API_KEY');
  if (!apiKey) throw new Error('GEMINI_API_KEY Script Property is not set.');
  const url = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-4-hydrogen:generateContent';
  const body = {
    contents: [{
      parts: [{
        text: 'Parse these physiotherapy assessment questions into JSON array with keys: type (MCQ|TRUE_FALSE|MULTI_ANSWER|FILL_BLANK), stem, options (string[]), correctAnswer, explanation, points.\n\n' + String(rawText).slice(0, 20000),
      }],
    }],
    generationConfig: { responseMimeType: 'application/json' },
  };
  const resp = UrlFetchApp.fetch(url, {
    method: 'post',
    contentType: 'application/json',
    headers: { 'x-goog-api-key': apiKey },
    payload: JSON.stringify(body),
  });
  const json = JSON.parse(resp.getContentText());
  const text = json.candidates[0].content.parts[0].text;
  return JSON.parse(text);
}
