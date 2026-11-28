export type UserRole = 'student' | 'tutor' | 'admin';

export type UserStatus = 'active' | 'pending_approval' | 'pending_verification' | 'disabled';

export type AcademicYear = 1 | 2 | 3;
export type AcademicSemester = 1 | 2;

export interface User {
  id: string;
  role: UserRole;
  fullName: string;
  email: string;
  regNumber?: string;
  yearOfStudy?: AcademicYear;
  moduleIds: string[];
  accommodation: boolean;
  extraTimeMultiplier: number;
  status: UserStatus;
  consentAcceptedAt?: string;
  createdAt: string;
}

export type CAMethod = 'weighted' | 'average' | 'manual';

export interface CAWeights {
  quiz: number;
  test: number;
  assignment: number;
  practical: number;
}

export interface Module {
  id: string;
  name: string;
  code: string;
  academicYear: AcademicYear;
  semester: AcademicSemester;
  description?: string;
  tutorIds: string[];
  passMark: number;
  caMethod: CAMethod;
  caWeights: CAWeights;
  createdAt: string;
}

export interface Enrollment {
  moduleId: string;
  studentId: string;
  enrolledAt: string;
}

export type QuestionType =
  | 'MCQ'
  | 'TRUE_FALSE'
  | 'MULTI_ANSWER'
  | 'FILL_BLANK'
  | 'MATCHING'
  | 'IMAGE_LABEL'
  | 'NUMERIC';

export interface Question {
  id: string;
  moduleId: string;
  type: QuestionType;
  stem: string;
  options: string[];
  correctAnswer: string; // e.g., "A", "TRUE", "A,C,D", "biceps brachii | biceps"
  explanation?: string;
  mediaUrl?: string;
  difficulty?: 'easy' | 'medium' | 'hard';
  tags: string[];
  typoTolerant: boolean;
  points: number;
  createdAt: string;
}

export type AssessmentType = 'quiz' | 'test' | 'assignment' | 'practical';
export type AssessmentStatus = 'draft' | 'published' | 'closed';
export type QuestionSelectionMode = 'fixed_shuffled' | 'random_draw' | 'manual';
export type AttemptsScoringRule = 'highest' | 'latest' | 'average';
export type AnswerReviewPolicy = 'after_close' | 'never' | 'after_submit' | 'after_release';
export type LatePolicy = 'hard_cutoff' | 'late_penalty' | 'late_flag_only';
export type PracticalMode = 'video_upload' | 'tutor_observation' | 'osce_checklist';

export interface OSCEStationItem {
  id: string;
  label: string;
  maxPoints: number;
  passFailOnly?: boolean;
}

export interface AssessmentSettings {
  questionSelection: QuestionSelectionMode;
  randomDrawCount?: number;
  shuffleAnswers: boolean;
  graceMinutes: number;
  maxAttempts: number; // 1 = single attempt
  attemptsScoringRule: AttemptsScoringRule;
  answerReviewPolicy: AnswerReviewPolicy;
  accommodationOverrideAllowed: boolean;
  // Assignment settings
  latePolicy: LatePolicy;
  latePenaltyPerDayPct: number;
  rubricId?: string;
  holdGradesUntilBulkRelease: boolean;
  promptFileUrl?: string;
  // Practical settings
  practicalMode?: PracticalMode;
  osceStations?: OSCEStationItem[];
  oscePassThresholdPct?: number;
}

export interface Assessment {
  id: string;
  moduleId: string;
  type: AssessmentType;
  title: string;
  instructions: string;
  settings: AssessmentSettings;
  openAt?: string;
  closeAt?: string;
  durationMin?: number;
  accessCode?: string;
  status: AssessmentStatus;
  questionIds: string[];
  maxScore: number;
  createdAt: string;
}

export interface Attempt {
  id: string;
  assessmentId: string;
  studentId: string;
  startedAt: string;
  serverDeadlineAt?: string;
  submittedAt?: string;
  score: number;
  maxScore: number;
  status: 'in_progress' | 'submitted' | 'auto_submitted';
  integrityFlags: number;
  accommodationUsed: boolean;
  questionOrder: string[];
  optionOrders?: Record<string, number[]>;
}

export interface AttemptResponse {
  attemptId: string;
  questionId: string;
  answer: string;
  awardedPoints: number;
  timeOnQuestionSec: number;
}

export interface RubricCriterion {
  id: string;
  title: string;
  description: string;
  maxPoints: number;
}

export interface RubricTemplate {
  id: string;
  moduleId: string;
  name: string;
  criteria: RubricCriterion[];
  createdAt: string;
}

export interface RubricGradeEntry {
  criterionId: string;
  title: string;
  awardedPoints: number;
  maxPoints: number;
  comment: string;
}

export interface Submission {
  id: string;
  assessmentId: string;
  studentId: string;
  studentName?: string;
  studentRegNumber?: string;
  fileUrl?: string;
  fileName?: string;
  fileSizeBytes?: number;
  textNotes?: string;
  submittedAt: string;
  lateFlag: boolean;
  lateDays: number;
  penaltyAppliedPct: number;
  grade?: number;
  maxScore: number;
  rubricScores?: RubricGradeEntry[];
  comment?: string;
  released: boolean;
  gradedAt?: string;
}

export interface NotificationItem {
  id: string;
  userId: string;
  type: 'task' | 'reminder' | 'grade' | 'announcement' | 'system';
  title: string;
  message: string;
  read: boolean;
  createdAt: string;
}

export interface Announcement {
  id: string;
  moduleId: string;
  authorId: string;
  authorName: string;
  title: string;
  message: string;
  createdAt: string;
}

export interface AuditLogEntry {
  id: string;
  actorId: string;
  actorName: string;
  action: string;
  target: string;
  details: string;
  timestamp: string;
}

export interface IntegrityLogEntry {
  id: string;
  attemptId: string;
  eventType:
    | 'visibilitychange'
    | 'blur'
    | 'back_button'
    | 'fullscreen_exit'
    | 'window_resize'
    | 'screenshot_attempt'
    | 'accommodation_active';
  timestamp: string;
  detail: string;
}

export interface EmailQueueItem {
  id: string;
  recipientEmail: string;
  subject: string;
  body: string;
  status: 'sent' | 'queued' | 'quota_deferred' | 'failed';
  createdAt: string;
  sentAt?: string;
  error?: string;
}

export interface AppSettings {
  requireTutorApproval: boolean;
  requireEmailVerification: boolean;
  requireTutorCode: boolean;
  tutorRegistrationCode?: string;
  inactivityTimeoutMin: number;
  defaultPassMark: number;
  dailyEmailQuotaLimit: number;
  emailsSentToday: number;
  collegeName: string;
  departmentName: string;
}

export interface ParsedQuestionDraft {
  tempId: string;
  type: QuestionType;
  stem: string;
  options: string[];
  correctAnswer: string;
  explanation?: string;
  typoTolerant: boolean;
  points: number;
  sourceLines: string;
  warning?: string;
}

export interface UnparsedLine {
  lineNumber: number;
  text: string;
  reason: string;
}

export interface ParseResult {
  questions: ParsedQuestionDraft[];
  unparsedLines: UnparsedLine[];
  warnings: string[];
}

export interface GradebookAssessmentScore {
  assessmentId: string;
  title: string;
  type: AssessmentType;
  score: number | null;
  maxScore: number;
  percentage: number | null;
  lateFlag: boolean;
  released: boolean;
  attemptCount: number;
  integrityFlags: number;
}

export interface GradebookRow {
  studentId: string;
  fullName: string;
  regNumber: string;
  email: string;
  accommodation: boolean;
  scores: Record<string, GradebookAssessmentScore>;
  computedCaPct: number | null;
  overrideCaPct: number | null;
  overrideReason?: string;
  finalCaPct: number | null;
  passed: boolean | null;
}

export interface ItemAnalysisEntry {
  questionId: string;
  stem: string;
  type: QuestionType;
  attemptsCount: number;
  correctPct: number;
  avgTimeSec: number;
  optionDistribution: Record<string, number>;
  flags: Array<'TOO_EASY' | 'TOO_HARD' | 'POSSIBLY_AMBIGUOUS'>;
}

export interface ModuleAnalytics {
  moduleId: string;
  assessments: Array<{
    assessmentId: string;
    title: string;
    type: AssessmentType;
    completionCount: number;
    enrolledCount: number;
    averagePct: number;
    highestPct: number;
    lowestPct: number;
    passRatePct: number;
    distributionBuckets: Array<{ label: string; count: number }>;
  }>;
  itemAnalysis: ItemAnalysisEntry[];
}
