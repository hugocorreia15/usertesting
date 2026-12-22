import React from "react";
import { Chapter } from "../../components/Chapter";
import { ConsentBuilder, ReviewFlow } from "../../components/ui/TeachingBits";
import { Screenshot } from "../../components/Screenshot";
import { SHOTS } from "../../shots";

export const C10Review: React.FC = () => (
  <Chapter
    chapter="review"
    visuals={[
      <ReviewFlow delay={8} />,
      <ConsentBuilder delay={8} />,
      <Screenshot shot={SHOTS.reviewRecord} width={990} />,
      <Screenshot shot={SHOTS.reviewAnswer} width={990} />,
    ]}
  />
);
