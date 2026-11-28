/**
 * Quota-aware Email Queue, 24h Deadline Reminders, Daily Automated Drive Backup, and Weekly Export
 */

function queueOrSendEmail_(recipientEmail, subject, body) {
  const props = PropertiesService.getScriptProperties();
  const limit = Number(props.getProperty('DAILY_EMAIL_QUOTA') || 90);
  const todayKey = 'SENT_' + new Date().toISOString().slice(0, 10);
  const sentToday = Number(props.getProperty(todayKey) || 0);
  const remaining = MailApp.getRemainingDailyQuota();

  if (sentToday >= limit || remaining <= 5) {
    appendSheetObject_('email_queue', {
      id: 'eml_' + Utilities.getUuid().slice(0, 8),
      recipient_email: recipientEmail,
      subject: subject,
      body: body,
      status: 'quota_deferred',
      created_at: new Date().toISOString(),
      sent_at: '',
      error: 'Daily MailApp quota threshold reached; deferred to next batch.',
    });
    return { status: 'quota_deferred' };
  }

  try {
    MailApp.sendEmail(recipientEmail, subject, body);
    props.setProperty(todayKey, String(sentToday + 1));
    appendSheetObject_('email_queue', {
      id: 'eml_' + Utilities.getUuid().slice(0, 8),
      recipient_email: recipientEmail,
      subject: subject,
      body: body,
      status: 'sent',
      created_at: new Date().toISOString(),
      sent_at: new Date().toISOString(),
      error: '',
    });
    return { status: 'sent' };
  } catch (err) {
    appendSheetObject_('email_queue', {
      id: 'eml_' + Utilities.getUuid().slice(0, 8),
      recipient_email: recipientEmail,
      subject: subject,
      body: body,
      status: 'failed',
      created_at: new Date().toISOString(),
      sent_at: '',
      error: String(err),
    });
    return { status: 'failed' };
  }
}

function processDeferredEmailsTrigger() {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const ss = getSpreadsheet_();
    const queue = readSheetObjects_('email_queue').filter(function (e) {
      return e.status === 'queued' || e.status === 'quota_deferred' || e.status === 'failed';
    });
    const sheet = ss.getSheetByName('email_queue');
    const h = SHEET_SCHEMAS.email_queue;
    for (let i = 0; i < queue.length; i++) {
      if (MailApp.getRemainingDailyQuota() <= 5) break;
      const item = queue[i];
      try {
        MailApp.sendEmail(item.recipient_email, item.subject, item.body);
        sheet.getRange(item._rowIndex, h.indexOf('status') + 1).setValue('sent');
        sheet.getRange(item._rowIndex, h.indexOf('sent_at') + 1).setValue(new Date().toISOString());
      } catch (err) {
        sheet.getRange(item._rowIndex, h.indexOf('error') + 1).setValue(String(err));
      }
    }
  } finally {
    lock.releaseLock();
  }
}

function runDailyBackupTrigger() {
  const ss = getSpreadsheet_();
  const backupRoot = getOrCreateSubfolder_('PhysioCA_Daily_Backups');
  const dateFolderName = new Date().toISOString().slice(0, 10);
  const datedFolder = backupRoot.createFolder(dateFolderName);
  const copy = DriveApp.getFileById(ss.getId()).makeCopy('PhysioCA_Backup_' + dateFolderName, datedFolder);
  appendSheetObject_('audit_log', {
    id: 'aud_' + Utilities.getUuid().slice(0, 8),
    actor_id: 'system',
    actor_name: 'Daily Backup Trigger',
    action: 'DAILY_BACKUP',
    target: copy.getName(),
    details: 'Copied spreadsheet to Drive folder ' + datedFolder.getName(),
    timestamp: new Date().toISOString(),
  });
}

function sendDeadlineRemindersTrigger() {
  const now = Date.now();
  const in24h = now + 24 * 3600 * 1000;
  const assessments = readSheetObjects_('assessments').filter(function (a) {
    if (a.status !== 'published' || !a.close_at) return false;
    const t = new Date(a.close_at).getTime();
    return t > now && t <= in24h;
  });
  const enrollments = readSheetObjects_('enrollments');
  const users = readSheetObjects_('users');
  assessments.forEach(function (a) {
    enrollments.filter(function (e) { return e.module_id === a.module_id; }).forEach(function (e) {
      const stu = users.filter(function (u) { return u.id === e.student_id; })[0];
      if (stu) {
        appendSheetObject_('notifications', {
          id: 'ntf_' + Utilities.getUuid().slice(0, 8),
          user_id: stu.id,
          type: 'reminder',
          title: '24h Reminder: ' + a.title,
          message: 'Closes at ' + new Date(a.close_at).toLocaleString(),
          read: false,
          created_at: new Date().toISOString(),
        });
      }
    });
  });
}

function installDailyTriggers() {
  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('runDailyBackupTrigger').timeBased().everyDays(1).atHour(2).create();
  ScriptApp.newTrigger('processDeferredEmailsTrigger').timeBased().everyHours(6).create();
  ScriptApp.newTrigger('sendDeadlineRemindersTrigger').timeBased().everyHours(12).create();
}
