import React, { useState } from 'react';
import { BookOpen, CheckCircle2, Eye, EyeOff, KeyRound, ShieldCheck, UserPlus } from 'lucide-react';
import type { AuthStatusPayload, DataService } from '../services/dataService';
import type { AcademicSemester, AcademicYear, User } from '../types';
import { PWAInstallButton } from './PWAInstallButton';

interface AuthPortalProps {
  dataService: DataService;
  authStatus: AuthStatusPayload;
  onAuthenticated: (token: string, user: User) => void;
  onRefreshStatus: () => Promise<void>;
  onOpenDocs: () => void;
}

export const AuthPortal: React.FC<AuthPortalProps> = ({
  dataService,
  authStatus,
  onAuthenticated,
  onRefreshStatus,
  onOpenDocs,
}) => {
  const [mode, setMode] = useState<'login' | 'register_student' | 'register_tutor' | 'verify'>('login');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);

  // Registration fields
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [regNumber, setRegNumber] = useState('');
  const [yearOfStudy, setYearOfStudy] = useState<AcademicYear>(1);
  const [selectedModules, setSelectedModules] = useState<string[]>([]);
  const [tutorModYearFilter, setTutorModYearFilter] = useState<'all' | AcademicYear>('all');
  const [tutorModSemFilter, setTutorModSemFilter] = useState<'all' | AcademicSemester>('all');
  const [tutorAccessCode, setTutorAccessCode] = useState('');
  const [consentAccepted, setConsentAccepted] = useState(false);
  const [verifyToken, setVerifyToken] = useState('');

  // First-run bootstrap fields
  const [adminName, setAdminName] = useState('Dr. Evelyn K. Mensah');
  const [adminEmail, setAdminEmail] = useState('hod.physio@college.edu');
  const [setupPassword, setSetupPassword] = useState('');
  const [seededRoster, setSeededRoster] = useState<Array<{ role: string; email: string; regNumber?: string; fullName: string }>>([]);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [imgFailed, setImgFailed] = useState(false);

  const handleBootstrap = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    setLoading(true);
    try {
      const res = await dataService.bootstrapDepartment({
        password: setupPassword,
        adminEmail,
        adminName,
      });
      setSeededRoster(res.seededUsers);
      setIdentifier(res.adminEmail);
      setPassword(setupPassword);
      setNotice('Department initialized with PT101 demo module, 10 questions, quiz, assignment, OSCE practical, and demo users.');
      await onRefreshStatus();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Initialization failed');
    } finally {
      setLoading(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    setLoading(true);
    try {
      const res = await dataService.login(identifier, password);
      dataService.setToken(res.token);
      onAuthenticated(res.token, res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign in failed');
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    setLoading(true);
    try {
      const role = mode === 'register_tutor' ? 'tutor' : 'student';
      const res = await dataService.register({
        role,
        fullName,
        email,
        regNumber: role === 'student' ? regNumber : undefined,
        yearOfStudy: role === 'student' ? yearOfStudy : undefined,
        password,
        moduleIds: role === 'tutor' ? selectedModules : undefined,
        tutorAccessCode: role === 'tutor' ? tutorAccessCode : undefined,
        consentAccepted,
      });
      if (res.token && res.user) {
        dataService.setToken(res.token);
        onAuthenticated(res.token, res.user);
        return;
      }
      if (res.verificationTokenPreview) {
        setVerifyToken(res.verificationTokenPreview);
        setMode('verify');
      } else {
        setMode('login');
      }
      setNotice(res.message || 'Registration submitted.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed');
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    setLoading(true);
    try {
      const res = await dataService.verifyEmail(verifyToken);
      setNotice(
        res.status === 'pending_approval'
          ? 'Email verified! Your tutor account is now awaiting administrator approval.'
          : 'Email verified! You may now sign in.'
      );
      setMode('login');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      {/* Compact Header */}
      <header className="w-full border-b border-slate-200 bg-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src="/src/assets/images/physio_dept_emblem_1795896636624.jpg"
              alt="Physiotherapy Department Emblem"
              referrerPolicy="no-referrer"
              className="w-9 h-9 rounded-lg object-cover border border-slate-200 shrink-0"
              onError={(e) => {
                (e.currentTarget as HTMLImageElement).style.display = 'none';
              }}
            />
            <span className="text-base sm:text-lg font-bold tracking-tight text-slate-900 truncate">
              PhysioAssess CA
            </span>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={onOpenDocs}
              className="inline-flex items-center gap-1.5 min-h-[44px] px-3 py-2 text-sm font-medium text-slate-600 hover:text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <BookOpen className="w-4 h-4" />
              <span>Guides</span>
            </button>
            <PWAInstallButton compact />
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-10 grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
        {/* Left: Institutional Showcase */}
        <section className="lg:col-span-6 flex flex-col justify-between rounded-2xl overflow-hidden border border-slate-200 bg-white">
          <div className="relative h-56 sm:h-72 lg:h-80 w-full bg-slate-900 overflow-hidden">
            {!imgFailed ? (
              <img
                src="/src/assets/images/physio_skills_lab_1795896637680.jpg"
                alt="College Physiotherapy Practical Skills Laboratory"
                referrerPolicy="no-referrer"
                onError={() => setImgFailed(true)}
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full bg-gradient-to-br from-teal-900 via-slate-900 to-slate-800 flex items-center justify-center p-6">
                <p className="text-teal-100 font-semibold text-lg">Physiotherapy Skills & Assessment Lab</p>
              </div>
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-slate-950/85 via-slate-950/30 to-transparent flex flex-col justify-end p-6">
              <p className="text-xs font-medium text-teal-300">
                {authStatus.collegeName} · {authStatus.departmentName}
              </p>
              <h1 className="text-2xl sm:text-3xl font-bold text-white mt-1 text-balance">
                Continuous Assessment & Clinical Practical Portal
              </h1>
            </div>
          </div>

          <div className="p-6 space-y-5 flex-1 flex flex-col justify-between">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/80">
                <p className="font-semibold text-slate-900">Auto-Marked Quizzes & Tests</p>
                <p className="text-slate-600 mt-1">
                  Timed mobile lockdown with access codes, typo-tolerant fill-in-the-blank, and instant email feedback.
                </p>
              </div>
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/80">
                <p className="font-semibold text-slate-900">Assignments & OSCE Practicals</p>
                <p className="text-slate-600 mt-1">
                  Handwritten photo capture, video uploads, reusable rubrics, OSCE checklists, and module CA gradebooks.
                </p>
              </div>
            </div>

            {seededRoster.length > 0 && (
              <div className="p-4 rounded-xl bg-teal-50/70 border border-teal-200 text-xs space-y-2">
                <p className="font-semibold text-teal-900">Initialized Demo Roster (use your chosen setup password):</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 font-mono text-slate-700">
                  {seededRoster.map((u) => (
                    <button
                      key={u.email}
                      type="button"
                      onClick={() => {
                        setMode('login');
                        setIdentifier(u.regNumber || u.email);
                      }}
                      className="text-left p-2 rounded-lg bg-white border border-teal-200 hover:border-teal-500 transition-colors cursor-pointer"
                    >
                      <span className="font-semibold text-teal-800 uppercase">{u.role}</span> · {u.fullName}
                      <div className="text-[11px] text-slate-500 truncate">{u.regNumber || u.email}</div>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {authStatus.bootstrapped && seededRoster.length === 0 && (
              <div className="text-xs text-slate-500 flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
                <span>Backend: {dataService.getBackendMode() === 'apps_script' ? 'Google Apps Script + Sheets' : 'Local Express + SQLite'}</span>
                <span>3-Year Ordinary Diploma Physiotherapy (Years 1–3)</span>
              </div>
            )}
          </div>
        </section>

        {/* Right: First-run Setup OR Auth Forms */}
        <section className="lg:col-span-6 rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 flex flex-col justify-center">
          {!authStatus.bootstrapped ? (
            <form onSubmit={handleBootstrap} className="space-y-5">
              <div>
                <p className="text-xs font-semibold text-teal-700">First-Run Department Setup</p>
                <h2 className="text-2xl font-bold text-slate-900 mt-1">Initialize Physiotherapy CA System</h2>
                <p className="text-sm text-slate-600 mt-1">
                  Claim the Head of Department administrator account and seed the demo module (PT101), 10 questions,
                  sample quiz, assignment, OSCE practical, and 2 users per role.
                </p>
              </div>

              {error && <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800">{error}</div>}
              {notice && (
                <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-sm text-emerald-800">{notice}</div>
              )}

              <div className="space-y-4">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Administrator Full Name</label>
                  <input
                    type="text"
                    required
                    value={adminName}
                    onChange={(e) => setAdminName(e.target.value)}
                    className="w-full min-h-[44px] px-3.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Administrator Email</label>
                  <input
                    type="email"
                    required
                    value={adminEmail}
                    onChange={(e) => setAdminEmail(e.target.value)}
                    className="w-full min-h-[44px] px-3.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    Set Initial Admin & Demo Password (min 8 characters)
                  </label>
                  <div className="relative">
                    <input
                      type={showPass ? 'text' : 'password'}
                      required
                      minLength={8}
                      placeholder="Choose a password (8+ chars)"
                      value={setupPassword}
                      onChange={(e) => setSetupPassword(e.target.value)}
                      className="w-full min-h-[44px] px-3.5 pr-11 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPass(!showPass)}
                      className="absolute right-1 top-1 min-h-[38px] min-w-[38px] flex items-center justify-center text-slate-500"
                      aria-label="Toggle password visibility"
                    >
                      {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full min-h-[48px] px-4 py-2.5 rounded-lg bg-teal-700 text-white text-sm font-semibold hover:bg-teal-800 disabled:opacity-50 transition-colors cursor-pointer flex items-center justify-center gap-2"
              >
                <ShieldCheck className="w-4 h-4" />
                <span>{loading ? 'Initializing...' : 'Initialize Department & Seed Demo Data'}</span>
              </button>
            </form>
          ) : (
            <div className="space-y-6">
              {/* Segmented Auth Mode Tabs */}
              <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100">
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setError('');
                  }}
                  className={`min-h-[42px] px-2 rounded-lg text-xs sm:text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    mode === 'login' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('register_student');
                    setError('');
                  }}
                  className={`min-h-[42px] px-2 rounded-lg text-xs sm:text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    mode === 'register_student' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Student Sign Up
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('register_tutor');
                    setError('');
                  }}
                  className={`min-h-[42px] px-2 rounded-lg text-xs sm:text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    mode === 'register_tutor' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Tutor Sign Up
                </button>
              </div>

              {error && <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800">{error}</div>}
              {notice && (
                <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-sm text-emerald-800 flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{notice}</span>
                </div>
              )}

              {mode === 'login' && (
                <form onSubmit={handleLogin} className="space-y-4">
                  <div>
                    <h2 className="text-xl font-bold text-slate-900">Sign in to your account</h2>
                    <p className="text-sm text-slate-600 mt-0.5">
                      Students may use their Email or Registration Number (e.g. PT/OD/2026/001).
                    </p>
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1">Email or Registration Number</label>
                    <input
                      type="text"
                      required
                      placeholder="you@college.edu or PT/OD/2026/001"
                      value={identifier}
                      onChange={(e) => setIdentifier(e.target.value)}
                      className="w-full min-h-[44px] px-3.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600"
                    />
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1">Password</label>
                    <div className="relative">
                      <input
                        type={showPass ? 'text' : 'password'}
                        required
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        className="w-full min-h-[44px] px-3.5 pr-11 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPass(!showPass)}
                        className="absolute right-1 top-1 min-h-[38px] min-w-[38px] flex items-center justify-center text-slate-500"
                        aria-label="Toggle password visibility"
                      >
                        {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full min-h-[48px] px-4 py-2.5 rounded-lg bg-teal-700 text-white text-sm font-semibold hover:bg-teal-800 disabled:opacity-50 transition-colors cursor-pointer flex items-center justify-center gap-2"
                  >
                    <KeyRound className="w-4 h-4" />
                    <span>{loading ? 'Signing in...' : 'Sign In'}</span>
                  </button>

                  <div className="pt-2 flex items-center justify-between text-xs text-slate-500">
                    <span>Demo accounts: hod.physio@college.edu · grace.phiri@college.edu · PT/OD/2026/001</span>
                    <button
                      type="button"
                      onClick={() => setMode('verify')}
                      className="text-teal-700 hover:underline font-medium shrink-0 ml-2 cursor-pointer"
                    >
                      Verify Email
                    </button>
                  </div>
                </form>
              )}

              {(mode === 'register_student' || mode === 'register_tutor') && (
                <form onSubmit={handleRegister} className="space-y-4">
                  <div>
                    <h2 className="text-xl font-bold text-slate-900">
                      {mode === 'register_student' ? 'Student Self-Registration' : 'Tutor Self-Registration'}
                    </h2>
                    <p className="text-sm text-slate-600 mt-0.5">
                      {mode === 'register_tutor'
                        ? authStatus.requireTutorCode
                          ? 'Protected registration: enter the confidential access code issued by your department administrator.'
                          : authStatus.requireTutorApproval
                            ? 'New tutor accounts require administrator approval before module access.'
                            : 'Register with your official college details.'
                        : 'Register with your official college details.'}
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-sm font-medium text-slate-700 mb-1">Full Name</label>
                      <input
                        type="text"
                        required
                        placeholder="e.g. Tendai M. Banda"
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        className="w-full min-h-[44px] px-3.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-slate-700 mb-1">Email Address</label>
                      <input
                        type="email"
                        required
                        placeholder="name@college.edu"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        className="w-full min-h-[44px] px-3.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600"
                      />
                    </div>
                  </div>

                  {mode === 'register_student' && (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                      <div className="sm:col-span-2">
                        <label className="block text-sm font-medium text-slate-700 mb-1">Registration Number</label>
                        <input
                          type="text"
                          required
                          placeholder="e.g. PT/OD/2026/045"
                          value={regNumber}
                          onChange={(e) => setRegNumber(e.target.value)}
                          className="w-full min-h-[44px] px-3.5 rounded-lg border border-slate-300 font-mono text-sm focus:outline-none focus:ring-2 focus:ring-teal-600"
                        />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-700 mb-1">Academic Year</label>
                        <select
                          value={yearOfStudy}
                          onChange={(e) => setYearOfStudy(Number(e.target.value) as AcademicYear)}
                          className="w-full min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white text-sm font-medium focus:outline-none focus:ring-2 focus:ring-teal-600"
                        >
                          <option value={1}>Year 1</option>
                          <option value={2}>Year 2</option>
                          <option value={3}>Year 3</option>
                        </select>
                      </div>
                    </div>
                  )}

                  {mode === 'register_tutor' && (
                    <div className="space-y-4">
                      {authStatus.requireTutorCode && (
                        <div className="p-3.5 rounded-xl bg-teal-50/70 border border-teal-200 space-y-1.5">
                          <label className="block text-sm font-semibold text-teal-950">
                            Admin Tutor Access Code
                          </label>
                          <div className="relative">
                            <KeyRound className="w-4 h-4 text-teal-700 absolute left-3 top-3.5" />
                            <input
                              type="text"
                              required
                              placeholder="e.g. PT-TUT-XXXXXX"
                              value={tutorAccessCode}
                              onChange={(e) => setTutorAccessCode(e.target.value)}
                              autoComplete="off"
                              className="w-full min-h-[44px] pl-9 pr-3.5 rounded-lg border border-teal-300 bg-white font-mono text-sm uppercase tracking-wide focus:outline-none focus:ring-2 focus:ring-teal-600"
                            />
                          </div>
                          <p className="text-xs text-teal-900">
                            Prevents unauthorized tutor sign-ups. Ask your Head of Department / Admin for the active code.
                          </p>
                        </div>
                      )}

                      <div className="space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <label className="block text-sm font-medium text-slate-700">
                            Choose Module(s) from Department List ({selectedModules.length} selected)
                          </label>
                          <div className="flex items-center gap-1.5">
                            <select
                              aria-label="Filter modules by year"
                              value={tutorModYearFilter}
                              onChange={(e) =>
                                setTutorModYearFilter(
                                  e.target.value === 'all' ? 'all' : (Number(e.target.value) as AcademicYear)
                                )
                              }
                              className="px-2 py-1 rounded border border-slate-300 bg-white text-xs"
                            >
                              <option value="all">All Years</option>
                              <option value={1}>Year 1</option>
                              <option value={2}>Year 2</option>
                              <option value={3}>Year 3</option>
                            </select>
                            <select
                              aria-label="Filter modules by semester"
                              value={tutorModSemFilter}
                              onChange={(e) =>
                                setTutorModSemFilter(
                                  e.target.value === 'all' ? 'all' : (Number(e.target.value) as AcademicSemester)
                                )
                              }
                              className="px-2 py-1 rounded border border-slate-300 bg-white text-xs"
                            >
                              <option value="all">Sem I & II</option>
                              <option value={1}>Semester I</option>
                              <option value={2}>Semester II</option>
                            </select>
                          </div>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-36 overflow-y-auto p-2 rounded-lg border border-slate-200 bg-slate-50">
                          {authStatus.modules
                            .filter(
                              (m) =>
                                (tutorModYearFilter === 'all' || (m.academicYear || 1) === tutorModYearFilter) &&
                                (tutorModSemFilter === 'all' || (m.semester || 1) === tutorModSemFilter)
                            )
                            .map((m) => {
                              const checked = selectedModules.includes(m.id);
                              return (
                                <label key={m.id} className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer py-1">
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={(e) => {
                                      if (e.target.checked) setSelectedModules([...selectedModules, m.id]);
                                      else setSelectedModules(selectedModules.filter((id) => id !== m.id));
                                    }}
                                    className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                                  />
                                  <span className="truncate">
                                    <span className="font-mono text-slate-500">
                                      Y{m.academicYear || 1}·S{m.semester === 2 ? 'II' : 'I'}
                                    </span>{' '}
                                    · <strong>{m.code}</strong> · {m.name}
                                  </span>
                                </label>
                              );
                            })}
                          {authStatus.modules.length === 0 && (
                            <span className="text-xs text-slate-500">No modules created by Admin yet.</span>
                          )}
                        </div>
                      </div>
                    </div>
                  )}

                  <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1">Password (minimum 8 characters)</label>
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="w-full min-h-[44px] px-3.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600"
                    />
                  </div>

                  <label className="flex items-start gap-2.5 p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={consentAccepted}
                      onChange={(e) => setConsentAccepted(e.target.checked)}
                      className="mt-0.5 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                    />
                    <span>
                      I consent to the Physiotherapy Department storing my academic assessment records, submissions, and
                      integrity logs in accordance with college policy (retained for the academic year + 2 years).
                    </span>
                  </label>

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full min-h-[48px] px-4 py-2.5 rounded-lg bg-teal-700 text-white text-sm font-semibold hover:bg-teal-800 disabled:opacity-50 transition-colors cursor-pointer flex items-center justify-center gap-2"
                  >
                    <UserPlus className="w-4 h-4" />
                    <span>{loading ? 'Creating account...' : 'Create Account'}</span>
                  </button>
                </form>
              )}

              {mode === 'verify' && (
                <form onSubmit={handleVerifyEmail} className="space-y-4">
                  <h2 className="text-xl font-bold text-slate-900">Verify Email Address</h2>
                  <p className="text-sm text-slate-600">Enter the verification token sent to your registered email.</p>
                  <input
                    type="text"
                    required
                    placeholder="vrf_..."
                    value={verifyToken}
                    onChange={(e) => setVerifyToken(e.target.value)}
                    className="w-full min-h-[44px] px-3.5 rounded-lg border border-slate-300 font-mono text-sm"
                  />
                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full min-h-[48px] px-4 py-2.5 rounded-lg bg-teal-700 text-white text-sm font-semibold hover:bg-teal-800"
                  >
                    Verify Account
                  </button>
                </form>
              )}
            </div>
          )}
        </section>
      </main>
    </div>
  );
};
