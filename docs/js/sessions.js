/* =====================================================================
   TutorCircle - sessions.js  (section 1.4 Sessions)
   FR-07 Tutors create individual and group sessions.
   FR-08 Learners book, cancel and view session details.
   FR-09 Tutors record attendance; booked learners get reminders.
   ===================================================================== */

// ---------- helpers ----------
function findSession(db, sessionId) {
  const session = db.sessions.find(s => s.id === sessionId);
  if (!session) throw new Error('Session not found.');
  return session;
}

function activeBookings(db, sessionId) {
  return db.bookings.filter(b => b.sessionId === sessionId && b.status === 'booked');
}

function hasStarted(session) {
  return new Date(session.dateTime).getTime() <= Date.now();
}

function requireOwnSession(user, session) {
  if (session.tutorId !== user.id) throw new Error('Only the tutor of this session can do this.');
}

function shortWhen(session) {
  const d = new Date(session.dateTime);
  return d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }) + ', ' +
    d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}

// Checks every field and returns clean session data.
// Each rule throws an error naming the form field that is wrong.
function validateSessionInput(db, tutorId, input, ignoreSessionId = null) {
  const profile = db.tutorProfiles.find(p => p.tutorId === tutorId);
  if (!profile || profile.status !== 'approved') {
    throw new Error('Your tutor application must be approved by a coordinator before you can create sessions.');
  }
  const title = (input.title || '').trim();
  if (!title) throw fieldError('title', 'Give the session a title.');
  if (title.length < 5 || title.length > 80) throw fieldError('title', 'The title must be between 5 and 80 characters.');

  const subject = profile.subjects.find(s => s.code === input.subject && s.status === 'approved');
  if (!subject) throw fieldError('subject', 'Choose a subject you are approved to teach.');
  const topics = (input.topics || []).filter(t => subject.topics.includes(t));
  if (topics.length === 0) throw fieldError('topics', 'Choose at least one topic.');

  if (!['individual', 'group'].includes(input.type)) throw fieldError('type', 'Choose individual (1-to-1) or group.');

  const objectives = (input.objectives || []).map(o => o.trim()).filter(Boolean);
  if (objectives.length === 0) throw fieldError('objectives', 'Add at least one learning objective.');
  if (objectives.length > 8) throw fieldError('objectives', 'Add 8 learning objectives at most.');
  if (objectives.some(o => o.length > 120)) throw fieldError('objectives', 'Each objective must be 120 characters or less.');

  const start = new Date(input.dateTime);
  if (!input.dateTime || isNaN(start.getTime())) throw fieldError('date', 'Choose a date and start time.');
  if (start.getTime() <= Date.now()) throw fieldError('date', 'The session must be in the future.');
  const sixMonths = 183 * 24 * 3600000;
  if (start.getTime() - Date.now() > sixMonths) throw fieldError('date', 'Sessions can be planned up to 6 months ahead.');

  const duration = Number(input.duration);
  if (!duration || duration < 15 || duration > 240) throw fieldError('duration', 'Duration must be between 15 and 240 minutes.');

  let capacity = Number(input.capacity);
  if (input.type === 'individual') capacity = 1;
  if (!Number.isInteger(capacity) || capacity < 1) throw fieldError('capacity', 'Capacity must be a whole number of learners.');
  if (input.type === 'group' && (capacity < 2 || capacity > 50)) throw fieldError('capacity', 'A group session needs between 2 and 50 learners.');

  const format = input.format === 'online' ? 'online' : 'in-person';
  const locationOrLink = (input.locationOrLink || '').trim();
  if (!locationOrLink) throw fieldError('location', format === 'online' ? 'Add the external meeting link.' : 'Add the room or location.');
  if (locationOrLink.length > 200) throw fieldError('location', 'The location or link must be 200 characters or less.');
  if (format === 'online' && !/^https?:\/\/\S+\.\S+$/.test(locationOrLink)) {
    throw fieldError('location', 'The meeting link must be a full web address starting with https://');
  }

  const prepNotes = (input.prepNotes || '').trim();
  if (prepNotes.length > 1000) throw fieldError('prep', 'Preparation notes must be 1000 characters or less.');

  // A tutor cannot teach two sessions at the same time
  const end = start.getTime() + duration * 60000;
  const clash = db.sessions.find(other => other.tutorId === tutorId && other.id !== ignoreSessionId &&
    other.status !== 'cancelled' && overlaps(start.getTime(), end, other));
  if (clash) throw fieldError('date', `You already have "${clash.title}" at that time.`);

  return {
    title, subject: subject.code, topics, type: input.type, dateTime: start.toISOString(),
    duration, capacity, format, locationOrLink, objectives, prepNotes,
    status: input.status === 'draft' ? 'draft' : 'published',
  };
}

// Helper: does a time range overlap a session?
function overlaps(start, end, session) {
  const oStart = new Date(session.dateTime).getTime();
  const oEnd = oStart + session.duration * 60000;
  return start < oEnd && oStart < end;
}

// Helper (NFR-06): a session the learner already booked at the same time, if any
function findLearnerClash(db, learnerId, session) {
  const start = new Date(session.dateTime).getTime();
  const end = start + session.duration * 60000;
  return db.bookings
    .filter(b => b.learnerId === learnerId && b.status === 'booked' && b.sessionId !== session.id)
    .map(b => db.sessions.find(x => x.id === b.sessionId))
    .find(other => other && other.status === 'published' && overlaps(start, end, other));
}

/* ---------- Cancellation rule (Phase 2 feedback) ----------
   Learners can cancel a booking free of charge until `cancelHours`
   (default 24) hours before the session starts. After that the
   booking is locked: if they do not come, the tutor marks them absent,
   which counts towards the missed-sessions report and lowers their
   waiting-list priority. The coordinator can change the number of hours. */

function getCancelDeadline(session) {
  const hours = loadDB().settings.cancelHours;
  return new Date(new Date(session.dateTime).getTime() - hours * 3600000);
}

function canCancelBooking(session) {
  return session.status === 'published' && Date.now() < getCancelDeadline(session).getTime();
}

/* FR-07 ------------------------------------------------------------- */

// details = { title, subject, topics, format, prepNotes, status } (extra info from the form)
function createSession(tutorId, type, dateTime, objectives, duration, capacity, locationOrLink, details = {}) {
  const user = requireRole(['tutor']);
  requireSelf(user, tutorId);
  const db = loadDB();
  const data = validateSessionInput(db, tutorId,
    { type, dateTime, objectives, duration, capacity, locationOrLink, ...details });
  const session = { id: newId('s'), tutorId, ...data, createdAt: new Date().toISOString() };
  db.sessions.push(session);
  saveDB(db);
  return session;
}

// Helper (Edit session button): updates a session the tutor owns
function updateSession(sessionId, changes) {
  const user = requireRole(['tutor']);
  const db = loadDB();
  const session = findSession(db, sessionId);
  requireOwnSession(user, session);
  if (session.status === 'cancelled') throw new Error('A cancelled session cannot be edited.');

  const onlyNotes = Object.keys(changes).every(k => k === 'prepNotes');
  if (onlyNotes) {
    const notes = (changes.prepNotes || '').trim();
    if (notes.length > 1000) throw fieldError('prep', 'Preparation notes must be 1000 characters or less.');
    session.prepNotes = notes;
  } else {
    if (hasStarted(session)) throw new Error('A session that has started cannot be edited.');
    const data = validateSessionInput(db, user.id, { ...session, ...changes }, sessionId);
    const booked = activeBookings(db, sessionId).length;
    if (data.capacity < booked) throw fieldError('capacity', `${booked} learners have already booked, so capacity cannot be lower than that.`);
    Object.assign(session, data);
    // More places now? Give them to the waiting list in priority order.
    promoteFromWaitingList(db, session);
  }
  activeBookings(db, sessionId).forEach(b =>
    addNotification(db, b.learnerId, `"${session.title}" was updated by the tutor.`, `session.html?id=${sessionId}`));
  saveDB(db);
  return session;
}

// Helper (Cancel session button). Rule: the tutor must give a reason and
// can only cancel before the session starts. Booked and waiting learners
// are told. A cancellation inside the cancellation window is marked "late"
// and counts in the coordinator's missed-sessions report.
function cancelSession(sessionId, reason) {
  const user = requireRole(['tutor']);
  const db = loadDB();
  const session = findSession(db, sessionId);
  requireOwnSession(user, session);
  if (session.status === 'cancelled') throw new Error('This session is already cancelled.');
  if (hasStarted(session)) throw new Error('A session that has started cannot be cancelled.');
  const text = (reason || '').trim();
  if (text.length < 5) throw fieldError('reason', 'Give learners a reason (at least 5 characters).');
  if (text.length > 300) throw fieldError('reason', 'Keep the reason under 300 characters.');

  session.status = 'cancelled';
  session.cancelReason = text;
  session.cancelledAt = new Date().toISOString();
  session.lateCancellation = Date.now() > getCancelDeadline(session).getTime();
  activeBookings(db, sessionId).forEach(b =>
    addNotification(db, b.learnerId, `"${session.title}" on ${shortWhen(session)} was cancelled by the tutor. Reason: ${text}`, `session.html?id=${sessionId}`));
  db.waitingList.filter(w => w.sessionId === sessionId).forEach(w =>
    addNotification(db, w.learnerId, `"${session.title}" was cancelled, so its waiting list was closed.`, 'find-sessions.html'));
  db.waitingList = db.waitingList.filter(w => w.sessionId !== sessionId);
  saveDB(db);
  return session;
}

// Helper: a tutor deletes a draft they no longer need
function deleteDraftSession(sessionId) {
  const user = requireRole(['tutor']);
  const db = loadDB();
  const session = findSession(db, sessionId);
  requireOwnSession(user, session);
  if (session.status !== 'draft') throw new Error('Only drafts can be deleted. Cancel a published session instead.');
  db.sessions = db.sessions.filter(s => s.id !== sessionId);
  saveDB(db);
  return true;
}

// Helper: all sessions created by a tutor
function listTutorSessions(tutorId) {
  const db = loadDB();
  return db.sessions.filter(s => s.tutorId === tutorId).map(s => decorateSession(db, s))
    .sort((a, b) => a.dateTime.localeCompare(b.dateTime));
}

/* FR-08 ------------------------------------------------------------- */

function viewSessionDetails(sessionId) {
  const db = loadDB();
  return decorateSession(db, findSession(db, sessionId));
}

function getRemainingSeats(sessionId) {
  const db = loadDB();
  const session = findSession(db, sessionId);
  return session.capacity - activeBookings(db, sessionId).length;
}

// Helper used by bookSession() and by the waiting list: adds the booking
function addBooking(db, session, learnerId) {
  const booking = {
    id: newId('b'), sessionId: session.id, learnerId, status: 'booked', bookedAt: new Date().toISOString(),
    reminders: { oneDay: true, oneHour: true }, remindersSent: [],
  };
  db.bookings.push(booking);
  // Booking a place takes the learner off the waiting list (FR-17)
  db.waitingList = db.waitingList.filter(w => !(w.sessionId === session.id && w.learnerId === learnerId));
  return booking;
}

function bookSession(sessionId, learnerId) {
  const user = requireRole(['learner']);
  requireSelf(user, learnerId);
  const db = loadDB();
  const session = findSession(db, sessionId);

  if (session.status !== 'published') throw new Error('This session is not open for booking.');
  if (hasStarted(session)) throw new Error('This session has already started.');
  const bookings = activeBookings(db, sessionId);
  // NFR-05: booking twice never creates a second booking
  if (bookings.some(b => b.learnerId === learnerId)) throw new Error('You have already booked this session.');
  // NFR-04: a full session refuses new bookings
  if (session.capacity - bookings.length <= 0) throw new Error('Sorry, this session is full. You can join the waiting list instead.');
  // NFR-06: two bookings cannot overlap
  const clash = findLearnerClash(db, learnerId, session);
  if (clash) throw new Error(`This overlaps with "${clash.title}" which you already booked.`);

  const booking = addBooking(db, session, learnerId);
  const deadline = getCancelDeadline(session);
  addNotification(db, learnerId, `You're booked on "${session.title}" (${shortWhen(session)}). You can cancel until ${deadline.toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}.`, `session.html?id=${sessionId}`);
  addNotification(db, session.tutorId, `${user.name} booked "${session.title}".`, `workspace.html?id=${sessionId}`);
  saveDB(db);
  return booking;
}

function cancelBooking(sessionId, learnerId) {
  const user = requireRole(['learner']);
  requireSelf(user, learnerId);
  const db = loadDB();
  const session = findSession(db, sessionId);
  const booking = activeBookings(db, sessionId).find(b => b.learnerId === learnerId);
  if (!booking) throw new Error("You don't have a booking for this session.");
  if (session.status === 'cancelled') throw new Error('The tutor already cancelled this session.');

  // Cancellation rule: only until the deadline
  if (!canCancelBooking(session)) {
    throw new Error(`Bookings can only be cancelled until ${db.settings.cancelHours} hours before the session starts. ` +
      'If you cannot come, tell the tutor in the session workspace.');
  }
  booking.status = 'cancelled';
  booking.cancelledAt = new Date().toISOString();
  addNotification(db, session.tutorId, `${user.name} cancelled their booking for "${session.title}".`, `workspace.html?id=${sessionId}`);
  // The free place goes to the waiting list in priority order (FR-17)
  promoteFromWaitingList(db, session);
  saveDB(db);
  return true;
}

// Helper: the learner's active booking on a session (or undefined)
function getLearnerBooking(sessionId, learnerId) {
  return activeBookings(loadDB(), sessionId).find(b => b.learnerId === learnerId);
}

// Helper: all of a learner's active bookings, with session details
function listLearnerBookings(learnerId) {
  const db = loadDB();
  return db.bookings.filter(b => b.learnerId === learnerId && b.status === 'booked')
    .map(b => ({ booking: b, session: decorateSession(db, findSession(db, b.sessionId)) }))
    .sort((a, b) => a.session.dateTime.localeCompare(b.session.dateTime));
}

// Helper: learner chooses which reminders they want (Reminders card)
function updateReminderPreferences(sessionId, learnerId, prefs) {
  const user = requireRole(['learner']);
  requireSelf(user, learnerId);
  const db = loadDB();
  const booking = activeBookings(db, sessionId).find(b => b.learnerId === learnerId);
  if (!booking) throw new Error('Book the session first.');
  booking.reminders = { oneDay: !!prefs.oneDay, oneHour: !!prefs.oneHour };
  saveDB(db);
  return booking.reminders;
}

/* FR-09 ------------------------------------------------------------- */

function getBookedLearners(sessionId) {
  const user = requireRole(['tutor', 'coordinator', 'admin']);
  const db = loadDB();
  const session = findSession(db, sessionId);
  if (user.role === 'tutor') requireOwnSession(user, session);
  return activeBookings(db, sessionId).map(b => {
    const learner = db.users.find(u => u.id === b.learnerId);
    return { id: learner.id, name: learner.name, email: learner.email, bookedAt: b.bookedAt };
  });
}

function recordAttendance(sessionId, learnerId, attended) {
  const user = requireRole(['tutor']);
  const db = loadDB();
  const session = findSession(db, sessionId);
  requireOwnSession(user, session);
  if (session.status !== 'published') throw new Error('Attendance can only be recorded for a published session.');
  // Attendance can only be taken once the session has started
  if (!hasStarted(session)) throw new Error(`Attendance opens when the session starts (${shortWhen(session)}).`);
  if (!activeBookings(db, sessionId).some(b => b.learnerId === learnerId)) {
    throw new Error('This learner has not booked the session.');
  }
  const record = db.attendance.find(a => a.sessionId === sessionId && a.learnerId === learnerId);
  if (record) {
    record.attended = !!attended;
    record.recordedAt = new Date().toISOString();
  } else {
    db.attendance.push({ sessionId, learnerId, attended: !!attended, recordedAt: new Date().toISOString(), recordedBy: user.id });
  }
  saveDB(db);
  return true;
}

function getAttendance(sessionId) {
  const user = requireRole(['tutor', 'coordinator', 'admin']);
  const db = loadDB();
  const session = findSession(db, sessionId);
  if (user.role === 'tutor') requireOwnSession(user, session);
  return db.attendance.filter(a => a.sessionId === sessionId)
    .map(a => ({ ...a, learnerName: userName(db, a.learnerId) }));
}

// Tutor presses "Send reminders": every booked learner gets a reminder now
function sendReminders(sessionId) {
  const user = requireRole(['tutor', 'coordinator', 'admin']);
  const db = loadDB();
  const session = findSession(db, sessionId);
  if (user.role === 'tutor') requireOwnSession(user, session);
  if (hasStarted(session)) throw new Error('This session has already started.');
  const bookings = activeBookings(db, sessionId);
  bookings.forEach(b => addNotification(db, b.learnerId,
    `Reminder: "${session.title}" is on ${shortWhen(session)} - ${session.locationOrLink}.`, `session.html?id=${sessionId}`));
  saveDB(db);
  return bookings.length;
}

// Helper (automatic reminders): runs when a learner opens the site and
// sends the "1 day before" / "1 hour before" reminders they chose.
function runDueReminders(learnerId) {
  const db = loadDB();
  const now = Date.now();
  let changed = false;
  db.bookings.filter(b => b.learnerId === learnerId && b.status === 'booked').forEach(b => {
    const session = db.sessions.find(s => s.id === b.sessionId);
    if (!session || session.status !== 'published') return;
    const msLeft = new Date(session.dateTime).getTime() - now;
    if (msLeft <= 0) return;
    const checks = [
      { key: '1d', on: b.reminders.oneDay, within: 24 * 3600000, label: 'tomorrow' },
      { key: '1h', on: b.reminders.oneHour, within: 3600000, label: 'in less than an hour' },
    ];
    checks.forEach(c => {
      if (c.on && msLeft <= c.within && !b.remindersSent.includes(c.key)) {
        addNotification(db, learnerId, `Reminder: "${session.title}" starts ${c.label} - ${session.locationOrLink}.`, `session.html?id=${session.id}`);
        b.remindersSent.push(c.key);
        changed = true;
      }
    });
  });
  if (changed) saveDB(db);
}
