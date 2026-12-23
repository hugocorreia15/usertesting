# Publishing the tutorial video

The Help page shows the walkthrough, with a jump link for each chapter. The
jump links and the sentence that says how long the video is already describe
the new cut. They go live together with the link to the new video, never
before: on the video that is linked now they land in the wrong places.

Uploading, changing who can see a video and switching the link are the owner's
steps.

## 1. Before uploading

Render the video with `npm run render:tutorial` in `video/`. Then check all of
this (`npm` commands run in `video/`):

- The stills of this same code have been looked at (`npm run stills`, then
  every picture in `video/out/stills`).
- The owner has watched `video/out/avalux-tutorial.mp4` once, from start to end.
- The player shows the length the timeline gives (`TUTORIAL_DURATION` divided
  by `FPS`, about nine minutes) and a 1920x1080 picture.
- It holds nothing from a real account: no real name, address or study.

## 2. Upload

The owner uploads `video/out/avalux-tutorial.mp4` to YouTube.

- **Visibility:** Unlisted.
- **Audience:** "No, it's not made for kids".
- **Under Show more, License:** "Allow embedding" stays on. Without it the Help
  page shows "Video unavailable".
- **Title:**

```
The complete Avalux walkthrough
```

## 3. Description

Paste it as it is. The timestamps make YouTube put chapters on the progress bar.

```
Avalux is an open source platform for moderated usability testing. It keeps test protocols you can reuse, a live cockpit for the evaluator, a screen for the participant on their own device, standard questionnaires, and the analysis and reports that follow.

This walkthrough shows every feature in the order you will use it. All the people, studies and numbers in it are invented.

0:00 Introduction
0:14 Finding your way around
0:49 Templates
1:38 Sessions
2:18 Running a live session
3:22 The participant experience
4:07 Results and analytics
5:01 Exports and reporting
5:26 Participants and coding
5:50 Organizations and classrooms
6:15 Heuristic inspection
7:04 Instructor review and consent
7:54 Observing, co-rating and reflection
8:33 Class overview and model help

Try it at https://avalux.pt
Source code at https://github.com/hugocorreia15/usertesting
```

## 4. Check it on YouTube

Wait until YouTube has finished the HD version. Play it, and check that the
chapters show on the progress bar. Then send the share link to whoever makes
the switch.

## 5. The switch

1. In `src/lib/tutorial-video.ts`, set `source` to the share link (or the bare
   id). In the same commit, bring the two comments there up to date: they still
   say that the new video is to be uploaded.
2. Publish that together with the jump links and the Help sentence, in one
   release. None of the three goes live without the other two.
3. Open the live Help page, load the video and play it. Try the first and the
   last jump link.
4. Only after the live Help page plays the new video, set the old videos to
   Private.

## 6. If you re-cut the video

Change `video/src/timeline.ts`, and the tests name what else must change: the jump
links, the timestamps above and the Help paragraph. Run them from the root of
the repository:

```
npx vitest run src/lib/__tests__/walkthrough-timing.test.ts
```

`youtubeTimestamps()` in `video/src/chapters.ts` gives the new list, and a failing
test prints it. Then render, upload as a new video and switch again: YouTube
cannot replace the file of an existing video.
