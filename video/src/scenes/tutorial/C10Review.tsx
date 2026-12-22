import React from "react";
import { Chapter } from "../../components/Chapter";
import { ConsentBuilder, ReviewFlow } from "../../components/ui/TeachingBits";
import { EventTimeline } from "../../components/ui/EventTimeline";

export const C10Review: React.FC = () => (
  <Chapter
    chapter="review"
    visuals={[
      <ReviewFlow delay={8} />,
      <ConsentBuilder delay={8} />,
      <EventTimeline delay={8} />,
    ]}
  />
);
