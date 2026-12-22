import React from "react";
import { Chapter } from "../../components/Chapter";
import { Screenshot } from "../../components/Screenshot";
import { Cockpit } from "../../components/ui/Cockpit";
import {
  GatingDiagram,
  SeqScale,
  ShortcutLegend,
} from "../../components/ui/SessionBits";
import { DEMO } from "../../demo";
import { SHOTS } from "../../shots";

/** Shared cockpit state, so each beat looks like the same running session. */
const cockpit = (
  highlight: Parameters<typeof Cockpit>[0]["highlight"],
  show: Parameters<typeof Cockpit>[0]["show"],
  width: number,
) => (
  <Cockpit
    width={width}
    show={show}
    delay={6}
    timerStart={10}
    timerRate={3.4}
    actionsAt={[25, 45, 70, 100, 132, 168]}
    errorsAt={[
      { frame: 55, code: DEMO.errorTypes[1].code },
      { frame: 140, code: DEMO.errorTypes[0].code },
    ]}
    hesitationsAt={[38, 118]}
    highlight={highlight}
  />
);

export const C3Live: React.FC = () => (
  <Chapter
    chapter="live"
    visuals={[
      <Screenshot shot={SHOTS.liveTimer} width={990} />,
      cockpit("actions", ["task", "meters"], 1000),
      cockpit("errors", ["meters", "logs"], 1000),
      <Screenshot shot={SHOTS.liveAnswers} width={990} />,
      <SeqScale delay={8} />,
      <ShortcutLegend delay={8} />,
      <GatingDiagram delay={8} />,
    ]}
  />
);
