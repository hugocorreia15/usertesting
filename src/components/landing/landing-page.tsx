import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { HelpVideo } from "@/components/help/help-video";
import { AppPicture } from "@/components/landing/app-picture";
import { SOURCE_URL } from "@/components/landing/public-shell";
import { TrySession } from "@/components/landing/try-session";
import { Button } from "@/components/ui/button";
import { SHAPE_PATHS, type ShapeName } from "@/components/ui/shape-icon";
import { hasTutorialVideo } from "@/lib/tutorial-video";
import { cn } from "@/lib/utils";

const PHONE = { width: 375, height: 812 };
/** As wide as the header, whose margins are outside its width. */
const wide = "mx-auto max-w-[75rem] px-4 md:px-6";
const headline = "text-balance text-4xl font-bold leading-[1.05] tracking-[-0.02em] sm:text-5xl lg:text-6xl";

/** Each step of a study in the colour that its part of the app has. */
function Step({
  ground,
  shape,
  title,
  points,
  textLast,
  children,
}: {
  ground: string;
  shape: ShapeName;
  title: string;
  points: string[];
  /** On a wide screen, the words on the right of the picture. */
  textLast?: boolean;
  children: ReactNode;
}) {
  return (
    <section className={cn("relative overflow-hidden text-white", ground)}>
      <svg
        viewBox="0 0 24 24"
        aria-hidden="true"
        className={cn("absolute -top-40 size-[44rem] text-white/[0.07]", textLast ? "-right-52" : "-left-52")}
      >
        <path d={SHAPE_PATHS[shape]} fill="currentColor" />
      </svg>
      <div className={cn(wide, "relative grid items-center gap-10 py-16 md:py-24 lg:grid-cols-[5fr_7fr] lg:gap-16", textLast && "lg:grid-cols-[7fr_5fr]")}>
        <div className={cn(textLast && "lg:order-last")}>
          <h2 className={headline}>{title}</h2>
          <ul className="mt-6 max-w-[34rem] space-y-3 text-lg leading-snug">
            {points.map((point) => (
              <li key={point}>{point}</li>
            ))}
          </ul>
        </div>
        <div className="min-w-0">{children}</div>
      </div>
    </section>
  );
}

const windowClass = "rounded-xl shadow-[0_30px_70px_rgb(10_8_40/0.4)]";
const phoneClass = "rounded-[1.75rem] border-[7px] border-[#1b1a3a] shadow-[0_30px_70px_rgb(10_8_40/0.4)]";

/** What someone without an account finds at the address of the site. */
export function LandingPage() {
  return (
    <>
      <section>
        <div className={cn(wide, "grid items-center gap-10 pb-16 pt-10 md:pb-24 md:pt-16 lg:grid-cols-[6fr_5fr] lg:gap-16")}>
          <div>
            <h1 className="text-balance text-5xl font-bold leading-[1] tracking-[-0.025em] sm:text-6xl lg:text-7xl">
              Usability testing, from start to finish.
            </h1>
            <p className="mt-6 max-w-[34rem] text-lg leading-snug text-muted-foreground sm:text-xl">
              Avalux replaces the spreadsheet, the stopwatch and the paper forms. Plan the test, watch people try your
              design, and read the results in one place.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Button asChild size="lg" className="h-12 px-6 text-base">
                <Link to="/login" search={{ mode: "signup" }}>
                  Sign up for free
                </Link>
              </Button>
              <Button
                asChild
                size="lg"
                variant="outline"
                className="h-12 px-6 text-base"
              >
                <Link to="/help">See how it works</Link>
              </Button>
            </div>
          </div>
          <TrySession />
        </div>
      </section>

      <Step
        ground="bg-[#4f46e5]"
        shape="hexagon"
        title="Plan the test once."
        points={[
          "Write the tasks, with the time and the number of actions you expect.",
          "List the mistakes to watch for. Each one becomes a button.",
          "Use the same template for every participant.",
        ]}
      >
        <AppPicture
          src="/help/03-task-editor.png"
          alt="The editor of a template: a task, its expected time and actions, and two questions to ask after it"
          crop={{ x: 270, y: 170, width: 1130, height: 570 }}
          phoneCrop={{ x: 312, y: 398, width: 640, height: 430 }}
          className={windowClass}
        />
      </Step>

      <Step
        ground="bg-[#0f766e]"
        shape="circle"
        title="Invite people with one link."
        textLast
        points={[
          "It opens on their own phone or computer, in English or Portuguese. They don't need an account.",
          "Ask a few questions first, to find the right people for the study.",
          "Avalux keeps the exact consent text each person accepted.",
        ]}
      >
        <div className="flex justify-center gap-4 sm:gap-8">
          <AppPicture
            src="/help/35-screening-mobile.png"
            alt="On a phone, a question asked before someone joins the study"
            size={PHONE}
            crop={{ x: 0, y: 60, width: 366, height: 690 }}
            className={cn(phoneClass, "w-1/2 max-w-[17rem] -rotate-3")}
          />
          <AppPicture
            src="/help/14-join-mobile.png"
            alt="On a phone, the tasks of the study and the consent text to accept"
            size={PHONE}
            crop={{ x: 0, y: 60, width: 366, height: 690 }}
            className={cn(phoneClass, "mt-10 w-1/2 max-w-[17rem] rotate-2")}
          />
        </div>
      </Step>

      <Step
        ground="bg-[#c2410c]"
        shape="circle"
        title="Run it from one screen."
        points={[
          "Time the task and log errors with one key each.",
          "Answers typed on the participant's phone show up on your screen.",
          "SUS, NASA-TLX, UEQ-S or your own questionnaire follow at the end.",
        ]}
      >
        <div className="relative sm:pb-14">
          <AppPicture
            src="/help/08-live-evaluator.png"
            alt="The evaluator's screen during a task: the timer, the actions, the errors and the answers so far"
            crop={{ x: 385, y: 66, width: 890, height: 750 }}
            phoneCrop={{ x: 392, y: 414, width: 440, height: 400 }}
            className={cn(windowClass, "sm:ml-[22%] sm:w-[78%]")}
          />
          <AppPicture
            src="/help/33-during-task-mobile.png"
            alt="The participant's phone during the same task, with a keypad for the answers"
            size={PHONE}
            crop={{ x: 0, y: 52, width: 375, height: 740 }}
            className={cn(phoneClass, "!absolute bottom-0 left-0 hidden w-[29%] sm:block")}
          />
        </div>
      </Step>

      <Step
        ground="bg-[#7c3aed]"
        shape="hexagon"
        title="Learn where it went wrong."
        textLast
        points={[
          "Every error sits at the second it happened.",
          "Compare two versions of a design, with confidence intervals.",
          "Take it all with you as PDF, CSV or JSON.",
        ]}
      >
        <div className="space-y-5">
          <AppPicture
            src="/help/06-session-detail.png"
            alt="A finished session: four of five tasks succeeded, four errors, four hesitations and a SUS of 77.5"
            crop={{ x: 250, y: 196, width: 700, height: 116 }}
            phoneCrop={{ x: 250, y: 196, width: 465, height: 116 }}
            className={windowClass}
          />
          <AppPicture
            src="/help/27-compare-versions.png"
            alt="The time of each task before and after a change of design"
            crop={{ x: 250, y: 100, width: 1190, height: 660 }}
            phoneCrop={{ x: 262, y: 405, width: 640, height: 350 }}
            className={windowClass}
          />
        </div>
      </Step>

      <Step
        ground="bg-[#1b1a3a]"
        shape="dots"
        title="Team up, or teach with it."
        points={[
          "Inspect a design alone, then merge what everyone found.",
          "Share templates and sessions with your research team.",
          "Teachers follow every group of a class from one page.",
        ]}
      >
        <AppPicture
          src="/help/23-class-overview.png"
          alt="The overview of a class: four projects, and what each one still needs"
          crop={{ x: 250, y: 60, width: 1000, height: 530 }}
          phoneCrop={{ x: 262, y: 160, width: 560, height: 360 }}
          className={windowClass}
        />
      </Step>

      {hasTutorialVideo && (
        <section className="pt-16 md:pt-24">
          <div className="mx-auto max-w-4xl px-4 md:px-6">
            <h2 className={cn(headline, "mb-8")}>Take the <span className="whitespace-nowrap">ten-minute</span> tour.</h2>
            <HelpVideo />
          </div>
        </section>
      )}

      <section>
        <div className={cn(wide, "py-16 md:py-24")}>
          <h2 className={headline}>Free and open source.</h2>
          <p className="mt-5 max-w-[38rem] text-lg leading-snug text-muted-foreground">
            Use it here, or host it on your own server. The code is under the AGPL-3.0 license.
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-3">
            <Button asChild size="lg" className="h-12 px-6 text-base">
              <Link to="/login" search={{ mode: "signup" }}>
                Sign up for free
              </Link>
            </Button>
            <a href={SOURCE_URL} target="_blank" rel="noreferrer" className="font-medium text-primary underline-offset-4 hover:underline">
              Read the source code
            </a>
          </div>
        </div>
      </section>
    </>
  );
}
