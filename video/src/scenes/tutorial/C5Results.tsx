import React from "react";
import { Chapter } from "../../components/Chapter";
import { Screenshot } from "../../components/Screenshot";
import { SusGauge } from "../../components/ui/SusGauge";
import { AgreementCard } from "../../components/ui/AgreementCard";
import { DEMO } from "../../demo";
import { SHOTS } from "../../shots";

export const C5Results: React.FC = () => (
  <Chapter
    chapter="results"
    visuals={[
      <Screenshot shot={SHOTS.resultsSession} width={990} />,
      <Screenshot shot={SHOTS.resultsTape} width={990} />,
      <SusGauge score={DEMO.sus.score} ci={DEMO.sus.margin} size={720} delay={10} />,
      <Screenshot shot={SHOTS.resultsDashboards} width={990} />,
      <AgreementCard delay={8} width={880} />,
      <Screenshot shot={SHOTS.resultsCompare} width={990} />,
    ]}
  />
);
