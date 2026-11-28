import 'dotenv/config';
import crypto from 'node:crypto';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import multer from 'multer';
import mammoth from 'mammoth';
import { createServer as createViteServer } from 'vite';
import {
  BACKUPS_ROOT,
  UPLOADS_ROOT,
  bootstrapDepartmentAndSeed,
  db,
  hashPassword,
  initSchema,
  isSystemBootstrapped,
  makeId,
  verifyPassword,
} from './server/db.ts';
import {
  canAccessModule,
  createSession,
  destroySession,
  getSetting,
  recordAudit,
  requireAuth,
  requireRole,
  rowToUser,
  setSetting,
  type AuthedRequest,
} from './server/auth.ts';
import {
  computeModuleAnalytics,
  computeModuleGradebook,
  createBackupSnapshot,
  createNotification,
  finalizeQuizAttempt,
  mapAssessmentRow,
  mapQuestionRow,
  parseWithGemini,
  queueEmail,
} from './server/services.ts';
import { parseQuestionText } from './src/utils/parser.ts';

initSchema();

// Schedule daily backup check (once every 24h)
setInterval(() => {
  try {
    if (isSystemBootstrapped()) {
      createBackupSnapshot('daily_auto');
    }
  } catch (err) {
    console.error('Daily auto backup error:', err);
  }
}, 24 * 60 * 60 * 1000);

const app = express();
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

// Safe upload storage with path confinement
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, UPLOADS_ROOT);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase().replace(/[^a-z0-9.]/g, '');
    const safeName = `${Date.now()}_${makeId('file')}${ext}`;
    cb(null, safeName);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 100 * 1024 * 1024 }, // 100 MB ceiling
});

// Serve uploaded files only when authenticated and inside UPLOADS_ROOT
app.get('/api/files/:filename', requireAuth, (req: AuthedRequest, res) => {
  const requested = path.basename(req.params.filename);
  const resolved = path.resolve(UPLOADS_ROOT, requested);
  if (!resolved.startsWith(UPLOADS_ROOT + path.sep) || !fs.existsSync(resolved)) {
    res.status(404).json({ error: 'File not found.' });
    return;
  }
  res.sendFile(resolved);
});

// ==================== AUTH & BOOTSTRAP ====================

const tutorCodeFailures = new Map<string, { count: number; resetAt: number }>();

function getActiveTutorRegistrationCode(): string {
  const envCode = process.env.TUTOR_REGISTRATION_CODE?.trim();
  if (envCode && envCode.length >= 6) return envCode.toUpperCase();
  return getSetting('tutorRegistrationCode', '').trim().toUpperCase();
}

function verifyTutorCodeTimingSafe(submitted: string, expected: string): boolean {
  if (!submitted || !expected) return false;
  const a = crypto.createHash('sha256').update(submitted.trim().toUpperCase()).digest();
  const b = crypto.createHash('sha256').update(expected.trim().toUpperCase()).digest();
  return crypto.timingSafeEqual(a, b);
}

function normalizeAcademicYear(val: unknown): 1 | 2 | 3 {
  const n = Number(val);
  if (n === 2) return 2;
  if (n === 3) return 3;
  return 1;
}

function normalizeSemester(val: unknown): 1 | 2 {
  return Number(val) === 2 ? 2 : 1;
}

app.get('/api/auth/status', (_req, res) => {
  const bootstrapped = isSystemBootstrapped();
  const requireTutorApproval = getSetting('requireTutorApproval', 'true') === 'true';
  const requireEmailVerification = getSetting('requireEmailVerification', 'false') === 'true';
  const requireTutorCode = getSetting('requireTutorCode', 'true') === 'true';
  const collegeName = getSetting('collegeName', 'College of Allied Health Sciences');
  const departmentName = getSetting('departmentName', 'Department of Physiotherapy (3-Year Ordinary Diploma)');

  // Public module list for tutor self-registration dropdown
  const rows = db
    .prepare('SELECT id, code, name, academic_year, semester FROM modules ORDER BY academic_year ASC, semester ASC, code ASC')
    .all() as Array<Record<string, unknown>>;
  const modules = rows.map((m) => ({
    id: String(m.id),
    code: String(m.code),
    name: String(m.name),
    academicYear: normalizeAcademicYear(m.academic_year),
    semester: normalizeSemester(m.semester),
  }));
  res.json({
    bootstrapped,
    requireTutorApproval,
    requireEmailVerification,
    requireTutorCode,
    collegeName,
    departmentName,
    modules,
  });
});

app.post('/api/auth/bootstrap', (req, res) => {
  try {
    if (isSystemBootstrapped()) {
      res.status(409).json({ error: 'Department is already initialized.' });
      return;
    }
    const { password, adminEmail, adminName } = req.body as {
      password?: string;
      adminEmail?: string;
      adminName?: string;
    };
    const envPass = process.env.ADMIN_PASSCODE;
    const chosenPassword = (envPass && envPass.length >= 8 ? envPass : password || '').trim();
    if (chosenPassword.length < 8) {
      res.status(400).json({ error: 'Password must be at least 8 characters.' });
      return;
    }
    const result = bootstrapDepartmentAndSeed(chosenPassword, adminEmail, adminName);
    res.json({ ok: true, ...result });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Bootstrap failed.' });
  }
});

app.post('/api/auth/login', (req, res) => {
  const { identifier, password } = req.body as { identifier?: string; password?: string };
  if (!identifier || !password) {
    res.status(400).json({ error: 'Email/Registration number and password are required.' });
    return;
  }
  const cleanId = identifier.trim();
  const userRow = db
    .prepare('SELECT * FROM users WHERE LOWER(email) = LOWER(?) OR LOWER(reg_number) = LOWER(?)')
    .get(cleanId, cleanId) as Record<string, unknown> | undefined;

  if (!userRow) {
    res.status(401).json({ error: 'Invalid credentials.' });
    return;
  }

  const valid = verifyPassword(password, String(userRow.password_hash), String(userRow.salt));
  if (!valid) {
    res.status(401).json({ error: 'Invalid credentials.' });
    return;
  }

  if (userRow.status === 'pending_approval') {
    res.status(403).json({ error: 'Your tutor account is awaiting administrator approval.' });
    return;
  }
  if (userRow.status === 'pending_verification') {
    res.status(403).json({ error: 'Please verify your email address using the link sent to your inbox.' });
    return;
  }
  if (userRow.status === 'disabled') {
    res.status(403).json({ error: 'This account has been disabled by an administrator.' });
    return;
  }

  const token = createSession(String(userRow.id));
  const user = rowToUser(userRow);
  recordAudit(user.id, user.fullName, 'LOGIN', user.email, `Signed in (${user.role})`);
  res.json({ token, user });
});

app.post('/api/auth/register', (req, res) => {
  const { role, fullName, email, regNumber, yearOfStudy, password, moduleIds, tutorAccessCode, consentAccepted } = req.body as {
    role?: 'student' | 'tutor';
    fullName?: string;
    email?: string;
    regNumber?: string;
    yearOfStudy?: number;
    password?: string;
    moduleIds?: string[];
    tutorAccessCode?: string;
    consentAccepted?: boolean;
  };

  if (!consentAccepted) {
    res.status(400).json({ error: 'You must accept the academic data retention & privacy notice.' });
    return;
  }
  if (!fullName?.trim() || !email?.trim() || !password || password.length < 8) {
    res.status(400).json({ error: 'Full name, valid email, and password (min 8 characters) are required.' });
    return;
  }
  const normRole = role === 'tutor' ? 'tutor' : 'student';
  const normEmail = email.trim().toLowerCase();

  if (normRole === 'tutor' && getSetting('requireTutorCode', 'true') === 'true') {
    const rateKey = `${req.ip || 'unknown'}`;
    const nowMs = Date.now();
    const rec = tutorCodeFailures.get(rateKey);
    if (rec && rec.resetAt > nowMs && rec.count >= 10) {
      res.status(429).json({ error: 'Too many invalid Tutor Access Code attempts. Please wait 15 minutes and try again.' });
      return;
    }

    const expectedCode = getActiveTutorRegistrationCode();
    if (!expectedCode || !tutorAccessCode || !verifyTutorCodeTimingSafe(tutorAccessCode, expectedCode)) {
      const nextCount = rec && rec.resetAt > nowMs ? rec.count + 1 : 1;
      tutorCodeFailures.set(rateKey, {
        count: nextCount,
        resetAt: rec && rec.resetAt > nowMs ? rec.resetAt : nowMs + 15 * 60 * 1000,
      });
      recordAudit(
        'anonymous',
        normEmail,
        'TUTOR_SIGNUP_BLOCKED',
        normEmail,
        'Rejected tutor self-registration due to invalid or missing admin access code.'
      );
      res.status(403).json({
        error: 'Invalid or missing Tutor Access Code. Request the current access code from your department administrator.',
      });
      return;
    }
    tutorCodeFailures.delete(rateKey);
  }

  if (normRole === 'student' && !regNumber?.trim()) {
    res.status(400).json({ error: 'Registration Number is required for students.' });
    return;
  }

  const existingEmail = db.prepare('SELECT id FROM users WHERE LOWER(email) = ?').get(normEmail);
  if (existingEmail) {
    res.status(409).json({ error: 'An account with this email already exists.' });
    return;
  }

  if (normRole === 'student' && regNumber) {
    const existingReg = db
      .prepare('SELECT id FROM users WHERE LOWER(reg_number) = LOWER(?)')
      .get(regNumber.trim());
    if (existingReg) {
      res.status(409).json({ error: 'This Registration Number is already registered.' });
      return;
    }
  }

  const requireEmailVerif = getSetting('requireEmailVerification', 'false') === 'true';
  const requireTutorApproval = getSetting('requireTutorApproval', 'true') === 'true';

  let status = 'active';
  let verificationToken: string | null = null;
  if (requireEmailVerif) {
    status = 'pending_verification';
    verificationToken = makeId('vrf');
  } else if (normRole === 'tutor' && requireTutorApproval) {
    status = 'pending_approval';
  }

  const { hash, salt } = hashPassword(password);
  const id = makeId(normRole === 'tutor' ? 'tut' : 'stu');
  const now = new Date().toISOString();
  const modList = Array.isArray(moduleIds) ? moduleIds : [];

  const normYear = normRole === 'student' ? normalizeAcademicYear(yearOfStudy) : 1;

  db.prepare(`
    INSERT INTO users (id, role, full_name, email, reg_number, year_of_study, password_hash, salt, module_ids, accommodation, extra_time_multiplier, status, verification_token, consent_accepted_at, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 1.5, ?, ?, ?, ?)
  `).run(
    id,
    normRole,
    fullName.trim(),
    normEmail,
    normRole === 'student' ? regNumber!.trim() : null,
    normYear,
    hash,
    salt,
    JSON.stringify(modList),
    status,
    verificationToken,
    now,
    now
  );

  if (normRole === 'tutor' && status === 'active' && modList.length > 0) {
    const allMods = db.prepare('SELECT id, tutor_ids FROM modules').all() as Array<{ id: string; tutor_ids: string }>;
    for (const m of allMods) {
      if (modList.includes(m.id)) {
        const currentTutors: string[] = JSON.parse(m.tutor_ids || '[]');
        if (!currentTutors.includes(id)) {
          db.prepare('UPDATE modules SET tutor_ids = ? WHERE id = ?').run(JSON.stringify([...currentTutors, id]), m.id);
        }
      }
    }
  }

  if (verificationToken) {
    queueEmail(
      normEmail,
      'Verify your Physiotherapy CA account',
      `Hello ${fullName.trim()},\n\nUse verification code: ${verificationToken} (or click verify in the app) to activate your account.`
    );
  }

  recordAudit(id, fullName.trim(), 'REGISTER', normEmail, `Registered as ${normRole} (status: ${status})`);

  if (status === 'active') {
    const token = createSession(id);
    const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as Record<string, unknown>;
    res.json({ ok: true, status, token, user: rowToUser(userRow) });
  } else {
    res.json({
      ok: true,
      status,
      verificationTokenPreview: verificationToken || undefined,
      message:
        status === 'pending_verification'
          ? 'Account created. Verify your email to continue.'
          : 'Tutor account created and awaiting administrator approval.',
    });
  }
});

app.post('/api/auth/verify-email', (req, res) => {
  const { token } = req.body as { token?: string };
  if (!token) {
    res.status(400).json({ error: 'Verification token required.' });
    return;
  }
  const userRow = db.prepare('SELECT * FROM users WHERE verification_token = ?').get(token.trim()) as
    | Record<string, unknown>
    | undefined;
  if (!userRow) {
    res.status(404).json({ error: 'Invalid or expired verification token.' });
    return;
  }
  const requireTutorApproval = getSetting('requireTutorApproval', 'true') === 'true';
  const nextStatus = userRow.role === 'tutor' && requireTutorApproval ? 'pending_approval' : 'active';
  db.prepare('UPDATE users SET status = ?, verification_token = NULL WHERE id = ?').run(nextStatus, String(userRow.id));
  res.json({ ok: true, status: nextStatus });
});

app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
  res.json({ user: req.user });
});

app.post('/api/auth/logout', requireAuth, (req: AuthedRequest, res) => {
  if (req.sessionToken) destroySession(req.sessionToken);
  res.json({ ok: true });
});

// ==================== MODULES & ENROLMENT ====================

function mapModuleRow(m: Record<string, unknown>) {
  return {
    id: String(m.id),
    name: String(m.name),
    code: String(m.code),
    academicYear: normalizeAcademicYear(m.academic_year),
    semester: normalizeSemester(m.semester),
    description: String(m.description || ''),
    tutorIds: JSON.parse(String(m.tutor_ids || '[]')),
    passMark: Number(m.pass_mark || 50),
    caMethod: String(m.ca_method || 'weighted'),
    caWeights: JSON.parse(String(m.ca_weights || '{}')),
    createdAt: String(m.created_at),
  };
}

app.get('/api/modules', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  let rows: Array<Record<string, unknown>> = [];
  if (user.role === 'admin') {
    rows = db.prepare('SELECT * FROM modules ORDER BY academic_year ASC, semester ASC, code ASC').all() as Array<Record<string, unknown>>;
  } else if (user.role === 'tutor') {
    const all = db.prepare('SELECT * FROM modules ORDER BY academic_year ASC, semester ASC, code ASC').all() as Array<Record<string, unknown>>;
    rows = all.filter((m) => {
      const tutors: string[] = JSON.parse(String(m.tutor_ids || '[]'));
      return tutors.includes(user.id) || user.moduleIds.includes(String(m.id));
    });
  } else {
    rows = db
      .prepare(
        `SELECT m.* FROM modules m
         JOIN enrollments e ON e.module_id = m.id
         WHERE e.student_id = ?
         ORDER BY m.academic_year ASC, m.semester ASC, m.code ASC`
      )
      .all(user.id) as Array<Record<string, unknown>>;
  }

  res.json({ modules: rows.map(mapModuleRow) });
});

app.get('/api/modules/catalog', requireAuth, requireRole('admin', 'tutor'), (_req: AuthedRequest, res) => {
  const rows = db
    .prepare('SELECT * FROM modules ORDER BY academic_year ASC, semester ASC, code ASC')
    .all() as Array<Record<string, unknown>>;
  res.json({ modules: rows.map(mapModuleRow) });
});

app.post('/api/tutor/my-modules', requireAuth, requireRole('admin', 'tutor'), (req: AuthedRequest, res) => {
  const { moduleIds } = req.body as { moduleIds?: string[] };
  if (!Array.isArray(moduleIds)) {
    res.status(400).json({ error: 'moduleIds must be an array.' });
    return;
  }

  const requested = Array.from(new Set(moduleIds.map((id) => String(id).trim()).filter(Boolean)));
  const allMods = db.prepare('SELECT id, code, tutor_ids FROM modules').all() as Array<{
    id: string;
    code: string;
    tutor_ids: string;
  }>;
  const validIds = new Set(allMods.map((m) => m.id));
  const invalidIds = requested.filter((id) => !validIds.has(id));
  if (invalidIds.length > 0) {
    res.status(400).json({ error: 'One or more selected modules do not exist.' });
    return;
  }

  const userId = req.user!.id;
  const tx = db.transaction(() => {
    db.prepare('UPDATE users SET module_ids = ? WHERE id = ?').run(JSON.stringify(requested), userId);
    for (const m of allMods) {
      const currentTutors: string[] = JSON.parse(m.tutor_ids || '[]');
      const shouldHave = requested.includes(m.id);
      const nextTutors = shouldHave
        ? Array.from(new Set([...currentTutors, userId]))
        : currentTutors.filter((tid) => tid !== userId);
      db.prepare('UPDATE modules SET tutor_ids = ? WHERE id = ?').run(JSON.stringify(nextTutors), m.id);
    }
  });
  tx();

  recordAudit(
    userId,
    req.user!.fullName,
    'TUTOR_SELECT_MODULES',
    req.user!.email,
    `Selected ${requested.length} module(s) from department catalog`
  );
  res.json({ ok: true, moduleIds: requested });
});

app.post('/api/modules', requireAuth, requireRole('admin'), (req: AuthedRequest, res) => {
  const { name, code, academicYear, semester, description, passMark, caMethod, caWeights, tutorIds } = req.body as {
    name?: string;
    code?: string;
    academicYear?: number;
    semester?: number;
    description?: string;
    passMark?: number;
    caMethod?: string;
    caWeights?: Record<string, number>;
    tutorIds?: string[];
  };

  if (!name?.trim() || !code?.trim()) {
    res.status(400).json({ error: 'Module code and name are required.' });
    return;
  }

  const normCode = code.trim().toUpperCase();
  const existingCode = db.prepare('SELECT id FROM modules WHERE UPPER(code) = ?').get(normCode);
  if (existingCode) {
    res.status(409).json({ error: `A module with code ${normCode} already exists.` });
    return;
  }

  const assignedTutors = Array.isArray(tutorIds) ? tutorIds : [];
  const weights = caWeights || { quiz: 25, test: 35, assignment: 20, practical: 20 };
  if (caMethod === 'weighted') {
    const sum = Number(weights.quiz || 0) + Number(weights.test || 0) + Number(weights.assignment || 0) + Number(weights.practical || 0);
    if (Math.abs(sum - 100) > 0.01) {
      res.status(400).json({ error: 'CA weights must total 100%.' });
      return;
    }
  }

  const yearVal = normalizeAcademicYear(academicYear);
  const semVal = normalizeSemester(semester);
  const id = makeId('mod');
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO modules (id, name, code, academic_year, semester, description, tutor_ids, pass_mark, ca_method, ca_weights, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    name.trim(),
    normCode,
    yearVal,
    semVal,
    (description || '').trim(),
    JSON.stringify(assignedTutors),
    Number(passMark ?? 50),
    caMethod || 'weighted',
    JSON.stringify(weights),
    now
  );

  recordAudit(
    req.user!.id,
    req.user!.fullName,
    'CREATE_MODULE',
    normCode,
    `Admin created Year ${yearVal} Semester ${semVal === 2 ? 'II' : 'I'} module ${name.trim()}`
  );
  res.json({ ok: true, id });
});

app.patch('/api/modules/:moduleId', requireAuth, requireRole('admin', 'tutor'), (req: AuthedRequest, res) => {
  const { moduleId } = req.params;
  if (!canAccessModule(req.user!, moduleId)) {
    res.status(403).json({ error: 'Authorization error: not assigned to this module.' });
    return;
  }
  const { name, code, academicYear, semester, description, passMark, caMethod, caWeights, tutorIds } = req.body as {
    name?: string;
    code?: string;
    academicYear?: number;
    semester?: number;
    description?: string;
    passMark?: number;
    caMethod?: string;
    caWeights?: Record<string, number>;
    tutorIds?: string[];
  };

  if (caMethod === 'weighted' && caWeights) {
    const sum = Number(caWeights.quiz || 0) + Number(caWeights.test || 0) + Number(caWeights.assignment || 0) + Number(caWeights.practical || 0);
    if (Math.abs(sum - 100) > 0.01) {
      res.status(400).json({ error: 'Weighted CA categories must total exactly 100%.' });
      return;
    }
  }

  const existing = db.prepare('SELECT * FROM modules WHERE id = ?').get(moduleId) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Module not found.' });
    return;
  }

  const isAdmin = req.user!.role === 'admin';
  const nextYear = isAdmin && academicYear !== undefined ? normalizeAcademicYear(academicYear) : normalizeAcademicYear(existing.academic_year);
  const nextSem = isAdmin && semester !== undefined ? normalizeSemester(semester) : normalizeSemester(existing.semester);
  const nextName = isAdmin && name !== undefined ? name.trim() : String(existing.name);
  const nextCode = isAdmin && code !== undefined ? code.trim().toUpperCase() : String(existing.code);

  if (isAdmin && !nextName) {
    res.status(400).json({ error: 'Module name cannot be empty.' });
    return;
  }
  if (isAdmin && !nextCode) {
    res.status(400).json({ error: 'Module code cannot be empty.' });
    return;
  }
  if (isAdmin && code !== undefined) {
    const dup = db.prepare('SELECT id FROM modules WHERE UPPER(code) = ? AND id != ?').get(nextCode, moduleId);
    if (dup) {
      res.status(409).json({ error: `A module with code ${nextCode} already exists.` });
      return;
    }
  }

  db.prepare(`
    UPDATE modules
    SET name = ?, code = ?, academic_year = ?, semester = ?, description = ?, pass_mark = ?, ca_method = ?, ca_weights = ?, tutor_ids = ?
    WHERE id = ?
  `).run(
    nextName,
    nextCode,
    nextYear,
    nextSem,
    description !== undefined ? description.trim() : String(existing.description || ''),
    passMark !== undefined ? Number(passMark) : Number(existing.pass_mark),
    caMethod || String(existing.ca_method),
    caWeights ? JSON.stringify(caWeights) : String(existing.ca_weights),
    tutorIds && isAdmin ? JSON.stringify(tutorIds) : String(existing.tutor_ids),
    moduleId
  );

  recordAudit(
    req.user!.id,
    req.user!.fullName,
    'UPDATE_MODULE',
    moduleId,
    `Updated ${nextCode} (Year ${nextYear}, Sem ${nextSem === 2 ? 'II' : 'I'}, CA method: ${caMethod || existing.ca_method})`
  );
  res.json({ ok: true });
});

app.delete('/api/modules/:moduleId', requireAuth, requireRole('admin'), (req: AuthedRequest, res) => {
  const { moduleId } = req.params;
  const existing = db.prepare('SELECT code, name FROM modules WHERE id = ?').get(moduleId) as
    | { code: string; name: string }
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Module not found.' });
    return;
  }

  const tx = db.transaction(() => {
    db.prepare('DELETE FROM modules WHERE id = ?').run(moduleId);
    const usersWithMods = db.prepare('SELECT id, module_ids FROM users').all() as Array<{ id: string; module_ids: string }>;
    for (const u of usersWithMods) {
      let ids: string[] = [];
      try {
        const parsed = JSON.parse(u.module_ids || '[]');
        if (Array.isArray(parsed)) ids = parsed.map(String);
      } catch {
        ids = [];
      }
      if (ids.includes(moduleId)) {
        db.prepare('UPDATE users SET module_ids = ? WHERE id = ?').run(
          JSON.stringify(ids.filter((id: string) => id !== moduleId)),
          u.id
        );
      }
    }
  });
  tx();

  recordAudit(req.user!.id, req.user!.fullName, 'DELETE_MODULE', existing.code, `Deleted module ${existing.name}`);
  res.json({ ok: true });
});

app.get('/api/modules/:moduleId/students', requireAuth, requireRole('admin', 'tutor'), (req: AuthedRequest, res) => {
  const { moduleId } = req.params;
  if (!canAccessModule(req.user!, moduleId)) {
    res.status(403).json({ error: 'Authorization error: not assigned to this module.' });
    return;
  }
  const rows = db
    .prepare(
      `SELECT u.*, e.enrolled_at FROM users u
       JOIN enrollments e ON e.student_id = u.id
       WHERE e.module_id = ?
       ORDER BY u.full_name ASC`
    )
    .all(moduleId) as Array<Record<string, unknown>>;

  res.json({
    students: rows.map((r) => ({ ...rowToUser(r), enrolledAt: String(r.enrolled_at) })),
  });
});

app.post('/api/modules/:moduleId/enroll', requireAuth, requireRole('admin', 'tutor'), (req: AuthedRequest, res) => {
  const { moduleId } = req.params;
  if (!canAccessModule(req.user!, moduleId)) {
    res.status(403).json({ error: 'Authorization error: not assigned to this module.' });
    return;
  }
  const { identifiers } = req.body as { identifiers?: string[] };
  if (!Array.isArray(identifiers) || identifiers.length === 0) {
    res.status(400).json({ error: 'Provide at least one student email or registration number.' });
    return;
  }

  const enrolled: string[] = [];
  const notFound: string[] = [];
  const now = new Date().toISOString();

  const ins = db.prepare('INSERT OR IGNORE INTO enrollments (module_id, student_id, enrolled_at) VALUES (?, ?, ?)');
  for (const raw of identifiers) {
    const idClean = raw.trim();
    if (!idClean) continue;
    const stu = db
      .prepare("SELECT id, full_name, email FROM users WHERE role = 'student' AND (LOWER(email) = LOWER(?) OR LOWER(reg_number) = LOWER(?))")
      .get(idClean, idClean) as { id: string; full_name: string; email: string } | undefined;
    if (!stu) {
      notFound.push(idClean);
    } else {
      ins.run(moduleId, stu.id, now);
      enrolled.push(stu.full_name);
      createNotification(stu.id, 'system', 'Module Enrolment', `You have been enrolled in module ${moduleId}.`);
    }
  }

  recordAudit(
    req.user!.id,
    req.user!.fullName,
    'ENROLL_STUDENTS',
    moduleId,
    `Enrolled ${enrolled.length} student(s); ${notFound.length} unmatched.`
  );
  res.json({ ok: true, enrolled, notFound });
});

app.delete('/api/modules/:moduleId/students/:studentId', requireAuth, requireRole('admin', 'tutor'), (req: AuthedRequest, res) => {
  const { moduleId, studentId } = req.params;
  if (!canAccessModule(req.user!, moduleId)) {
    res.status(403).json({ error: 'Authorization error.' });
    return;
  }
  db.prepare('DELETE FROM enrollments WHERE module_id = ? AND student_id = ?').run(moduleId, studentId);
  recordAudit(req.user!.id, req.user!.fullName, 'UNENROLL_STUDENT', moduleId, `Removed student ${studentId}`);
  res.json({ ok: true });
});

app.patch('/api/students/:studentId/accommodation', requireAuth, requireRole('admin', 'tutor'), (req: AuthedRequest, res) => {
  const { studentId } = req.params;
  const { accommodation, extraTimeMultiplier, moduleId } = req.body as {
    accommodation?: boolean;
    extraTimeMultiplier?: number;
    moduleId?: string;
  };
  if (req.user!.role === 'tutor' && moduleId && !canAccessModule(req.user!, moduleId)) {
    res.status(403).json({ error: 'Authorization error.' });
    return;
  }
  const target = db.prepare("SELECT * FROM users WHERE id = ? AND role = 'student'").get(studentId) as
    | Record<string, unknown>
    | undefined;
  if (!target) {
    res.status(404).json({ error: 'Student not found.' });
    return;
  }
  const nextAcc = accommodation ? 1 : 0;
  const mult = Math.max(1, Math.min(3, Number(extraTimeMultiplier || 1.5)));
  db.prepare('UPDATE users SET accommodation = ?, extra_time_multiplier = ? WHERE id = ?').run(nextAcc, mult, studentId);

  recordAudit(
    req.user!.id,
    req.user!.fullName,
    'TOGGLE_ACCOMMODATION',
    String(target.full_name),
    `Accommodation=${Boolean(nextAcc)}, Multiplier=${mult}x`
  );
  res.json({ ok: true });
});

app.post('/api/students/:studentId/reset-password', requireAuth, requireRole('admin', 'tutor'), (req: AuthedRequest, res) => {
  const { studentId } = req.params;
  const { newPassword, moduleId } = req.body as { newPassword?: string; moduleId?: string };
  if (!newPassword || newPassword.length < 8) {
    res.status(400).json({ error: 'New password must be at least 8 characters.' });
    return;
  }
  const target = db.prepare('SELECT * FROM users WHERE id = ?').get(studentId) as Record<string, unknown> | undefined;
  if (!target) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  if (req.user!.role === 'tutor') {
    if (target.role !== 'student') {
      res.status(403).json({ error: 'Tutors can only reset passwords for students in their own modules.' });
      return;
    }
    const enrolledInTutorMod = moduleId
      ? canAccessModule(req.user!, moduleId) &&
        Boolean(db.prepare('SELECT 1 FROM enrollments WHERE module_id = ? AND student_id = ?').get(moduleId, studentId))
      : false;
    if (!enrolledInTutorMod) {
      res.status(403).json({ error: 'Student is not enrolled in your module.' });
      return;
    }
  }

  const { hash, salt } = hashPassword(newPassword);
  db.prepare('UPDATE users SET password_hash = ?, salt = ? WHERE id = ?').run(hash, salt, studentId);
  recordAudit(req.user!.id, req.user!.fullName, 'RESET_PASSWORD', String(target.email), 'Password reset by staff');
  res.json({ ok: true });
});

// ==================== QUESTION BANK & PARSING ====================

app.get('/api/modules/:moduleId/questions', requireAuth, requireRole('admin', 'tutor'), (req: AuthedRequest, res) => {
  const { moduleId } = req.params;
  if (!canAccessModule(req.user!, moduleId)) {
    res.status(403).json({ error: 'Authorization error.' });
    return;
  }
  const rows = db.prepare('SELECT * FROM question_bank WHERE module_id = ? ORDER BY created_at DESC').all(moduleId) as Array<
    Record<string, unknown>
  >;
  res.json({ questions: rows.map(mapQuestionRow) });
});

app.post('/api/modules/:moduleId/questions', requireAuth, requireRole('admin', 'tutor'), (req: AuthedRequest, res) => {
  const { moduleId } = req.params;
  if (!canAccessModule(req.user!, moduleId)) {
    res.status(403).json({ error: 'Authorization error.' });
    return;
  }
  const { items } = req.body as {
    items?: Array<{
      type: string;
      stem: string;
      options: string[];
      correctAnswer: string;
      explanation?: string;
      difficulty?: string;
      tags?: string[];
      typoTolerant?: boolean;
      points?: number;
    }>;
  };
  if (!Array.isArray(items) || items.length === 0) {
    res.status(400).json({ error: 'Provide at least one question.' });
    return;
  }

  const now = new Date().toISOString();
  const ins = db.prepare(`
    INSERT INTO question_bank (id, module_id, type, stem, options, correct_answer, explanation, difficulty, tags, typo_tolerant, points, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const createdIds: string[] = [];
  const tx = db.transaction(() => {
    for (const q of items) {
      const id = makeId('q');
      ins.run(
        id,
        moduleId,
        q.type,
        q.stem.trim(),
        JSON.stringify(q.options || []),
        q.correctAnswer.trim(),
        (q.explanation || '').trim(),
        q.difficulty || 'medium',
        JSON.stringify(q.tags || []),
        q.typoTolerant !== false ? 1 : 0,
        Number(q.points || 1),
        now
      );
      createdIds.push(id);
    }
  });
  tx();

  recordAudit(req.user!.id, req.user!.fullName, 'ADD_QUESTIONS', moduleId, `Added ${createdIds.length} question(s) to bank`);
  res.json({ ok: true, ids: createdIds });
});

app.patch('/api/questions/:questionId', requireAuth, requireRole('admin', 'tutor'), (req: AuthedRequest, res) => {
  const { questionId } = req.params;
  const existing = db.prepare('SELECT * FROM question_bank WHERE id = ?').get(questionId) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Question not found.' });
    return;
  }
  if (!canAccessModule(req.user!, String(existing.module_id))) {
    res.status(403).json({ error: 'Authorization error.' });
    return;
  }
  const { stem, options, correctAnswer, explanation, typoTolerant, points, type } = req.body as Record<string, unknown>;
  db.prepare(`
    UPDATE question_bank
    SET type = ?, stem = ?, options = ?, correct_answer = ?, explanation = ?, typo_tolerant = ?, points = ?
    WHERE id = ?
  `).run(
    type ? String(type) : String(existing.type),
    stem !== undefined ? String(stem) : String(existing.stem),
    options !== undefined ? JSON.stringify(options) : String(existing.options),
    correctAnswer !== undefined ? String(correctAnswer) : String(existing.correct_answer),
    explanation !== undefined ? String(explanation) : String(existing.explanation || ''),
    typoTolerant !== undefined ? (typoTolerant ? 1 : 0) : Number(existing.typo_tolerant),
    points !== undefined ? Number(points) : Number(existing.points),
    questionId
  );
  res.json({ ok: true });
});

app.delete('/api/questions/:questionId', requireAuth, requireRole('admin', 'tutor'), (req: AuthedRequest, res) => {
  const { questionId } = req.params;
  const existing = db.prepare('SELECT module_id FROM question_bank WHERE id = ?').get(questionId) as { module_id: string } | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Question not found.' });
    return;
  }
  if (!canAccessModule(req.user!, existing.module_id)) {
    res.status(403).json({ error: 'Authorization error.' });
    return;
  }
  db.prepare('DELETE FROM question_bank WHERE id = ?').run(questionId);
  res.json({ ok: true });
});

app.post('/api/parse/docx', requireAuth, requireRole('admin', 'tutor'), upload.single('file'), async (req: AuthedRequest, res) => {
  try {
    if (!req.file) {
      res.status(400).json({ error: 'Upload a .docx Word file.' });
      return;
    }
    const ext = path.extname(req.file.originalname).toLowerCase();
    if (ext !== '.docx') {
      fs.unlinkSync(req.file.path);
      res.status(400).json({ error: 'Only .docx Word files are supported for question parsing.' });
      return;
    }
    const extracted = await mammoth.extractRawText({ path: req.file.path });
    fs.unlinkSync(req.file.path);
    const parsed = parseQuestionText(extracted.value);
    res.json({ rawText: extracted.value, ...parsed });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to parse Word document.' });
  }
});

app.post('/api/ai/parse-questions', requireAuth, requireRole('admin', 'tutor'), async (req: AuthedRequest, res) => {
  try {
    const { rawText } = req.body as { rawText?: string };
    if (!rawText || !rawText.trim()) {
      res.status(400).json({ error: 'Provide raw text to parse.' });
      return;
    }
    const questions = await parseWithGemini(rawText);
    res.json({ questions });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Gemini parsing failed.' });
  }
});

// ==================== ASSESSMENTS & RUBRICS ====================

app.get('/api/modules/:moduleId/rubrics', requireAuth, requireRole('admin', 'tutor'), (req: AuthedRequest, res) => {
  const { moduleId } = req.params;
  if (!canAccessModule(req.user!, moduleId)) {
    res.status(403).json({ error: 'Authorization error.' });
    return;
  }
  const rows = db.prepare('SELECT * FROM rubrics WHERE module_id = ? ORDER BY created_at DESC').all(moduleId) as Array<
    Record<string, unknown>
  >;
  res.json({
    rubrics: rows.map((r) => ({
      id: String(r.id),
      moduleId: String(r.module_id),
      name: String(r.name),
      criteria: JSON.parse(String(r.criteria_json || '[]')),
      createdAt: String(r.created_at),
    })),
  });
});

app.post('/api/modules/:moduleId/rubrics', requireAuth, requireRole('admin', 'tutor'), (req: AuthedRequest, res) => {
  const { moduleId } = req.params;
  if (!canAccessModule(req.user!, moduleId)) {
    res.status(403).json({ error: 'Authorization error.' });
    return;
  }
  const { name, criteria } = req.body as { name?: string; criteria?: unknown[] };
  if (!name?.trim() || !Array.isArray(criteria) || criteria.length === 0) {
    res.status(400).json({ error: 'Rubric name and at least one criterion are required.' });
    return;
  }
  const id = makeId('rub');
  db.prepare('INSERT INTO rubrics (id, module_id, name, criteria_json, created_at) VALUES (?, ?, ?, ?, ?)').run(
    id,
    moduleId,
    name.trim(),
    JSON.stringify(criteria),
    new Date().toISOString()
  );
  res.json({ ok: true, id });
});

app.get('/api/modules/:moduleId/assessments', requireAuth, (req: AuthedRequest, res) => {
  const { moduleId } = req.params;
  if (!canAccessModule(req.user!, moduleId)) {
    res.status(403).json({ error: 'Authorization error: not enrolled or assigned to this module.' });
    return;
  }
  const rows = db.prepare('SELECT * FROM assessments WHERE module_id = ? ORDER BY created_at DESC').all(moduleId) as Array<
    Record<string, unknown>
  >;
  let list = rows.map(mapAssessmentRow);

  if (req.user!.role === 'student') {
    list = list
      .filter((a) => a.status !== 'draft')
      .map((a) => ({
        ...a,
        accessCode: a.accessCode ? 'PROTECTED' : undefined,
      }));
  }
  res.json({ assessments: list });
});

app.post('/api/modules/:moduleId/assessments', requireAuth, requireRole('admin', 'tutor'), (req: AuthedRequest, res) => {
  const { moduleId } = req.params;
  if (!canAccessModule(req.user!, moduleId)) {
    res.status(403).json({ error: 'Authorization error.' });
    return;
  }

  const {
    type,
    title,
    instructions,
    settings,
    openAt,
    closeAt,
    durationMin,
    accessCode,
    status,
    questionIds,
    maxScore,
  } = req.body as {
    type: 'quiz' | 'test' | 'assignment' | 'practical';
    title: string;
    instructions: string;
    settings: Record<string, unknown>;
    openAt?: string;
    closeAt?: string;
    durationMin?: number;
    accessCode?: string;
    status?: 'draft' | 'published' | 'closed';
    questionIds?: string[];
    maxScore?: number;
  };

  if (!title?.trim()) {
    res.status(400).json({ error: 'Assessment title is required.' });
    return;
  }

  const id = makeId('asm');
  const now = new Date().toISOString();

  let computedMax = Number(maxScore || 100);
  const qList = Array.isArray(questionIds) ? questionIds : [];
  if ((type === 'quiz' || type === 'test') && qList.length > 0) {
    const placeholders = qList.map(() => '?').join(',');
    const qRows = db.prepare(`SELECT id, points FROM question_bank WHERE id IN (${placeholders})`).all(...qList) as Array<{
      id: string;
      points: number;
    }>;
    const ptsMap = new Map(qRows.map((q) => [q.id, Number(q.points || 1)]));
    if (settings?.questionSelection === 'random_draw' && Number(settings?.randomDrawCount) > 0) {
      const drawN = Math.min(Number(settings.randomDrawCount), qList.length);
      computedMax = qList.slice(0, drawN).reduce((acc, qid) => acc + (ptsMap.get(qid) || 1), 0);
    } else {
      computedMax = qList.reduce((acc, qid) => acc + (ptsMap.get(qid) || 1), 0);
    }
  } else if (type === 'practical' && settings?.practicalMode === 'osce_checklist' && Array.isArray(settings?.osceStations)) {
    computedMax = (settings.osceStations as Array<{ maxPoints: number }>).reduce((acc, s) => acc + Number(s.maxPoints || 0), 0);
  }

  const tx = db.transaction(() => {
    db.prepare(`
      INSERT INTO assessments (id, module_id, type, title, instructions, settings_json, open_at, close_at, duration_min, code, status, max_score, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      moduleId,
      type,
      title.trim(),
      instructions || '',
      JSON.stringify(settings || {}),
      openAt || null,
      closeAt || null,
      durationMin ? Number(durationMin) : null,
      accessCode?.trim() || null,
      status || 'published',
      computedMax,
      now
    );

    const insAQ = db.prepare('INSERT INTO assessment_questions (assessment_id, question_id, sort_order, points) VALUES (?, ?, ?, ?)');
    qList.forEach((qid, idx) => {
      const qRow = db.prepare('SELECT points FROM question_bank WHERE id = ?').get(qid) as { points: number } | undefined;
      insAQ.run(id, qid, idx + 1, qRow ? Number(qRow.points) : 1);
    });
  });
  tx();

  if ((status || 'published') === 'published') {
    const enrolled = db.prepare('SELECT student_id FROM enrollments WHERE module_id = ?').all(moduleId) as Array<{
      student_id: string;
    }>;
    for (const s of enrolled) {
      createNotification(
        s.student_id,
        'task',
        `New ${type} posted: ${title.trim()}`,
        closeAt ? `Due by ${new Date(closeAt).toLocaleString()}` : 'Available in your module dashboard.'
      );
    }
  }

  recordAudit(req.user!.id, req.user!.fullName, 'CREATE_ASSESSMENT', id, `Created ${type}: ${title.trim()}`);
  res.json({ ok: true, id });
});

app.patch('/api/assessments/:assessmentId/status', requireAuth, requireRole('admin', 'tutor'), (req: AuthedRequest, res) => {
  const { assessmentId } = req.params;
  const { status } = req.body as { status: 'draft' | 'published' | 'closed' };
  const row = db.prepare('SELECT * FROM assessments WHERE id = ?').get(assessmentId) as Record<string, unknown> | undefined;
  if (!row) {
    res.status(404).json({ error: 'Assessment not found.' });
    return;
  }
  if (!canAccessModule(req.user!, String(row.module_id))) {
    res.status(403).json({ error: 'Authorization error.' });
    return;
  }
  db.prepare('UPDATE assessments SET status = ? WHERE id = ?').run(status, assessmentId);
  res.json({ ok: true });
});

// ==================== QUIZ / TEST ATTEMPTS & INTEGRITY ====================

app.get('/api/assessments/:assessmentId/my-attempts', requireAuth, (req: AuthedRequest, res) => {
  const { assessmentId } = req.params;
  const asmRow = db.prepare('SELECT * FROM assessments WHERE id = ?').get(assessmentId) as Record<string, unknown> | undefined;
  if (!asmRow) {
    res.status(404).json({ error: 'Assessment not found.' });
    return;
  }
  if (!canAccessModule(req.user!, String(asmRow.module_id))) {
    res.status(403).json({ error: 'Authorization error.' });
    return;
  }

  const attempts = db
    .prepare('SELECT * FROM attempts WHERE assessment_id = ? AND student_id = ? ORDER BY started_at DESC')
    .all(assessmentId, req.user!.id) as Array<Record<string, unknown>>;

  // Check if any in_progress attempt has expired server-side
  for (const at of attempts) {
    if (at.status === 'in_progress' && at.server_deadline_at && new Date(String(at.server_deadline_at)).getTime() <= Date.now()) {
      finalizeQuizAttempt(String(at.id), 'auto_submitted');
    }
  }

  const refreshed = db
    .prepare('SELECT * FROM attempts WHERE assessment_id = ? AND student_id = ? ORDER BY started_at DESC')
    .all(assessmentId, req.user!.id) as Array<Record<string, unknown>>;

  res.json({
    attempts: refreshed.map((at) => ({
      id: String(at.id),
      assessmentId: String(at.assessment_id),
      studentId: String(at.student_id),
      startedAt: String(at.started_at),
      serverDeadlineAt: at.server_deadline_at ? String(at.server_deadline_at) : undefined,
      submittedAt: at.submitted_at ? String(at.submitted_at) : undefined,
      score: Number(at.score || 0),
      maxScore: Number(at.max_score || 0),
      status: String(at.status),
      integrityFlags: Number(at.integrity_flags || 0),
      accommodationUsed: Boolean(at.accommodation_used),
      questionOrder: JSON.parse(String(at.question_order || '[]')),
    })),
  });
});

app.post('/api/assessments/:assessmentId/start', requireAuth, requireRole('student'), (req: AuthedRequest, res) => {
  const { assessmentId } = req.params;
  const { accessCode } = req.body as { accessCode?: string };
  const user = req.user!;

  const asmRow = db.prepare('SELECT * FROM assessments WHERE id = ?').get(assessmentId) as Record<string, unknown> | undefined;
  if (!asmRow) {
    res.status(404).json({ error: 'Assessment not found.' });
    return;
  }
  const assessment = mapAssessmentRow(asmRow);
  if (!canAccessModule(user, assessment.moduleId)) {
    res.status(403).json({ error: 'Authorization error: not enrolled in this module.' });
    return;
  }
  if (assessment.status !== 'published') {
    res.status(400).json({ error: 'This assessment is not currently open.' });
    return;
  }

  const nowMs = Date.now();
  if (assessment.openAt && new Date(assessment.openAt).getTime() > nowMs) {
    res.status(400).json({ error: `Assessment opens at ${new Date(assessment.openAt).toLocaleString()}.` });
    return;
  }
  const graceMs = (assessment.settings.graceMinutes || 0) * 60 * 1000;
  if (assessment.closeAt && new Date(assessment.closeAt).getTime() + graceMs < nowMs) {
    res.status(400).json({ error: 'Availability window for this assessment has closed.' });
    return;
  }

  if (assessment.accessCode && assessment.accessCode.trim() !== (accessCode || '').trim()) {
    res.status(403).json({ error: 'Invalid access code.' });
    return;
  }

  // Resume existing in-progress attempt if not expired
  const inProgress = db
    .prepare("SELECT * FROM attempts WHERE assessment_id = ? AND student_id = ? AND status = 'in_progress' ORDER BY started_at DESC LIMIT 1")
    .get(assessmentId, user.id) as Record<string, unknown> | undefined;

  if (inProgress) {
    if (inProgress.server_deadline_at && new Date(String(inProgress.server_deadline_at)).getTime() <= nowMs) {
      finalizeQuizAttempt(String(inProgress.id), 'auto_submitted');
    } else {
      const qOrder: string[] = JSON.parse(String(inProgress.question_order || '[]'));
      const optOrders: Record<string, number[]> = JSON.parse(String(inProgress.option_orders || '{}'));
      const respRows = db.prepare('SELECT question_id, answer FROM responses WHERE attempt_id = ?').all(String(inProgress.id)) as Array<{
        question_id: string;
        answer: string;
      }>;
      const questionsPayload = buildStudentQuestionsPayload(qOrder, optOrders);
      res.json({
        attempt: {
          id: String(inProgress.id),
          assessmentId,
          studentId: user.id,
          startedAt: String(inProgress.started_at),
          serverDeadlineAt: inProgress.server_deadline_at ? String(inProgress.server_deadline_at) : undefined,
          status: 'in_progress',
          integrityFlags: Number(inProgress.integrity_flags || 0),
          accommodationUsed: Boolean(inProgress.accommodation_used),
          questionOrder: qOrder,
        },
        questions: questionsPayload,
        savedAnswers: Object.fromEntries(respRows.map((r) => [r.question_id, r.answer])),
      });
      return;
    }
  }

  const prevCountRow = db
    .prepare("SELECT COUNT(*) as cnt FROM attempts WHERE assessment_id = ? AND student_id = ? AND status != 'in_progress'")
    .get(assessmentId, user.id) as { cnt: number };
  if (prevCountRow.cnt >= assessment.settings.maxAttempts) {
    res.status(400).json({ error: `Maximum attempts (${assessment.settings.maxAttempts}) reached.` });
    return;
  }

  // Build question order (shuffled / random draw / fixed)
  let pool = [...assessment.questionIds];
  if (assessment.settings.questionSelection === 'fixed_shuffled' || assessment.settings.questionSelection === 'random_draw') {
    pool = shuffleArray(pool);
  }
  if (assessment.settings.questionSelection === 'random_draw' && assessment.settings.randomDrawCount) {
    pool = pool.slice(0, Math.min(assessment.settings.randomDrawCount, pool.length));
  }

  const optionOrders: Record<string, number[]> = {};
  if (assessment.settings.shuffleAnswers) {
    for (const qId of pool) {
      const qRow = db.prepare('SELECT type, options FROM question_bank WHERE id = ?').get(qId) as
        | { type: string; options: string }
        | undefined;
      if (qRow && (qRow.type === 'MCQ' || qRow.type === 'MULTI_ANSWER')) {
        const opts: string[] = JSON.parse(qRow.options || '[]');
        optionOrders[qId] = shuffleArray(opts.map((_, idx) => idx));
      }
    }
  }

  // Server-authoritative deadline = min(startedAt + effectiveDuration, closeAt + grace)
  const useAccommodation = user.accommodation && assessment.settings.accommodationOverrideAllowed;
  const multiplier = useAccommodation ? user.extraTimeMultiplier || 1.5 : 1;
  let deadlineMs: number | null = null;
  if (assessment.durationMin && assessment.durationMin > 0) {
    deadlineMs = nowMs + Math.round(assessment.durationMin * multiplier * 60 * 1000);
  }
  if (assessment.closeAt) {
    const windowEndMs = new Date(assessment.closeAt).getTime() + graceMs;
    deadlineMs = deadlineMs !== null ? Math.min(deadlineMs, windowEndMs) : windowEndMs;
  }

  const attemptId = makeId('att');
  const startedAt = new Date(nowMs).toISOString();
  const serverDeadlineAt = deadlineMs !== null ? new Date(deadlineMs).toISOString() : null;

  db.prepare(`
    INSERT INTO attempts (id, assessment_id, student_id, started_at, server_deadline_at, score, max_score, status, integrity_flags, accommodation_used, question_order, option_orders)
    VALUES (?, ?, ?, ?, ?, 0, ?, 'in_progress', 0, ?, ?, ?)
  `).run(
    attemptId,
    assessmentId,
    user.id,
    startedAt,
    serverDeadlineAt,
    assessment.maxScore,
    useAccommodation ? 1 : 0,
    JSON.stringify(pool),
    JSON.stringify(optionOrders)
  );

  if (useAccommodation) {
    db.prepare('INSERT INTO integrity_log (id, attempt_id, event_type, timestamp, detail) VALUES (?, ?, ?, ?, ?)').run(
      makeId('int'),
      attemptId,
      'accommodation_active',
      startedAt,
      `Accommodation mode ON (${multiplier}x time multiplier)`
    );
  }

  const questionsPayload = buildStudentQuestionsPayload(pool, optionOrders);
  res.json({
    attempt: {
      id: attemptId,
      assessmentId,
      studentId: user.id,
      startedAt,
      serverDeadlineAt: serverDeadlineAt || undefined,
      status: 'in_progress',
      integrityFlags: 0,
      accommodationUsed: useAccommodation,
      questionOrder: pool,
    },
    questions: questionsPayload,
    savedAnswers: {},
  });
});

function shuffleArray<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function buildStudentQuestionsPayload(questionOrder: string[], optionOrders: Record<string, number[]>) {
  return questionOrder
    .map((qId) => {
      const qRow = db.prepare('SELECT * FROM question_bank WHERE id = ?').get(qId) as Record<string, unknown> | undefined;
      if (!qRow) return null;
      const q = mapQuestionRow(qRow);
      let displayOptions = q.options;
      if ((q.type === 'MCQ' || q.type === 'MULTI_ANSWER') && optionOrders[qId]) {
        displayOptions = optionOrders[qId].map((origIdx) => q.options[origIdx]).filter((v) => v !== undefined);
      }
      return {
        id: q.id,
        type: q.type,
        stem: q.stem,
        options: displayOptions,
        points: q.points,
      };
    })
    .filter(Boolean);
}

app.post('/api/attempts/:attemptId/save-response', requireAuth, requireRole('student'), (req: AuthedRequest, res) => {
  const { attemptId } = req.params;
  const { questionId, answer, timeOnQuestionSec } = req.body as {
    questionId: string;
    answer: string;
    timeOnQuestionSec?: number;
  };
  const attempt = db.prepare('SELECT * FROM attempts WHERE id = ?').get(attemptId) as Record<string, unknown> | undefined;
  if (!attempt || String(attempt.student_id) !== req.user!.id) {
    res.status(403).json({ error: 'Authorization error.' });
    return;
  }
  if (attempt.status !== 'in_progress') {
    res.status(400).json({ error: 'Attempt is already submitted.' });
    return;
  }
  // Server-authoritative deadline check
  if (attempt.server_deadline_at && new Date(String(attempt.server_deadline_at)).getTime() <= Date.now()) {
    const finalized = finalizeQuizAttempt(attemptId, 'auto_submitted');
    res.status(409).json({ error: 'Time expired — attempt auto-submitted.', autoSubmitted: true, result: finalized });
    return;
  }

  db.prepare(`
    INSERT INTO responses (attempt_id, question_id, answer, awarded_points, time_on_question)
    VALUES (?, ?, ?, 0, ?)
    ON CONFLICT(attempt_id, question_id) DO UPDATE SET
      answer = excluded.answer,
      time_on_question = responses.time_on_question + excluded.time_on_question
  `).run(attemptId, questionId, answer || '', Math.max(0, Number(timeOnQuestionSec || 0)));

  res.json({ ok: true });
});

app.post('/api/attempts/:attemptId/integrity', requireAuth, requireRole('student'), (req: AuthedRequest, res) => {
  const { attemptId } = req.params;
  const { eventType, detail } = req.body as { eventType: string; detail?: string };
  const attempt = db.prepare('SELECT * FROM attempts WHERE id = ?').get(attemptId) as Record<string, unknown> | undefined;
  if (!attempt || String(attempt.student_id) !== req.user!.id) {
    res.status(403).json({ error: 'Authorization error.' });
    return;
  }
  if (attempt.status !== 'in_progress') {
    res.json({ ok: true });
    return;
  }

  db.prepare('INSERT INTO integrity_log (id, attempt_id, event_type, timestamp, detail) VALUES (?, ?, ?, ?, ?)').run(
    makeId('int'),
    attemptId,
    eventType,
    new Date().toISOString(),
    detail || eventType
  );
  db.prepare('UPDATE attempts SET integrity_flags = integrity_flags + 1 WHERE id = ?').run(attemptId);
  res.json({ ok: true });
});

app.post('/api/attempts/:attemptId/submit', requireAuth, requireRole('student'), (req: AuthedRequest, res) => {
  const { attemptId } = req.params;
  const { answers, reason } = req.body as {
    answers?: Record<string, { answer: string; timeSec?: number }>;
    reason?: 'submitted' | 'auto_submitted';
  };
  const attempt = db.prepare('SELECT * FROM attempts WHERE id = ?').get(attemptId) as Record<string, unknown> | undefined;
  if (!attempt || String(attempt.student_id) !== req.user!.id) {
    res.status(403).json({ error: 'Authorization error.' });
    return;
  }

  if (attempt.status === 'in_progress' && answers) {
    const upsert = db.prepare(`
      INSERT INTO responses (attempt_id, question_id, answer, awarded_points, time_on_question)
      VALUES (?, ?, ?, 0, ?)
      ON CONFLICT(attempt_id, question_id) DO UPDATE SET
        answer = excluded.answer,
        time_on_question = CASE WHEN excluded.time_on_question > 0 THEN excluded.time_on_question ELSE responses.time_on_question END
    `);
    for (const [qId, payload] of Object.entries(answers)) {
      upsert.run(attemptId, qId, payload.answer || '', Number(payload.timeSec || 0));
    }
  }

  const expired =
    attempt.server_deadline_at && new Date(String(attempt.server_deadline_at)).getTime() <= Date.now();
  const finalReason = expired || reason === 'auto_submitted' ? 'auto_submitted' : 'submitted';
  const result = finalizeQuizAttempt(attemptId, finalReason);
  res.json({ ok: true, result });
});

app.get('/api/attempts/:attemptId/review', requireAuth, (req: AuthedRequest, res) => {
  const { attemptId } = req.params;
  const attempt = db.prepare('SELECT * FROM attempts WHERE id = ?').get(attemptId) as Record<string, unknown> | undefined;
  if (!attempt) {
    res.status(404).json({ error: 'Attempt not found.' });
    return;
  }
  const asmRow = db.prepare('SELECT * FROM assessments WHERE id = ?').get(String(attempt.assessment_id)) as Record<string, unknown>;
  const assessment = mapAssessmentRow(asmRow);

  if (req.user!.role === 'student' && String(attempt.student_id) !== req.user!.id) {
    res.status(403).json({ error: 'Authorization error: cannot view another student attempt.' });
    return;
  }
  if (req.user!.role === 'tutor' && !canAccessModule(req.user!, assessment.moduleId)) {
    res.status(403).json({ error: 'Authorization error.' });
    return;
  }

  const policy = assessment.settings.answerReviewPolicy;
  const isClosed = assessment.status === 'closed' || (assessment.closeAt && new Date(assessment.closeAt).getTime() <= Date.now());
  const allowAnswers =
    req.user!.role !== 'student' ||
    policy === 'after_submit' ||
    (policy === 'after_close' && isClosed) ||
    policy === 'after_release';

  const qOrder: string[] = JSON.parse(String(attempt.question_order || '[]'));
  const optOrders: Record<string, number[]> = JSON.parse(String(attempt.option_orders || '{}'));
  const respRows = db.prepare('SELECT * FROM responses WHERE attempt_id = ?').all(attemptId) as Array<Record<string, unknown>>;
  const respMap = new Map(respRows.map((r) => [String(r.question_id), r]));

  const items = allowAnswers
    ? qOrder.map((qId) => {
        const qRow = db.prepare('SELECT * FROM question_bank WHERE id = ?').get(qId) as Record<string, unknown>;
        const q = mapQuestionRow(qRow);
        const r = respMap.get(qId);
        let displayOptions = q.options;
        if ((q.type === 'MCQ' || q.type === 'MULTI_ANSWER') && optOrders[qId]) {
          displayOptions = optOrders[qId].map((idx) => q.options[idx]).filter((v) => v !== undefined);
        }
        return {
          questionId: q.id,
          stem: q.stem,
          type: q.type,
          options: displayOptions,
          studentAnswer: r ? String(r.answer || '') : '',
          correctAnswer: q.correctAnswer,
          explanation: q.explanation || '',
          awardedPoints: r ? Number(r.awarded_points || 0) : 0,
          maxPoints: q.points,
        };
      })
    : [];

  const integrityLogs =
    req.user!.role !== 'student'
      ? (db.prepare('SELECT * FROM integrity_log WHERE attempt_id = ? ORDER BY timestamp ASC').all(attemptId) as Array<
          Record<string, unknown>
        >)
      : [];

  res.json({
    allowAnswers,
    policy,
    attempt: {
      id: String(attempt.id),
      score: Number(attempt.score),
      maxScore: Number(attempt.max_score),
      status: String(attempt.status),
      submittedAt: attempt.submitted_at,
      integrityFlags: Number(attempt.integrity_flags || 0),
    },
    items,
    integrityLogs,
  });
});

// ==================== ASSIGNMENTS & PRACTICAL SUBMISSIONS ====================

app.get('/api/assessments/:assessmentId/my-submission', requireAuth, (req: AuthedRequest, res) => {
  const { assessmentId } = req.params;
  const asmRow = db.prepare('SELECT * FROM assessments WHERE id = ?').get(assessmentId) as Record<string, unknown> | undefined;
  if (!asmRow) {
    res.status(404).json({ error: 'Assessment not found.' });
    return;
  }
  if (!canAccessModule(req.user!, String(asmRow.module_id))) {
    res.status(403).json({ error: 'Authorization error.' });
    return;
  }
  const sub = db
    .prepare('SELECT * FROM submissions WHERE assessment_id = ? AND student_id = ?')
    .get(assessmentId, req.user!.id) as Record<string, unknown> | undefined;
  if (!sub) {
    res.json({ submission: null });
    return;
  }
  const released = Boolean(sub.released);
  res.json({
    submission: {
      id: String(sub.id),
      assessmentId: String(sub.assessment_id),
      studentId: String(sub.student_id),
      fileUrl: sub.file_url ? String(sub.file_url) : undefined,
      fileName: sub.file_name ? String(sub.file_name) : undefined,
      fileSizeBytes: Number(sub.file_size_bytes || 0),
      textNotes: sub.text_notes ? String(sub.text_notes) : undefined,
      submittedAt: String(sub.submitted_at),
      lateFlag: Boolean(sub.late_flag),
      lateDays: Number(sub.late_days || 0),
      penaltyAppliedPct: Number(sub.penalty_applied_pct || 0),
      grade: released && sub.grade !== null ? Number(sub.grade) : undefined,
      maxScore: Number(sub.max_score || 100),
      rubricScores: released && sub.rubric_json ? JSON.parse(String(sub.rubric_json)) : undefined,
      comment: released && sub.comment ? String(sub.comment) : undefined,
      released,
      gradedAt: released && sub.graded_at ? String(sub.graded_at) : undefined,
    },
  });
});

app.post(
  '/api/assessments/:assessmentId/submit-file',
  requireAuth,
  requireRole('student'),
  (req: AuthedRequest, res, next) => {
    upload.single('file')(req, res, (err) => {
      if (err) {
        if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
          res.status(413).json({ error: 'File exceeds the 100 MB maximum limit and was rejected.' });
          return;
        }
        res.status(400).json({ error: err.message });
        return;
      }
      next();
    });
  },
  (req: AuthedRequest, res) => {
    const { assessmentId } = req.params;
    const { textNotes } = req.body as { textNotes?: string };
    const asmRow = db.prepare('SELECT * FROM assessments WHERE id = ?').get(assessmentId) as Record<string, unknown> | undefined;
    if (!asmRow) {
      if (req.file && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
      res.status(404).json({ error: 'Assessment not found.' });
      return;
    }
    const assessment = mapAssessmentRow(asmRow);
    if (!canAccessModule(req.user!, assessment.moduleId)) {
      if (req.file && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
      res.status(403).json({ error: 'Authorization error.' });
      return;
    }

    // Validate practical video format & 100 MB limit
    if (req.file) {
      const ext = path.extname(req.file.originalname).toLowerCase();
      if (assessment.type === 'practical' && assessment.settings.practicalMode === 'video_upload') {
        if (ext !== '.mp4' && ext !== '.mov') {
          fs.unlinkSync(req.file.path);
          res.status(400).json({ error: 'Practical video uploads only accept MP4 or MOV format.' });
          return;
        }
        if (req.file.size > 100 * 1024 * 1024) {
          fs.unlinkSync(req.file.path);
          res.status(413).json({ error: 'Video exceeds 100 MB limit.' });
          return;
        }
      } else if (assessment.type === 'assignment') {
        if (!['.docx', '.doc', '.pdf', '.jpg', '.jpeg', '.png'].includes(ext)) {
          fs.unlinkSync(req.file.path);
          res.status(400).json({ error: 'Assignments accept Word (.docx), PDF, or handwritten photo (.jpg/.png).' });
          return;
        }
      }
    }

    // Evaluate late policy
    const now = new Date();
    let lateFlag = 0;
    let lateDays = 0;
    let penaltyPct = 0;
    if (assessment.closeAt && now.getTime() > new Date(assessment.closeAt).getTime()) {
      if (assessment.settings.latePolicy === 'hard_cutoff') {
        if (req.file && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
        res.status(400).json({ error: 'Deadline has passed and hard cutoff policy blocks late submissions.' });
        return;
      }
      lateFlag = 1;
      lateDays = Math.max(1, Math.ceil((now.getTime() - new Date(assessment.closeAt).getTime()) / (24 * 3600 * 1000)));
      if (assessment.settings.latePolicy === 'late_penalty') {
        penaltyPct = Math.min(100, lateDays * Number(assessment.settings.latePenaltyPerDayPct || 10));
      }
    }

    const fileUrl = req.file ? `/api/files/${req.file.filename}` : null;
    const subId = makeId('sub');
    db.prepare(`
      INSERT INTO submissions (id, assessment_id, student_id, file_url, file_name, file_size_bytes, text_notes, submitted_at, late_flag, late_days, penalty_applied_pct, max_score, released)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
      ON CONFLICT(assessment_id, student_id) DO UPDATE SET
        file_url = COALESCE(excluded.file_url, submissions.file_url),
        file_name = COALESCE(excluded.file_name, submissions.file_name),
        file_size_bytes = COALESCE(excluded.file_size_bytes, submissions.file_size_bytes),
        text_notes = excluded.text_notes,
        submitted_at = excluded.submitted_at,
        late_flag = excluded.late_flag,
        late_days = excluded.late_days,
        penalty_applied_pct = excluded.penalty_applied_pct
    `).run(
      subId,
      assessmentId,
      req.user!.id,
      fileUrl,
      req.file ? req.file.originalname : null,
      req.file ? req.file.size : 0,
      textNotes || '',
      now.toISOString(),
      lateFlag,
      lateDays,
      penaltyPct,
      assessment.maxScore
    );

    res.json({ ok: true, lateFlag: Boolean(lateFlag), lateDays, penaltyPct });
  }
);

app.get('/api/assessments/:assessmentId/submissions', requireAuth, requireRole('admin', 'tutor'), (req: AuthedRequest, res) => {
  const { assessmentId } = req.params;
  const asmRow = db.prepare('SELECT * FROM assessments WHERE id = ?').get(assessmentId) as Record<string, unknown> | undefined;
  if (!asmRow) {
    res.status(404).json({ error: 'Assessment not found.' });
    return;
  }
  if (!canAccessModule(req.user!, String(asmRow.module_id))) {
    res.status(403).json({ error: 'Authorization error.' });
    return;
  }

  const enrolled = db
    .prepare(
      `SELECT
         s.id as submission_id,
         s.file_url,
         s.file_name,
         s.file_size_bytes,
         s.text_notes,
         s.submitted_at,
         s.late_flag,
         s.late_days,
         s.penalty_applied_pct,
         s.grade,
         s.max_score,
         s.rubric_json,
         s.comment,
         s.released,
         s.graded_at,
         u.id as student_id,
         u.full_name,
         u.reg_number,
         u.email
       FROM enrollments e
       JOIN users u ON u.id = e.student_id
       LEFT JOIN submissions s ON s.assessment_id = ? AND s.student_id = u.id
       WHERE e.module_id = ?
       ORDER BY u.full_name ASC`
    )
    .all(assessmentId, String(asmRow.module_id)) as Array<Record<string, unknown>>;

  res.json({
    submissions: enrolled.map((r) => ({
      id: r.submission_id ? String(r.submission_id) : null,
      assessmentId,
      studentId: String(r.student_id),
      studentName: String(r.full_name),
      studentRegNumber: String(r.reg_number || ''),
      fileUrl: r.file_url ? String(r.file_url) : undefined,
      fileName: r.file_name ? String(r.file_name) : undefined,
      fileSizeBytes: Number(r.file_size_bytes || 0),
      textNotes: r.text_notes ? String(r.text_notes) : undefined,
      submittedAt: r.submitted_at ? String(r.submitted_at) : undefined,
      lateFlag: Boolean(r.late_flag),
      lateDays: Number(r.late_days || 0),
      penaltyAppliedPct: Number(r.penalty_applied_pct || 0),
      grade: r.grade !== null && r.grade !== undefined ? Number(r.grade) : undefined,
      maxScore: Number(r.max_score || asmRow.max_score || 100),
      rubricScores: r.rubric_json ? JSON.parse(String(r.rubric_json)) : undefined,
      comment: r.comment ? String(r.comment) : undefined,
      released: Boolean(r.released),
      gradedAt: r.graded_at ? String(r.graded_at) : undefined,
    })),
  });
});

app.post('/api/assessments/:assessmentId/grade', requireAuth, requireRole('admin', 'tutor'), (req: AuthedRequest, res) => {
  const { assessmentId } = req.params;
  const { studentId, rawGrade, rubricScores, comment, releaseNow } = req.body as {
    studentId: string;
    rawGrade: number;
    rubricScores?: unknown[];
    comment?: string;
    releaseNow?: boolean;
  };

  const asmRow = db.prepare('SELECT * FROM assessments WHERE id = ?').get(assessmentId) as Record<string, unknown> | undefined;
  if (!asmRow) {
    res.status(404).json({ error: 'Assessment not found.' });
    return;
  }
  const assessment = mapAssessmentRow(asmRow);
  if (!canAccessModule(req.user!, assessment.moduleId)) {
    res.status(403).json({ error: 'Authorization error.' });
    return;
  }

  const existing = db
    .prepare('SELECT * FROM submissions WHERE assessment_id = ? AND student_id = ?')
    .get(assessmentId, studentId) as Record<string, unknown> | undefined;

  const penaltyPct = existing ? Number(existing.penalty_applied_pct || 0) : 0;
  const maxScore = existing ? Number(existing.max_score || assessment.maxScore) : assessment.maxScore;
  const penalizedGrade = Math.max(0, Math.round((Number(rawGrade) * (1 - penaltyPct / 100)) * 100) / 100);
  const shouldRelease = releaseNow !== undefined ? releaseNow : !assessment.settings.holdGradesUntilBulkRelease;
  const now = new Date().toISOString();

  if (existing) {
    db.prepare(`
      UPDATE submissions
      SET grade = ?, rubric_json = ?, comment = ?, released = ?, graded_at = ?
      WHERE assessment_id = ? AND student_id = ?
    `).run(
      penalizedGrade,
      rubricScores ? JSON.stringify(rubricScores) : null,
      comment || '',
      shouldRelease ? 1 : 0,
      now,
      assessmentId,
      studentId
    );
  } else {
    // Direct tutor observation / OSCE checklist entry with no student upload
    db.prepare(`
      INSERT INTO submissions (id, assessment_id, student_id, text_notes, submitted_at, late_flag, late_days, penalty_applied_pct, grade, max_score, rubric_json, comment, released, graded_at)
      VALUES (?, ?, ?, 'Observed directly by tutor', ?, 0, 0, 0, ?, ?, ?, ?, ?, ?)
    `).run(
      makeId('sub'),
      assessmentId,
      studentId,
      now,
      penalizedGrade,
      maxScore,
      rubricScores ? JSON.stringify(rubricScores) : null,
      comment || '',
      shouldRelease ? 1 : 0,
      now
    );
  }

  if (shouldRelease) {
    const stu = db.prepare('SELECT full_name, email FROM users WHERE id = ?').get(studentId) as {
      full_name: string;
      email: string;
    };
    const mod = db.prepare('SELECT code, name FROM modules WHERE id = ?').get(assessment.moduleId) as {
      code: string;
      name: string;
    };
    queueEmail(
      stu.email,
      `[${mod.code}] Grade Released: ${assessment.title}`,
      `Dear ${stu.full_name},\n\nYour grade for "${assessment.title}" in ${mod.code} ${mod.name} has been released.\n\nMark: ${penalizedGrade} / ${maxScore}${
        penaltyPct > 0 ? ` (includes ${penaltyPct}% late penalty)` : ''
      }\nTutor Feedback: ${comment || 'None'}\n`
    );
    createNotification(
      studentId,
      'grade',
      `Grade released: ${assessment.title}`,
      `Mark: ${penalizedGrade}/${maxScore}. ${comment ? `Comment: ${comment}` : ''}`
    );
  }

  recordAudit(
    req.user!.id,
    req.user!.fullName,
    'GRADE_SUBMISSION',
    `${assessmentId}:${studentId}`,
    `Grade=${penalizedGrade}/${maxScore}, Released=${shouldRelease}`
  );
  res.json({ ok: true, grade: penalizedGrade, released: shouldRelease });
});

app.post('/api/assessments/:assessmentId/bulk-release', requireAuth, requireRole('admin', 'tutor'), (req: AuthedRequest, res) => {
  const { assessmentId } = req.params;
  const asmRow = db.prepare('SELECT * FROM assessments WHERE id = ?').get(assessmentId) as Record<string, unknown> | undefined;
  if (!asmRow) {
    res.status(404).json({ error: 'Assessment not found.' });
    return;
  }
  if (!canAccessModule(req.user!, String(asmRow.module_id))) {
    res.status(403).json({ error: 'Authorization error.' });
    return;
  }

  const gradedUnreleased = db
    .prepare('SELECT s.*, u.full_name, u.email FROM submissions s JOIN users u ON u.id = s.student_id WHERE s.assessment_id = ? AND s.grade IS NOT NULL AND s.released = 0')
    .all(assessmentId) as Array<Record<string, unknown>>;

  const mod = db.prepare('SELECT code, name FROM modules WHERE id = ?').get(String(asmRow.module_id)) as {
    code: string;
    name: string;
  };

  db.prepare('UPDATE submissions SET released = 1 WHERE assessment_id = ? AND grade IS NOT NULL AND released = 0').run(
    assessmentId
  );

  for (const s of gradedUnreleased) {
    queueEmail(
      String(s.email),
      `[${mod.code}] Grade Released: ${String(asmRow.title)}`,
      `Dear ${String(s.full_name)},\n\nYour grade for "${String(asmRow.title)}" has been released.\n\nMark: ${Number(s.grade)} / ${Number(
        s.max_score
      )}\nFeedback: ${String(s.comment || 'None')}\n`
    );
    createNotification(
      String(s.student_id),
      'grade',
      `Grade released: ${String(asmRow.title)}`,
      `Mark: ${Number(s.grade)}/${Number(s.max_score)}.`
    );
  }

  recordAudit(
    req.user!.id,
    req.user!.fullName,
    'BULK_RELEASE_GRADES',
    assessmentId,
    `Released ${gradedUnreleased.length} graded submission(s).`
  );
  res.json({ ok: true, releasedCount: gradedUnreleased.length });
});

// ==================== GRADEBOOK & ANALYTICS ====================

app.get('/api/modules/:moduleId/gradebook', requireAuth, (req: AuthedRequest, res) => {
  const { moduleId } = req.params;
  if (!canAccessModule(req.user!, moduleId)) {
    res.status(403).json({ error: 'Authorization error.' });
    return;
  }
  const gb = computeModuleGradebook(moduleId);
  if (req.user!.role === 'student') {
    const myRow = gb.rows.find((r) => r.studentId === req.user!.id) || null;
    res.json({
      module: gb.module,
      assessments: gb.assessments.map((a) => ({ id: a.id, title: a.title, type: a.type, maxScore: a.maxScore })),
      rows: myRow ? [myRow] : [],
    });
    return;
  }
  res.json(gb);
});

app.post('/api/modules/:moduleId/ca-override', requireAuth, requireRole('admin', 'tutor'), (req: AuthedRequest, res) => {
  const { moduleId } = req.params;
  if (!canAccessModule(req.user!, moduleId)) {
    res.status(403).json({ error: 'Authorization error.' });
    return;
  }
  const { studentId, overrideCaPct, reason } = req.body as {
    studentId: string;
    overrideCaPct: number | null;
    reason: string;
  };
  if (overrideCaPct !== null && (!reason || !reason.trim())) {
    res.status(400).json({ error: 'A written reason is mandatory when overriding a CA mark.' });
    return;
  }
  if (overrideCaPct === null) {
    db.prepare('DELETE FROM ca_overrides WHERE module_id = ? AND student_id = ?').run(moduleId, studentId);
    recordAudit(req.user!.id, req.user!.fullName, 'CLEAR_CA_OVERRIDE', `${moduleId}:${studentId}`, 'Cleared CA override');
  } else {
    db.prepare(`
      INSERT INTO ca_overrides (module_id, student_id, override_ca_pct, reason, updated_by, updated_at)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(module_id, student_id) DO UPDATE SET
        override_ca_pct = excluded.override_ca_pct,
        reason = excluded.reason,
        updated_by = excluded.updated_by,
        updated_at = excluded.updated_at
    `).run(moduleId, studentId, Number(overrideCaPct), reason.trim(), req.user!.id, new Date().toISOString());
    recordAudit(
      req.user!.id,
      req.user!.fullName,
      'CA_OVERRIDE',
      `${moduleId}:${studentId}`,
      `Overrode CA to ${overrideCaPct}% — Reason: ${reason.trim()}`
    );
  }
  res.json({ ok: true });
});

app.get('/api/modules/:moduleId/analytics', requireAuth, requireRole('admin', 'tutor'), (req: AuthedRequest, res) => {
  const { moduleId } = req.params;
  if (!canAccessModule(req.user!, moduleId)) {
    res.status(403).json({ error: 'Authorization error.' });
    return;
  }
  const analytics = computeModuleAnalytics(moduleId);
  res.json(analytics);
});

app.get('/api/students/:studentId/drilldown/:moduleId', requireAuth, (req: AuthedRequest, res) => {
  const { studentId, moduleId } = req.params;
  if (req.user!.role === 'student' && req.user!.id !== studentId) {
    res.status(403).json({ error: 'Authorization error: cannot read another student record.' });
    return;
  }
  if (!canAccessModule(req.user!, moduleId)) {
    res.status(403).json({ error: 'Authorization error.' });
    return;
  }

  const attempts = db
    .prepare(
      `SELECT at.*, a.title as assessment_title, a.type as assessment_type
       FROM attempts at
       JOIN assessments a ON a.id = at.assessment_id
       WHERE a.module_id = ? AND at.student_id = ?
       ORDER BY at.started_at DESC`
    )
    .all(moduleId, studentId) as Array<Record<string, unknown>>;

  const integrityMap: Record<string, unknown[]> = {};
  for (const at of attempts) {
    integrityMap[String(at.id)] = db
      .prepare('SELECT * FROM integrity_log WHERE attempt_id = ? ORDER BY timestamp ASC')
      .all(String(at.id));
  }

  const submissions = db
    .prepare(
      `SELECT s.*, a.title as assessment_title, a.type as assessment_type
       FROM submissions s
       JOIN assessments a ON a.id = s.assessment_id
       WHERE a.module_id = ? AND s.student_id = ?
       ORDER BY s.submitted_at DESC`
    )
    .all(moduleId, studentId);

  res.json({ attempts, integrityMap, submissions });
});

// ==================== ANNOUNCEMENTS & NOTIFICATIONS ====================

app.get('/api/modules/:moduleId/announcements', requireAuth, (req: AuthedRequest, res) => {
  const { moduleId } = req.params;
  if (!canAccessModule(req.user!, moduleId)) {
    res.status(403).json({ error: 'Authorization error.' });
    return;
  }
  const rows = db.prepare('SELECT * FROM announcements WHERE module_id = ? ORDER BY created_at DESC').all(moduleId) as Array<
    Record<string, unknown>
  >;
  res.json({
    announcements: rows.map((r) => ({
      id: String(r.id),
      moduleId: String(r.module_id),
      authorId: String(r.author_id),
      authorName: String(r.author_name),
      title: String(r.title),
      message: String(r.message),
      createdAt: String(r.created_at),
    })),
  });
});

app.post('/api/modules/:moduleId/announcements', requireAuth, requireRole('admin', 'tutor'), (req: AuthedRequest, res) => {
  const { moduleId } = req.params;
  if (!canAccessModule(req.user!, moduleId)) {
    res.status(403).json({ error: 'Authorization error.' });
    return;
  }
  const { title, message } = req.body as { title?: string; message?: string };
  if (!title?.trim() || !message?.trim()) {
    res.status(400).json({ error: 'Title and message are required.' });
    return;
  }

  const id = makeId('ann');
  const now = new Date().toISOString();
  db.prepare('INSERT INTO announcements (id, module_id, author_id, author_name, title, message, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
    id,
    moduleId,
    req.user!.id,
    req.user!.fullName,
    title.trim(),
    message.trim(),
    now
  );

  const mod = db.prepare('SELECT code, name FROM modules WHERE id = ?').get(moduleId) as { code: string; name: string };
  const enrolled = db
    .prepare('SELECT u.id, u.email, u.full_name FROM enrollments e JOIN users u ON u.id = e.student_id WHERE e.module_id = ?')
    .all(moduleId) as Array<{ id: string; email: string; full_name: string }>;

  for (const s of enrolled) {
    createNotification(s.id, 'announcement', `[${mod.code}] ${title.trim()}`, message.trim());
    queueEmail(
      s.email,
      `[${mod.code}] Announcement: ${title.trim()}`,
      `Dear ${s.full_name},\n\n${req.user!.fullName} posted an announcement in ${mod.code} ${mod.name}:\n\n${message.trim()}\n`
    );
  }

  res.json({ ok: true, id, notifiedCount: enrolled.length });
});

app.get('/api/notifications', requireAuth, (req: AuthedRequest, res) => {
  const rows = db.prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 50').all(req.user!.id) as Array<
    Record<string, unknown>
  >;
  res.json({
    notifications: rows.map((r) => ({
      id: String(r.id),
      userId: String(r.user_id),
      type: String(r.type),
      title: String(r.title),
      message: String(r.message),
      read: Boolean(r.read),
      createdAt: String(r.created_at),
    })),
  });
});

app.post('/api/notifications/mark-read', requireAuth, (req: AuthedRequest, res) => {
  const { notificationId } = req.body as { notificationId?: string };
  if (notificationId) {
    db.prepare('UPDATE notifications SET read = 1 WHERE id = ? AND user_id = ?').run(notificationId, req.user!.id);
  } else {
    db.prepare('UPDATE notifications SET read = 1 WHERE user_id = ?').run(req.user!.id);
  }
  res.json({ ok: true });
});

// ==================== ADMIN CONSOLE, AUDIT, EMAIL QUEUE & BACKUPS ====================

app.get('/api/admin/overview', requireAuth, requireRole('admin'), (_req: AuthedRequest, res) => {
  const users = (db.prepare('SELECT * FROM users ORDER BY created_at DESC').all() as Array<Record<string, unknown>>).map(
    rowToUser
  );
  const auditLogs = db.prepare('SELECT * FROM audit_log ORDER BY timestamp DESC LIMIT 100').all();
  const emailQueue = db.prepare('SELECT * FROM email_queue ORDER BY created_at DESC LIMIT 100').all();
  const backups = db.prepare('SELECT * FROM backups ORDER BY created_at DESC LIMIT 30').all();
  const todayPrefix = new Date().toISOString().slice(0, 10);
  const sentTodayRow = db
    .prepare("SELECT COUNT(*) as cnt FROM email_queue WHERE status = 'sent' AND created_at LIKE ?")
    .get(`${todayPrefix}%`) as { cnt: number };

  res.json({
    users,
    auditLogs,
    emailQueue,
    backups,
    settings: {
      requireTutorApproval: getSetting('requireTutorApproval', 'true') === 'true',
      requireEmailVerification: getSetting('requireEmailVerification', 'false') === 'true',
      requireTutorCode: getSetting('requireTutorCode', 'true') === 'true',
      tutorRegistrationCode: getActiveTutorRegistrationCode(),
      inactivityTimeoutMin: Number(getSetting('inactivityTimeoutMin', '30')),
      defaultPassMark: Number(getSetting('defaultPassMark', '50')),
      dailyEmailQuotaLimit: Number(getSetting('dailyEmailQuotaLimit', '100')),
      emailsSentToday: sentTodayRow.cnt,
      collegeName: getSetting('collegeName', 'College of Allied Health Sciences'),
      departmentName: getSetting('departmentName', 'Department of Physiotherapy (Ordinary Diploma)'),
    },
  });
});

app.patch('/api/admin/users/:userId', requireAuth, requireRole('admin'), (req: AuthedRequest, res) => {
  const { userId } = req.params;
  const { status, role, moduleIds, yearOfStudy, accommodation, extraTimeMultiplier } = req.body as {
    status?: string;
    role?: string;
    moduleIds?: string[];
    yearOfStudy?: number;
    accommodation?: boolean;
    extraTimeMultiplier?: number;
  };
  const existing = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }

  const nextYear = yearOfStudy !== undefined ? normalizeAcademicYear(yearOfStudy) : normalizeAcademicYear(existing.year_of_study);

  db.prepare(`
    UPDATE users
    SET status = ?, role = ?, module_ids = ?, year_of_study = ?, accommodation = ?, extra_time_multiplier = ?
    WHERE id = ?
  `).run(
    status || String(existing.status),
    role || String(existing.role),
    moduleIds ? JSON.stringify(moduleIds) : String(existing.module_ids),
    nextYear,
    accommodation !== undefined ? (accommodation ? 1 : 0) : Number(existing.accommodation),
    extraTimeMultiplier !== undefined ? Number(extraTimeMultiplier) : Number(existing.extra_time_multiplier),
    userId
  );

  // Sync tutor module assignments if tutor
  if ((role || existing.role) === 'tutor' && Array.isArray(moduleIds)) {
    const allMods = db.prepare('SELECT id, tutor_ids FROM modules').all() as Array<{ id: string; tutor_ids: string }>;
    for (const m of allMods) {
      const currentTutors: string[] = JSON.parse(m.tutor_ids || '[]');
      const shouldHave = moduleIds.includes(m.id);
      const nextTutors = shouldHave
        ? Array.from(new Set([...currentTutors, userId]))
        : currentTutors.filter((t) => t !== userId);
      db.prepare('UPDATE modules SET tutor_ids = ? WHERE id = ?').run(JSON.stringify(nextTutors), m.id);
    }
  }

  recordAudit(
    req.user!.id,
    req.user!.fullName,
    'ADMIN_UPDATE_USER',
    String(existing.email),
    `status=${status || existing.status}, role=${role || existing.role}`
  );
  res.json({ ok: true });
});

app.patch('/api/admin/settings', requireAuth, requireRole('admin'), (req: AuthedRequest, res) => {
  if (req.body.tutorRegistrationCode !== undefined) {
    const trimmed = String(req.body.tutorRegistrationCode).trim().toUpperCase();
    if (trimmed.length < 6) {
      res.status(400).json({ error: 'Tutor Registration Access Code must be at least 6 characters.' });
      return;
    }
    setSetting('tutorRegistrationCode', trimmed);
  }
  const allowed = [
    'requireTutorApproval',
    'requireEmailVerification',
    'requireTutorCode',
    'inactivityTimeoutMin',
    'defaultPassMark',
    'dailyEmailQuotaLimit',
    'collegeName',
    'departmentName',
  ];
  const auditedKeys: string[] = [];
  if (req.body.tutorRegistrationCode !== undefined) auditedKeys.push('tutorRegistrationCode (updated)');
  for (const key of allowed) {
    if (req.body[key] !== undefined) {
      setSetting(key, String(req.body[key]));
      auditedKeys.push(`${key}=${String(req.body[key])}`);
    }
  }
  recordAudit(req.user!.id, req.user!.fullName, 'UPDATE_SETTINGS', 'System Settings', auditedKeys.join(', '));
  res.json({ ok: true });
});

app.post('/api/admin/rotate-tutor-code', requireAuth, requireRole('admin'), (req: AuthedRequest, res) => {
  const nextCode = `PT-TUT-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  setSetting('tutorRegistrationCode', nextCode);
  setSetting('requireTutorCode', 'true');
  recordAudit(
    req.user!.id,
    req.user!.fullName,
    'ROTATE_TUTOR_ACCESS_CODE',
    'Tutor Self-Registration',
    'Administrator rotated the Tutor Registration Access Code.'
  );
  res.json({ ok: true, code: nextCode });
});

app.post('/api/admin/backups', requireAuth, requireRole('admin'), (req: AuthedRequest, res) => {
  const snap = createBackupSnapshot('manual');
  recordAudit(req.user!.id, req.user!.fullName, 'MANUAL_BACKUP', snap.filename, `Created snapshot (${snap.sizeBytes} bytes)`);
  res.json({ ok: true, backup: snap });
});

app.post('/api/admin/email-retry', requireAuth, requireRole('admin'), (req: AuthedRequest, res) => {
  const deferred = db
    .prepare("SELECT * FROM email_queue WHERE status IN ('queued', 'quota_deferred', 'failed')")
    .all() as Array<Record<string, unknown>>;
  const now = new Date().toISOString();
  let processed = 0;
  for (const item of deferred) {
    db.prepare("UPDATE email_queue SET status = 'sent', sent_at = ?, error = NULL WHERE id = ?").run(now, String(item.id));
    processed++;
  }
  recordAudit(req.user!.id, req.user!.fullName, 'RETRY_EMAIL_QUEUE', 'Email Queue', `Retried ${processed} email(s)`);
  res.json({ ok: true, processed });
});

app.get('/api/admin/export-full', requireAuth, requireRole('admin'), (_req: AuthedRequest, res) => {
  const tables = [
    'users',
    'modules',
    'enrollments',
    'question_bank',
    'assessments',
    'assessment_questions',
    'attempts',
    'responses',
    'rubrics',
    'submissions',
    'ca_overrides',
    'announcements',
    'audit_log',
    'integrity_log',
  ];
  const dump: Record<string, unknown> = {
    exportedAt: new Date().toISOString(),
    uploadedFiles: fs.existsSync(UPLOADS_ROOT) ? fs.readdirSync(UPLOADS_ROOT) : [],
    backups: fs.existsSync(BACKUPS_ROOT) ? fs.readdirSync(BACKUPS_ROOT) : [],
  };
  for (const t of tables) {
    if (t === 'users') {
      dump[t] = (db.prepare('SELECT id, role, full_name, email, reg_number, year_of_study, module_ids, accommodation, extra_time_multiplier, status, created_at FROM users').all());
    } else {
      dump[t] = db.prepare(`SELECT * FROM ${t}`).all();
    }
  }
  res.setHeader('Content-Disposition', `attachment; filename="physio_ca_full_export_${new Date().toISOString().slice(0, 10)}.json"`);
  res.json(dump);
});

// ==================== START SERVER & VITE ====================

async function startServer() {
  const PORT = 3000;
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`PhysioAssess CA server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
