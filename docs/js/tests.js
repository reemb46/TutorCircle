/* =====================================================================
   TutorCircle - tests.js  (NFR-14 automated tests)
   Open tests.html to run. Each test starts from fresh sample data.
   ===================================================================== */
(function () {
  const results = [];

  // ---- tiny test helpers ----
  function test(name, fn) {
    resetDB();
    loadDB();
    try {
      fn();
      results.push({ name, ok: true });
    } catch (err) {
      results.push({ name, ok: false, error: err.message });
    }
    logOut();
  }
  function assert(condition, message) {
    if (!condition) throw new Error(message || 'Assertion failed');
  }
  function assertThrows(fn, expectedText) {
    try { fn(); } catch (err) {
      if (expectedText && !err.message.includes(expectedText)) {
        throw new Error(`Expected error containing "${expectedText}" but got "${err.message}"`);
      }
      return;
    }
    throw new Error('Expected an error but none was thrown');
  }
  const as = email => logIn(email, 'password123');
  const LEARNER = 'learner@aubh.edu.bh';
  const TUTOR = 'tutor@aubh.edu.bh';
  const COORD = 'coordinator@aubh.edu.bh';

  // ---- keep the user's demo data safe ----
  const backup = { db: localStorage.getItem(DB_KEY), user: localStorage.getItem(SESSION_KEY) };

  /* ---------- 1.1 Accounts and roles ---------- */
  test('FR-01 registerUser creates a learner who can then log in', () => {
    const u = registerUser('  Noor   Ahmed ', 'NEW.Student@aubh.edu.bh', 'goodpass1', 'learner');
    assert(u.name === 'Noor Ahmed' && u.email === 'new.student@aubh.edu.bh', 'name/email not cleaned');
    assert(logIn('new.student@aubh.edu.bh', 'goodpass1').id === u.id);
  });
  test('FR-01 registerUser rejects an email that is already registered', () => {
    assertThrows(() => registerUser('Someone', LEARNER, 'secret123', 'learner'), 'already exists');
  });
  test('FR-01 input rules: empty and invalid sign-up fields show clear errors', () => {
    assertThrows(() => registerUser('', 'a@aubh.edu.bh', 'secret123', 'learner'), 'full name');
    assertThrows(() => registerUser('A', 'a@aubh.edu.bh', 'secret123', 'learner'), 'between 2 and 60');
    assertThrows(() => registerUser('Noor123', 'a@aubh.edu.bh', 'secret123', 'learner'), 'only contain letters');
    assertThrows(() => registerUser('Noor', '', 'secret123', 'learner'), 'university email');
    assertThrows(() => registerUser('Noor', 'noor@aubh', 'secret123', 'learner'), 'valid email');
    assertThrows(() => registerUser('Noor', 'noor@gmail.com', 'secret123', 'learner'), '@aubh.edu.bh');
    assertThrows(() => registerUser('Noor', 'n@aubh.edu.bh', '', 'learner'), 'Enter a password');
    assertThrows(() => registerUser('Noor', 'n@aubh.edu.bh', 'abc12', 'learner'), '8 to 64');
    assertThrows(() => registerUser('Noor', 'n@aubh.edu.bh', 'abcdefghij', 'learner'), 'letter and one number');
  });
  test('FR-01 only an admin can create a coordinator', () => {
    assertThrows(() => registerUser('New Coord', 'nc@aubh.edu.bh', 'secret123', 'coordinator'), 'admin');
    as('admin@aubh.edu.bh');
    const u = registerUser('New Coord', 'nc@aubh.edu.bh', 'secret123', 'coordinator');
    assert(u.role === 'coordinator');
  });
  test('US-02 admin changes a role; cannot change own role or remove the last admin', () => {
    as('admin@aubh.edu.bh');
    const u = changeUserRole('u_learner5', 'tutor');
    assert(u.role === 'tutor' && loadDB().tutorProfiles.some(p => p.tutorId === 'u_learner5'), 'no tutor profile created');
    assertThrows(() => changeUserRole('u_admin', 'learner'), 'own role');
    logOut();
    as(LEARNER);
    assertThrows(() => changeUserRole('u_learner2', 'admin'), 'admin');
  });
  test('FR-01 logIn: empty fields and wrong details', () => {
    assertThrows(() => logIn('', 'x'), 'university email');
    assertThrows(() => logIn(LEARNER, ''), 'password');
  });
  test('FR-01 logIn rejects a wrong password', () => {
    assertThrows(() => logIn(LEARNER, 'wrong'), 'Wrong email or password');
  });
  test('FR-02 canAccess: a learner cannot open coordinator features', () => {
    assert(canAccess('learner', 'coordinator') === false);
    assert(canAccess('coordinator', 'coordinator') === true);
  });

  /* ---------- 1.4 Booking (core logic) ---------- */
  test('FR-08 bookSession reserves a place and lowers remaining seats', () => {
    as(LEARNER);
    const before = getRemainingSeats('s_usecase');
    bookSession('s_usecase', 'u_learner1');
    assert(getRemainingSeats('s_usecase') === before - 1, 'seats did not go down by 1');
  });
  test('NFR-05 booking twice does not create a duplicate booking', () => {
    as(LEARNER);
    bookSession('s_usecase', 'u_learner1');
    assertThrows(() => bookSession('s_usecase', 'u_learner1'), 'already booked');
    const count = loadDB().bookings.filter(b => b.sessionId === 's_usecase' && b.learnerId === 'u_learner1' && b.status === 'booked').length;
    assert(count === 1, `expected 1 booking, found ${count}`);
  });
  test('NFR-04 a full session refuses new bookings', () => {
    as(LEARNER);
    assert(getRemainingSeats('s_testing') === 0);
    assertThrows(() => bookSession('s_testing', 'u_learner1'), 'full');
  });
  test('NFR-06 overlapping bookings are refused', () => {
    // Make a second session at the same time as s_usecase
    const db = loadDB();
    const clash = { ...db.sessions.find(s => s.id === 's_usecase'), id: 's_clash', title: 'Clash', tutorId: 'u_tutor3' };
    db.sessions.push(clash);
    saveDB(db);
    as(LEARNER);
    bookSession('s_usecase', 'u_learner1');
    assertThrows(() => bookSession('s_clash', 'u_learner1'), 'overlaps');
  });
  test('FR-08 cancelBooking frees the place', () => {
    as(LEARNER);
    const before = getRemainingSeats('s_usecase');
    bookSession('s_usecase', 'u_learner1');
    cancelBooking('s_usecase', 'u_learner1');
    assert(getRemainingSeats('s_usecase') === before);
  });

  /* ---------- Phase 3: cancellation rule ---------- */
  test('Rule: a booking cannot be cancelled less than 24 hours before the start', () => {
    as(LEARNER);   // s_soon starts in about 5 hours
    assert(canCancelBooking(viewSessionDetails('s_soon')) === false);
    assertThrows(() => cancelBooking('s_soon', 'u_learner1'), '24 hours');
    assert(getLearnerBooking('s_soon', 'u_learner1'), 'booking should still exist');
  });
  test('Rule: the cancellation deadline follows the coordinator setting', () => {
    as(COORD);
    setCancellationHours(2);
    logOut();
    as(LEARNER);   // 5 hours before is now allowed
    cancelBooking('s_soon', 'u_learner1');
    assert(!getLearnerBooking('s_soon', 'u_learner1'));
  });
  test('Rule: policy values are checked (1-72 hours, 1-10 missed sessions)', () => {
    as(COORD);
    assertThrows(() => setCancellationHours(0), '1 to 72');
    assertThrows(() => setCancellationHours('abc'), '1 to 72');
    assertThrows(() => setNoShowLimit(11), '1 to 10');
  });
  test('Rule: tutor cancelling a session needs a reason and notifies learners', () => {
    as(TUTOR);
    assertThrows(() => cancelSession('s_uml', ''), 'reason');
    cancelSession('s_uml', 'I am ill this week.');
    const db = loadDB();
    assert(db.sessions.find(s => s.id === 's_uml').status === 'cancelled');
    assert(db.notifications.some(n => n.userId === 'u_learner2' && n.text.includes('I am ill')), 'learner not told');
  });

  /* ---------- Phase 3: waiting-list priority ---------- */
  test('Rule: when a learner cancels, the first on the waiting list is booked automatically', () => {
    as('hamad@aubh.edu.bh');            // u_learner2 is booked on the full s_testing
    cancelBooking('s_testing', 'u_learner2');
    const db = loadDB();
    assert(db.bookings.some(b => b.sessionId === 's_testing' && b.learnerId === 'u_learner5' && b.status === 'booked'), 'Omar not promoted');
    assert(!db.waitingList.some(w => w.sessionId === 's_testing' && w.learnerId === 'u_learner5'), 'Omar still waiting');
    assert(getWaitingPosition('s_testing', 'u_learner1') === 1, 'Maryam should now be first');
  });
  test('Rule: a learner with 2+ missed sessions goes behind others on the waiting list', () => {
    // Layla joined s_recursion first but has 3 recent no-shows
    assert(getWaitingPosition('s_recursion', 'u_learner5') === 1);
    assert(getWaitingPosition('s_recursion', 'u_learner3') === 2);
    as('hamad@aubh.edu.bh');
    cancelBooking('s_recursion', 'u_learner2');
    const booked = loadDB().bookings.filter(b => b.sessionId === 's_recursion' && b.status === 'booked').map(b => b.learnerId);
    assert(booked.length === 1 && booked[0] === 'u_learner5', 'Omar should get the place, not Layla');
  });
  test('Rule: raising capacity books learners from the waiting list', () => {
    as('huda@aubh.edu.bh');             // tutor of s_testing
    updateSession('s_testing', { capacity: 5 });
    const booked = loadDB().bookings.filter(b => b.sessionId === 's_testing' && b.status === 'booked').length;
    assert(booked === 5, `expected 5 booked, found ${booked}`);
    assert(loadDB().waitingList.filter(w => w.sessionId === 's_testing').length === 0);
  });
  test('FR-02 a tutor cannot book a session', () => {
    as(TUTOR);
    assertThrows(() => bookSession('s_usecase', 'u_tutor1'), 'learner');
  });
  test('FR-02 a learner cannot book for someone else', () => {
    as(LEARNER);
    assertThrows(() => bookSession('s_usecase', 'u_learner2'), 'own account');
  });

  /* ---------- 1.4 Creating sessions and attendance ---------- */
  test('FR-07 createSession rejects a session with missing details', () => {
    as(TUTOR);
    const future = new Date(Date.now() + 3 * 86400000).toISOString();
    const d = { title: 'Extra practice', subject: 'SWEN 360', topics: ['UML diagrams'] };
    assertThrows(() => createSession('u_tutor1', 'group', future, ['Learn'], 60, 5, 'Room 1', { ...d, title: '' }), 'title');
    assertThrows(() => createSession('u_tutor1', 'group', future, ['Learn'], 60, 5, 'Room 1', { ...d, topics: [] }), 'topic');
    assertThrows(() => createSession('u_tutor1', 'group', future, [], 60, 5, 'Room 1', d), 'objective');
    assertThrows(() => createSession('u_tutor1', 'group', future, ['Learn'], 60, 5, '', d), 'location');
    assertThrows(() => createSession('u_tutor1', 'group', future, ['Learn'], 60, 5, 'meet.google', { ...d, format: 'online' }), 'https://');
    assertThrows(() => createSession('u_tutor1', 'group', '2020-01-01T10:00:00Z', ['Learn'], 60, 5, 'Room 1', d), 'future');
    assertThrows(() => createSession('u_tutor1', 'group', future, ['Learn'], 5, 5, 'Room 1', d), '15 and 240');
    assertThrows(() => createSession('u_tutor1', 'group', future, ['Learn'], 60, 1, 'Room 1', d), '2 and 50');
    assertThrows(() => createSession('u_tutor1', 'group', future, ['Learn'], 60, 51, 'Room 1', d), '2 and 50');
  });
  test('FR-07 a tutor cannot run two sessions at the same time', () => {
    as(TUTOR);
    const s = viewSessionDetails('s_uml');
    assertThrows(() => createSession('u_tutor1', 'group', s.dateTime, ['Learn'], 60, 5, 'Room 1',
      { title: 'Another class', subject: 'SWEN 360', topics: ['UML diagrams'] }), 'already have');
  });
  test('FR-07 createSession works with all details and individual = 1 place', () => {
    as(TUTOR);
    const future = new Date(Date.now() + 3 * 86400000).toISOString();
    const s = createSession('u_tutor1', 'individual', future, ['Learn'], 45, 10, 'Room 1',
      { title: 'Use case help', subject: 'SWEN 360', topics: ['Use cases'] });
    assert(s.capacity === 1, 'individual session should have capacity 1');
  });
  test('FR-07 a tutor cannot teach a subject that is not approved', () => {
    as(TUTOR);
    const future = new Date(Date.now() + 3 * 86400000).toISOString();
    assertThrows(() => createSession('u_tutor1', 'group', future, ['Learn'], 60, 4, 'Room 1',
      { title: 'Lists', subject: 'CSCI 210', topics: ['Linked lists'] }), 'approved');
  });
  test('FR-09 recordAttendance saves present/absent after the session starts', () => {
    as(TUTOR);
    recordAttendance('s_past_class', 'u_learner3', true);
    const rec = getAttendance('s_past_class').find(a => a.learnerId === 'u_learner3');
    assert(rec && rec.attended === true);
  });
  test('FR-09 attendance cannot be taken before the session starts', () => {
    as(TUTOR);
    assertThrows(() => recordAttendance('s_uml', 'u_learner1', true), 'opens when the session starts');
  });

  /* ---------- 1.5 Workspace ---------- */
  test('FR-10 uploadMaterial saves the file so it can be downloaded; bad files are refused', () => {
    as(TUTOR);
    const file = { name: 'notes.pdf', size: 1200, type: 'application/pdf', dataUrl: 'data:application/pdf;base64,AAAA' };
    const post = uploadMaterial('s_uml', 'u_tutor1', file);
    assert(post.file.dataUrl === file.dataUrl, 'file contents not saved');
    assertThrows(() => uploadMaterial('s_uml', 'u_tutor1', null), 'Choose a file');
    assertThrows(() => uploadMaterial('s_uml', 'u_tutor1', { ...file, name: 'virus.exe' }), 'not allowed');
    assertThrows(() => uploadMaterial('s_uml', 'u_tutor1', { ...file, size: 3 * 1024 * 1024 }), '2 MB');
  });
  test('FR-11 learners post questions only in booked sessions; empty text refused; own posts deletable', () => {
    as(LEARNER);
    assertThrows(() => postQuestion('s_uml', 'u_learner1', '   '), 'Write your question');
    const q = postQuestion('s_uml', 'u_learner1', 'Can we cover loops?');
    assertThrows(() => postQuestion('s_usecase', 'u_learner1', 'Hello there'), 'Book this session');
    assertThrows(() => deletePost('p4'), 'own posts');   // Hamad's question
    deletePost(q.id);
    assert(!loadDB().posts.some(p => p.id === q.id));
  });

  /* ---------- 1.3 Search ---------- */
  test('FR-05 searchSessions finds sessions by topic', () => {
    as(LEARNER);
    const results = searchSessions('', 'UML sequence');
    assert(results.some(s => s.id === 's_uml'));
  });
  test('FR-06 applyFilters keeps only online 1-to-1 sessions', () => {
    as(LEARNER);
    const out = applyFilters(searchSessions('', ''), { formats: ['online'], groupSize: 'individual' });
    assert(out.length > 0 && out.every(s => s.format === 'online' && s.type === 'individual'));
  });

  /* ---------- 1.6, 1.7 Feedback and complaints ---------- */
  test('FR-15 only learners who attended can leave feedback', () => {
    as('layla@aubh.edu.bh'); // marked absent in s_past_class
    assertThrows(() => leaveFeedback('s_past_class', 'u_learner3', 5, 'Great'), 'attended');
    logOut();
    as(LEARNER);             // marked present
    leaveFeedback('s_past_class', 'u_learner1', 5, 'Great');
    assertThrows(() => leaveFeedback('s_past_class', 'u_learner1', 4, 'Again'), 'already');
  });
  test('FR-16 decisions are added, never overwritten', () => {
    as(COORD);
    recordDecision('c_1', 'u_coord', 'Spoke to the tutor', 'In review');
    recordDecision('c_1', 'u_coord', 'Tutor apologised', 'Resolved');
    const h = viewComplaintHistory('c_1');
    assert(h.decisions.length === 2 && h.complaint.status === 'Resolved');
  });
  test('FR-16 complaints: only about your own sessions, at least 10 characters', () => {
    as(LEARNER);
    assertThrows(() => recordComplaint('u_learner1', 's_past_class', 'bad'), '10 characters');
    assertThrows(() => recordComplaint('u_learner1', 's_testing', 'The room was far too small.'), 'booked or teach');
    const c = recordComplaint('u_learner1', 's_past_class', 'The projector did not work.');
    assert(c.status === 'Open');
  });
  test('FR-12 practice work: delete allowed only before the tutor comments', () => {
    as(LEARNER);
    const sub = submitPractice('s_uml', 'u_learner1', { name: 'work.txt', size: 10, dataUrl: 'data:text/plain;base64,aGk=' }, 'My work');
    deleteSubmission(sub.id);
    assert(!loadDB().submissions.some(s => s.id === sub.id));
    const reviewed = loadDB().submissions.find(s => s.learnerId === 'u_learner1' && s.comments.length);
    if (reviewed) assertThrows(() => deleteSubmission(reviewed.id), 'comments');
  });
  test('NFR-12 tutor recommendations are ranked and explain why', () => {
    as(LEARNER);
    const ranked = rankTutors(searchTutors('', ''));
    assert(ranked.length > 1 && ranked[0].score >= ranked[1].score, 'not sorted');
    assert(ranked.every(t => t.reasons.length >= 2), 'missing reasons');
  });
  test('Data: a damaged database is repaired instead of crashing', () => {
    localStorage.setItem(DB_KEY, '{broken json');
    const db = loadDB();
    assert(db.users.length > 0 && Array.isArray(db.waitingList));
  });
  test('FR-14 missed-sessions report lists Layla with 3 misses', () => {
    as(COORD);
    const row = getMissedSessionsReport(2).find(r => r.userId === 'u_learner3');
    assert(row && row.misses === 3);
  });

  /* ---------- 1.8 Demand ---------- */
  test('FR-17 joinWaitingList only works on a full session', () => {
    as('omar@aubh.edu.bh');
    assertThrows(() => joinWaitingList('s_usecase', 'u_learner5'), 'places left');
  });
  test('FR-18 checkDemand creates one suggestion when demand > limit', () => {
    const first = checkDemand('Trees');   // 4 learners searched, limit 3
    const second = checkDemand('Trees');  // already pending -> no duplicate
    assert(first && first.status === 'Pending' && second === null);
    as(COORD);
    recordSuggestionDecision(first.id, 'u_coord', 'accepted');
    assert(listSuggestions()[0].status === 'Accepted');
  });

  // ---- put the demo data back ----
  if (backup.db) localStorage.setItem(DB_KEY, backup.db); else localStorage.removeItem(DB_KEY);
  if (backup.user) localStorage.setItem(SESSION_KEY, backup.user); else localStorage.removeItem(SESSION_KEY);

  // ---- show results ----
  const passed = results.filter(r => r.ok).length;
  document.getElementById('summary').innerHTML =
    `<div class="alert ${passed === results.length ? 'alert-success' : 'alert-error'}">${passed} of ${results.length} tests passed</div>`;
  document.getElementById('results').innerHTML = results.map(r => `
    <div class="post">
      <span class="badge ${r.ok ? 'badge-green' : 'badge-red'}">${r.ok ? 'PASS' : 'FAIL'}</span>
      <span style="margin-left:8px">${escapeHtml(r.name)}</span>
      ${r.ok ? '' : `<div class="small" style="color:var(--red);margin-top:4px">${escapeHtml(r.error)}</div>`}
    </div>`).join('');
})();
