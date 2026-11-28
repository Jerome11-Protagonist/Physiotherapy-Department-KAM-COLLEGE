import Database from 'better-sqlite3';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const UPLOADS_DIR = path.resolve(process.cwd(), 'uploads');
const BACKUPS_DIR = path.resolve(process.cwd(), 'backups');

for (const dir of [DATA_DIR, UPLOADS_DIR, BACKUPS_DIR]) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

export const DB_PATH = path.join(DATA_DIR, 'physio_ca.sqlite');
export const UPLOADS_ROOT = UPLOADS_DIR;
export const BACKUPS_ROOT = BACKUPS_DIR;

export const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

export function hashPassword(password: string, salt?: string): { hash: string; salt: string } {
  const actualSalt = salt || crypto.randomBytes(16).toString('hex');
  const hash = crypto
    .createHash('sha256')
    .update(`${actualSalt}:${password}`)
    .digest('hex');
  return { hash, salt: actualSalt };
}

export function verifyPassword(password: string, expectedHash: string, salt: string): boolean {
  const { hash } = hashPassword(password, salt);
  const a = Buffer.from(hash, 'hex');
  const b = Buffer.from(expectedHash, 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function makeId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().slice(0, 12)}`;
}

export function initSchema(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      role TEXT NOT NULL CHECK(role IN ('student', 'tutor', 'admin')),
      full_name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      reg_number TEXT UNIQUE,
      year_of_study INTEGER NOT NULL DEFAULT 1,
      password_hash TEXT NOT NULL,
      salt TEXT NOT NULL,
      module_ids TEXT NOT NULL DEFAULT '[]',
      accommodation INTEGER NOT NULL DEFAULT 0,
      extra_time_multiplier REAL NOT NULL DEFAULT 1.5,
      status TEXT NOT NULL DEFAULT 'active',
      verification_token TEXT,
      consent_accepted_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      last_active_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS modules (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      code TEXT NOT NULL UNIQUE,
      academic_year INTEGER NOT NULL DEFAULT 1,
      semester INTEGER NOT NULL DEFAULT 1,
      description TEXT DEFAULT '',
      tutor_ids TEXT NOT NULL DEFAULT '[]',
      pass_mark REAL NOT NULL DEFAULT 50,
      ca_method TEXT NOT NULL DEFAULT 'weighted',
      ca_weights TEXT NOT NULL DEFAULT '{"quiz":25,"test":35,"assignment":20,"practical":20}',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS enrollments (
      module_id TEXT NOT NULL,
      student_id TEXT NOT NULL,
      enrolled_at TEXT NOT NULL,
      PRIMARY KEY (module_id, student_id),
      FOREIGN KEY (module_id) REFERENCES modules(id) ON DELETE CASCADE,
      FOREIGN KEY (student_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS question_bank (
      id TEXT PRIMARY KEY,
      module_id TEXT NOT NULL,
      type TEXT NOT NULL,
      stem TEXT NOT NULL,
      options TEXT NOT NULL DEFAULT '[]',
      correct_answer TEXT NOT NULL,
      explanation TEXT DEFAULT '',
      media_url TEXT DEFAULT '',
      difficulty TEXT DEFAULT 'medium',
      tags TEXT NOT NULL DEFAULT '[]',
      typo_tolerant INTEGER NOT NULL DEFAULT 1,
      points REAL NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      FOREIGN KEY (module_id) REFERENCES modules(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS assessments (
      id TEXT PRIMARY KEY,
      module_id TEXT NOT NULL,
      type TEXT NOT NULL CHECK(type IN ('quiz', 'test', 'assignment', 'practical')),
      title TEXT NOT NULL,
      instructions TEXT NOT NULL DEFAULT '',
      settings_json TEXT NOT NULL DEFAULT '{}',
      open_at TEXT,
      close_at TEXT,
      duration_min INTEGER,
      code TEXT,
      status TEXT NOT NULL DEFAULT 'draft',
      max_score REAL NOT NULL DEFAULT 100,
      created_at TEXT NOT NULL,
      FOREIGN KEY (module_id) REFERENCES modules(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS assessment_questions (
      assessment_id TEXT NOT NULL,
      question_id TEXT NOT NULL,
      sort_order INTEGER NOT NULL,
      points REAL NOT NULL DEFAULT 1,
      PRIMARY KEY (assessment_id, question_id),
      FOREIGN KEY (assessment_id) REFERENCES assessments(id) ON DELETE CASCADE,
      FOREIGN KEY (question_id) REFERENCES question_bank(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS attempts (
      id TEXT PRIMARY KEY,
      assessment_id TEXT NOT NULL,
      student_id TEXT NOT NULL,
      started_at TEXT NOT NULL,
      server_deadline_at TEXT,
      submitted_at TEXT,
      score REAL NOT NULL DEFAULT 0,
      max_score REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'in_progress',
      integrity_flags INTEGER NOT NULL DEFAULT 0,
      accommodation_used INTEGER NOT NULL DEFAULT 0,
      question_order TEXT NOT NULL DEFAULT '[]',
      option_orders TEXT NOT NULL DEFAULT '{}',
      FOREIGN KEY (assessment_id) REFERENCES assessments(id) ON DELETE CASCADE,
      FOREIGN KEY (student_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS responses (
      attempt_id TEXT NOT NULL,
      question_id TEXT NOT NULL,
      answer TEXT NOT NULL DEFAULT '',
      awarded_points REAL NOT NULL DEFAULT 0,
      time_on_question INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (attempt_id, question_id),
      FOREIGN KEY (attempt_id) REFERENCES attempts(id) ON DELETE CASCADE,
      FOREIGN KEY (question_id) REFERENCES question_bank(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS rubrics (
      id TEXT PRIMARY KEY,
      module_id TEXT NOT NULL,
      name TEXT NOT NULL,
      criteria_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL,
      FOREIGN KEY (module_id) REFERENCES modules(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS submissions (
      id TEXT PRIMARY KEY,
      assessment_id TEXT NOT NULL,
      student_id TEXT NOT NULL,
      file_url TEXT,
      file_name TEXT,
      file_size_bytes INTEGER DEFAULT 0,
      text_notes TEXT DEFAULT '',
      submitted_at TEXT NOT NULL,
      late_flag INTEGER NOT NULL DEFAULT 0,
      late_days INTEGER NOT NULL DEFAULT 0,
      penalty_applied_pct REAL NOT NULL DEFAULT 0,
      grade REAL,
      max_score REAL NOT NULL DEFAULT 100,
      rubric_json TEXT,
      comment TEXT DEFAULT '',
      released INTEGER NOT NULL DEFAULT 0,
      graded_at TEXT,
      UNIQUE (assessment_id, student_id),
      FOREIGN KEY (assessment_id) REFERENCES assessments(id) ON DELETE CASCADE,
      FOREIGN KEY (student_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS ca_overrides (
      module_id TEXT NOT NULL,
      student_id TEXT NOT NULL,
      override_ca_pct REAL NOT NULL,
      reason TEXT NOT NULL,
      updated_by TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (module_id, student_id),
      FOREIGN KEY (module_id) REFERENCES modules(id) ON DELETE CASCADE,
      FOREIGN KEY (student_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      type TEXT NOT NULL,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS announcements (
      id TEXT PRIMARY KEY,
      module_id TEXT NOT NULL,
      author_id TEXT NOT NULL,
      author_name TEXT NOT NULL,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (module_id) REFERENCES modules(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS audit_log (
      id TEXT PRIMARY KEY,
      actor_id TEXT NOT NULL,
      actor_name TEXT NOT NULL,
      action TEXT NOT NULL,
      target TEXT NOT NULL,
      details TEXT NOT NULL,
      timestamp TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS integrity_log (
      id TEXT PRIMARY KEY,
      attempt_id TEXT NOT NULL,
      event_type TEXT NOT NULL,
      timestamp TEXT NOT NULL,
      detail TEXT NOT NULL,
      FOREIGN KEY (attempt_id) REFERENCES attempts(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS email_queue (
      id TEXT PRIMARY KEY,
      recipient_email TEXT NOT NULL,
      subject TEXT NOT NULL,
      body TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'queued',
      created_at TEXT NOT NULL,
      sent_at TEXT,
      error TEXT
    );

    CREATE TABLE IF NOT EXISTS system_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS backups (
      id TEXT PRIMARY KEY,
      filename TEXT NOT NULL,
      created_at TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      trigger_type TEXT NOT NULL
    );
  `);

  const userCols = db.prepare('PRAGMA table_info(users)').all() as Array<{ name: string }>;
  if (!userCols.some((c) => c.name === 'year_of_study')) {
    db.exec('ALTER TABLE users ADD COLUMN year_of_study INTEGER NOT NULL DEFAULT 1');
  }
  const moduleCols = db.prepare('PRAGMA table_info(modules)').all() as Array<{ name: string }>;
  if (!moduleCols.some((c) => c.name === 'academic_year')) {
    db.exec('ALTER TABLE modules ADD COLUMN academic_year INTEGER NOT NULL DEFAULT 1');
  }
  if (!moduleCols.some((c) => c.name === 'semester')) {
    db.exec('ALTER TABLE modules ADD COLUMN semester INTEGER NOT NULL DEFAULT 1');
  }

  const defaultTutorCode = `PT-TUT-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const defaults: Array<[string, string]> = [
    ['requireTutorApproval', 'true'],
    ['requireEmailVerification', 'false'],
    ['requireTutorCode', 'true'],
    ['tutorRegistrationCode', defaultTutorCode],
    ['inactivityTimeoutMin', '30'],
    ['defaultPassMark', '50'],
    ['dailyEmailQuotaLimit', '100'],
    ['collegeName', 'College of Allied Health Sciences'],
    ['departmentName', 'Department of Physiotherapy (3-Year Ordinary Diploma)'],
  ];

  const insertSetting = db.prepare('INSERT OR IGNORE INTO system_settings (key, value) VALUES (?, ?)');
  for (const [k, v] of defaults) {
    insertSetting.run(k, v);
  }
}

export function isSystemBootstrapped(): boolean {
  const row = db.prepare("SELECT COUNT(*) as cnt FROM users WHERE role = 'admin'").get() as { cnt: number };
  return row.cnt > 0;
}

export function bootstrapDepartmentAndSeed(chosenPassword: string, adminEmailInput?: string, adminNameInput?: string): {
  adminEmail: string;
  seededUsers: Array<{ role: string; email: string; regNumber?: string; fullName: string }>;
} {
  if (isSystemBootstrapped()) {
    throw new Error('Department system is already initialized.');
  }
  const now = new Date().toISOString();
  const tx = db.transaction(() => {
    const admin1Id = 'usr_admin_1';
    const admin2Id = 'usr_admin_2';
    const tutor1Id = 'usr_tutor_1';
    const tutor2Id = 'usr_tutor_2';
    const student1Id = 'usr_student_1';
    const student2Id = 'usr_student_2';
    const mod1Id = 'mod_pt101';

    const adminEmail = (adminEmailInput || 'hod.physio@college.edu').trim().toLowerCase();
    const adminName = (adminNameInput || 'Dr. Evelyn K. Mensah').trim();

    const usersToCreate = [
      {
        id: admin1Id,
        role: 'admin',
        fullName: adminName,
        email: adminEmail,
        regNumber: null,
        moduleIds: JSON.stringify([mod1Id]),
        accommodation: 0,
        extraTime: 1.5,
      },
      {
        id: admin2Id,
        role: 'admin',
        fullName: 'Mr. Samuel O. Banda (Exams Officer)',
        email: 'exams.physio@college.edu',
        regNumber: null,
        moduleIds: JSON.stringify([mod1Id]),
        accommodation: 0,
        extraTime: 1.5,
      },
      {
        id: tutor1Id,
        role: 'tutor',
        fullName: 'Grace M. Phiri, BSc PT',
        email: 'grace.phiri@college.edu',
        regNumber: null,
        moduleIds: JSON.stringify([mod1Id]),
        accommodation: 0,
        extraTime: 1.5,
      },
      {
        id: tutor2Id,
        role: 'tutor',
        fullName: 'David T. Ndlovu, MSc PT',
        email: 'david.ndlovu@college.edu',
        regNumber: null,
        moduleIds: JSON.stringify([mod1Id]),
        accommodation: 0,
        extraTime: 1.5,
      },
      {
        id: student1Id,
        role: 'student',
        fullName: 'Chisomo K. Mwamba',
        email: 'chisomo.mwamba@student.college.edu',
        regNumber: 'PT/OD/2026/001',
        moduleIds: JSON.stringify([mod1Id]),
        accommodation: 0,
        extraTime: 1.5,
      },
      {
        id: student2Id,
        role: 'student',
        fullName: 'Tariro N. Gumbo',
        email: 'tariro.gumbo@student.college.edu',
        regNumber: 'PT/OD/2026/002',
        moduleIds: JSON.stringify([mod1Id]),
        accommodation: 1,
        extraTime: 1.5,
      },
    ];

    const insUser = db.prepare(`
      INSERT INTO users (id, role, full_name, email, reg_number, password_hash, salt, module_ids, accommodation, extra_time_multiplier, status, consent_accepted_at, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)
    `);

    for (const u of usersToCreate) {
      const { hash, salt } = hashPassword(chosenPassword);
      insUser.run(
        u.id,
        u.role,
        u.fullName,
        u.email,
        u.regNumber,
        hash,
        salt,
        u.moduleIds,
        u.accommodation,
        u.extraTime,
        now,
        now
      );
    }

    // 1 Demo Module: PT101 Anatomy & Physiology I (Year 1, Semester I)
    db.prepare(`
      INSERT INTO modules (id, name, code, academic_year, semester, description, tutor_ids, pass_mark, ca_method, ca_weights, created_at)
      VALUES (?, ?, ?, 1, 1, ?, ?, 50, 'weighted', ?, ?)
    `).run(
      mod1Id,
      'Anatomy & Physiology I',
      'PT101',
      'Year 1 foundational musculoskeletal, neuromuscular, and joint biomechanics for 3-Year Ordinary Diploma Physiotherapy.',
      JSON.stringify([tutor1Id, tutor2Id]),
      JSON.stringify({ quiz: 25, test: 35, assignment: 20, practical: 20 }),
      now
    );

    // Enroll both demo students
    const insEnroll = db.prepare('INSERT INTO enrollments (module_id, student_id, enrolled_at) VALUES (?, ?, ?)');
    insEnroll.run(mod1Id, student1Id, now);
    insEnroll.run(mod1Id, student2Id, now);

    // 10 Sample Physiotherapy Questions
    const sampleQuestions = [
      {
        id: 'q_pt101_01',
        type: 'MCQ',
        stem: 'Which muscle is the primary flexor of the elbow joint when the forearm is supinated?',
        options: ['Biceps brachii', 'Triceps brachii', 'Anconeus', 'Pronator teres'],
        correctAnswer: 'A',
        explanation: 'Biceps brachii is the strongest elbow flexor when the forearm is supinated due to its insertion on the radial tuberosity.',
        difficulty: 'easy',
        tags: ['upper-limb', 'myology'],
        typoTolerant: 1,
        points: 1,
      },
      {
        id: 'q_pt101_02',
        type: 'MCQ',
        stem: 'Which nerve innervates the deltoid muscle and provides sensation over the regimental badge area?',
        options: ['Radial nerve', 'Axillary nerve', 'Musculocutaneous nerve', 'Suprascapular nerve'],
        correctAnswer: 'B',
        explanation: 'The axillary nerve (C5-C6) winds around the surgical neck of the humerus to innervate deltoid and teres minor.',
        difficulty: 'medium',
        tags: ['shoulder', 'neuroanatomy'],
        typoTolerant: 1,
        points: 1,
      },
      {
        id: 'q_pt101_03',
        type: 'TRUE_FALSE',
        stem: 'The anterior cruciate ligament (ACL) primarily prevents posterior translation of the tibia on the femur.',
        options: ['True', 'False'],
        correctAnswer: 'FALSE',
        explanation: 'The ACL prevents anterior translation of the tibia on the femur; the PCL prevents posterior translation.',
        difficulty: 'easy',
        tags: ['knee', 'ligaments'],
        typoTolerant: 1,
        points: 1,
      },
      {
        id: 'q_pt101_04',
        type: 'MULTI_ANSWER',
        stem: 'Select ALL muscles that form the rotator cuff (SITS group) of the glenohumeral joint.',
        options: ['Supraspinatus', 'Teres major', 'Infraspinatus', 'Subscapularis'],
        correctAnswer: 'A,C,D',
        explanation: 'The four rotator cuff muscles are Supraspinatus, Infraspinatus, Teres minor, and Subscapularis (not Teres major).',
        difficulty: 'medium',
        tags: ['shoulder', 'rotator-cuff'],
        typoTolerant: 1,
        points: 2,
      },
      {
        id: 'q_pt101_05',
        type: 'FILL_BLANK',
        stem: 'Name the largest sesamoid bone in the human body, located within the quadriceps tendon.',
        options: [],
        correctAnswer: 'patella | kneecap',
        explanation: 'The patella increases the mechanical leverage of the quadriceps femoris muscle during knee extension.',
        difficulty: 'easy',
        tags: ['lower-limb', 'osteology'],
        typoTolerant: 1,
        points: 1,
      },
      {
        id: 'q_pt101_06',
        type: 'MCQ',
        stem: 'During normal gait, which muscle group acts eccentrically at heel strike (initial contact) to control foot slap?',
        options: ['Gastrocnemius-soleus', 'Tibialis anterior (ankle dorsiflexors)', 'Peroneus longus', 'Iliopsoas'],
        correctAnswer: 'B',
        explanation: 'Tibialis anterior contracts eccentrically immediately after initial contact to lower the forefoot smoothly to the floor.',
        difficulty: 'hard',
        tags: ['gait', 'kinesiology'],
        typoTolerant: 1,
        points: 2,
      },
      {
        id: 'q_pt101_07',
        type: 'TRUE_FALSE',
        stem: 'The sciatic nerve typically exits the pelvis inferior to the piriformis muscle.',
        options: ['True', 'False'],
        correctAnswer: 'TRUE',
        explanation: 'In the majority of individuals, the sciatic nerve exits through the greater sciatic foramen below the piriformis.',
        difficulty: 'easy',
        tags: ['pelvis', 'neuroanatomy'],
        typoTolerant: 1,
        points: 1,
      },
      {
        id: 'q_pt101_08',
        type: 'MCQ',
        stem: 'Which anatomical plane divides the body into anterior and posterior portions?',
        options: ['Sagittal plane', 'Transverse plane', 'Frontal (coronal) plane', 'Oblique plane'],
        correctAnswer: 'C',
        explanation: 'The frontal (coronal) plane divides the body into front (anterior) and back (posterior) halves; abduction/adduction occur here.',
        difficulty: 'easy',
        tags: ['planes', 'terminology'],
        typoTolerant: 1,
        points: 1,
      },
      {
        id: 'q_pt101_09',
        type: 'MULTI_ANSWER',
        stem: 'Which of the following structures pass through the carpal tunnel deep to the flexor retinaculum?',
        options: ['Median nerve', 'Ulnar nerve', 'Flexor pollicis longus tendon', 'Flexor digitorum superficialis tendons'],
        correctAnswer: 'A,C,D',
        explanation: 'The ulnar nerve passes through Guyon’s canal superficial to the flexor retinaculum, not inside the carpal tunnel.',
        difficulty: 'hard',
        tags: ['wrist', 'hand'],
        typoTolerant: 1,
        points: 2,
      },
      {
        id: 'q_pt101_10',
        type: 'FILL_BLANK',
        stem: 'What instrument is used by physiotherapists to measure joint range of motion (ROM) in degrees?',
        options: [],
        correctAnswer: 'goniometer | universal goniometer',
        explanation: 'A universal goniometer aligns stationary and movable arms along bony landmarks centered at the joint axis.',
        difficulty: 'easy',
        tags: ['assessment', 'rom'],
        typoTolerant: 1,
        points: 1,
      },
    ];

    const insQ = db.prepare(`
      INSERT INTO question_bank (id, module_id, type, stem, options, correct_answer, explanation, difficulty, tags, typo_tolerant, points, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    for (const q of sampleQuestions) {
      insQ.run(
        q.id,
        mod1Id,
        q.type,
        q.stem,
        JSON.stringify(q.options),
        q.correctAnswer,
        q.explanation,
        q.difficulty,
        JSON.stringify(q.tags),
        q.typoTolerant,
        q.points,
        now
      );
    }

    // Reusable Rubric Template
    const rubricId = 'rub_pt101_soap';
    db.prepare(`
      INSERT INTO rubrics (id, module_id, name, criteria_json, created_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(
      rubricId,
      mod1Id,
      'Clinical Anatomy & Surface Palpation Rubric',
      JSON.stringify([
        { id: 'c1', title: 'Anatomical Accuracy & Landmarks', description: 'Correct identification of bony landmarks, origins, and insertions.', maxPoints: 10 },
        { id: 'c2', title: 'Clinical Reasoning & Function', description: 'Links muscle action and innervation to functional movement deficits.', maxPoints: 10 },
        { id: 'c3', title: 'Diagram Clarity & Presentation', description: 'Legible handwriting/labels and proper anatomical terminology.', maxPoints: 5 },
      ]),
      now
    );

    // 1 Sample Quiz (published, open right now for easy testing!)
    const quizId = 'asm_pt101_quiz1';
    const openAt = new Date(Date.now() - 3600 * 1000).toISOString();
    const closeAt = new Date(Date.now() + 14 * 24 * 3600 * 1000).toISOString();
    const quizMax = sampleQuestions.reduce((acc, q) => acc + q.points, 0);

    db.prepare(`
      INSERT INTO assessments (id, module_id, type, title, instructions, settings_json, open_at, close_at, duration_min, code, status, max_score, created_at)
      VALUES (?, ?, 'quiz', ?, ?, ?, ?, ?, 20, 'ANAT2026', 'published', ?, ?)
    `).run(
      quizId,
      mod1Id,
      'Unit 1 Formative Quiz: Upper & Lower Limb Anatomy',
      'Answer all 10 questions independently. Use anatomical terminology for fill-in-the-blank items. Access code: ANAT2026.',
      JSON.stringify({
        questionSelection: 'fixed_shuffled',
        shuffleAnswers: true,
        graceMinutes: 2,
        maxAttempts: 2,
        attemptsScoringRule: 'highest',
        answerReviewPolicy: 'after_submit',
        accommodationOverrideAllowed: true,
        latePolicy: 'hard_cutoff',
        latePenaltyPerDayPct: 0,
        holdGradesUntilBulkRelease: false,
      }),
      openAt,
      closeAt,
      quizMax,
      now
    );

    const insAQ = db.prepare('INSERT INTO assessment_questions (assessment_id, question_id, sort_order, points) VALUES (?, ?, ?, ?)');
    sampleQuestions.forEach((q, idx) => {
      insAQ.run(quizId, q.id, idx + 1, q.points);
    });

    // 1 Sample Assignment
    const assignId = 'asm_pt101_assign1';
    const assignClose = new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString();
    db.prepare(`
      INSERT INTO assessments (id, module_id, type, title, instructions, settings_json, open_at, close_at, duration_min, code, status, max_score, created_at)
      VALUES (?, ?, 'assignment', ?, ?, ?, ?, ?, NULL, NULL, 'published', 25, ?)
    `).run(
      assignId,
      mod1Id,
      'Assignment 1: Shoulder Complex Surface Anatomy & Rotator Cuff Case',
      'Draw and label the posterior scapular muscles and rotator cuff insertions on a sheet of A4 paper, then photograph your handwritten diagram OR upload a Word/PDF clinical summary.',
      JSON.stringify({
        questionSelection: 'fixed_shuffled',
        shuffleAnswers: false,
        graceMinutes: 0,
        maxAttempts: 1,
        attemptsScoringRule: 'highest',
        answerReviewPolicy: 'after_release',
        accommodationOverrideAllowed: true,
        latePolicy: 'late_penalty',
        latePenaltyPerDayPct: 10,
        rubricId,
        holdGradesUntilBulkRelease: true,
      }),
      openAt,
      assignClose,
      now
    );

    // 1 Sample Practical / OSCE
    const pracId = 'asm_pt101_osce1';
    db.prepare(`
      INSERT INTO assessments (id, module_id, type, title, instructions, settings_json, open_at, close_at, duration_min, code, status, max_score, created_at)
      VALUES (?, ?, 'practical', ?, ?, ?, ?, ?, NULL, NULL, 'published', 20, ?)
    `).run(
      pracId,
      mod1Id,
      'OSCE Station 1: Knee Joint Goniometry & Palpation',
      'Demonstrate supine active knee flexion ROM measurement using a universal goniometer and palpate the medial joint line and patellar tendon.',
      JSON.stringify({
        questionSelection: 'fixed_shuffled',
        shuffleAnswers: false,
        graceMinutes: 0,
        maxAttempts: 1,
        attemptsScoringRule: 'highest',
        answerReviewPolicy: 'after_release',
        accommodationOverrideAllowed: true,
        latePolicy: 'late_flag_only',
        latePenaltyPerDayPct: 0,
        holdGradesUntilBulkRelease: false,
        practicalMode: 'osce_checklist',
        oscePassThresholdPct: 60,
        osceStations: [
          { id: 's1', label: 'Patient positioning, draping & verbal consent', maxPoints: 4 },
          { id: 's2', label: 'Correct palpation of lateral epicondyle, greater trochanter & lateral malleolus', maxPoints: 6 },
          { id: 's3', label: 'Accurate goniometer alignment and ROM reading (±5°)', maxPoints: 6 },
          { id: 's4', label: 'Infection control & clear documentation', maxPoints: 4 },
        ],
      }),
      openAt,
      assignClose,
      now
    );

    // Welcome Announcement
    db.prepare(`
      INSERT INTO announcements (id, module_id, author_id, author_name, title, message, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      'ann_pt101_1',
      mod1Id,
      tutor1Id,
      'Grace M. Phiri, BSc PT',
      'Welcome to PT101 Continuous Assessment Portal',
      'Unit 1 Formative Quiz (code: ANAT2026) and Assignment 1 are now open. Remember to review the mobile assessment guidelines before starting any timed quiz.',
      now
    );

    // Audit log entry
    db.prepare(`
      INSERT INTO audit_log (id, actor_id, actor_name, action, target, details, timestamp)
      VALUES (?, ?, ?, 'SYSTEM_BOOTSTRAP', 'Department & Demo Seed', ?, ?)
    `).run(
      makeId('aud'),
      admin1Id,
      adminName,
      'Initialized Physiotherapy Department system with 1 demo module (PT101), 10 sample questions, 1 quiz, 1 assignment, 1 OSCE practical, and 2 users per role.',
      now
    );

    return {
      adminEmail,
      seededUsers: usersToCreate.map((u) => ({
        role: u.role,
        email: u.email,
        regNumber: u.regNumber || undefined,
        fullName: u.fullName,
      })),
    };
  });

  return tx();
}
