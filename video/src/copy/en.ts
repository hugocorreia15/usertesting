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

  tutorial: {
    intro: {
      title: "The complete walkthrough",
      sub: "The main features, in the order you use them.",
    },
    outro: {
      title: "Read more in the app",
      sub: "Open Help in the sidebar and read at your own pace.",
    },
    chapters: {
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
            body: "Ask what this study needs to know, such as the participant's phone. The answers stay on their page.",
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
            heading: "Close the task",
            body: "Press success, partial or failure, then record how easy it felt, the SEQ. Or skip the task.",
          },
          {
            heading: "Log from the keyboard",
            body: "A logs an action, 1 to 9 an error, H a hesitation. Z undoes the last one.",
          },
          {
            heading: "The next task waits",
            body: "You can't close it until the participant answers the questions about the previous one.",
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
            heading: "Read the task, then answer",
            body: "The task stays on screen while it runs. When you close it, its questions appear.",
          },
          {
            heading: "Questionnaires after the session",
            body: "Choose from SUS for usability, NASA-TLX for effort and UEQ-S for the experience. The answers are scored for you.",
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
            heading: "When each thing happened",
            body: "Each task has a line with its errors and hesitations, placed at the moment they happened.",
          },
          {
            heading: "The SUS score",
            body: "The System Usability Scale goes up to 100. The 95% interval shows how sure the average is.",
          },
          {
            heading: "All sessions together",
            body: "Analytics joins a template's completed sessions. You see completion, task time, errors and SUS.",
          },
          {
            heading: "Agreement between 2 raters",
            body: "A second person scores the same session. Cohen's kappa shows how far you agree on completion.",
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
            body: "Nobody sees your findings until you submit them, and you don't see theirs. A list read too early would shape what you look for.",
          },
          {
            heading: "Merge the findings",
            body: "People describe the same problem in different words. Tick the findings that match and agree on 1 wording.",
          },
          {
            heading: "Compare with testing",
            body: "Mark each predicted problem as hit or not observed. Not observed doesn't mean wrong, because a few sessions can miss a real problem.",
          },
        ],
      },
      review: {
        title: "Instructor review and consent",
        lead: "Check the test first, and tell participants what happens.",
        beats: [
          {
            heading: "Approval before recruiting",
            body: "An owner can require approval before a team creates a join link. Changing the tasks afterwards sends the template back to draft.",
          },
          {
            heading: "Build the consent text",
            body: "Tick the standard sentences and write what your study is about. Beside them is the text a participant will read.",
          },
          {
            heading: "What the participant agreed to",
            body: "The session keeps the exact text the participant accepted, and when. Later changes to the template's text don't touch it.",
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
            body: "Someone else scores the finished session on their own. Where you differ, the score depends on who logged it.",
          },
          {
            heading: "Reflect while it's fresh",
            body: "The team answers 3 questions after the session. You read your teammates' answers only after you submit yours.",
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
            body: "It groups what several sessions have in common. It's off by default, and your team must write a problem of its own first.",
          },
          {
            heading: "You decide what to keep",
            body: "Nothing is added until you accept it. What you accept is marked as assisted, so everyone can tell it from your own work.",
          },
        ],
      },
    },
  },
} as const;
