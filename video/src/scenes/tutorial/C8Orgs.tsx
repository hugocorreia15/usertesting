import React from "react";
import { Chapter } from "../../components/Chapter";
import { OrgDiagram } from "../../components/ui/OrgDiagram";
import { RoleCards, WatchCard } from "../../components/ui/AnalysisBits";

export const C8Orgs: React.FC = () => (
  <Chapter
    chapter="orgs"
    visuals={[
      <RoleCards delay={8} />,
      <OrgDiagram delay={8} width={980} />,
      <WatchCard delay={8} />,
    ]}
  />
);
