# TutorCircle

**Peer tutoring web app – SWEN 360 / 360L, Group 4 (Phase 3, final version)**

Live website: <https://reemb46.github.io/TutorCircle/>
Repository: <https://github.com/reemb46/TutorCircle>

## Team

| Name | Student ID | Role |
|------|-----------|------|
| Reem Bucheery | F2400180 | Scrum Master |
| Haya Albinali | F2400058 | Team member |
| Noor Alawadhi | F2400162 | Team member |
| Mariam Abdulmalek | F2400093 | Team member |
| Lateefa Qadheeb | F2400188 | Team member |

## What it is

TutorCircle helps university students find peer tutors and join tutoring sessions.

- **Learners** search for sessions and tutors, book a place or join a waiting list, and use the session workspace.
  They can also submit practice work, leave feedback and report problems.
- **Peer tutors** build a profile, create sessions and share materials and announcements.
  They answer questions, take attendance and comment on practice work.
- **Coordinators** approve tutors and subjects, and see reports of missed sessions.
  They handle complaints, watch demand and set the booking policies.
- **Admins** create accounts and assign roles.

It is built with plain **HTML, CSS and JavaScript**. There is no framework and no server.
All data is saved in the browser's `localStorage`, so it is still there after a refresh or after the browser is closed.

## Features

| Area | Features |
|------|----------|
| 1.1 Accounts and roles (FR-01, FR-02) | Sign up, log in, show/hide password, a different menu and pages for each role, admin creates accounts and changes roles |
| 1.2 Tutor profiles (FR-03, FR-04) | Subjects, topic tags, experience and weekly availability; coordinator approves tutors and each subject |
| 1.3 Search (FR-05, FR-06) | Search by subject and topic, filter by format, day, time of day and group size, tutors ranked with the reasons shown (NFR-12) |
| 1.4 Sessions (FR-07 – FR-09) | Create, edit, draft, publish, cancel (with a reason), delete drafts; book and cancel; capacity, overlap and duplicate checks; attendance; automatic and manual reminders |
| 1.5 Workspace (FR-10, FR-11) | Upload and download materials, announcements, questions and answers, preparation notes, delete posts |
| 1.6 Practice and feedback (FR-12, FR-13) | Upload practice work, tutor comments, session history, 1–5 star feedback |
| 1.7 Quality (FR-14 – FR-16) | Tutor applications, missed-sessions report, feedback only after attending, complaints with a full decision history, decision log |
| 1.8 Demand (FR-17, FR-18) | Unmet demand, waiting lists, attendance pattern and tutor availability per topic; extra-session suggestions with recommended tutors |

### Booking rules (added after the Phase 2 feedback)

**When can a learner cancel?**
A learner can cancel up to **24 hours** before the session starts.
The session page and *My bookings* show the exact deadline.
After that the Cancel button is disabled. If the learner doesn't come, the tutor marks them absent.
A tutor can cancel any time before the start but must give a reason.
Booked and waiting learners are told the reason.
A cancellation inside the 24 hours is flagged as *late* in the coordinator's report.

**Who gets a place when a session is full?**
Learners join a waiting list. The order is:

1. First come, first served.
2. Learners who missed 2 or more booked sessions in the last 30 days go behind everyone else.
3. When a place opens, the first learner in the list is **booked automatically** and notified.
   A place opens when someone cancels or when the tutor raises the capacity.
   Anyone with a time clash is skipped.

The coordinator can change both numbers (the 24 hours and the 2 missed sessions) under *Coordinator dashboard → Demand insights → Booking policies*.

## How to run it

**Online:** open <https://reemb46.github.io/TutorCircle/>.

**On your computer:**

1. Download or clone this repository.
2. Open the folder in VS Code and install the **Live Server** extension.
3. Right-click `docs/index.html` and choose **Open with Live Server**.

You can also double-click `docs/index.html` to open it straight in Chrome, Edge or Firefox.

### Accounts for testing

All of these use the password `password123`.

| Role | Email |
|------|-------|
| Learner | learner@aubh.edu.bh (Maryam), hamad@, layla@, reem@, omar@ … `@aubh.edu.bh` |
| Tutor | tutor@aubh.edu.bh (Ali), huda@aubh.edu.bh, yusuf@aubh.edu.bh, mona@aubh.edu.bh (waiting for approval) |
| Coordinator | coordinator@aubh.edu.bh |
| Admin | admin@aubh.edu.bh |

An admin can put all data back to the starting state with *Accounts → Reset the system*.

### Automated tests

Open `docs/tests.html` to run the 41 automated tests (NFR-14). They use a copy of the data, so your own data is not changed.

## Files

```
docs/
├── index.html              Log in / sign up
├── find-sessions.html      Search and filters (learner)
├── session.html            Session details, booking, waiting list
├── workspace.html          Session workspace (tutor + booked learners)
├── my-bookings.html        Learner's bookings with cancel deadlines
├── my-learning.html        Practice work, feedback, history, complaints
├── my-sessions.html        Tutor's sessions
├── create-session.html     Create / edit a session
├── my-profile.html         Tutor profile editor
├── tutor-profile.html      Public tutor profile
├── coordinator.html        Coordinator dashboard
├── admin.html              Accounts and roles
├── notifications.html      Notifications and reminders
├── tests.html              Automated tests
├── css/styles.css          All styles (follows the TutorCircle style guide)
└── js/
    ├── data.js             localStorage "database", sample data, safe load/save
    ├── auth.js             1.1 Accounts and roles + input rules
    ├── profiles.js         1.2 Tutor profiles
    ├── search.js           1.3 Search, filters, tutor ranking
    ├── sessions.js         1.4 Sessions, booking, cancellation rule, attendance, reminders
    ├── workspace.js        1.5 Workspace, file uploads
    ├── learning.js         1.6 Practice work and feedback
    ├── quality.js          1.7 Applications, missed sessions, complaints
    ├── insights.js         1.8 Demand, waiting-list priority, policies, suggestions
    ├── layout.js           Sidebar per role, shared helpers, error messages
    ├── tests.js            Automated tests
    └── pages/*.js          One small script per page that connects the screen to the functions
```

Every function that changes data checks the user's role first (FR-02).
Every error is shown as a clear message next to the form, and the field with the problem gets a red border.

## Limits

- Data lives in each browser's `localStorage`, so two browsers or computers do not share data.
  A real server would be the next step.
- Uploaded files are stored in the browser, so each file is limited to 2 MB.
- Reminders and alerts appear under *Notifications*. No emails are sent.
