# Publishing the tutorial video

The Help page shows the walkthrough, with a jump link for each chapter. The
jump links and the sentence that says how long the video is already describe
the new cut. They go live together with the link to the new video, never
before: on the video that is linked now they land in the wrong places.

Uploading, changing who can see a video and switching the link are the owner's
steps.

## 1. Before uploading

Run the `npm` commands in `video/`, in this order.

1. `npm install`.
2. `npm run stills`, then look at every picture in `video/out/stills`.
3. Delete any earlier `video/out/avalux-tutorial.mp4`, so that an old render
   cannot be uploaded by mistake.
4. `npm run render:tutorial`. The date of `video/out/avalux-tutorial.mp4` must be
   the time of this render.
5. The owner watches that file once, from start to end, and checks that:
   - the player shows a length of 9:38, and the picture is 1920x1080;
   - it holds nothing from a real account: no real name, address or study.

## 2. Upload

The owner uploads `video/out/avalux-tutorial.mp4` to YouTube.

- **Visibility:** Unlisted.
- **Audience:** "No, it's not made for kids".
- **Under Show more, License:** "Allow embedding" stays on. Without it the Help
  page shows "Video unavailable".
- **Title:**

```
The Avalux walkthrough
```

## 3. Description

Paste it as it is. The timestamps make YouTube put chapters on the progress bar.

```
Avalux is an open source platform for moderated usability testing. It keeps test protocols you can reuse, a live cockpit for the evaluator, a screen for the participant on their own device, standard questionnaires, and the analysis and reports that follow.

This walkthrough shows the main features, one part of the app at a time. All the people, studies and numbers in it are invented.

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
7:59 Observing, co-rating and reflection
8:38 Class overview and model help

Try it at https://avalux.pt
Source code at https://github.com/hugocorreia15/usertesting
```

## 4. Check it on YouTube

Wait until YouTube has finished the HD version. Play it, and check that the
chapters show on the progress bar. Then copy the share link for the switch.

## 5. The switch

The owner makes the switch. The new jump links and the Help sentence are on the
branch `feat/walkthrough-new-look`, not on `master`, and the link joins them there.

1. On that branch, in `src/lib/tutorial-video.ts`, set `source` to the share link
   (or the bare id). In the same commit, bring the comment above it up to date:
   it still says that the link is to the older video.
2. Merge the branch into `master` and push. Pushing to `master` is what
   publishes the site, so the link, the jump links and the sentence go live
   together. Never merge the branch before `source` is set on it.
3. Open the live Help page, load the video and play it. Try the first and the
   last jump link.
4. Only after the live Help page plays the new video, set the old videos to
   Private.
5. Update the first paragraph of this file, which still says that the new link
   is to come, and the branch named in this section.

## 6. If you re-cut the video

Change `video/src/timeline.ts`, and the tests name what else must change: the jump
links, the length and the timestamps above, and the Help paragraph. Run them from
the root of the repository:

```
npx vitest run walkthrough
```

`youtubeTimestamps()` in `video/src/chapters.ts` gives the new list, and a failing
test prints it. Then render, upload as a new video and switch again: YouTube
cannot replace the file of an existing video.
