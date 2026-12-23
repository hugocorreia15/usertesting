import React from "react";
import { Chapter } from "../../components/Chapter";
import { Screenshot } from "../../components/Screenshot";
import { LampReveal } from "../../components/ui/LampReveal";
import { PageColours } from "../../components/ui/PageColours";
import { LAMP_REVEAL_AT, SHOTS } from "../../shots";

export const C0FindingYourWay: React.FC = () => (
  <Chapter
    chapter="around"
    visuals={[
      <Screenshot shot={SHOTS.aroundResume} width={990} />,
      <PageColours
        pages={[
          { part: "templates", shot: SHOTS.aroundTemplates },
          { part: "sessions", shot: SHOTS.aroundSessions },
          { part: "participants", shot: SHOTS.aroundParticipants },
          { part: "analytics", shot: SHOTS.aroundAnalytics },
        ]}
      />,
      <LampReveal shot={SHOTS.aroundLamp} width={990} revealAt={LAMP_REVEAL_AT} />,
    ]}
  />
);
