/* =====================================================================
   TutorCircle - nano.js
   "Nano", the little help bot that sits in the corner of every page.

   - Answers questions about the website ("how do I book?", "where do I
     click?") and finds sessions and tutors from the real data.
   - Voice: press the mic and talk (speech-to-text), and Nano can read
     its answers out loud (text-to-speech). Uses the browser's Web
     Speech API, so it works best in Chrome or Edge.
   - AI answers through n8n: set NANO_CONFIG.webhookUrl to your n8n
     webhook. If it is empty or n8n does not answer, Nano uses its own
     built-in answers, so it always works.
   ===================================================================== */

const NANO_CONFIG = Object.assign({
  webhookUrl: '',        // e.g. 'https://your-name.app.n8n.cloud/webhook/nano'
  theme: 'navy',         // navy | friendly | midnight | drawer
  timeoutMs: 15000,
}, window.NANO_CONFIG || {});

(function () {
  const THEMES = ['navy', 'friendly', 'midnight', 'drawer'];
  const THEME_NAMES = { navy: 'Navy classic', friendly: 'Friendly light', midnight: 'Midnight', drawer: 'Side drawer' };
  const store = {
    get(k, d) { try { const v = localStorage.getItem('nano_' + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('nano_' + k, JSON.stringify(v)); } catch (e) { /* storage blocked */ } },
  };

  /* ------------------------------------------------------------------
     Small helpers
     ------------------------------------------------------------------ */
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const norm = s => ' ' + String(s).toLowerCase().replace(/[^a-z0-9+]+/g, ' ').trim() + ' ';
  const has = (t, words) => words.some(w => t.includes(' ' + w + ' ') || (w.includes(' ') && t.includes(w)));

  function me() { try { return typeof getCurrentUser === 'function' ? getCurrentUser() : null; } catch (e) { return null; } }
  function db() { try { return loadDB(); } catch (e) { return null; } }
  function firstName(u) { return u && u.name ? u.name.split(' ')[0] : ''; }
  function when(s) {
    try { return shortWhen(s); } catch (e) { return new Date(s.dateTime).toLocaleString(); }
  }
  function pageName() { return (location.pathname.split('/').pop() || 'index.html'); }

  // Turns **bold**, [text](link) and new lines into HTML (after escaping)
  function format(text) {
    return esc(text)
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, label, href) =>
        /^(https?:|[a-z-]+\.html)/i.test(href) ? `<a href="${href}">${label}</a>` : label)
      .replace(/\n/g, '<br>');
  }

  /* ------------------------------------------------------------------
     Live data: sessions and tutors (read only - nothing is saved and
     no demand is logged)
     ------------------------------------------------------------------ */
  function upcomingSessions() {
    const d = db();
    if (!d) return [];
    return d.sessions
      .filter(s => s.status === 'published' && new Date(s.dateTime).getTime() > Date.now())
      .sort((a, b) => new Date(a.dateTime) - new Date(b.dateTime))
      .map(s => {
        const booked = d.bookings.filter(b => b.sessionId === s.id && b.status === 'booked').length;
        const tutor = d.users.find(u => u.id === s.tutorId);
        return { ...s, tutorName: tutor ? tutor.name : 'Tutor', remaining: s.capacity - booked };
      });
  }

  function approvedTutors() {
    const d = db();
    if (!d) return [];
    return d.tutorProfiles.filter(p => p.status === 'approved').map(p => {
      const user = d.users.find(u => u.id === p.tutorId) || {};
      const ids = d.sessions.filter(s => s.tutorId === p.tutorId).map(s => s.id);
      const ratings = d.feedback.filter(f => ids.includes(f.sessionId)).map(f => f.rating);
      return {
        id: p.tutorId, name: user.name || 'Tutor',
        subjects: p.subjects.filter(s => s.status === 'approved'),
        formats: p.formats || [],
        rating: ratings.length ? (ratings.reduce((a, b) => a + b, 0) / ratings.length).toFixed(1) : null,
      };
    });
  }

  function knownTopics() {
    const set = new Set();
    upcomingSessions().forEach(s => s.topics.forEach(t => set.add(t)));
    approvedTutors().forEach(t => t.subjects.forEach(s => s.topics.forEach(x => set.add(x))));
    return [...set];
  }

  function subjectsMap() {
    try { return SUBJECTS; } catch (e) { return {}; }
  }

  // Finds a subject code and/or topic mentioned in the question
  function findFilters(text) {
    const t = norm(text);
    const out = {};
    const subs = subjectsMap();
    Object.keys(subs).forEach(code => {
      const c = norm(code).trim(), compact = code.replace(/\s+/g, '').toLowerCase();
      if (t.includes(' ' + c + ' ') || t.includes(' ' + compact + ' ') || t.includes(norm(subs[code]).trim())) out.subject = code;
    });
    const alias = { uml: 'UML diagrams', 'sequence diagram': 'UML diagrams', 'class diagram': 'UML diagrams', 'use case': 'Use cases',
      scrum: 'Agile and Scrum', agile: 'Agile and Scrum', test: 'Testing', junit: 'Testing', 'linked list': 'Linked lists', tree: 'Trees',
      recursion: 'Recursion', recursive: 'Recursion', proof: 'Proofs', logic: 'Logic', set: 'Sets' };
    knownTopics().forEach(topic => { if (t.includes(norm(topic).trim())) out.topic = topic; });
    if (!out.topic) Object.keys(alias).forEach(a => { if (t.includes(' ' + a) && knownTopics().includes(alias[a])) out.topic = alias[a]; });
    if (has(t, ['online', 'zoom', 'teams', 'remote'])) out.format = 'online';
    if (has(t, ['in person', 'in-person', 'campus', 'room'])) out.format = 'in-person';
    if (has(t, ['1 to 1', 'one to one', 'individual', 'private', '1on1'])) out.type = 'individual';
    if (has(t, ['group'])) out.type = 'group';
    if (has(t, ['today', 'tonight'])) out.day = 'today';
    if (has(t, ['tomorrow'])) out.day = 'tomorrow';
    if (has(t, ['this week', 'week'])) out.day = 'week';
    if (has(t, ['now', 'right now', 'soon', 'next'])) out.soon = true;
    return out;
  }

  function filterSessions(f) {
    const start = new Date(); start.setHours(0, 0, 0, 0);
    const day = 86400000;
    return upcomingSessions().filter(s => {
      const time = new Date(s.dateTime).getTime();
      if (f.subject && s.subject !== f.subject) return false;
      if (f.topic && !s.topics.includes(f.topic)) return false;
      if (f.format && s.format !== f.format) return false;
      if (f.type && s.type !== f.type) return false;
      if (f.day === 'today' && time >= start.getTime() + day) return false;
      if (f.day === 'tomorrow' && (time < start.getTime() + day || time >= start.getTime() + 2 * day)) return false;
      if (f.day === 'week' && time >= start.getTime() + 7 * day) return false;
      return true;
    });
  }

  function sessionCard(s) {
    return {
      kind: 'session', href: 'session.html?id=' + encodeURIComponent(s.id),
      title: s.title, sub: `${s.subject} · ${s.topics.join(', ')}`,
      meta: `${when(s)} · ${s.format === 'online' ? 'Online' : s.locationOrLink} · ${s.tutorName}`,
      badge: s.remaining > 0 ? `${s.remaining} place${s.remaining === 1 ? '' : 's'} left` : 'Full · waiting list',
      full: s.remaining <= 0,
    };
  }

  function tutorCard(t) {
    return {
      kind: 'tutor', href: 'tutor-profile.html?id=' + encodeURIComponent(t.id),
      title: t.name, sub: t.subjects.map(s => s.code).join(', '),
      meta: t.subjects.flatMap(s => s.topics).slice(0, 4).join(' · '),
      badge: t.rating ? '★ ' + t.rating : 'New tutor',
    };
  }

  /* ------------------------------------------------------------------
     Built-in answers (works without n8n)
     Each intent has trigger words and an answer function.
     ------------------------------------------------------------------ */
  function where(role, learner, tutor, coord, admin, guest) {
    if (!role) return guest || 'First **log in** on the home page, then I can show you exactly where to click.';
    return { learner, tutor, coordinator: coord || learner, admin: admin || coord || learner }[role] || learner;
  }

  const INTENTS = [
    { id: 'greet', words: ['hi', 'hello', 'hey', 'salam', 'assalamu', 'good morning', 'good evening', 'yo', 'sup', 'hii'], exact: true,
      answer: (q, u) => ({ text: `Hi${u ? ' ' + firstName(u) : ''}! 👋 I'm **Nano**, TutorCircle's little helper. Ask me how to do something, or say *"show available sessions"*.` }) },
    { id: 'thanks', words: ['thanks', 'thank you', 'thx', 'shukran', 'appreciate', 'great', 'perfect', 'cool', 'nice', 'ok thanks'], exact: true,
      answer: () => ({ text: 'Anytime! 😊 Anything else I can help you find?' }) },
    { id: 'bye', words: ['bye', 'goodbye', 'see you', 'later'], exact: true,
      answer: () => ({ text: 'Bye! Good luck with your studies 📚 Tap me any time.' }) },
    { id: 'who', words: ['who are you', 'your name', 'what are you', 'are you a bot', 'are you ai', 'nano'],
      answer: () => ({ text: "I'm **Nano** 🤖, a small help bot for TutorCircle. I can explain every page, tell you where to click, and find sessions and tutors for you. You can type or tap the 🎤 and talk to me." }) },
    { id: 'about', words: ['what is tutorcircle', 'about tutorcircle', 'what is this', 'what does this website', 'what can i do here', 'how does it work', 'what is this site', 'explain the website'],
      answer: () => ({ text: "**TutorCircle** is AUBH's peer-tutoring website. Students who did well in a course become **peer tutors** and run group or 1-to-1 sessions.\n\n• **Learners** search, book a place, ask questions, upload practice work and leave feedback.\n• **Tutors** create sessions, share materials and take attendance.\n• **Coordinators** approve tutors and watch demand.\n• **Admins** manage accounts." }) },
    { id: 'help', words: ['help', 'what can you do', 'options', 'menu', 'commands', 'i am lost', 'confused', 'stuck'], exact: true,
      answer: (q, u) => ({ text: 'Here is what I can help with. Tap one or ask in your own words:', chips: suggestionsFor(u && u.role, true) }) },

    // ----- finding sessions and tutors (live data) -----
    { id: 'sessions', weak: ['sessions', 'session', 'available'], words: ['find a session', 'any session', 'open session', 'classes', 'what is on', 'whats on', 'upcoming', 'free places', 'places left', 'spots'],
      answer: q => {
        const f = findFilters(q);
        let list = filterSessions(f);
        const label = [f.topic, f.subject, f.format === 'online' ? 'online' : f.format, f.type === 'individual' ? '1-to-1' : f.type,
          f.day === 'today' ? 'today' : f.day === 'tomorrow' ? 'tomorrow' : f.day === 'week' ? 'this week' : ''].filter(Boolean).join(', ');
        if (!list.length) {
          return { text: `I couldn't find upcoming sessions${label ? ' for **' + label + '**' : ''} right now. 😕\n\nTry another topic, or go to [Find sessions](find-sessions.html) and search. If nothing is there, your search is counted as **demand**, so the coordinator can ask a tutor to add a session.`, chips: ['Show all sessions', 'Which tutors are available?'] };
        }
        const openOnes = list.filter(s => s.remaining > 0).length;
        if (f.soon) list = list.slice(0, 3);
        return {
          text: `I found **${list.length}** upcoming session${list.length === 1 ? '' : 's'}${label ? ' for **' + label + '**' : ''}${openOnes < list.length ? ` (${openOnes} with free places)` : ''}. Tap one to open it and press **Book a place**:`,
          cards: list.slice(0, 4).map(sessionCard),
          after: list.length > 4 ? `…and ${list.length - 4} more on [Find sessions](find-sessions.html).` : '',
        };
      } },
    { id: 'tutors', weak: ['tutor', 'tutors', 'available'], words: ['which tutors', 'show tutors', 'list tutors', 'who teaches', 'who can teach', 'teacher', 'teachers', 'helpers', 'best tutor', 'top tutor'],
      answer: q => {
        const f = findFilters(q);
        let list = approvedTutors();
        if (f.subject) list = list.filter(t => t.subjects.some(s => s.code === f.subject));
        if (f.topic) list = list.filter(t => t.subjects.some(s => s.topics.includes(f.topic)));
        list.sort((a, b) => (b.rating || 0) - (a.rating || 0));
        if (!list.length) return { text: `No approved tutor teaches ${f.topic || f.subject || 'that'} yet. Search it on [Find sessions](find-sessions.html) so it is counted as demand.` };
        return { text: `Here ${list.length === 1 ? 'is' : 'are'} **${list.length}** approved tutor${list.length === 1 ? '' : 's'}${f.topic || f.subject ? ' for **' + (f.topic || f.subject) + '**' : ''}. Tap a name to see their profile and sessions:`, cards: list.slice(0, 4).map(tutorCard) };
      } },
    { id: 'topics', words: ['topics', 'subjects', 'courses', 'what can i learn', 'which courses', 'what subjects'],
      answer: () => {
        const subs = subjectsMap();
        const lines = Object.keys(subs).map(code => `• **${code}** ${subs[code]}`).join('\n');
        return { text: `Subjects on TutorCircle:\n${lines}\n\nTopics with tutors right now: ${knownTopics().join(', ') || 'none yet'}.`, chips: knownTopics().slice(0, 4).map(t => t + ' sessions') };
      } },

    // ----- learner how-tos -----
    { id: 'book', words: ['book', 'booking', 'reserve', 'join a session', 'register for', 'sign up for a session', 'enroll', 'enrol', 'get a place', 'attend'],
      answer: (q, u) => ({ text: where(u && u.role,
        '**To book a session:**\n1. Click **Find sessions** in the menu on the left.\n2. Search a subject or topic (use the filters for day, time, online / in-person).\n3. Click a session to open it.\n4. Press **Book a place**. ✅\n\nYou will see it under **My bookings**. If it is full, press **Join waiting list**.',
        'Tutors don\'t book sessions. You can **create** one from **Create session**. To learn something yourself, use a learner account.',
        'Coordinators can **browse** sessions from **Browse sessions**, but only learners can book.',
        'Admins can browse sessions, but only learner accounts can book.',
        '**To book a session:** log in (or **Sign up** as a learner) → **Find sessions** → open a session → **Book a place**.'), chips: ['Show available sessions', 'What if it is full?'] }) },
    { id: 'cancel', words: ['cancel my booking', 'cancel booking', 'cancel a booking', 'cancel', 'cancellation', 'unbook', 'drop', 'withdraw', 'deadline', 'too late', 'refund', '24 hours'],
      answer: (q, u) => {
        const p = (db() || {}).settings || { cancelHours: 24 };
        if (u && u.role === 'tutor') return { text: `**To cancel your session:** **My sessions** → open the session (workspace) → **Cancel session**. You must write a **reason (5–300 characters)**. Booked and waiting learners are notified.\n\nIf you cancel less than **${p.cancelHours} hours** before it starts, it is marked as a *late cancellation* in the coordinator's report.` };
        return { text: `**Cancelling a booking:** go to **My bookings** (or open the session) and press **Cancel booking**.\n\n⏰ You can cancel up to **${p.cancelHours} hours before** the session starts. Each booking shows its exact deadline. After that the button is disabled, so if you can't come the tutor marks you absent.\n\nWhen you cancel, the first person on the waiting list gets your place automatically.` };
      } },
    { id: 'waitlist', words: ['full', 'waiting list', 'waitlist', 'wait list', 'no places', 'queue', 'priority', 'who gets', 'position'],
      answer: () => {
        const p = (db() || {}).settings || { noShowLimit: 2 };
        return { text: `**When a session is full** press **Join waiting list** on the session page.\n\n**Who gets the place first?**\n1. First come, first served.\n2. Learners who missed **${p.noShowLimit}+** booked sessions in the last 30 days go to the back.\n3. When a place opens (someone cancels or the tutor adds places), the first learner is **booked automatically** and gets a notification.\n\nYou can see your position on the session page, and leave with **Leave waiting list**.` };
      } },
    { id: 'noshow', words: ['no show', 'noshow', 'missed', 'absent', 'did not come', 'didnt attend', 'skip'],
      answer: () => {
        const p = (db() || {}).settings || { noShowLimit: 2 };
        return { text: `If you book and don't come, the tutor marks you **absent**. If you miss **${p.noShowLimit} or more** sessions in 30 days, you go to the back of waiting lists. Please cancel before the deadline if you can't make it 🙏` };
      } },
    { id: 'mybookings', words: ['my bookings', 'my sessions i booked', 'what did i book', 'where are my bookings', 'my schedule', 'my booked'],
      answer: (q, u) => {
        const d = db();
        if (!u || !d) return { text: 'Log in first, then click **My bookings** in the menu.' };
        if (u.role !== 'learner') return { text: u.role === 'tutor' ? 'Your sessions are under **My sessions** in the menu.' : 'Only learners have bookings.' };
        const mine = upcomingSessions().filter(s => d.bookings.some(b => b.sessionId === s.id && b.learnerId === u.id && b.status === 'booked'));
        if (!mine.length) return { text: 'You have no upcoming bookings yet. Want me to find one?', chips: ['Show available sessions'] };
        return { text: `You have **${mine.length}** upcoming booking${mine.length === 1 ? '' : 's'} (all are under [My bookings](my-bookings.html)):`, cards: mine.map(sessionCard) };
      } },
    { id: 'workspace', words: ['workspace', 'materials', 'slides', 'download', 'files', 'announcement', 'announcements', 'resources', 'notes from tutor'],
      answer: (q, u) => ({ text: where(u && u.role,
        'Every session you booked has a **workspace**: open **My bookings** → click the session → **Open workspace**. There you can download **materials**, read **announcements**, ask **questions** and add **preparation notes**.',
        'Open **My sessions** → your session to reach its **workspace**. Upload **materials** (max 2 MB: PDF, Word, PowerPoint, Excel, images, ZIP, TXT), post **announcements**, answer questions, take attendance and press **Send reminders**.') }) },
    { id: 'question', words: ['ask a question', 'ask the tutor', 'question', 'questions', 'contact tutor', 'message tutor', 'chat with tutor'],
      answer: (q, u) => ({ text: where(u && u.role,
        'To ask your tutor: open the session **workspace** (from **My bookings**) → type in **Learner questions** → **Ask**. The tutor answers there and you get a notification.',
        'Learner questions appear in each session **workspace**. Type your reply and press **Answer**.') }) },
    { id: 'practice', words: ['practice', 'homework', 'submit', 'upload my work', 'submission', 'assignment', 'exercise'],
      answer: (q, u) => ({ text: where(u && u.role,
        '**To submit practice work:** **My learning** → **Submit practice for a session** → choose the session, add a note and a file (max 2 MB) → **Submit practice**. The tutor comments on it, and you can delete it until they do.',
        'Learners\' practice work appears in your session workspace under **Practice submissions**. Write a comment and press **Comment**.') }) },
    { id: 'feedback', words: ['feedback', 'rate', 'rating', 'review', 'stars', 'evaluate'],
      answer: (q, u) => ({ text: where(u && u.role,
        '**To rate a session:** **My learning** → **Session history** → **Leave feedback** → pick 1–5 stars and write a comment. You can only give feedback for sessions you **attended**.',
        'You can read what learners said in **My profile** → **Feedback on your sessions**.') }) },
    { id: 'complaint', words: ['complaint', 'complain', 'report', 'problem with', 'bad tutor', 'issue', 'report a problem'],
      answer: (q, u) => ({ text: where(u && u.role,
        '**To report a problem:** **My learning** → **Report a problem** → pick the session, describe it → **Send to coordinator**. You can follow its status under **My complaints**.',
        'If something went wrong, write to the coordinator. Learners report problems from **My learning** → **Report a problem**.',
        'Complaints are on the **Dashboard** → **Complaints**. Open one, then **Record decision**. Every step is kept in the history.') }) },
    { id: 'reminders', words: ['reminder', 'reminders', 'remind me', 'notification', 'notifications', 'alert', 'alerts', 'email'],
      answer: (q, u) => ({ text: (u && u.role === 'tutor')
        ? 'Learners get automatic reminders. You can also press **Send reminders** in the session workspace. All alerts appear under **Notifications** (no emails are sent).'
        : 'You get reminders **1 day** and **1 hour** before a booked session. Turn them on or off in the **Reminders** box on the session page. Everything appears under **Notifications** in the menu (the number shows unread ones). No emails are sent.' }) },

    // ----- accounts -----
    { id: 'signup', words: ['sign up', 'signup', 'register', 'create account', 'new account', 'make an account', 'join tutorcircle'],
      answer: () => ({ text: '**To sign up:** on the home page click **Sign up**, then enter your name, your **@aubh.edu.bh** email and a password (8–64 characters with a letter and a number). Choose **Learner** or **Peer tutor** → **Create account**.' }) },
    { id: 'login', words: ['log in', 'login', 'sign in', 'signin', 'cant log in', 'cannot log in', 'wrong password'],
      answer: () => ({ text: 'Use your **@aubh.edu.bh** email and password on the home page → **Log in**. Tap **Show** to check what you typed. Still stuck? An **admin** can help with your account.' }) },
    { id: 'forgot', words: ['forgot', 'forgot password', 'reset password', 'change password', 'lost password'],
      answer: () => ({ text: 'There is no self-service reset yet, so please contact a TutorCircle **admin**. They manage accounts from the **Accounts** page.' }) },
    { id: 'logout', words: ['log out', 'logout', 'sign out', 'signout'],
      answer: () => ({ text: 'Click **Log out** at the bottom of the menu on the left.' }) },
    { id: 'becometutor', words: ['become a tutor', 'be a tutor', 'tutor application', 'apply', 'teach', 'how to tutor', 'approval', 'approved'],
      answer: (q, u) => ({ text: (u && u.role === 'tutor')
        ? 'Fill in **My profile** (subjects, topic tags, experience, weekly availability) → **Save and send for approval**. A coordinator approves you **and** each subject. After that you can create sessions.'
        : '**To become a peer tutor:** **Sign up** and choose **Peer tutor**, then complete your profile and send it for approval. A coordinator checks it. Once approved you can create sessions. 🎓' }) },
    { id: 'profile', words: ['profile', 'availability', 'my subjects', 'edit profile', 'experience'],
      answer: (q, u) => ({ text: (u && u.role === 'tutor')
        ? 'Go to **My profile**: add subjects and topic tags, your experience and click the time slots for your weekly availability → **Save**. New subjects need approval again.'
        : 'Tutor profiles show subjects, topics, experience, availability and ratings. Click a tutor\'s name on any session to see it.' }) },

    // ----- tutor -----
    { id: 'create', words: ['create a session', 'create session', 'new session', 'make a session', 'add a session', 'publish', 'draft', 'host a session', 'start a session'],
      answer: (q, u) => ({ text: (u && u.role === 'tutor')
        ? '**To create a session:** **Create session** in the menu → title, topics, learning objectives, date and time, duration, group or 1-to-1, capacity, place or link → **Publish session** (or **Save draft**). It must not overlap with your other sessions.'
        : 'Only approved **peer tutors** can create sessions (**Create session** in their menu).' }) },
    { id: 'edit', words: ['edit session', 'change session', 'reschedule', 'update session', 'more places', 'capacity', 'increase'],
      answer: () => ({ text: 'Tutors: **My sessions** → open the session → **Edit**. If you raise the **capacity**, learners on the waiting list are booked automatically.' }) },
    { id: 'attendance', words: ['attendance', 'present', 'mark', 'who came', 'roll call'],
      answer: () => ({ text: 'Tutors take attendance in the session **workspace** → **Attendance** → mark **Present / Absent** → **Save attendance**. This opens only **after the session starts**.' }) },

    // ----- coordinator / admin -----
    { id: 'coordinator', words: ['coordinator', 'approve tutor', 'applications', 'demand', 'insights', 'suggestions', 'missed sessions report', 'decision log'],
      answer: () => ({ text: '**Coordinator dashboard:**\n• **Applications**: approve or reject tutors and each subject.\n• **Missed sessions**: cancelled sessions (late ones flagged).\n• **Complaints** and the **Decision log**.\n• **Demand insights**: unmet demand, waiting lists, attendance pattern, extra-session suggestions with recommended tutors, and **Booking policies**.' }) },
    { id: 'policies', words: ['policy', 'policies', 'rules', 'change 24', 'settings', 'cancel hours', 'no show limit'],
      answer: () => {
        const p = (db() || {}).settings || { cancelHours: 24, noShowLimit: 2, demandLimit: 3 };
        return { text: `Current booking rules:\n• Cancel up to **${p.cancelHours} h** before the start.\n• **${p.noShowLimit}** missed sessions in 30 days → back of waiting lists.\n• A topic needs **${p.demandLimit}** unmet searches to count as demand.\n\nCoordinators change these in **Dashboard → Demand insights → Booking policies**.` };
      } },
    { id: 'admin', words: ['admin', 'role', 'change role', 'accounts', 'create user', 'reset the system', 'reset data'],
      answer: () => ({ text: 'Admins use **Accounts**: create accounts for any role, change a user\'s role, and **Reset the system** to put all data back to the start.' }) },

    // ----- general -----
    { id: 'online', words: ['online', 'in person', 'meet link', 'location', 'where is the session', 'room'],
      answer: () => ({ text: 'Each session is **online** (a meeting link) or **in-person** (a room). Use the **format** filter on **Find sessions**. The link or room is on the session page.' }) },
    { id: 'filesize', words: ['file size', 'too big', 'how big', 'big', 'size', 'large', 'upload limit', 'file type', 'which files', 'mb', 'max file'],
      answer: () => ({ text: 'Uploads can be up to **2 MB**: PDF, Word, PowerPoint, Excel, TXT, PNG/JPG or ZIP.' }) },
    { id: 'data', words: ['saved', 'data', 'privacy', 'lose my data', 'refresh', 'storage'],
      answer: () => ({ text: 'Everything is saved in your browser, so it\'s still there after a refresh or after closing the browser. A different browser or computer won\'t share the same data.' }) },
    { id: 'team', words: ['who made', 'who built', 'developers', 'team', 'group 4', 'creators'],
      answer: () => ({ text: 'TutorCircle was built by **Group 4** for SWEN 360: Reem Bucheery, Haya Albinali, Noor Alawadhi, Mariam Abdulmalek and Lateefa Qadheeb. 💙' }) },
    { id: 'where', words: ['where', 'where do i click', 'where should i click', 'what should i do', 'what now', 'start', 'first time', 'navigate', 'guide me'],
      answer: (q, u) => ({ text: where(u && u.role,
        'You\'re a **learner**. Your menu on the left:\n• **Find sessions**: search and book\n• **My bookings**: your places and cancel deadlines\n• **My learning**: practice work, history, feedback, complaints\n• **Notifications**: reminders and updates\n\n👉 Start with **Find sessions**.',
        'You\'re a **tutor**. Your menu:\n• **My sessions**: your sessions and workspaces\n• **Create session**: publish a new one\n• **My profile**: subjects and availability (needs approval)\n• **Notifications**',
        'You\'re a **coordinator**: **Dashboard** has applications, missed sessions, complaints and demand insights. **Browse sessions** shows everything.',
        'You\'re an **admin**: **Accounts** to manage users, plus the coordinator dashboard.',
        'Welcome! 👋 **Log in** with your AUBH email, or click **Sign up** to make an account. Then I can guide you around.') }) },
  ];

  function score(intent, t) {
    let s = 0;
    (intent.weak || []).forEach(w => { if (t.includes(norm(w))) s += 1; });
    intent.words.forEach(w => {
      const nw = norm(w);
      if (t.includes(nw)) s += nw.trim().split(' ').length * 2 + (intent.exact && t.trim() === nw.trim() ? 4 : 0);
      else if (nw.trim().length > 4 && t.includes(nw.trim().slice(0, -1))) s += 1;
    });
    if (intent.exact && t.trim().split(' ').length > 4) s = Math.min(s, 1);
    return s;
  }

  function localAnswer(question) {
    const u = me();
    const t = norm(question);
    const f = findFilters(question);
    const scored = INTENTS.map(i => ({ i, s: score(i, t) })).sort((a, b) => b.s - a.s);
    let best = scored[0];
    // "how do I book X" -> booking help, "UML sessions" / "anything on recursion" -> live search
    const howTo = has(t, ['how', 'how do', 'how can', 'steps', 'way to', 'where do']);
    const sessWord = has(t, ['session', 'sessions', 'class', 'classes']);
    const anyFilter = f.topic || f.subject || (sessWord && (f.format || f.type || f.day || f.soon));
    if (!howTo && sessWord && best.s < 2) best = { i: INTENTS.find(x => x.id === 'sessions'), s: 3 };
    if (!howTo && anyFilter && !['tutors', 'cancel', 'waitlist', 'complaint', 'feedback', 'practice'].includes(best.i.id) && !has(t, ['tutor', 'tutors', 'teaches'])) {
      best = { i: INTENTS.find(x => x.id === 'sessions'), s: 9 };
    }
    if (howTo && best.i.id === 'sessions') best = { i: INTENTS.find(x => x.id === 'book'), s: best.s };
    if (best.s < 2) {
      return { intent: 'unknown', confident: false, text: "Hmm, I'm not sure about that one 🤔. I know about booking, cancelling, waiting lists, workspaces, practice work, feedback, tutors and finding sessions. Try one of these:", chips: suggestionsFor(u && u.role) };
    }
    const res = best.i.answer(question, u) || {};
    return Object.assign({ intent: best.i.id, confident: best.s >= 3 }, res);
  }

  function suggestionsFor(role, more) {
    const base = {
      '': ['What is TutorCircle?', 'How do I sign up?', 'Show available sessions', 'How do I become a tutor?'],
      learner: ['Show available sessions', 'How do I book?', 'Can I cancel?', 'What if it is full?'],
      tutor: ['How do I create a session?', 'How do I take attendance?', 'Upload materials', 'Cancel my session'],
      coordinator: ['Approve tutors', 'Booking policies', 'Where are complaints?', 'Show available sessions'],
      admin: ['Change a role', 'Reset the system', 'Show available sessions', 'Booking policies'],
    }[role || ''];
    return more ? base.concat(['Which tutors are available?', 'Where should I click?', 'Sessions this week']) : base;
  }

  /* ------------------------------------------------------------------
     n8n (AI) - sends the question and live context, expects {reply}
     ------------------------------------------------------------------ */
  function contextForAI() {
    const u = me();
    const p = (db() || {}).settings || {};
    return {
      today: new Date().toString(),
      policies: p,
      sessions: upcomingSessions().slice(0, 15).map(s => ({
        id: s.id, title: s.title, subject: s.subject, topics: s.topics, when: when(s),
        format: s.format, type: s.type, tutor: s.tutorName, placesLeft: Math.max(0, s.remaining),
        link: 'session.html?id=' + s.id,
      })),
      tutors: approvedTutors().map(t => ({ name: t.name, subjects: t.subjects.map(s => s.code + ': ' + s.topics.join(', ')), rating: t.rating })),
      menu: u ? (typeof MENUS !== 'undefined' && MENUS[u.role] ? MENUS[u.role].map(m => m.label) : []) : ['Log in', 'Sign up'],
    };
  }

  async function askN8n(message, history) {
    const u = me();
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), NANO_CONFIG.timeoutMs);
    try {
      const res = await fetch(NANO_CONFIG.webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message, history: history.slice(-8),
          role: u ? u.role : 'guest', firstName: firstName(u), page: pageName(),
          context: contextForAI(),
        }),
        signal: ctrl.signal,
      });
      if (!res.ok) throw new Error('n8n returned ' + res.status);
      const data = await res.json().catch(() => ({}));
      const reply = Array.isArray(data) ? (data[0] && (data[0].reply || data[0].output)) : (data.reply || data.output || data.text);
      if (!reply || typeof reply !== 'string') throw new Error('No reply field');
      return reply.trim();
    } finally {
      clearTimeout(timer);
    }
  }

  /* ------------------------------------------------------------------
     The robot face (SVG) - used on the button, header and voice mode
     ------------------------------------------------------------------ */
  function robot(cls) {
    return `<svg class="nano-robot ${cls || ''}" viewBox="0 0 64 64" aria-hidden="true">
      <line x1="32" y1="6" x2="32" y2="14" class="r-stroke"/>
      <circle cx="32" cy="6" r="4" class="r-antenna"/>
      <rect x="10" y="14" width="44" height="36" rx="12" class="r-head"/>
      <rect x="16" y="20" width="32" height="22" rx="8" class="r-face"/>
      <g class="r-eyes"><ellipse cx="25" cy="30" rx="3.4" ry="4.2" class="r-eye"/><ellipse cx="39" cy="30" rx="3.4" ry="4.2" class="r-eye"/></g>
      <path d="M26 37 q6 4 12 0" class="r-mouth"/>
      <rect x="5" y="26" width="5" height="12" rx="2.5" class="r-ear"/><rect x="54" y="26" width="5" height="12" rx="2.5" class="r-ear"/>
      <rect x="24" y="52" width="16" height="6" rx="3" class="r-neck"/>
    </svg>`;
  }

  const ICON = {
    mic: '<svg viewBox="0 0 24 24"><path d="M12 15a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3Zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.9V21h2v-2.1A7 7 0 0 0 19 12h-2Z"/></svg>',
    send: '<svg viewBox="0 0 24 24"><path d="M3 20.5 21 12 3 3.5v6.6l12 1.9-12 1.9v6.6Z"/></svg>',
    close: '<svg viewBox="0 0 24 24"><path d="M6.4 5 5 6.4 10.6 12 5 17.6 6.4 19l5.6-5.6 5.6 5.6 1.4-1.4-5.6-5.6L19 6.4 17.6 5 12 10.6 6.4 5Z"/></svg>',
    sound: '<svg viewBox="0 0 24 24"><path d="M4 9v6h4l5 4V5L8 9H4Zm12.5 3a4.5 4.5 0 0 0-2.5-4v8a4.5 4.5 0 0 0 2.5-4ZM14 3.2v2.1a7 7 0 0 1 0 13.4v2.1a9 9 0 0 0 0-17.6Z"/></svg>',
    mute: '<svg viewBox="0 0 24 24"><path d="M4 9v6h4l5 4V5L8 9H4Zm16.6 3 2.1-2.1-1.4-1.4-2.1 2.1-2.1-2.1-1.4 1.4 2.1 2.1-2.1 2.1 1.4 1.4 2.1-2.1 2.1 2.1 1.4-1.4-2.1-2.1Z"/></svg>',
    palette: '<svg viewBox="0 0 24 24"><path d="M12 3a9 9 0 0 0 0 18c1 0 1.7-.8 1.7-1.7 0-.4-.2-.8-.4-1.1-.3-.3-.4-.7-.4-1.1 0-.9.8-1.7 1.7-1.7h2A5.4 5.4 0 0 0 21 10c0-3.9-4-7-9-7Zm-5.5 9a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3Zm3-4a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3Zm5 0a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3Zm3 4a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3Z"/></svg>',
    trash: '<svg viewBox="0 0 24 24"><path d="M9 3v1H4v2h16V4h-5V3H9ZM5 8l1 13h12l1-13H5Z"/></svg>',
  };

  /* ------------------------------------------------------------------
     Build the widget
     ------------------------------------------------------------------ */
  function build() {
    if (document.getElementById('nano')) return;
    const theme = THEMES.includes(store.get('theme', null)) ? store.get('theme') : NANO_CONFIG.theme;
    const root = document.createElement('div');
    root.id = 'nano';
    root.className = 'nano';
    root.dataset.theme = theme;
    root.innerHTML = `
      <button class="nano-launch" type="button" aria-label="Open Nano, the help bot" aria-expanded="false">
        ${robot('launch-bot')}
        <span class="nano-launch-ring"></span>
      </button>
      <div class="nano-hint" role="status">Hi! I'm <b>Nano</b> 👋 Need help?<button type="button" aria-label="Hide">×</button></div>

      <section class="nano-panel" role="dialog" aria-label="Nano help chat" hidden>
        <header class="nano-head">
          <div class="nano-avatar">${robot('head-bot')}</div>
          <div class="nano-title"><strong>Nano</strong><span><i class="nano-online"></i><em class="nano-status">Online · here to help</em></span></div>
          <button type="button" class="nano-icon nano-voice-toggle" aria-label="Read answers out loud" title="Read answers out loud">${ICON.mute}</button>
          <button type="button" class="nano-icon nano-theme-btn" aria-label="Change Nano's look" title="Change look">${ICON.palette}</button>
          <button type="button" class="nano-icon nano-clear" aria-label="Clear chat" title="Clear chat">${ICON.trash}</button>
          <button type="button" class="nano-icon nano-close" aria-label="Close">${ICON.close}</button>
        </header>
        <div class="nano-themes" hidden>
          ${THEMES.map(t => `<button type="button" data-theme-pick="${t}" class="sw-${t}"><span></span>${THEME_NAMES[t]}</button>`).join('')}
        </div>
        <div class="nano-body" aria-live="polite"></div>
        <div class="nano-chips"></div>
        <form class="nano-input" autocomplete="off">
          <button type="button" class="nano-mic" aria-label="Talk to Nano" title="Talk to Nano">${ICON.mic}</button>
          <input type="text" maxlength="300" placeholder="Ask Nano anything…" aria-label="Your message">
          <button type="submit" class="nano-send" aria-label="Send">${ICON.send}</button>
        </form>
        <p class="nano-foot">${NANO_CONFIG.webhookUrl ? 'AI answers via n8n' : 'Nano · TutorCircle helper'}</p>

        <div class="nano-voice" hidden>
          <div class="nano-voice-bot">${robot('voice-bot')}<span class="vr r1"></span><span class="vr r2"></span><span class="vr r3"></span></div>
          <p class="nano-voice-state">Listening…</p>
          <p class="nano-voice-text">Say something like "show sessions on recursion"</p>
          <div class="nano-bars"><i></i><i></i><i></i><i></i><i></i><i></i><i></i></div>
          <button type="button" class="nano-voice-stop">Stop</button>
        </div>
      </section>`;
    document.body.appendChild(root);
    wire(root);
  }

  function wire(root) {
    const $n = sel => root.querySelector(sel);
    const panel = $n('.nano-panel'), body = $n('.nano-body'), chipsBox = $n('.nano-chips');
    const form = $n('.nano-input'), input = $n('.nano-input input'), launch = $n('.nano-launch');
    const hint = $n('.nano-hint'), voiceBox = $n('.nano-voice'), status = $n('.nano-status');
    const histKey = 'history_' + ((me() || {}).id || 'guest');
    let history = store.get(histKey, []);
    let speakOn = store.get('speak', false);
    let busy = false;

    /* --- open / close --- */
    function open() {
      panel.hidden = false;
      root.classList.add('open');
      launch.setAttribute('aria-expanded', 'true');
      hint.hidden = true;
      store.set('hintSeen', true);
      if (!body.children.length) restore();
      setTimeout(() => input.focus(), 50);
    }
    function close() {
      root.classList.remove('open');
      launch.setAttribute('aria-expanded', 'false');
      stopListening();
      if (window.speechSynthesis) speechSynthesis.cancel();
      setTimeout(() => { if (!root.classList.contains('open')) panel.hidden = true; }, 200);
    }
    launch.addEventListener('click', () => (root.classList.contains('open') ? close() : open()));
    $n('.nano-close').addEventListener('click', close);
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && root.classList.contains('open')) close(); });
    hint.querySelector('button').addEventListener('click', e => { e.stopPropagation(); hint.hidden = true; store.set('hintSeen', true); });
    hint.addEventListener('click', open);
    if (!store.get('hintSeen', false)) setTimeout(() => { if (!root.classList.contains('open')) hint.classList.add('show'); }, 1500);
    else hint.hidden = true;

    /* --- themes --- */
    const themesBox = $n('.nano-themes');
    $n('.nano-theme-btn').addEventListener('click', () => { themesBox.hidden = !themesBox.hidden; });
    themesBox.querySelectorAll('[data-theme-pick]').forEach(b => b.addEventListener('click', () => {
      root.dataset.theme = b.dataset.themePick;
      store.set('theme', b.dataset.themePick);
      themesBox.hidden = true;
    }));

    /* --- clear --- */
    $n('.nano-clear').addEventListener('click', () => {
      history = [];
      store.set(histKey, history);
      body.innerHTML = '';
      welcome();
    });

    /* --- messages --- */
    function scroll() { body.scrollTop = body.scrollHeight; }

    function addBubble(who, html, extraClass) {
      const row = document.createElement('div');
      row.className = 'nano-msg ' + who + (extraClass ? ' ' + extraClass : '');
      row.innerHTML = (who === 'bot' ? `<div class="nano-mini">${robot()}</div>` : '') + `<div class="nano-bubble">${html}</div>`;
      body.appendChild(row);
      scroll();
      return row;
    }

    function renderCards(cards) {
      if (!cards || !cards.length) return '';
      return '<div class="nano-cards">' + cards.map(c => `
        <a class="nano-card ${c.kind}" href="${esc(c.href)}">
          <span class="nc-top"><b>${esc(c.title)}</b><em class="${c.full ? 'full' : ''}">${esc(c.badge)}</em></span>
          <span class="nc-sub">${esc(c.sub)}</span>
          <span class="nc-meta">${esc(c.meta)}</span>
        </a>`).join('') + '</div>';
    }

    function botReply(res, save) {
      const html = format(res.text || '') + renderCards(res.cards) + (res.after ? `<p class="nano-after">${format(res.after)}</p>` : '');
      addBubble('bot', html);
      setChips(res.chips || defaultChipsAfter(res.intent));
      if (save !== false) {
        history.push({ role: 'assistant', text: res.text, cards: res.cards || null, after: res.after || '' });
        history = history.slice(-30);
        store.set(histKey, history);
      }
      speak(res.text + (res.cards ? '. ' + res.cards.length + ' results shown.' : ''));
    }

    function defaultChipsAfter(intent) {
      const u = me();
      const map = {
        sessions: ['How do I book?', 'What if it is full?', 'Which tutors are available?'],
        tutors: ['Show available sessions', 'How do I book?'],
        book: ['Show available sessions', 'Can I cancel?'],
        cancel: ['What if it is full?', 'Show my bookings'],
        waitlist: ['Show available sessions', 'Can I cancel?'],
      };
      return map[intent] || suggestionsFor(u && u.role).slice(0, 3);
    }

    function setChips(list) {
      chipsBox.innerHTML = '';
      (list || []).slice(0, 4).forEach((c, n) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = c;
        b.style.animationDelay = n * 60 + 'ms';
        b.addEventListener('click', () => send(c));
        chipsBox.appendChild(b);
      });
    }

    function typing() {
      return addBubble('bot', '<span class="nano-dots"><i></i><i></i><i></i></span>', 'typing');
    }

    function welcome() {
      const u = me();
      const hello = u
        ? `Hi ${esc(firstName(u))}! 👋 I'm **Nano**. Ask me anything about TutorCircle. I can find sessions, tutors, or tell you where to click.`
        : "Hi! 👋 I'm **Nano**, TutorCircle's little helper. Ask me how the website works, or tap 🎤 and just talk to me.";
      addBubble('bot', format(hello));
      setChips(suggestionsFor(u && u.role));
    }

    function restore() {
      if (!history.length) { welcome(); return; }
      history.forEach(m => {
        if (m.role === 'user') addBubble('user', esc(m.text));
        else addBubble('bot', format(m.text) + renderCards(m.cards) + (m.after ? `<p class="nano-after">${format(m.after)}</p>` : ''));
      });
      setChips(suggestionsFor((me() || {}).role).slice(0, 3));
    }

    async function send(text) {
      text = String(text || '').trim();
      if (!text || busy) return;
      busy = true;
      input.value = '';
      chipsBox.innerHTML = '';
      addBubble('user', esc(text));
      history.push({ role: 'user', text });
      store.set(histKey, history.slice(-30));
      const dots = typing();
      status.textContent = 'Thinking…';
      root.classList.add('thinking');

      const local = localAnswer(text);
      let res = local;
      // Live data questions (sessions, tutors, bookings) use real cards right away.
      // Everything else goes to the AI through n8n when it is connected.
      const dataIntent = ['sessions', 'tutors', 'mybookings', 'topics'].includes(local.intent) && local.confident !== false;
      if (NANO_CONFIG.webhookUrl && !dataIntent) {
        try {
          const reply = await askN8n(text, history.map(m => ({ role: m.role, text: m.text })));
          res = { text: reply, chips: local.intent === 'unknown' ? suggestionsFor((me() || {}).role).slice(0, 3) : defaultChipsAfter(local.intent) };
        } catch (e) {
          res = local; // n8n not reachable - use the built-in answer
        }
      } else {
        await new Promise(r => setTimeout(r, 450 + Math.min(700, text.length * 12)));
      }
      dots.remove();
      status.textContent = 'Online · here to help';
      root.classList.remove('thinking');
      botReply(res);
      busy = false;
    }

    form.addEventListener('submit', e => { e.preventDefault(); send(input.value); });

    /* --- voice out (text to speech) --- */
    const voiceBtn = $n('.nano-voice-toggle');
    function paintSpeak() {
      voiceBtn.innerHTML = speakOn ? ICON.sound : ICON.mute;
      voiceBtn.classList.toggle('on', speakOn);
      voiceBtn.setAttribute('aria-pressed', speakOn ? 'true' : 'false');
    }
    paintSpeak();
    if (!('speechSynthesis' in window)) voiceBtn.hidden = true;
    voiceBtn.addEventListener('click', () => {
      speakOn = !speakOn;
      store.set('speak', speakOn);
      paintSpeak();
      if (!speakOn) speechSynthesis.cancel();
      else speak('Okay, I will read my answers out loud.');
    });

    function pickVoice() {
      const voices = speechSynthesis.getVoices();
      return voices.find(v => /en-(US|GB)/i.test(v.lang) && /female|samantha|google us english|zira|aria|jenny/i.test(v.name))
        || voices.find(v => /^en/i.test(v.lang)) || null;
    }

    function speak(text) {
      if (!speakOn || !('speechSynthesis' in window)) return;
      const clean = String(text).replace(/\*\*/g, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
        .replace(/[•👋😊🤔😕📚🎓💪🙏💙✅⏰🤖👉🎤]/gu, '').replace(/\n+/g, '. ').slice(0, 600);
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(clean);
      const v = pickVoice();
      if (v) u.voice = v;
      u.rate = 1.03; u.pitch = 1.15;
      u.onstart = () => root.classList.add('speaking');
      u.onend = u.onerror = () => root.classList.remove('speaking');
      speechSynthesis.speak(u);
    }

    /* --- voice in (speech to text) --- */
    const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
    const mic = $n('.nano-mic');
    let rec = null, listening = false, finalText = '', userStopped = false;
    if (!Rec) {
      mic.title = 'Voice input works in Chrome or Edge';
      mic.classList.add('unsupported');
    }

    function startListening() {
      if (!Rec) {
        botReply({ text: "Voice input isn't supported in this browser 😕. Please try **Chrome** or **Edge**, or type your question." }, false);
        return;
      }
      if (listening) return;
      if (window.speechSynthesis) speechSynthesis.cancel();
      rec = new Rec();
      rec.lang = 'en-US';
      rec.interimResults = true;
      rec.continuous = true;
      userStopped = false;
      finalText = '';
      voiceBox.hidden = false;
      root.classList.add('listening');
      $n('.nano-voice-state').textContent = 'Listening…';
      $n('.nano-voice-text').textContent = 'Say something like "show sessions on recursion"';
      rec.onresult = e => {
        let interim = '';
        for (let i = e.resultIndex; i < e.results.length; i++) {
          if (e.results[i].isFinal) finalText += e.results[i][0].transcript;
          else interim += e.results[i][0].transcript;
        }
        $n('.nano-voice-text').textContent = '“' + (finalText + interim).trim() + '”';
      };
       rec.onerror = e => {
       if (e.error === 'not-allowed') userStopped = true;
        const msg = e.error === 'not-allowed' ? 'Microphone permission was blocked. Allow the mic in your browser to talk to me.'
          : e.error === 'no-speech' ? "I didn't hear anything. Tap the mic and try again." : 'Voice stopped: ' + e.error;
        $n('.nano-voice-state').textContent = msg;
      };
        rec.onend = () => {
        if (!userStopped) { try { rec.start(); return; } catch (e) { /* could not restart */ } }
        listening = false;
        root.classList.remove('listening');
        const said = finalText.trim();
        setTimeout(() => { voiceBox.hidden = true; }, said ? 150 : 1400);
        if (said) {
          if (!speakOn && 'speechSynthesis' in window) { speakOn = true; store.set('speak', true); paintSpeak(); }
          send(said);
        }
      };
      try { rec.start(); listening = true; } catch (e) { voiceBox.hidden = true; root.classList.remove('listening'); }
    }
    function stopListening() {
       userStopped = true;
       if (rec && listening) { try { rec.stop(); } catch (e) { /* already stopped */ } }
      voiceBox.hidden = true;
      root.classList.remove('listening');
    }
    mic.addEventListener('click', () => (listening ? stopListening() : startListening()));
    $n('.nano-voice-stop').addEventListener('click', stopListening);

    // Make the voice list load in Chrome
    if ('speechSynthesis' in window) speechSynthesis.getVoices();

    // For testing and the demo: window.Nano.open(), .ask('...'), .theme('midnight')
    window.Nano = {
      open, close, ask: t => { open(); return send(t); },
      theme: t => { if (THEMES.includes(t)) { root.dataset.theme = t; store.set('theme', t); } },
      answer: localAnswer, voice: startListening,
    };
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', build);
  else build();
})();
