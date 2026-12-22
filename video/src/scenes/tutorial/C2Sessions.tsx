import React from "react";
import { Chapter } from "../../components/Chapter";
import { Screenshot } from "../../components/Screenshot";
import { InviteCard } from "../../components/ui/SessionBits";
import { TaskOrderDiagram } from "../../components/ui/TaskOrderDiagram";
import { SHOTS } from "../../shots";

export const C2Sessions: React.FC = () => (
  <Chapter
    chapter="sessions"
    visuals={[
      <Screenshot shot={SHOTS.sessionsNew} width={990} />,
      <InviteCard delay={8} />,
      <TaskOrderDiagram delay={8} width={940} />,
    ]}
  />
);
