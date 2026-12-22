import React from "react";
import { Chapter } from "../../components/Chapter";
import { Screenshot } from "../../components/Screenshot";
import { EventTimeline } from "../../components/ui/EventTimeline";
import { SusGauge } from "../../components/ui/SusGauge";
import { AgreementCard } from "../../components/ui/AgreementCard";
import { SHOTS } from "../../shots";

export const C5Results: React.FC = () => (
  <Chapter
    chapter="results"
    visuals={[
      <Screenshot shot={SHOTS.resultsSession} width={990} />,
      <EventTimeline width={960} delay={8} />,
      <SusGauge score={78.4} ci={6.2} size={720} delay={10} />,
      <Screenshot shot={SHOTS.resultsDashboards} width={990} />,
      <AgreementCard delay={8} width={880} />,
    ]}
  />
);
