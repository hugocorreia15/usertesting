import React from "react";
import { Chapter } from "../../components/Chapter";
import { Screenshot } from "../../components/Screenshot";
import { EventTimeline } from "../../components/ui/EventTimeline";
import { SusGauge } from "../../components/ui/SusGauge";
import { AgreementCard } from "../../components/ui/AgreementCard";

export const C5Results: React.FC = () => (
  <Chapter
    chapter="results"
    visuals={[
      <Screenshot
        file="06-session-detail.png"
        width={990}
        delay={8}
        from={{ x: 0.14, y: 0.05, w: 0.86 }}
        to={{ x: 0.17, y: 0.14, w: 0.78 }}
        duration={250}
        url="avalux.pt/sessions/detail"
      />,
      <EventTimeline width={960} delay={8} />,
      <SusGauge score={78.4} ci={6.2} size={720} delay={10} />,
      <Screenshot
        file="10-analytics-time.png"
        width={990}
        delay={8}
        from={{ x: 0.14, y: 0.08, w: 0.86 }}
        to={{ x: 0.16, y: 0.16, w: 0.78 }}
        duration={250}
        url="avalux.pt/analytics"
      />,
      <AgreementCard delay={8} width={880} />,
    ]}
  />
);
