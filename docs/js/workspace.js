/* =====================================================================
   TutorCircle - workspace.js  (section 1.5 Session Workspaces)
   FR-10 Tutors upload materials and post announcements.
   FR-11 Learners post questions and preparation notes.
   ===================================================================== */

// Files are saved inside the browser (localStorage holds about 5 MB in total),
// so each file is limited to 2 MB and only common study formats are accepted.
const MAX_FILE_SIZE = 2 * 1024 * 1024; // 2 MB
const ALLOWED_FILE_TYPES = ['pdf', 'doc', 'docx', 'ppt', 'pptx', 'xls', 'xlsx', 'txt', 'png', 'jpg', 'jpeg', 'zip'];

// Helper: checks a file and returns what is saved:
// { name, size, type, dataUrl }. The page reads the file's contents
// into dataUrl first (readFileForUpload in layout.js), so it can be downloaded later.
function fileInfo(file) {
  if (!file || !file.name) throw fieldError('file', 'Choose a file to upload.');
  const ext = file.name.includes('.') ? file.name.split('.').pop().toLowerCase() : '';
  if (!ALLOWED_FILE_TYPES.includes(ext)) {
    throw fieldError('file', `This file type is not allowed. Use one of: ${ALLOWED_FILE_TYPES.join(', ')}.`);
  }
  if (!file.size) throw fieldError('file', 'This file is empty. Choose another file.');
  if (file.size > MAX_FILE_SIZE) throw fieldError('file', 'Files must be 2 MB or smaller.');
  return { name: file.name.slice(0, 120), size: file.size, type: file.type || '', dataUrl: file.dataUrl || '' };
}

// Helper: who may open a workspace - its tutor, booked learners, coordinators and admins
function canSeeWorkspace(db, user, session) {
  if (user.role === 'coordinator' || user.role === 'admin') return true;
  if (user.role === 'tutor') return session.tutorId === user.id;
  return db.bookings.some(b => b.sessionId === session.id && b.learnerId === user.id && b.status === 'booked');
}

// Helper: saves a post and notifies the right people
function addPost(db, session, kind, authorId, content) {
  const post = { id: newId('p'), sessionId: session.id, kind, authorId, createdAt: new Date().toISOString(), ...content };
  db.posts.push(post);
  return post;
}

function requireText(text, what) {
  const clean = (text || '').trim();
  if (!clean) throw fieldError(what, `Write your ${what} first.`);
  if (clean.length < 3) throw fieldError(what, `Your ${what} is too short.`);
  if (clean.length > 1000) throw fieldError(what, `Keep your ${what} under 1000 characters.`);
  return clean;
}

/* FR-10 ------------------------------------------------------------- */

function uploadMaterial(sessionId, tutorId, file) {
  const user = requireRole(['tutor']);
  requireSelf(user, tutorId);
  const db = loadDB();
  const session = findSession(db, sessionId);
  requireOwnSession(user, session);
  if (session.status === 'cancelled') throw new Error('This session was cancelled.');
  const post = addPost(db, session, 'material', tutorId, { file: fileInfo(file) });
  activeBookings(db, sessionId).forEach(b => addNotification(db, b.learnerId,
    `New material in "${session.title}": ${post.file.name}`, `workspace.html?id=${sessionId}`));
  saveDB(db);
  return post;
}

function postAnnouncement(sessionId, tutorId, text) {
  const user = requireRole(['tutor']);
  requireSelf(user, tutorId);
  const db = loadDB();
  const session = findSession(db, sessionId);
  requireOwnSession(user, session);
  if (session.status === 'cancelled') throw new Error('This session was cancelled.');
  const post = addPost(db, session, 'announcement', tutorId, { text: requireText(text, 'announcement') });
  activeBookings(db, sessionId).forEach(b => addNotification(db, b.learnerId,
    `New announcement in "${session.title}": ${post.text}`, `workspace.html?id=${sessionId}`));
  saveDB(db);
  return post;
}

/* FR-11 ------------------------------------------------------------- */

function postQuestion(sessionId, learnerId, text) {
  const user = requireRole(['learner']);
  requireSelf(user, learnerId);
  const db = loadDB();
  const session = findSession(db, sessionId);
  if (!canSeeWorkspace(db, user, session)) throw new Error('Book this session to post in its workspace.');
  const post = addPost(db, session, 'question', learnerId, { text: requireText(text, 'question'), answered: false });
  addNotification(db, session.tutorId, `${user.name} asked a question in "${session.title}".`, `workspace.html?id=${sessionId}`);
  saveDB(db);
  return post;
}

function postPreparationNote(sessionId, learnerId, text) {
  const user = requireRole(['learner']);
  requireSelf(user, learnerId);
  const db = loadDB();
  const session = findSession(db, sessionId);
  if (!canSeeWorkspace(db, user, session)) throw new Error('Book this session to post in its workspace.');
  const post = addPost(db, session, 'note', learnerId, { text: requireText(text, 'note') });
  saveDB(db);
  return post;
}

// Helper: the tutor answers a learner question
function answerQuestion(postId, tutorId, reply) {
  const user = requireRole(['tutor']);
  requireSelf(user, tutorId);
  const db = loadDB();
  const post = db.posts.find(p => p.id === postId && p.kind === 'question');
  if (!post) throw new Error('Question not found.');
  const session = findSession(db, post.sessionId);
  requireOwnSession(user, session);
  post.reply = requireText(reply, 'answer');
  post.answered = true;
  addNotification(db, post.authorId, `${user.name} answered your question in "${session.title}".`, `workspace.html?id=${session.id}`);
  saveDB(db);
  return post;
}

// Helper: delete a post. Rule: people delete their own posts; the tutor
// can also remove anything in their own session's workspace.
function deletePost(postId) {
  const user = requireRole(['learner', 'tutor']);
  const db = loadDB();
  const post = db.posts.find(p => p.id === postId);
  if (!post) throw new Error('This post no longer exists.');
  const session = findSession(db, post.sessionId);
  const isAuthor = post.authorId === user.id;
  const isSessionTutor = user.role === 'tutor' && session.tutorId === user.id;
  if (!isAuthor && !isSessionTutor) throw new Error('You can only delete your own posts.');
  db.posts = db.posts.filter(p => p.id !== postId);
  saveDB(db);
  return true;
}

/* FR-10, FR-11 ------------------------------------------------------ */

// Returns the session plus everything in its workspace, newest first
function viewWorkspace(sessionId) {
  const user = requireRole(['learner', 'tutor', 'coordinator', 'admin']);
  const db = loadDB();
  const session = findSession(db, sessionId);
  if (!canSeeWorkspace(db, user, session)) {
    throw new Error('Only the tutor and learners who booked this session can open its workspace.');
  }
  const posts = db.posts
    .filter(p => p.sessionId === sessionId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map(p => ({ ...p, authorName: userName(db, p.authorId) }));
  return { session: decorateSession(db, session), posts };
}
