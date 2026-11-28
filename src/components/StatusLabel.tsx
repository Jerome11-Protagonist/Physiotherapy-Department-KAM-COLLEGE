import React from 'react';
import { AlertTriangle, CheckCircle2, Clock, FileCheck2, Lock, XCircle } from 'lucide-react';
import type { Assessment } from '../types';

export type ComputedStatus = 'Upcoming' | 'Open' | 'Closed' | 'Graded' | 'Released' | 'Late' | 'Draft';

export function getAssessmentStatus(assessment: Assessment): ComputedStatus {
  if (assessment.status === 'draft') return 'Draft';
  if (assessment.status === 'closed') return 'Closed';
  const now = Date.now();
  if (assessment.openAt && new Date(assessment.openAt).getTime() > now) return 'Upcoming';
  const graceMs = (assessment.settings.graceMinutes || 0) * 60 * 1000;
  if (assessment.closeAt && new Date(assessment.closeAt).getTime() + graceMs < now) return 'Closed';
  return 'Open';
}

export const StatusLabel: React.FC<{ status: ComputedStatus | 'Pass' | 'Fail' }> = ({ status }) => {
  switch (status) {
    case 'Open':
    case 'Released':
    case 'Pass':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 whitespace-nowrap">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          <span>{status}</span>
        </span>
      );
    case 'Graded':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-700 whitespace-nowrap">
          <FileCheck2 className="w-3.5 h-3.5 shrink-0" />
          <span>{status}</span>
        </span>
      );
    case 'Upcoming':
    case 'Late':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700 whitespace-nowrap">
          {status === 'Late' ? <AlertTriangle className="w-3.5 h-3.5 shrink-0" /> : <Clock className="w-3.5 h-3.5 shrink-0" />}
          <span>{status}</span>
        </span>
      );
    case 'Fail':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-700 whitespace-nowrap">
          <XCircle className="w-3.5 h-3.5 shrink-0" />
          <span>{status}</span>
        </span>
      );
    case 'Closed':
    case 'Draft':
    default:
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 whitespace-nowrap">
          <Lock className="w-3.5 h-3.5 shrink-0" />
          <span>{status}</span>
        </span>
      );
  }
};
