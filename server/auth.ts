import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { db, makeId } from './db.ts';
import type { User, UserRole } from '../src/types.ts';

export interface AuthedRequest extends Request {
  user?: User;
  sessionToken?: string;
}

export function getSetting(key: string, fallback: string): string {
  const row = db.prepare('SELECT value FROM system_settings WHERE key = ?').get(key) as { value: string } | undefined;
  return row ? row.value : fallback;
}

export function setSetting(key: string, value: string): void {
  db.prepare('INSERT INTO system_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(
    key,
    value
  );
}

export function rowToUser(row: Record<string, unknown>): User {
  const rawYear = Number(row.year_of_study);
  const yearOfStudy = rawYear === 2 ? 2 : rawYear === 3 ? 3 : 1;
  return {
    id: String(row.id),
    role: row.role as UserRole,
    fullName: String(row.full_name),
    email: String(row.email),
    regNumber: row.reg_number ? String(row.reg_number) : undefined,
    yearOfStudy: row.role === 'student' ? yearOfStudy : undefined,
    moduleIds: JSON.parse(String(row.module_ids || '[]')),
    accommodation: Boolean(row.accommodation),
    extraTimeMultiplier: Number(row.extra_time_multiplier || 1.5),
    status: row.status as User['status'],
    consentAcceptedAt: row.consent_accepted_at ? String(row.consent_accepted_at) : undefined,
    createdAt: String(row.created_at),
  };
}

export function createSession(userId: string): string {
  const token = crypto.randomBytes(32).toString('hex');
  const now = new Date();
  const timeoutMin = Math.max(5, Number(getSetting('inactivityTimeoutMin', '30')) || 30);
  const expiresAt = new Date(now.getTime() + timeoutMin * 60 * 1000);

  db.prepare('INSERT INTO sessions (token, user_id, created_at, last_active_at, expires_at) VALUES (?, ?, ?, ?, ?)').run(
    token,
    userId,
    now.toISOString(),
    now.toISOString(),
    expiresAt.toISOString()
  );
  return token;
}

export function destroySession(token: string): void {
  db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
}

export function recordAudit(actorId: string, actorName: string, action: string, target: string, details: string): void {
  db.prepare('INSERT INTO audit_log (id, actor_id, actor_name, action, target, details, timestamp) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
    makeId('aud'),
    actorId,
    actorName,
    action,
    target,
    details,
    new Date().toISOString()
  );
}

export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }

  const session = db
    .prepare('SELECT token, user_id, expires_at FROM sessions WHERE token = ?')
    .get(token) as { token: string; user_id: string; expires_at: string } | undefined;

  if (!session) {
    res.status(401).json({ error: 'Session not found or signed out.' });
    return;
  }

  if (new Date(session.expires_at).getTime() < Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
    res.status(401).json({ error: 'Session expired due to inactivity. Please sign in again.' });
    return;
  }

  const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(session.user_id) as Record<string, unknown> | undefined;
  if (!userRow || userRow.status !== 'active') {
    res.status(403).json({ error: 'Account is not active.' });
    return;
  }

  // Slide inactivity window
  const timeoutMin = Math.max(5, Number(getSetting('inactivityTimeoutMin', '30')) || 30);
  const nextExpiry = new Date(Date.now() + timeoutMin * 60 * 1000).toISOString();
  db.prepare('UPDATE sessions SET last_active_at = ?, expires_at = ? WHERE token = ?').run(
    new Date().toISOString(),
    nextExpiry,
    token
  );

  req.user = rowToUser(userRow);
  req.sessionToken = token;
  next();
}

export function requireRole(...roles: UserRole[]) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (!roles.includes(req.user.role)) {
      res.status(403).json({ error: 'Authorization error: insufficient permissions for this action.' });
      return;
    }
    next();
  };
}

export function canAccessModule(user: User, moduleId: string): boolean {
  if (user.role === 'admin') return true;
  if (user.role === 'tutor') {
    const mod = db.prepare('SELECT tutor_ids FROM modules WHERE id = ?').get(moduleId) as { tutor_ids: string } | undefined;
    if (!mod) return false;
    const tutorIds: string[] = JSON.parse(mod.tutor_ids || '[]');
    return tutorIds.includes(user.id) || user.moduleIds.includes(moduleId);
  }
  const enrolled = db
    .prepare('SELECT 1 FROM enrollments WHERE module_id = ? AND student_id = ?')
    .get(moduleId, user.id);
  return Boolean(enrolled);
}
