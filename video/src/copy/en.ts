/**
 * Every on-screen string, in one file.
 * A Portuguese cut is a sibling file plus a swapped import, not a rewrite.
 */
export const copy = {
  brand: {
    name: "Avalux",
    domain: "avalux.pt",
    tagline: "One platform for moderated usability testing.",
    closing: "Open source. Self-hostable.",
  },

  marketing: {
    coldOpen: {
      first: "A stopwatch. A spreadsheet. A questionnaire tool.",
      second: "Three tools. One session. Nothing connected.",
    },
    protocols: {
      title: "Reusable test protocols",
      sub: "Tasks, optimal-path baselines, and your own error taxonomy.",
      tasks: [
        { n: 1, title: "Warm-up: find your nearest stop", optimal: "30s", actions: 2, practice: true },
        { n: 2, title: "Buy a single ticket to the airport", optimal: "60s", actions: 6, practice: false },
        { n: 3, title: "Add a monthly pass", optimal: "75s", actions: 8, practice: false },
      ],
      groups: ["Tickets", "On the way"],
      errors: [
        { code: "WB", label: "Wrong button" },
        { code: "NAV", label: "Lost in navigation" },
        { code: "MIS", label: "Misread a label" },
        { code: "PAY", label: "Payment step repeated" },
      ],
    },
    cockpit: {
      title: "A cockpit built for one hand",
      sub: "One tap logs an error. One key undoes it. The timer survives a crash.",
    },
    participant: {
      title: "On the participant's own device",
      sub: "Realtime sync, two-way gating, English and Portuguese.",
    },
    instruments: {
      title: "Standardized instruments, scored for you",
      sub: "System Usability Scale with 95% confidence intervals.",
      chips: ["SUS", "NASA-TLX", "UEQ-S"],
    },
    analysis: {
      title: "From session to findings",
      sub: "Event timelines, dashboards, and data you can take elsewhere.",
      exports: ["PDF report", "CSV bundle", "JSON"],
    },
    classrooms: {
      title: "One class, many projects",
      sub: "Organizations, sub-teams, and per-project student access.",
      roles: [
        { role: "Owner", note: "the professor, sees everything" },
        { role: "Member", note: "collaborates across projects" },
        { role: "Student", note: "sees only their assigned project" },
      ],
    },
  },

  /** The LinkedIn cut. It plays muted in the feed, so these words carry it. */
  linkedin: {
    hook: "Still testing with a spreadsheet, a stopwatch and paper?",
    reveal: "Usability testing, from start to finish.",
    steps: ["Plan", "Invite", "Run", "Learn", "Team up"],
    tasks: "Plan the test once.",
    errors: "List the mistakes to watch for.",
    join: "They join from their own phone.",
    joinPills: ["One link", "No account", "Screening", "Consent"],
    live: "Count errors as they happen.",
    answers: "Their answers reach you live.",
    answer: "Line 28 is 5",
    questionnaire: "Then they fill in the questionnaire.",
    questionnairePills: ["SUS", "NASA-TLX", "UEQ-S", "Your own"],
    results: "See exactly where it went wrong.",
    analytics: "Look at every session together.",
    compare: "New design? Compare the two.",
    coding: "Find what people keep saying.",
    exports: "Take all of it with you.",
    inspection: "Review a design as a team.",
    classes: "Teaching? Follow every group.",
    close: "Free and open source.",
    license: "AGPL-3.0 license",
  },

  tutorial: {
    intro: {
      title: "The Avalux walkthrough",
      sub: "The main features, one part of the app at a time.",
    },
    outro: {
      title: "Read more in the app",
      sub: "Open Help in the sidebar and read at your own pace.",
    },
    chapters: {
      around: {
        title: "Finding your way around",
        lead: "Where things are, and how to tell them apart.",
        beats: [
          {
            heading: "Pick up where you left off",
            body: "If a session of yours is still open, the dashboard starts with it. Each number below opens its page.",
          },
          {
            heading: "Each part has its colour",
            body: "Templates are indigo, sessions orange, participants teal and analytics violet. A page's main buttons and shapes take its colour.",
          },
          {
            heading: "Light or dark, with the lamp",
            body: "Click the lamp at the top right, or pull its cord. This browser remembers your choice.",
          },
        ],
      },
      templates: {
        title: "Templates",
        lead: "A template is a test you write once and reuse.",
        beats: [
          {
            heading: "Tasks with an optimal time",
            body: "Set the time and the number of actions you expect. The results are compared with them.",
          },
          {
            heading: "Groups and practice tasks",
            body: "Groups keep related tasks together. Practice tasks run first and never count in the results.",
          },
          {
            heading: "Your own error types",
            body: "List the errors you expect, each with a short code. In a session, each one is a button.",
          },
          {
            heading: "Questions after a task",
            body: "Ask for text, a choice, a rating, audio, video or a photo. Interview questions wait for the end.",
          },
          {
            heading: "Extra participant fields",
            body: "Ask what this study needs to know, such as the participant's phone. You find the answers on their page.",
          },
        ],
      },
      sessions: {
        title: "Sessions",
        lead: "A session is 1 participant running 1 template.",
        beats: [
          {
            heading: "Set up a session",
            body: "Pick the template, then tick the tasks you want to run. Add a participant and you can start.",
          },
          {
            heading: "Or send a link",
            body: "A personal link works once, for 1 participant. A shared link works for many, and each person gets their own session.",
          },
          {
            heading: "Task order",
            body: "Keep it fixed, shuffle it, or use a Latin square. The square starts each new participant 1 task later, so no task always comes last.",
          },
        ],
      },
      live: {
        title: "Running a live session",
        lead: "Watch the participant and log what happens.",
        beats: [
          {
            heading: "A timer that keeps running",
            body: "Reload the page in the middle of a task and the time is still right.",
          },
          {
            heading: "Count the actions",
            body: "Add 1 for each action the participant takes. Below, you see the distance from the optimal number.",
          },
          {
            heading: "Log errors and hesitations",
            body: "Each error type is a button, and hesitations have their own. Each press saves the time.",
          },
          {
            heading: "Numbers during the task",
            body: "If a task asks for numbers, they arrive here from the participant's own device.",
          },
          {
            heading: "Close the task",
            body: "Press success, partial or failure, then record how easy it felt, the SEQ. Or skip the task.",
          },
          {
            heading: "Log from the keyboard",
            body: "A logs an action, 1 to 9 an error, H a hesitation. Z undoes the last one.",
          },
          {
            heading: "The next task waits",
            body: "On their own device, the participant answers about a task before you can close the next one.",
          },
        ],
      },
      participant: {
        title: "The participant experience",
        lead: "On their own phone or computer, with nothing to install.",
        beats: [
          {
            heading: "Join with a link",
            body: "The link opens in the browser, in English or Portuguese. If there is a consent text, the participant accepts it first.",
          },
          {
            heading: "A keypad for the numbers",
            body: "The participant taps each number while the task runs. There is also a key for a number they didn't catch.",
          },
          {
            heading: "Read the task, then answer",
            body: "The task stays on screen while it runs. When you close it, its questions appear.",
          },
          {
            heading: "Questionnaires after the session",
            body: "Choose from SUS for usability, NASA-TLX for workload and UEQ-S for the experience. The answers are scored for you.",
          },
        ],
      },
      results: {
        title: "Results and analytics",
        lead: "What you logged becomes results you can read.",
        beats: [
          {
            heading: "A session at a glance",
            body: "Totals come first, then each task with its outcome, time, actions, errors, hesitations and SEQ.",
          },
          {
            heading: "The tape of a session",
            body: "Each session has a line from start to end. Tall marks are errors, short ones hesitations.",
          },
          {
            heading: "The SUS score",
            body: "The System Usability Scale goes up to 100. The 95% interval shows how precise the average is.",
          },
          {
            heading: "All sessions together",
            body: "Analytics puts a template's completed sessions together. You see completion, task time, errors and SUS.",
          },
          {
            heading: "Agreement between 2 raters",
            body: "A second person scores the same session. Cohen's kappa shows how far you agree on completion.",
          },
          {
            heading: "Compare 2 versions",
            body: "Test both versions of a design with the same tasks. The intervals show which changes are clear.",
          },
        ],
      },
      exports: {
        title: "Exports and reporting",
        lead: "Take your results and your data with you.",
        beats: [
          {
            heading: "The PDF report",
            body: "Export Report puts the template's sessions in 1 file, with tables, charts and scores.",
          },
          {
            heading: "The raw data",
            body: "Export Data saves a CSV file per table, or everything in 1 JSON file.",
          },
          {
            heading: "Charts for your paper",
            body: "Point at a chart to save it as a PNG or SVG image.",
          },
        ],
      },
      coding: {
        title: "Participants and coding",
        lead: "Who took part, and what they told you.",
        beats: [
          {
            heading: "The participant's page",
            body: "Their details are at the top, with this study's own fields below.",
          },
          {
            heading: "A code book",
            body: "Define codes for a template, then tag its open and interview answers.",
          },
          {
            heading: "Codes by session",
            body: "The table counts each code per session, so repeated themes stand out.",
          },
        ],
      },
      orgs: {
        title: "Organizations and classrooms",
        lead: "For a research team, or a class with projects.",
        beats: [
          {
            heading: "Who sees what",
            body: "Members see all shared templates. Students see only the projects an owner gives them.",
          },
          {
            heading: "A group for each team",
            body: "Put members in groups, and give each group its own projects.",
          },
          {
            heading: "Watch a live session",
            body: "Anyone who can open the session can watch it and take notes.",
          },
        ],
      },
      inspection: {
        title: "Heuristic inspection",
        lead: "Look for problems before you test with people.",
        beats: [
          {
            heading: "Everyone inspects alone",
            body: "You see each other's findings only after you submit your own. A list read too early would shape what you look for.",
          },
          {
            heading: "Merge the findings",
            body: "People describe the same problem in different words. Tick the findings that match and agree on 1 wording.",
          },
          {
            heading: "Compare with testing",
            body: "Mark each predicted problem as hit or not observed. Not observed doesn't mean wrong, because a few sessions can miss a real problem.",
          },
          {
            heading: "Open an issue on GitHub",
            body: "Avalux prepares the text from the problem. Read it before you open GitHub, where you submit the issue yourself.",
          },
        ],
      },
      review: {
        title: "Instructor review and consent",
        lead: "Check the test first, and tell participants what happens.",
        beats: [
          {
            heading: "Approval before recruiting",
            body: "The instructor, an owner of the organization, can require approval before a team creates a join link. Changing the tasks afterwards sends the template back to draft.",
          },
          {
            heading: "Build the consent text",
            body: "Tick the standard sentences and write what your study is about. If you promise no names, anonymize the participants before you share results.",
          },
          {
            heading: "What the participant agreed to",
            body: "The session keeps the exact text the participant accepted, and when. Later changes to the template's text don't touch it.",
          },
          {
            heading: "The instructor answers a session",
            body: "Owners comment on a finished session and can give a decision. The team reads it once they submit their own reflection, shown in the next chapter.",
          },
        ],
      },
      observing: {
        title: "Observing, co-rating and reflection",
        lead: "3 ways to see what you missed.",
        beats: [
          {
            heading: "An observer takes notes",
            body: "A teammate follows along and writes down what you may not notice, such as a hint you gave. Their notes never change the session's data.",
          },
          {
            heading: "A second rater",
            body: "Someone else scores the finished session on their own. Where your scores differ, the result depends on who logged it.",
          },
          {
            heading: "Reflect while it's fresh",
            body: "The team answers 3 questions after the session. Once you submit yours, you can read your teammates' answers, and the organization's owner can read yours.",
          },
        ],
      },
      classAndModel: {
        title: "Class overview and model help",
        lead: "See every team, and let a model suggest problems.",
        beats: [
          {
            heading: "A row for each project",
            body: "You see how far each one has come, from inspection to reflection. The projects waiting for you come first.",
          },
          {
            heading: "A model can suggest problems",
            body: "It's off by default. It reads what the team wrote, such as observer notes and the moderator's corrections, and participants' answers only if the study and their consent text allow it.",
          },
          {
            heading: "You decide what to keep",
            body: "Nothing is added until you accept it. Your team can ask the model only after it writes a problem of its own.",
          },
        ],
      },
    },
  },
} as const;
