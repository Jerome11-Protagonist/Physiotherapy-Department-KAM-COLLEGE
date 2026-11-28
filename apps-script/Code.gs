/**
 * Physiotherapy Department Continuous Assessment (CA) Web System
 * Google Apps Script Server Entry Point (HtmlService + Sheets + Drive + MailApp + LockService)
 */

const SHEET_SCHEMAS = {
  users: ['id', 'role', 'full_name', 'email', 'reg_number', 'year_of_study', 'password_hash', 'salt', 'module_ids', 'accommodation', 'extra_time_multiplier', 'status', 'verification_token', 'consent_accepted_at', 'created_at'],
  modules: ['id', 'name', 'code', 'academic_year', 'semester', 'description', 'tutor_ids', 'pass_mark', 'ca_method', 'ca_weights', 'created_at'],
  enrollments: ['module_id', 'student_id', 'enrolled_at'],
  question_bank: ['id', 'module_id', 'type', 'stem', 'options', 'correct_answer', 'explanation', 'media_url', 'difficulty', 'tags', 'typo_tolerant', 'points', 'created_at'],
  assessments: ['id', 'module_id', 'type', 'title', 'instructions', 'settings_json', 'open_at', 'close_at', 'duration_min', 'code', 'status', 'max_score', 'created_at'],
  assessment_questions: ['assessment_id', 'question_id', 'sort_order', 'points'],
  attempts: ['id', 'assessment_id', 'student_id', 'started_at', 'server_deadline_at', 'submitted_at', 'score', 'max_score', 'status', 'integrity_flags', 'accommodation_used', 'question_order', 'option_orders'],
  responses: ['attempt_id', 'question_id', 'answer', 'awarded_points', 'time_on_question'],
  submissions: ['id', 'assessment_id', 'student_id', 'file_url', 'file_name', 'file_size_bytes', 'text_notes', 'submitted_at', 'late_flag', 'late_days', 'penalty_applied_pct', 'grade', 'max_score', 'rubric_json', 'comment', 'released', 'graded_at'],
  rubrics: ['id', 'module_id', 'name', 'criteria_json', 'created_at'],
  ca_overrides: ['module_id', 'student_id', 'override_ca_pct', 'reason', 'updated_by', 'updated_at'],
  announcements: ['id', 'module_id', 'author_id', 'author_name', 'title', 'message', 'created_at'],
  notifications: ['id', 'user_id', 'type', 'title', 'message', 'read', 'created_at'],
  audit_log: ['id', 'actor_id', 'actor_name', 'action', 'target', 'details', 'timestamp'],
  integrity_log: ['id', 'attempt_id', 'event_type', 'timestamp', 'detail'],
  email_queue: ['id', 'recipient_email', 'subject', 'body', 'status', 'created_at', 'sent_at', 'error'],
};

function doGet() {
  return HtmlService.createTemplateFromFile('Index')
    .evaluate()
    .setTitle('PhysioAssess CA — Physiotherapy Department')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1.0')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

function getSpreadsheet_() {
  const props = PropertiesService.getScriptProperties();
  const ssId = props.getProperty('SPREADSHEET_ID');
  if (ssId) return SpreadsheetApp.openById(ssId);
  const active = SpreadsheetApp.getActiveSpreadsheet();
  if (active) {
    props.setProperty('SPREADSHEET_ID', active.getId());
    return active;
  }
  const created = SpreadsheetApp.create('Physiotherapy CA Database');
  props.setProperty('SPREADSHEET_ID', created.getId());
  return created;
}

function setupSheetsAndProperties() {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const ss = getSpreadsheet_();
    Object.keys(SHEET_SCHEMAS).forEach(function (name) {
      let sheet = ss.getSheetByName(name);
      if (!sheet) sheet = ss.insertSheet(name);
      if (sheet.getLastRow() === 0) {
        sheet.appendRow(SHEET_SCHEMAS[name]);
        sheet.setFrozenRows(1);
      }
    });
    const props = PropertiesService.getScriptProperties();
    if (!props.getProperty('INACTIVITY_TIMEOUT_MIN')) props.setProperty('INACTIVITY_TIMEOUT_MIN', '30');
    if (!props.getProperty('REQUIRE_TUTOR_APPROVAL')) props.setProperty('REQUIRE_TUTOR_APPROVAL', 'true');
    if (!props.getProperty('REQUIRE_TUTOR_CODE')) props.setProperty('REQUIRE_TUTOR_CODE', 'true');
    if (!props.getProperty('TUTOR_ACCESS_CODE')) {
      props.setProperty('TUTOR_ACCESS_CODE', 'PT-TUT-' + Utilities.getUuid().slice(0, 6).toUpperCase());
    }
    if (!props.getProperty('REQUIRE_EMAIL_VERIFICATION')) props.setProperty('REQUIRE_EMAIL_VERIFICATION', 'false');
    if (!props.getProperty('DAILY_EMAIL_QUOTA')) props.setProperty('DAILY_EMAIL_QUOTA', '90');
  } finally {
    lock.releaseLock();
  }
}

function computeSha256Hex_(salt, password) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, salt + ':' + password, Utilities.Charset.UTF_8);
  return bytes.map(function (b) {
    const v = (b < 0 ? b + 256 : b).toString(16);
    return v.length === 1 ? '0' + v : v;
  }).join('');
}

function readSheetObjects_(sheetName) {
  const ss = getSpreadsheet_();
  const sheet = ss.getSheetByName(sheetName);
  if (!sheet || sheet.getLastRow() <= 1) return [];
  const data = sheet.getDataRange().getValues();
  const headers = data[0];
  return data.slice(1).map(function (row, idx) {
    const obj = { _rowIndex: idx + 2 };
    headers.forEach(function (h, c) { obj[h] = row[c]; });
    return obj;
  });
}

function appendSheetObject_(sheetName, obj) {
  const ss = getSpreadsheet_();
  const sheet = ss.getSheetByName(sheetName);
  const headers = SHEET_SCHEMAS[sheetName];
  const row = headers.map(function (h) { return obj[h] !== undefined ? obj[h] : ''; });
  sheet.appendRow(row);
}

function requireSessionUser_(token) {
  if (!token) throw new Error('Authentication required.');
  const cache = CacheService.getScriptCache();
  const userId = cache.get('sess_' + token);
  if (!userId) throw new Error('Session expired due to inactivity. Please sign in again.');
  const ttlSec = Math.max(300, Number(PropertiesService.getScriptProperties().getProperty('INACTIVITY_TIMEOUT_MIN') || 30) * 60);
  cache.put('sess_' + token, userId, ttlSec);
  const users = readSheetObjects_('users');
  const found = users.filter(function (u) { return u.id === userId && u.status === 'active'; })[0];
  if (!found) throw new Error('Account not active.');
  return found;
}

function assertModuleAccess_(user, moduleId) {
  if (user.role === 'admin') return;
  if (user.role === 'tutor') {
    const mods = readSheetObjects_('modules').filter(function (m) { return m.id === moduleId; });
    if (!mods.length) throw new Error('Module not found.');
    const tutorIds = JSON.parse(mods[0].tutor_ids || '[]');
    const userMods = JSON.parse(user.module_ids || '[]');
    if (tutorIds.indexOf(user.id) === -1 && userMods.indexOf(moduleId) === -1) {
      throw new Error('Authorization error: tutor not assigned to this module.');
    }
    return;
  }
  const enrolled = readSheetObjects_('enrollments').some(function (e) {
    return e.module_id === moduleId && e.student_id === user.id;
  });
  if (!enrolled) throw new Error('Authorization error: student not enrolled in this module.');
}

function apiDispatch(action, token, payload) {
  payload = payload || {};
  const lock = LockService.getScriptLock();
  const isMutation = ['authStatus', 'getMe', 'getModules', 'getModuleCatalog', 'getQuestions', 'getAssessments', 'getGradebook', 'getAnalytics', 'getNotifications'].indexOf(action) === -1;
  if (isMutation) lock.waitLock(30000);

  try {
    switch (action) {
      case 'authStatus': return handleAuthStatus_();
      case 'login': return handleLogin_(payload);
      case 'register': return handleRegister_(payload);
      case 'verifyEmail': return handleVerifyEmail_(payload);
      case 'getMe': return serializeUser_(requireSessionUser_(token));
      case 'logout':
        if (token) CacheService.getScriptCache().remove('sess_' + token);
        return { ok: true };
      case 'getModules': return handleGetModules_(requireSessionUser_(token));
      case 'getModuleCatalog': return handleGetModuleCatalog_(requireSessionUser_(token));
      case 'selectTutorModules': return handleSelectTutorModules_(requireSessionUser_(token), payload);
      case 'createModule': return handleCreateModule_(requireSessionUser_(token), payload);
      case 'updateModule': return handleUpdateModule_(requireSessionUser_(token), payload);
      case 'deleteModule': return handleDeleteModule_(requireSessionUser_(token), payload);
      case 'parseDocxBase64':
        requireSessionUser_(token);
        return parseDocxViaDrive_(payload);
      case 'parseWithGemini':
        requireSessionUser_(token);
        return parseQuestionsWithGemini_(payload.rawText);
      case 'startAttempt': return handleStartAttempt_(requireSessionUser_(token), payload);
      case 'saveResponse': return handleSaveResponse_(requireSessionUser_(token), payload);
      case 'logIntegrityEvent': return handleLogIntegrity_(requireSessionUser_(token), payload);
      case 'submitAttempt': return handleSubmitAttempt_(requireSessionUser_(token), payload);
      case 'submitAssessmentFile': return handleSubmitFile_(requireSessionUser_(token), payload);
      case 'gradeSubmission': return handleGradeSubmission_(requireSessionUser_(token), payload);
      case 'bulkReleaseGrades': return handleBulkRelease_(requireSessionUser_(token), payload);
      case 'getGradebook': return computeModuleGradebookGas_(requireSessionUser_(token), payload.moduleId);
      case 'getAnalytics': return computeModuleAnalyticsGas_(requireSessionUser_(token), payload.moduleId);
      case 'rotateTutorCode': return handleRotateTutorCode_(requireSessionUser_(token));
      default:
        throw new Error('Unknown action: ' + action);
    }
  } finally {
    if (isMutation) lock.releaseLock();
  }
}

function normalizeAcademicYear_(val) {
  var n = Number(val);
  if (n === 2) return 2;
  if (n === 3) return 3;
  return 1;
}

function normalizeSemester_(val) {
  return Number(val) === 2 ? 2 : 1;
}

function serializeUser_(u) {
  return {
    id: u.id,
    role: u.role,
    fullName: u.full_name,
    email: u.email,
    regNumber: u.reg_number || undefined,
    yearOfStudy: u.role === 'student' ? normalizeAcademicYear_(u.year_of_study) : undefined,
    moduleIds: JSON.parse(u.module_ids || '[]'),
    accommodation: Boolean(u.accommodation === true || u.accommodation === 'TRUE' || u.accommodation === 1),
    extraTimeMultiplier: Number(u.extra_time_multiplier || 1.5),
    status: u.status,
    createdAt: u.created_at,
  };
}

function handleAuthStatus_() {
  const props = PropertiesService.getScriptProperties();
  const users = readSheetObjects_('users');
  const mods = readSheetObjects_('modules').map(function (m) {
    return {
      id: m.id,
      code: m.code,
      name: m.name,
      academicYear: normalizeAcademicYear_(m.academic_year),
      semester: normalizeSemester_(m.semester),
    };
  });
  return {
    bootstrapped: users.some(function (u) { return u.role === 'admin'; }),
    requireTutorApproval: props.getProperty('REQUIRE_TUTOR_APPROVAL') === 'true',
    requireEmailVerification: props.getProperty('REQUIRE_EMAIL_VERIFICATION') === 'true',
    requireTutorCode: props.getProperty('REQUIRE_TUTOR_CODE') !== 'false',
    collegeName: props.getProperty('COLLEGE_NAME') || 'College of Allied Health Sciences',
    departmentName: props.getProperty('DEPARTMENT_NAME') || 'Department of Physiotherapy (3-Year Ordinary Diploma)',
    modules: mods,
  };
}

function handleLogin_(payload) {
  const idClean = String(payload.identifier || '').trim().toLowerCase();
  const users = readSheetObjects_('users');
  const user = users.filter(function (u) {
    return String(u.email).toLowerCase() === idClean || String(u.reg_number || '').toLowerCase() === idClean;
  })[0];
  if (!user) throw new Error('Invalid credentials.');
  const expected = computeSha256Hex_(user.salt, String(payload.password || ''));
  if (expected !== user.password_hash) throw new Error('Invalid credentials.');
  if (user.status !== 'active') throw new Error('Account status: ' + user.status);

  const token = Utilities.getUuid().replace(/-/g, '');
  const ttlSec = Math.max(300, Number(PropertiesService.getScriptProperties().getProperty('INACTIVITY_TIMEOUT_MIN') || 30) * 60);
  CacheService.getScriptCache().put('sess_' + token, user.id, ttlSec);
  return { token: token, user: serializeUser_(user) };
}

function handleRegister_(payload) {
  if (!payload.consentAccepted) throw new Error('Data consent is required.');
  const users = readSheetObjects_('users');
  const normEmail = String(payload.email || '').trim().toLowerCase();
  if (users.some(function (u) { return String(u.email).toLowerCase() === normEmail; })) {
    throw new Error('Email already registered.');
  }
  const role = payload.role === 'tutor' ? 'tutor' : 'student';
  const props = PropertiesService.getScriptProperties();
  const reqTutorCode = props.getProperty('REQUIRE_TUTOR_CODE') !== 'false';
  if (role === 'tutor' && reqTutorCode) {
    const expectedCode = String(props.getProperty('TUTOR_ACCESS_CODE') || '').trim().toUpperCase();
    const submittedCode = String(payload.tutorAccessCode || '').trim().toUpperCase();
    if (!expectedCode || !submittedCode || submittedCode !== expectedCode) {
      throw new Error('Invalid or missing Tutor Access Code. Request the current code from your department administrator.');
    }
  }
  const reqEmail = props.getProperty('REQUIRE_EMAIL_VERIFICATION') === 'true';
  const reqTutor = props.getProperty('REQUIRE_TUTOR_APPROVAL') === 'true';
  const status = reqEmail ? 'pending_verification' : (role === 'tutor' && reqTutor ? 'pending_approval' : 'active');
  const vrfToken = reqEmail ? 'vrf_' + Utilities.getUuid().slice(0, 8) : '';
  const salt = Utilities.getUuid().slice(0, 16);
  const hash = computeSha256Hex_(salt, payload.password);
  const now = new Date().toISOString();
  const userObj = {
    id: (role === 'tutor' ? 'tut_' : 'stu_') + Utilities.getUuid().slice(0, 10),
    role: role,
    full_name: payload.fullName,
    email: normEmail,
    reg_number: role === 'student' ? payload.regNumber : '',
    year_of_study: role === 'student' ? normalizeAcademicYear_(payload.yearOfStudy) : 1,
    password_hash: hash,
    salt: salt,
    module_ids: JSON.stringify(payload.moduleIds || []),
    accommodation: false,
    extra_time_multiplier: 1.5,
    status: status,
    verification_token: vrfToken,
    consent_accepted_at: now,
    created_at: now,
  };
  appendSheetObject_('users', userObj);
  if (vrfToken) {
    queueOrSendEmail_(normEmail, 'Verify your Physiotherapy CA Account', 'Verification token: ' + vrfToken);
  }
  if (status === 'active') {
    const token = Utilities.getUuid().replace(/-/g, '');
    CacheService.getScriptCache().put('sess_' + token, userObj.id, 1800);
    return { ok: true, status: status, token: token, user: serializeUser_(userObj) };
  }
  return { ok: true, status: status, message: 'Registration recorded (' + status + ').' };
}

function handleRotateTutorCode_(user) {
  if (user.role !== 'admin') throw new Error('Authorization error: admin role required.');
  const nextCode = 'PT-TUT-' + Utilities.getUuid().slice(0, 6).toUpperCase();
  const props = PropertiesService.getScriptProperties();
  props.setProperty('TUTOR_ACCESS_CODE', nextCode);
  props.setProperty('REQUIRE_TUTOR_CODE', 'true');
  return { ok: true, code: nextCode };
}

function handleVerifyEmail_(payload) {
  const ss = getSpreadsheet_();
  const users = readSheetObjects_('users');
  const found = users.filter(function (u) { return u.verification_token === payload.token; })[0];
  if (!found) throw new Error('Invalid verification token.');
  const reqTutor = PropertiesService.getScriptProperties().getProperty('REQUIRE_TUTOR_APPROVAL') === 'true';
  const nextStatus = found.role === 'tutor' && reqTutor ? 'pending_approval' : 'active';
  const sheet = ss.getSheetByName('users');
  const headers = SHEET_SCHEMAS.users;
  sheet.getRange(found._rowIndex, headers.indexOf('status') + 1).setValue(nextStatus);
  sheet.getRange(found._rowIndex, headers.indexOf('verification_token') + 1).setValue('');
  return { ok: true, status: nextStatus };
}

function handleGetModules_(user) {
  const allMods = readSheetObjects_('modules');
  const enrollments = readSheetObjects_('enrollments');
  return allMods.filter(function (m) {
    if (user.role === 'admin') return true;
    if (user.role === 'tutor') {
      const tids = JSON.parse(m.tutor_ids || '[]');
      const umids = JSON.parse(user.module_ids || '[]');
      return tids.indexOf(user.id) !== -1 || umids.indexOf(m.id) !== -1;
    }
    return enrollments.some(function (e) { return e.module_id === m.id && e.student_id === user.id; });
  }).map(function (m) {
    return {
      id: m.id,
      name: m.name,
      code: m.code,
      academicYear: normalizeAcademicYear_(m.academic_year),
      semester: normalizeSemester_(m.semester),
      description: m.description,
      tutorIds: JSON.parse(m.tutor_ids || '[]'),
      passMark: Number(m.pass_mark || 50),
      caMethod: m.ca_method || 'weighted',
      caWeights: JSON.parse(m.ca_weights || '{}'),
      createdAt: m.created_at,
    };
  });
}

function handleGetModuleCatalog_(user) {
  if (user.role !== 'admin' && user.role !== 'tutor') throw new Error('Unauthorized.');
  return readSheetObjects_('modules').map(function (m) {
    return {
      id: m.id,
      name: m.name,
      code: m.code,
      academicYear: normalizeAcademicYear_(m.academic_year),
      semester: normalizeSemester_(m.semester),
      description: m.description,
      tutorIds: JSON.parse(m.tutor_ids || '[]'),
      passMark: Number(m.pass_mark || 50),
      caMethod: m.ca_method || 'weighted',
      caWeights: JSON.parse(m.ca_weights || '{}'),
      createdAt: m.created_at,
    };
  });
}

function handleSelectTutorModules_(user, payload) {
  if (user.role !== 'admin' && user.role !== 'tutor') throw new Error('Unauthorized.');
  const requested = Array.isArray(payload.moduleIds) ? payload.moduleIds : [];
  const ss = getSpreadsheet_();
  const userSheet = ss.getSheetByName('users');
  const userHeaders = SHEET_SCHEMAS.users;
  userSheet.getRange(user._rowIndex, userHeaders.indexOf('module_ids') + 1).setValue(JSON.stringify(requested));
  const modSheet = ss.getSheetByName('modules');
  const modHeaders = SHEET_SCHEMAS.modules;
  const allMods = readSheetObjects_('modules');
  allMods.forEach(function (m) {
    var tids = JSON.parse(m.tutor_ids || '[]');
    var has = requested.indexOf(m.id) !== -1;
    tids = tids.filter(function (tid) { return tid !== user.id; });
    if (has) tids.push(user.id);
    modSheet.getRange(m._rowIndex, modHeaders.indexOf('tutor_ids') + 1).setValue(JSON.stringify(tids));
  });
  return { moduleIds: requested };
}

function handleCreateModule_(user, payload) {
  if (user.role !== 'admin') throw new Error('Authorization error: only administrators can create modules.');
  const id = 'mod_' + Utilities.getUuid().slice(0, 8);
  appendSheetObject_('modules', {
    id: id,
    name: payload.name,
    code: String(payload.code || '').toUpperCase(),
    academic_year: normalizeAcademicYear_(payload.academicYear),
    semester: normalizeSemester_(payload.semester),
    description: payload.description || '',
    tutor_ids: JSON.stringify(payload.tutorIds || []),
    pass_mark: Number(payload.passMark || 50),
    ca_method: payload.caMethod || 'weighted',
    ca_weights: JSON.stringify(payload.caWeights || { quiz: 25, test: 35, assignment: 20, practical: 20 }),
    created_at: new Date().toISOString(),
  });
  return { id: id };
}

function handleUpdateModule_(user, payload) {
  assertModuleAccess_(user, payload.moduleId);
  const ss = getSpreadsheet_();
  const sheet = ss.getSheetByName('modules');
  const headers = SHEET_SCHEMAS.modules;
  const mods = readSheetObjects_('modules');
  const existing = mods.filter(function (m) { return m.id === payload.moduleId; })[0];
  if (!existing) throw new Error('Module not found.');
  const isAdmin = user.role === 'admin';
  const nextYear = isAdmin && payload.academicYear !== undefined ? normalizeAcademicYear_(payload.academicYear) : normalizeAcademicYear_(existing.academic_year);
  const nextSem = isAdmin && payload.semester !== undefined ? normalizeSemester_(payload.semester) : normalizeSemester_(existing.semester);
  const nextName = isAdmin && payload.name !== undefined ? String(payload.name).trim() : existing.name;
  const nextCode = isAdmin && payload.code !== undefined ? String(payload.code).trim().toUpperCase() : existing.code;

  sheet.getRange(existing._rowIndex, headers.indexOf('name') + 1).setValue(nextName);
  sheet.getRange(existing._rowIndex, headers.indexOf('code') + 1).setValue(nextCode);
  sheet.getRange(existing._rowIndex, headers.indexOf('academic_year') + 1).setValue(nextYear);
  sheet.getRange(existing._rowIndex, headers.indexOf('semester') + 1).setValue(nextSem);
  if (payload.description !== undefined) {
    sheet.getRange(existing._rowIndex, headers.indexOf('description') + 1).setValue(String(payload.description).trim());
  }
  if (payload.passMark !== undefined) {
    sheet.getRange(existing._rowIndex, headers.indexOf('pass_mark') + 1).setValue(Number(payload.passMark));
  }
  if (payload.caMethod !== undefined) {
    sheet.getRange(existing._rowIndex, headers.indexOf('ca_method') + 1).setValue(payload.caMethod);
  }
  if (payload.caWeights !== undefined) {
    sheet.getRange(existing._rowIndex, headers.indexOf('ca_weights') + 1).setValue(JSON.stringify(payload.caWeights));
  }
  return { ok: true };
}

function handleDeleteModule_(user, payload) {
  if (user.role !== 'admin') throw new Error('Authorization error: only administrators can delete modules.');
  const ss = getSpreadsheet_();
  const sheet = ss.getSheetByName('modules');
  const mods = readSheetObjects_('modules');
  const existing = mods.filter(function (m) { return m.id === payload.moduleId; })[0];
  if (!existing) throw new Error('Module not found.');
  sheet.deleteRow(existing._rowIndex);
  return { ok: true };
}

function handleSubmitFile_(user, payload) {
  const assessments = readSheetObjects_('assessments');
  const asm = assessments.filter(function (a) { return a.id === payload.assessmentId; })[0];
  if (!asm) throw new Error('Assessment not found.');
  assertModuleAccess_(user, asm.module_id);
  const settings = JSON.parse(asm.settings_json || '{}');

  if (asm.type === 'practical' && settings.practicalMode === 'video_upload') {
    const ext = String(payload.fileName || '').split('.').pop().toLowerCase();
    if (ext !== 'mp4' && ext !== 'mov') throw new Error('Only MP4/MOV video files accepted.');
    if (Number(payload.fileSizeBytes || 0) > 100 * 1024 * 1024) throw new Error('Video exceeds 100 MB limit.');
  }

  let fileUrl = '';
  if (payload.base64 && payload.fileName) {
    const folder = getOrCreateSubfolder_('PhysioCA_Uploads');
    const blob = Utilities.newBlob(Utilities.base64Decode(payload.base64), payload.mimeType || 'application/octet-stream', payload.fileName);
    const file = folder.createFile(blob);
    fileUrl = file.getUrl();
  }

  const now = new Date();
  let lateFlag = false;
  let lateDays = 0;
  let penaltyPct = 0;
  if (asm.close_at && now.getTime() > new Date(asm.close_at).getTime()) {
    if (settings.latePolicy === 'hard_cutoff') throw new Error('Hard cutoff passed.');
    lateFlag = true;
    lateDays = Math.max(1, Math.ceil((now.getTime() - new Date(asm.close_at).getTime()) / (24 * 3600 * 1000)));
    if (settings.latePolicy === 'late_penalty') {
      penaltyPct = Math.min(100, lateDays * Number(settings.latePenaltyPerDayPct || 10));
    }
  }

  appendSheetObject_('submissions', {
    id: 'sub_' + Utilities.getUuid().slice(0, 10),
    assessment_id: asm.id,
    student_id: user.id,
    file_url: fileUrl,
    file_name: payload.fileName || '',
    file_size_bytes: payload.fileSizeBytes || 0,
    text_notes: payload.textNotes || '',
    submitted_at: now.toISOString(),
    late_flag: lateFlag,
    late_days: lateDays,
    penalty_applied_pct: penaltyPct,
    grade: '',
    max_score: asm.max_score || 100,
    rubric_json: '',
    comment: '',
    released: false,
    graded_at: '',
  });
  return { ok: true, lateFlag: lateFlag, lateDays: lateDays, penaltyPct: penaltyPct };
}

function getOrCreateSubfolder_(name) {
  const folders = DriveApp.getFoldersByName(name);
  if (folders.hasNext()) return folders.next();
  return DriveApp.createFolder(name);
}
