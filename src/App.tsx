/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Bell,
  BookOpen,
  ClipboardList,
  Database,
  FileQuestion,
  GraduationCap,
  LogOut,
  PenSquare,
  Shield,
  Users,
} from 'lucide-react';
import { getDataService, type AuthStatusPayload } from './services/dataService';
import type { User } from './types';
import { AuthPortal } from './components/AuthPortal';
import { StudentDashboard } from './components/StudentDashboard';
import { TutorWorkspace } from './components/TutorWorkspace';
import { AdminConsole } from './components/AdminConsole';
import { DocsAndGuidesModal } from './components/DocsAndGuidesModal';
import { PWAInstallButton } from './components/PWAInstallButton';
import { OfflineIndicator } from './components/OfflineIndicator';

type StudentTab = 'tasks' | 'grades' | 'notices';
type TutorTab = 'author' | 'questions' | 'gradebook' | 'analytics' | 'roster';

export default function App() {
  const dataService = useMemo(() => getDataService(), []);
  const [authStatus, setAuthStatus] = useState<AuthStatusPayload | null>(null);
  const [user, setUser] = useState<User | null>(null);

  const [studentTab, setStudentTab] = useState<StudentTab>('tasks');
  const [tutorTab, setTutorTab] = useState<TutorTab>('gradebook');
  const [adminView, setAdminView] = useState<boolean>(false);
  const [docsOpen, setDocsOpen] = useState<boolean>(false);
  const [unreadCount, setUnreadCount] = useState<number>(0);

  const refreshAuthStatus = useCallback(async () => {
    const st = await dataService.getAuthStatus();
    setAuthStatus(st);
  }, [dataService]);

  useEffect(() => {
    refreshAuthStatus().catch(() => undefined);
  }, [refreshAuthStatus]);

  useEffect(() => {
    if (!user) return;
    if (user.role === 'student') {
      dataService
        .getNotifications()
        .then((list) => setUnreadCount(list.filter((n) => !n.read).length))
        .catch(() => undefined);
    }
  }, [user, studentTab, dataService]);

  // Client-side inactivity auto-logout guard (30 min default)
  useEffect(() => {
    if (!user) return;
    let idleTimer: number;
    const resetTimer = () => {
      window.clearTimeout(idleTimer);
      idleTimer = window.setTimeout(() => {
        dataService.logout().catch(() => undefined);
        setUser(null);
      }, 30 * 60 * 1000);
    };
    resetTimer();
    const events = ['mousedown', 'keydown', 'touchstart'];
    events.forEach((ev) => window.addEventListener(ev, resetTimer));
    return () => {
      window.clearTimeout(idleTimer);
      events.forEach((ev) => window.removeEventListener(ev, resetTimer));
    };
  }, [user, dataService]);

  const handleLogout = async () => {
    await dataService.logout().catch(() => undefined);
    setUser(null);
    setAdminView(false);
  };

  if (!authStatus) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <p className="text-sm font-medium text-slate-600">Loading Physiotherapy Assessment System...</p>
      </div>
    );
  }

  if (!user) {
    return (
      <>
        <AuthPortal
          dataService={dataService}
          authStatus={authStatus}
          onAuthenticated={(token, authedUser) => {
            dataService.setToken(token);
            setUser(authedUser);
            setAdminView(authedUser.role === 'admin');
          }}
          onRefreshStatus={refreshAuthStatus}
          onOpenDocs={() => setDocsOpen(true)}
        />
        {docsOpen && <DocsAndGuidesModal onClose={() => setDocsOpen(false)} />}
        <OfflineIndicator />
      </>
    );
  }

  const isStaff = user.role === 'tutor' || user.role === 'admin';

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col pb-20 lg:pb-0">
      {/* Desktop & Mobile Top Navigation (3-zone contract on desktop, compact 52px on mobile) */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200 no-print">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 lg:h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single-line Brand Title */}
          <span className="text-base lg:text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
            PhysioAssess CA
          </span>

          {/* Zone 2: 4-5 Concise Nav Links (Desktop) */}
          <nav className="hidden lg:flex items-center gap-6 text-sm font-medium text-slate-600">
            {user.role === 'student' ? (
              <>
                <button
                  type="button"
                  onClick={() => setStudentTab('tasks')}
                  className={`whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    studentTab === 'tasks' ? 'text-teal-700 font-semibold underline underline-offset-8' : 'hover:text-slate-900'
                  }`}
                >
                  My Tasks
                </button>
                <button
                  type="button"
                  onClick={() => setStudentTab('grades')}
                  className={`whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    studentTab === 'grades' ? 'text-teal-700 font-semibold underline underline-offset-8' : 'hover:text-slate-900'
                  }`}
                >
                  Grades & CA
                </button>
                <button
                  type="button"
                  onClick={() => setStudentTab('notices')}
                  className={`whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    studentTab === 'notices' ? 'text-teal-700 font-semibold underline underline-offset-8' : 'hover:text-slate-900'
                  }`}
                >
                  Notices{unreadCount > 0 ? ` (${unreadCount})` : ''}
                </button>
                <button
                  type="button"
                  onClick={() => setDocsOpen(true)}
                  className="whitespace-nowrap shrink-0 hover:text-slate-900 cursor-pointer"
                >
                  Guides
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setAdminView(false);
                    setTutorTab('gradebook');
                  }}
                  className={`whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    !adminView && tutorTab === 'gradebook'
                      ? 'text-teal-700 font-semibold underline underline-offset-8'
                      : 'hover:text-slate-900'
                  }`}
                >
                  Gradebook
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAdminView(false);
                    setTutorTab('author');
                  }}
                  className={`whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    !adminView && tutorTab === 'author'
                      ? 'text-teal-700 font-semibold underline underline-offset-8'
                      : 'hover:text-slate-900'
                  }`}
                >
                  Assessments
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAdminView(false);
                    setTutorTab('questions');
                  }}
                  className={`whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    !adminView && tutorTab === 'questions'
                      ? 'text-teal-700 font-semibold underline underline-offset-8'
                      : 'hover:text-slate-900'
                  }`}
                >
                  Question Bank
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAdminView(false);
                    setTutorTab('analytics');
                  }}
                  className={`whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    !adminView && tutorTab === 'analytics'
                      ? 'text-teal-700 font-semibold underline underline-offset-8'
                      : 'hover:text-slate-900'
                  }`}
                >
                  Analytics
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAdminView(false);
                    setTutorTab('roster');
                  }}
                  className={`whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    !adminView && tutorTab === 'roster'
                      ? 'text-teal-700 font-semibold underline underline-offset-8'
                      : 'hover:text-slate-900'
                  }`}
                >
                  Roster
                </button>
              </>
            )}
          </nav>

          {/* Zone 3: Primary Action */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      </header>

      {/* Secondary Workspace Utility Strip (Admin Switch, Guides, PWA Install — kept below header per Top Bar Contract) */}
      <div className="max-w-7xl w-full mx-auto px-4 sm:px-6 pt-4 flex flex-wrap items-center justify-between gap-3 no-print">
        <div className="text-xs text-slate-500">
          {authStatus.departmentName} ·{' '}
          <span className="font-mono">
            {dataService.getBackendMode() === 'apps_script' ? 'Apps Script Cloud' : 'Local SQLite Mode'}
          </span>
        </div>
        <div className="flex items-center gap-2">
          {user.role === 'admin' && (
            <button
              type="button"
              onClick={() => setAdminView(!adminView)}
              className={`inline-flex items-center gap-1.5 min-h-[38px] px-3 rounded-lg border text-xs font-semibold cursor-pointer ${
                adminView
                  ? 'bg-teal-700 border-teal-700 text-white'
                  : 'bg-white border-slate-300 text-slate-800 hover:bg-slate-50'
              }`}
            >
              <Shield className="w-3.5 h-3.5" />
              <span>{adminView ? 'Viewing Admin Console' : 'Open Admin Console'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setDocsOpen(true)}
            className="inline-flex items-center gap-1.5 min-h-[38px] px-3 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span>User Guides</span>
          </button>
          <PWAInstallButton compact />
        </div>
      </div>

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6">
        {user.role === 'student' && (
          <StudentDashboard dataService={dataService} user={user} activeTab={studentTab} />
        )}

        {isStaff && !adminView && (
          <TutorWorkspace
            dataService={dataService}
            user={user}
            activeTab={tutorTab}
            onChangeTab={setTutorTab}
          />
        )}

        {user.role === 'admin' && adminView && <AdminConsole dataService={dataService} />}
      </main>

      {/* Mobile Fixed Bottom Thumb Tab Bar (<= 15% aggregate sticky height with 56px top bar) */}
      <nav
        aria-label="Mobile navigation"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 h-15 bg-white/95 backdrop-blur-md border-t border-slate-200 no-print"
      >
        {user.role === 'student' ? (
          <div className="grid grid-cols-4 h-full">
            <button
              type="button"
              onClick={() => setStudentTab('tasks')}
              className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium ${
                studentTab === 'tasks' ? 'text-teal-700' : 'text-slate-500'
              }`}
            >
              <ClipboardList className="w-5 h-5" />
              <span>Tasks</span>
            </button>
            <button
              type="button"
              onClick={() => setStudentTab('grades')}
              className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium ${
                studentTab === 'grades' ? 'text-teal-700' : 'text-slate-500'
              }`}
            >
              <GraduationCap className="w-5 h-5" />
              <span>Grades</span>
            </button>
            <button
              type="button"
              onClick={() => setStudentTab('notices')}
              className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium ${
                studentTab === 'notices' ? 'text-teal-700' : 'text-slate-500'
              }`}
            >
              <Bell className="w-5 h-5" />
              <span>Notices{unreadCount > 0 ? ` (${unreadCount})` : ''}</span>
            </button>
            <button
              type="button"
              onClick={() => setDocsOpen(true)}
              className="flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium text-slate-500"
            >
              <BookOpen className="w-5 h-5" />
              <span>Guides</span>
            </button>
          </div>
        ) : (
          <div className={`grid ${user.role === 'admin' ? 'grid-cols-5' : 'grid-cols-5'} h-full`}>
            <button
              type="button"
              onClick={() => {
                setAdminView(false);
                setTutorTab('gradebook');
              }}
              className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium ${
                !adminView && tutorTab === 'gradebook' ? 'text-teal-700' : 'text-slate-500'
              }`}
            >
              <Database className="w-5 h-5" />
              <span>Grades</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setAdminView(false);
                setTutorTab('author');
              }}
              className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium ${
                !adminView && tutorTab === 'author' ? 'text-teal-700' : 'text-slate-500'
              }`}
            >
              <PenSquare className="w-5 h-5" />
              <span>Author</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setAdminView(false);
                setTutorTab('questions');
              }}
              className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium ${
                !adminView && tutorTab === 'questions' ? 'text-teal-700' : 'text-slate-500'
              }`}
            >
              <FileQuestion className="w-5 h-5" />
              <span>Bank</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setAdminView(false);
                setTutorTab('analytics');
              }}
              className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium ${
                !adminView && tutorTab === 'analytics' ? 'text-teal-700' : 'text-slate-500'
              }`}
            >
              <BarChart3 className="w-5 h-5" />
              <span>Stats</span>
            </button>
            <button
              type="button"
              onClick={() => {
                if (user.role === 'admin') setAdminView(!adminView);
                else setTutorTab('roster');
              }}
              className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium ${
                adminView || tutorTab === 'roster' ? 'text-teal-700' : 'text-slate-500'
              }`}
            >
              {user.role === 'admin' ? <Shield className="w-5 h-5" /> : <Users className="w-5 h-5" />}
              <span>{user.role === 'admin' ? 'Admin' : 'Roster'}</span>
            </button>
          </div>
        )}
      </nav>

      {docsOpen && (
        <DocsAndGuidesModal
          initialTab={user.role === 'student' ? 'student' : 'tutor'}
          onClose={() => setDocsOpen(false)}
        />
      )}
      <OfflineIndicator />
    </div>
  );
}
