import type {
  AcademicSemester,
  AcademicYear,
  Announcement,
  AppSettings,
  Assessment,
  Attempt,
  AuditLogEntry,
  EmailQueueItem,
  GradebookRow,
  Module,
  ModuleAnalytics,
  NotificationItem,
  ParsedQuestionDraft,
  ParseResult,
  Question,
  RubricTemplate,
  Submission,
  User,
} from '../types';

export interface AuthStatusPayload {
  bootstrapped: boolean;
  requireTutorApproval: boolean;
  requireEmailVerification: boolean;
  requireTutorCode: boolean;
  collegeName: string;
  departmentName: string;
  modules: Array<{ id: string; code: string; name: string; academicYear?: AcademicYear; semester?: AcademicSemester }>;
}

export interface DataService {
  getBackendMode(): 'local_sqlite' | 'apps_script';
  setToken(token: string | null): void;
  getToken(): string | null;

  // Auth
  getAuthStatus(): Promise<AuthStatusPayload>;
  bootstrapDepartment(payload: { password: string; adminEmail?: string; adminName?: string }): Promise<{
    adminEmail: string;
    seededUsers: Array<{ role: string; email: string; regNumber?: string; fullName: string }>;
  }>;
  login(identifier: string, password: string): Promise<{ token: string; user: User }>;
  register(payload: {
    role: 'student' | 'tutor';
    fullName: string;
    email: string;
    regNumber?: string;
    yearOfStudy?: AcademicYear;
    password: string;
    moduleIds?: string[];
    tutorAccessCode?: string;
    consentAccepted: boolean;
  }): Promise<{ ok: boolean; status: string; token?: string; user?: User; verificationTokenPreview?: string; message?: string }>;
  verifyEmail(token: string): Promise<{ ok: boolean; status: string }>;
  getMe(): Promise<User>;
  logout(): Promise<void>;

  // Modules & Enrolment
  getModules(): Promise<Module[]>;
  getModuleCatalog(): Promise<Module[]>;
  selectTutorModules(moduleIds: string[]): Promise<{ moduleIds: string[] }>;
  createModule(payload: Partial<Module>): Promise<{ id: string }>;
  updateModule(moduleId: string, payload: Partial<Module>): Promise<void>;
  deleteModule(moduleId: string): Promise<void>;
  getModuleStudents(moduleId: string): Promise<Array<User & { enrolledAt: string }>>;
  enrollStudents(moduleId: string, identifiers: string[]): Promise<{ enrolled: string[]; notFound: string[] }>;
  unenrollStudent(moduleId: string, studentId: string): Promise<void>;
  toggleAccommodation(studentId: string, accommodation: boolean, extraTimeMultiplier: number, moduleId?: string): Promise<void>;
  resetStudentPassword(studentId: string, newPassword: string, moduleId?: string): Promise<void>;

  // Question Bank & Parsing
  getQuestions(moduleId: string): Promise<Question[]>;
  addQuestions(moduleId: string, items: Array<Partial<Question>>): Promise<{ ids: string[] }>;
  updateQuestion(questionId: string, payload: Partial<Question>): Promise<void>;
  deleteQuestion(questionId: string): Promise<void>;
  parseDocxFile(file: File): Promise<ParseResult & { rawText: string }>;
  parseWithGemini(rawText: string): Promise<ParsedQuestionDraft[]>;

  // Rubrics & Assessments
  getRubrics(moduleId: string): Promise<RubricTemplate[]>;
  createRubric(moduleId: string, name: string, criteria: RubricTemplate['criteria']): Promise<{ id: string }>;
  getAssessments(moduleId: string): Promise<Assessment[]>;
  createAssessment(moduleId: string, payload: Record<string, unknown>): Promise<{ id: string }>;
  updateAssessmentStatus(assessmentId: string, status: Assessment['status']): Promise<void>;

  // Quiz / Test Attempts & Integrity
  getMyAttempts(assessmentId: string): Promise<Attempt[]>;
  startAttempt(
    assessmentId: string,
    accessCode?: string
  ): Promise<{
    attempt: Attempt;
    questions: Array<{ id: string; type: Question['type']; stem: string; options: string[]; points: number }>;
    savedAnswers: Record<string, string>;
  }>;
  saveResponse(attemptId: string, questionId: string, answer: string, timeOnQuestionSec: number): Promise<{ autoSubmitted?: boolean; result?: unknown }>;
  logIntegrityEvent(attemptId: string, eventType: string, detail: string): Promise<void>;
  submitAttempt(
    attemptId: string,
    answers: Record<string, { answer: string; timeSec?: number }>,
    reason?: 'submitted' | 'auto_submitted'
  ): Promise<{ score: number; maxScore: number; passed: boolean; emailStatus: string }>;
  getAttemptReview(attemptId: string): Promise<{
    allowAnswers: boolean;
    policy: string;
    attempt: Partial<Attempt>;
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
    integrityLogs: Array<{ id: string; event_type: string; timestamp: string; detail: string }>;
  }>;

  // Assignments & Practicals
  getMySubmission(assessmentId: string): Promise<Submission | null>;
  submitAssessmentFile(
    assessmentId: string,
    file: File | null,
    textNotes: string
  ): Promise<{ ok: boolean; lateFlag: boolean; lateDays: number; penaltyPct: number }>;
  getSubmissions(assessmentId: string): Promise<Submission[]>;
  gradeSubmission(
    assessmentId: string,
    payload: { studentId: string; rawGrade: number; rubricScores?: unknown[]; comment?: string; releaseNow?: boolean }
  ): Promise<{ grade: number; released: boolean }>;
  bulkReleaseGrades(assessmentId: string): Promise<{ releasedCount: number }>;

  // Gradebook, Analytics, Drilldown
  getGradebook(moduleId: string): Promise<{ module: Record<string, unknown>; assessments: Assessment[]; rows: GradebookRow[] }>;
  setCaOverride(moduleId: string, studentId: string, overrideCaPct: number | null, reason: string): Promise<void>;
  getAnalytics(moduleId: string): Promise<ModuleAnalytics>;
  getStudentDrilldown(studentId: string, moduleId: string): Promise<{
    attempts: Array<Record<string, unknown>>;
    integrityMap: Record<string, Array<{ id: string; event_type: string; timestamp: string; detail: string }>>;
    submissions: Array<Record<string, unknown>>;
  }>;

  // Announcements & Notifications
  getAnnouncements(moduleId: string): Promise<Announcement[]>;
  postAnnouncement(moduleId: string, title: string, message: string): Promise<{ id: string; notifiedCount: number }>;
  getNotifications(): Promise<NotificationItem[]>;
  markNotificationRead(notificationId?: string): Promise<void>;

  // Admin Console
  getAdminOverview(): Promise<{
    users: User[];
    auditLogs: AuditLogEntry[];
    emailQueue: EmailQueueItem[];
    backups: Array<{ id: string; filename: string; created_at: string; size_bytes: number; trigger_type: string }>;
    settings: AppSettings;
  }>;
  adminUpdateUser(userId: string, payload: Partial<User>): Promise<void>;
  adminUpdateSettings(payload: Partial<AppSettings>): Promise<void>;
  rotateTutorCode(): Promise<{ code: string }>;
  triggerBackup(): Promise<{ id: string; filename: string; sizeBytes: number; createdAt: string }>;
  retryEmailQueue(): Promise<{ processed: number }>;
  downloadFullExport(): Promise<Blob>;
  fetchAuthenticatedFileUrl(fileUrl: string): Promise<string>;
}

class LocalExpressDataService implements DataService {
  private token: string | null = null;

  getBackendMode(): 'local_sqlite' | 'apps_script' {
    return 'local_sqlite';
  }

  setToken(token: string | null): void {
    this.token = token;
  }

  getToken(): string | null {
    return this.token;
  }

  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const headers = new Headers(init.headers || {});
    if (this.token) {
      headers.set('Authorization', `Bearer ${this.token}`);
    }
    if (!(init.body instanceof FormData) && !headers.has('Content-Type') && init.body) {
      headers.set('Content-Type', 'application/json');
    }

    const res = await fetch(path, { ...init, headers });
    if (!res.ok) {
      let msg = `Request failed (${res.status})`;
      try {
        const errJson = (await res.json()) as { error?: string };
        if (errJson.error) msg = errJson.error;
      } catch {
        // ignore JSON parse error
      }
      throw new Error(msg);
    }
    return (await res.json()) as T;
  }

  getAuthStatus() {
    return this.request<AuthStatusPayload>('/api/auth/status');
  }

  bootstrapDepartment(payload: { password: string; adminEmail?: string; adminName?: string }) {
    return this.request<{
      adminEmail: string;
      seededUsers: Array<{ role: string; email: string; regNumber?: string; fullName: string }>;
    }>('/api/auth/bootstrap', { method: 'POST', body: JSON.stringify(payload) });
  }

  login(identifier: string, password: string) {
    return this.request<{ token: string; user: User }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier, password }),
    });
  }

  register(payload: {
    role: 'student' | 'tutor';
    fullName: string;
    email: string;
    regNumber?: string;
    yearOfStudy?: AcademicYear;
    password: string;
    moduleIds?: string[];
    tutorAccessCode?: string;
    consentAccepted: boolean;
  }) {
    return this.request<{
      ok: boolean;
      status: string;
      token?: string;
      user?: User;
      verificationTokenPreview?: string;
      message?: string;
    }>('/api/auth/register', { method: 'POST', body: JSON.stringify(payload) });
  }

  verifyEmail(token: string) {
    return this.request<{ ok: boolean; status: string }>('/api/auth/verify-email', {
      method: 'POST',
      body: JSON.stringify({ token }),
    });
  }

  async getMe() {
    const res = await this.request<{ user: User }>('/api/auth/me');
    return res.user;
  }

  async logout() {
    await this.request('/api/auth/logout', { method: 'POST' });
    this.token = null;
  }

  async getModules() {
    const res = await this.request<{ modules: Module[] }>('/api/modules');
    return res.modules;
  }

  async getModuleCatalog() {
    const res = await this.request<{ modules: Module[] }>('/api/modules/catalog');
    return res.modules;
  }

  selectTutorModules(moduleIds: string[]) {
    return this.request<{ moduleIds: string[] }>('/api/tutor/my-modules', {
      method: 'POST',
      body: JSON.stringify({ moduleIds }),
    });
  }

  createModule(payload: Partial<Module>) {
    return this.request<{ id: string }>('/api/modules', { method: 'POST', body: JSON.stringify(payload) });
  }

  async updateModule(moduleId: string, payload: Partial<Module>) {
    await this.request(`/api/modules/${moduleId}`, { method: 'PATCH', body: JSON.stringify(payload) });
  }

  async deleteModule(moduleId: string) {
    await this.request(`/api/modules/${moduleId}`, { method: 'DELETE' });
  }

  async getModuleStudents(moduleId: string) {
    const res = await this.request<{ students: Array<User & { enrolledAt: string }> }>(`/api/modules/${moduleId}/students`);
    return res.students;
  }

  enrollStudents(moduleId: string, identifiers: string[]) {
    return this.request<{ enrolled: string[]; notFound: string[] }>(`/api/modules/${moduleId}/enroll`, {
      method: 'POST',
      body: JSON.stringify({ identifiers }),
    });
  }

  async unenrollStudent(moduleId: string, studentId: string) {
    await this.request(`/api/modules/${moduleId}/students/${studentId}`, { method: 'DELETE' });
  }

  async toggleAccommodation(studentId: string, accommodation: boolean, extraTimeMultiplier: number, moduleId?: string) {
    await this.request(`/api/students/${studentId}/accommodation`, {
      method: 'PATCH',
      body: JSON.stringify({ accommodation, extraTimeMultiplier, moduleId }),
    });
  }

  async resetStudentPassword(studentId: string, newPassword: string, moduleId?: string) {
    await this.request(`/api/students/${studentId}/reset-password`, {
      method: 'POST',
      body: JSON.stringify({ newPassword, moduleId }),
    });
  }

  async getQuestions(moduleId: string) {
    const res = await this.request<{ questions: Question[] }>(`/api/modules/${moduleId}/questions`);
    return res.questions;
  }

  addQuestions(moduleId: string, items: Array<Partial<Question>>) {
    return this.request<{ ids: string[] }>(`/api/modules/${moduleId}/questions`, {
      method: 'POST',
      body: JSON.stringify({ items }),
    });
  }

  async updateQuestion(questionId: string, payload: Partial<Question>) {
    await this.request(`/api/questions/${questionId}`, { method: 'PATCH', body: JSON.stringify(payload) });
  }

  async deleteQuestion(questionId: string) {
    await this.request(`/api/questions/${questionId}`, { method: 'DELETE' });
  }

  parseDocxFile(file: File) {
    const form = new FormData();
    form.append('file', file);
    return this.request<ParseResult & { rawText: string }>('/api/parse/docx', { method: 'POST', body: form });
  }

  async parseWithGemini(rawText: string) {
    const res = await this.request<{ questions: ParsedQuestionDraft[] }>('/api/ai/parse-questions', {
      method: 'POST',
      body: JSON.stringify({ rawText }),
    });
    return res.questions;
  }

  async getRubrics(moduleId: string) {
    const res = await this.request<{ rubrics: RubricTemplate[] }>(`/api/modules/${moduleId}/rubrics`);
    return res.rubrics;
  }

  createRubric(moduleId: string, name: string, criteria: RubricTemplate['criteria']) {
    return this.request<{ id: string }>(`/api/modules/${moduleId}/rubrics`, {
      method: 'POST',
      body: JSON.stringify({ name, criteria }),
    });
  }

  async getAssessments(moduleId: string) {
    const res = await this.request<{ assessments: Assessment[] }>(`/api/modules/${moduleId}/assessments`);
    return res.assessments;
  }

  createAssessment(moduleId: string, payload: Record<string, unknown>) {
    return this.request<{ id: string }>(`/api/modules/${moduleId}/assessments`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async updateAssessmentStatus(assessmentId: string, status: Assessment['status']) {
    await this.request(`/api/assessments/${assessmentId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
  }

  async getMyAttempts(assessmentId: string) {
    const res = await this.request<{ attempts: Attempt[] }>(`/api/assessments/${assessmentId}/my-attempts`);
    return res.attempts;
  }

  startAttempt(assessmentId: string, accessCode?: string) {
    return this.request<{
      attempt: Attempt;
      questions: Array<{ id: string; type: Question['type']; stem: string; options: string[]; points: number }>;
      savedAnswers: Record<string, string>;
    }>(`/api/assessments/${assessmentId}/start`, {
      method: 'POST',
      body: JSON.stringify({ accessCode }),
    });
  }

  async saveResponse(attemptId: string, questionId: string, answer: string, timeOnQuestionSec: number) {
    const res = await fetch(`/api/attempts/${attemptId}/save-response`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}),
      },
      body: JSON.stringify({ questionId, answer, timeOnQuestionSec }),
    });
    const data = (await res.json()) as { autoSubmitted?: boolean; result?: unknown; error?: string };
    if (res.status === 409 && data.autoSubmitted) {
      return { autoSubmitted: true, result: data.result };
    }
    if (!res.ok) throw new Error(data.error || 'Failed to save response');
    return {};
  }

  async logIntegrityEvent(attemptId: string, eventType: string, detail: string) {
    await this.request(`/api/attempts/${attemptId}/integrity`, {
      method: 'POST',
      body: JSON.stringify({ eventType, detail }),
    });
  }

  async submitAttempt(
    attemptId: string,
    answers: Record<string, { answer: string; timeSec?: number }>,
    reason?: 'submitted' | 'auto_submitted'
  ) {
    const res = await this.request<{ result: { score: number; maxScore: number; passed: boolean; emailStatus: string } }>(
      `/api/attempts/${attemptId}/submit`,
      { method: 'POST', body: JSON.stringify({ answers, reason }) }
    );
    return res.result;
  }

  getAttemptReview(attemptId: string) {
    return this.request<{
      allowAnswers: boolean;
      policy: string;
      attempt: Partial<Attempt>;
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
      integrityLogs: Array<{ id: string; event_type: string; timestamp: string; detail: string }>;
    }>(`/api/attempts/${attemptId}/review`);
  }

  async getMySubmission(assessmentId: string) {
    const res = await this.request<{ submission: Submission | null }>(`/api/assessments/${assessmentId}/my-submission`);
    return res.submission;
  }

  submitAssessmentFile(assessmentId: string, file: File | null, textNotes: string) {
    const form = new FormData();
    if (file) form.append('file', file);
    form.append('textNotes', textNotes);
    return this.request<{ ok: boolean; lateFlag: boolean; lateDays: number; penaltyPct: number }>(
      `/api/assessments/${assessmentId}/submit-file`,
      { method: 'POST', body: form }
    );
  }

  async getSubmissions(assessmentId: string) {
    const res = await this.request<{ submissions: Submission[] }>(`/api/assessments/${assessmentId}/submissions`);
    return res.submissions;
  }

  gradeSubmission(
    assessmentId: string,
    payload: { studentId: string; rawGrade: number; rubricScores?: unknown[]; comment?: string; releaseNow?: boolean }
  ) {
    return this.request<{ grade: number; released: boolean }>(`/api/assessments/${assessmentId}/grade`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  bulkReleaseGrades(assessmentId: string) {
    return this.request<{ releasedCount: number }>(`/api/assessments/${assessmentId}/bulk-release`, { method: 'POST' });
  }

  getGradebook(moduleId: string) {
    return this.request<{ module: Record<string, unknown>; assessments: Assessment[]; rows: GradebookRow[] }>(
      `/api/modules/${moduleId}/gradebook`
    );
  }

  async setCaOverride(moduleId: string, studentId: string, overrideCaPct: number | null, reason: string) {
    await this.request(`/api/modules/${moduleId}/ca-override`, {
      method: 'POST',
      body: JSON.stringify({ studentId, overrideCaPct, reason }),
    });
  }

  getAnalytics(moduleId: string) {
    return this.request<ModuleAnalytics>(`/api/modules/${moduleId}/analytics`);
  }

  getStudentDrilldown(studentId: string, moduleId: string) {
    return this.request<{
      attempts: Array<Record<string, unknown>>;
      integrityMap: Record<string, Array<{ id: string; event_type: string; timestamp: string; detail: string }>>;
      submissions: Array<Record<string, unknown>>;
    }>(`/api/students/${studentId}/drilldown/${moduleId}`);
  }

  async getAnnouncements(moduleId: string) {
    const res = await this.request<{ announcements: Announcement[] }>(`/api/modules/${moduleId}/announcements`);
    return res.announcements;
  }

  postAnnouncement(moduleId: string, title: string, message: string) {
    return this.request<{ id: string; notifiedCount: number }>(`/api/modules/${moduleId}/announcements`, {
      method: 'POST',
      body: JSON.stringify({ title, message }),
    });
  }

  async getNotifications() {
    const res = await this.request<{ notifications: NotificationItem[] }>('/api/notifications');
    return res.notifications;
  }

  async markNotificationRead(notificationId?: string) {
    await this.request('/api/notifications/mark-read', {
      method: 'POST',
      body: JSON.stringify({ notificationId }),
    });
  }

  getAdminOverview() {
    return this.request<{
      users: User[];
      auditLogs: AuditLogEntry[];
      emailQueue: EmailQueueItem[];
      backups: Array<{ id: string; filename: string; created_at: string; size_bytes: number; trigger_type: string }>;
      settings: AppSettings;
    }>('/api/admin/overview');
  }

  async adminUpdateUser(userId: string, payload: Partial<User>) {
    await this.request(`/api/admin/users/${userId}`, { method: 'PATCH', body: JSON.stringify(payload) });
  }

  async adminUpdateSettings(payload: Partial<AppSettings>) {
    await this.request('/api/admin/settings', { method: 'PATCH', body: JSON.stringify(payload) });
  }

  rotateTutorCode() {
    return this.request<{ code: string }>('/api/admin/rotate-tutor-code', { method: 'POST' });
  }

  async triggerBackup() {
    const res = await this.request<{ backup: { id: string; filename: string; sizeBytes: number; createdAt: string } }>(
      '/api/admin/backups',
      { method: 'POST' }
    );
    return res.backup;
  }

  retryEmailQueue() {
    return this.request<{ processed: number }>('/api/admin/email-retry', { method: 'POST' });
  }

  async downloadFullExport(): Promise<Blob> {
    const res = await fetch('/api/admin/export-full', {
      headers: this.token ? { Authorization: `Bearer ${this.token}` } : {},
    });
    if (!res.ok) throw new Error('Export failed');
    return res.blob();
  }

  async fetchAuthenticatedFileUrl(fileUrl: string): Promise<string> {
    const res = await fetch(fileUrl, {
      headers: this.token ? { Authorization: `Bearer ${this.token}` } : {},
    });
    if (!res.ok) throw new Error('Could not load file');
    const blob = await res.blob();
    return URL.createObjectURL(blob);
  }
}

/**
 * Google Apps Script HtmlService adapter.
 * Routes all DataService calls through google.script.run.apiDispatch(method, token, payload).
 */
class AppsScriptDataService implements DataService {
  private token: string | null = null;

  getBackendMode(): 'local_sqlite' | 'apps_script' {
    return 'apps_script';
  }

  setToken(token: string | null): void {
    this.token = token;
  }

  getToken(): string | null {
    return this.token;
  }

  private callGas<T>(action: string, payload: Record<string, unknown> = {}): Promise<T> {
    return new Promise((resolve, reject) => {
      const gas = (window as unknown as { google?: { script?: { run?: Record<string, unknown> } } }).google?.script?.run;
      if (!gas) {
        reject(new Error('Google Apps Script runtime not available.'));
        return;
      }
      const runner = (gas as unknown as {
        withSuccessHandler: (cb: (res: T) => void) => {
          withFailureHandler: (err: (e: Error) => void) => {
            apiDispatch: (action: string, token: string | null, payload: Record<string, unknown>) => void;
          };
        };
      })
        .withSuccessHandler((res: T) => resolve(res))
        .withFailureHandler((err: Error) => reject(err));
      runner.apiDispatch(action, this.token, payload);
    });
  }

  getAuthStatus() {
    return this.callGas<AuthStatusPayload>('authStatus');
  }
  bootstrapDepartment(payload: { password: string; adminEmail?: string; adminName?: string }) {
    return this.callGas<{
      adminEmail: string;
      seededUsers: Array<{ role: string; email: string; regNumber?: string; fullName: string }>;
    }>('bootstrap', payload);
  }
  login(identifier: string, password: string) {
    return this.callGas<{ token: string; user: User }>('login', { identifier, password });
  }
  register(payload: {
    role: 'student' | 'tutor';
    fullName: string;
    email: string;
    regNumber?: string;
    yearOfStudy?: AcademicYear;
    password: string;
    moduleIds?: string[];
    tutorAccessCode?: string;
    consentAccepted: boolean;
  }) {
    return this.callGas<{
      ok: boolean;
      status: string;
      token?: string;
      user?: User;
      verificationTokenPreview?: string;
      message?: string;
    }>('register', payload);
  }
  verifyEmail(token: string) {
    return this.callGas<{ ok: boolean; status: string }>('verifyEmail', { token });
  }
  getMe() {
    return this.callGas<User>('getMe');
  }
  async logout() {
    await this.callGas('logout');
    this.token = null;
  }
  getModules() {
    return this.callGas<Module[]>('getModules');
  }
  getModuleCatalog() {
    return this.callGas<Module[]>('getModuleCatalog');
  }
  selectTutorModules(moduleIds: string[]) {
    return this.callGas<{ moduleIds: string[] }>('selectTutorModules', { moduleIds });
  }
  createModule(payload: Partial<Module>) {
    return this.callGas<{ id: string }>('createModule', payload as Record<string, unknown>);
  }
  async updateModule(moduleId: string, payload: Partial<Module>) {
    await this.callGas('updateModule', { moduleId, ...payload });
  }
  async deleteModule(moduleId: string) {
    await this.callGas('deleteModule', { moduleId });
  }
  getModuleStudents(moduleId: string) {
    return this.callGas<Array<User & { enrolledAt: string }>>('getModuleStudents', { moduleId });
  }
  enrollStudents(moduleId: string, identifiers: string[]) {
    return this.callGas<{ enrolled: string[]; notFound: string[] }>('enrollStudents', { moduleId, identifiers });
  }
  async unenrollStudent(moduleId: string, studentId: string) {
    await this.callGas('unenrollStudent', { moduleId, studentId });
  }
  async toggleAccommodation(studentId: string, accommodation: boolean, extraTimeMultiplier: number, moduleId?: string) {
    await this.callGas('toggleAccommodation', { studentId, accommodation, extraTimeMultiplier, moduleId });
  }
  async resetStudentPassword(studentId: string, newPassword: string, moduleId?: string) {
    await this.callGas('resetStudentPassword', { studentId, newPassword, moduleId });
  }
  getQuestions(moduleId: string) {
    return this.callGas<Question[]>('getQuestions', { moduleId });
  }
  addQuestions(moduleId: string, items: Array<Partial<Question>>) {
    return this.callGas<{ ids: string[] }>('addQuestions', { moduleId, items });
  }
  async updateQuestion(questionId: string, payload: Partial<Question>) {
    await this.callGas('updateQuestion', { questionId, ...payload });
  }
  async deleteQuestion(questionId: string) {
    await this.callGas('deleteQuestion', { questionId });
  }
  async parseDocxFile(file: File): Promise<ParseResult & { rawText: string }> {
    const base64 = await fileToBase64(file);
    return this.callGas<ParseResult & { rawText: string }>('parseDocxBase64', {
      fileName: file.name,
      mimeType: file.type,
      base64,
    });
  }
  parseWithGemini(rawText: string) {
    return this.callGas<ParsedQuestionDraft[]>('parseWithGemini', { rawText });
  }
  getRubrics(moduleId: string) {
    return this.callGas<RubricTemplate[]>('getRubrics', { moduleId });
  }
  createRubric(moduleId: string, name: string, criteria: RubricTemplate['criteria']) {
    return this.callGas<{ id: string }>('createRubric', { moduleId, name, criteria });
  }
  getAssessments(moduleId: string) {
    return this.callGas<Assessment[]>('getAssessments', { moduleId });
  }
  createAssessment(moduleId: string, payload: Record<string, unknown>) {
    return this.callGas<{ id: string }>('createAssessment', { moduleId, ...payload });
  }
  async updateAssessmentStatus(assessmentId: string, status: Assessment['status']) {
    await this.callGas('updateAssessmentStatus', { assessmentId, status });
  }
  getMyAttempts(assessmentId: string) {
    return this.callGas<Attempt[]>('getMyAttempts', { assessmentId });
  }
  startAttempt(assessmentId: string, accessCode?: string) {
    return this.callGas<{
      attempt: Attempt;
      questions: Array<{ id: string; type: Question['type']; stem: string; options: string[]; points: number }>;
      savedAnswers: Record<string, string>;
    }>('startAttempt', { assessmentId, accessCode });
  }
  saveResponse(attemptId: string, questionId: string, answer: string, timeOnQuestionSec: number) {
    return this.callGas<{ autoSubmitted?: boolean; result?: unknown }>('saveResponse', {
      attemptId,
      questionId,
      answer,
      timeOnQuestionSec,
    });
  }
  async logIntegrityEvent(attemptId: string, eventType: string, detail: string) {
    await this.callGas('logIntegrityEvent', { attemptId, eventType, detail });
  }
  submitAttempt(
    attemptId: string,
    answers: Record<string, { answer: string; timeSec?: number }>,
    reason?: 'submitted' | 'auto_submitted'
  ) {
    return this.callGas<{ score: number; maxScore: number; passed: boolean; emailStatus: string }>('submitAttempt', {
      attemptId,
      answers,
      reason,
    });
  }
  getAttemptReview(attemptId: string) {
    return this.callGas<{
      allowAnswers: boolean;
      policy: string;
      attempt: Partial<Attempt>;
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
      integrityLogs: Array<{ id: string; event_type: string; timestamp: string; detail: string }>;
    }>('getAttemptReview', { attemptId });
  }
  getMySubmission(assessmentId: string) {
    return this.callGas<Submission | null>('getMySubmission', { assessmentId });
  }
  async submitAssessmentFile(assessmentId: string, file: File | null, textNotes: string) {
    const base64 = file ? await fileToBase64(file) : null;
    return this.callGas<{ ok: boolean; lateFlag: boolean; lateDays: number; penaltyPct: number }>('submitAssessmentFile', {
      assessmentId,
      fileName: file?.name,
      mimeType: file?.type,
      fileSizeBytes: file?.size || 0,
      base64,
      textNotes,
    });
  }
  getSubmissions(assessmentId: string) {
    return this.callGas<Submission[]>('getSubmissions', { assessmentId });
  }
  gradeSubmission(
    assessmentId: string,
    payload: { studentId: string; rawGrade: number; rubricScores?: unknown[]; comment?: string; releaseNow?: boolean }
  ) {
    return this.callGas<{ grade: number; released: boolean }>('gradeSubmission', { assessmentId, ...payload });
  }
  bulkReleaseGrades(assessmentId: string) {
    return this.callGas<{ releasedCount: number }>('bulkReleaseGrades', { assessmentId });
  }
  getGradebook(moduleId: string) {
    return this.callGas<{ module: Record<string, unknown>; assessments: Assessment[]; rows: GradebookRow[] }>('getGradebook', {
      moduleId,
    });
  }
  async setCaOverride(moduleId: string, studentId: string, overrideCaPct: number | null, reason: string) {
    await this.callGas('setCaOverride', { moduleId, studentId, overrideCaPct, reason });
  }
  getAnalytics(moduleId: string) {
    return this.callGas<ModuleAnalytics>('getAnalytics', { moduleId });
  }
  getStudentDrilldown(studentId: string, moduleId: string) {
    return this.callGas<{
      attempts: Array<Record<string, unknown>>;
      integrityMap: Record<string, Array<{ id: string; event_type: string; timestamp: string; detail: string }>>;
      submissions: Array<Record<string, unknown>>;
    }>('getStudentDrilldown', { studentId, moduleId });
  }
  getAnnouncements(moduleId: string) {
    return this.callGas<Announcement[]>('getAnnouncements', { moduleId });
  }
  postAnnouncement(moduleId: string, title: string, message: string) {
    return this.callGas<{ id: string; notifiedCount: number }>('postAnnouncement', { moduleId, title, message });
  }
  getNotifications() {
    return this.callGas<NotificationItem[]>('getNotifications');
  }
  async markNotificationRead(notificationId?: string) {
    await this.callGas('markNotificationRead', { notificationId });
  }
  getAdminOverview() {
    return this.callGas<{
      users: User[];
      auditLogs: AuditLogEntry[];
      emailQueue: EmailQueueItem[];
      backups: Array<{ id: string; filename: string; created_at: string; size_bytes: number; trigger_type: string }>;
      settings: AppSettings;
    }>('getAdminOverview');
  }
  async adminUpdateUser(userId: string, payload: Partial<User>) {
    await this.callGas('adminUpdateUser', { userId, ...payload });
  }
  async adminUpdateSettings(payload: Partial<AppSettings>) {
    await this.callGas('adminUpdateSettings', payload as Record<string, unknown>);
  }
  rotateTutorCode() {
    return this.callGas<{ code: string }>('rotateTutorCode');
  }
  triggerBackup() {
    return this.callGas<{ id: string; filename: string; sizeBytes: number; createdAt: string }>('triggerBackup');
  }
  retryEmailQueue() {
    return this.callGas<{ processed: number }>('retryEmailQueue');
  }
  async downloadFullExport(): Promise<Blob> {
    const json = await this.callGas<Record<string, unknown>>('exportFull');
    return new Blob([JSON.stringify(json, null, 2)], { type: 'application/json' });
  }
  async fetchAuthenticatedFileUrl(fileUrl: string): Promise<string> {
    return fileUrl;
  }
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = String(reader.result || '');
      const idx = res.indexOf(',');
      resolve(idx >= 0 ? res.slice(idx + 1) : res);
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

let cachedService: DataService | null = null;

export function getDataService(): DataService {
  if (cachedService) return cachedService;
  const hasGas =
    typeof window !== 'undefined' &&
    Boolean((window as unknown as { google?: { script?: { run?: unknown } } }).google?.script?.run);
  cachedService = hasGas ? new AppsScriptDataService() : new LocalExpressDataService();
  return cachedService;
}
