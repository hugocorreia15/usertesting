import React from "react";
import { Chapter } from "../../components/Chapter";
import { Screenshot } from "../../components/Screenshot";
import { ObserverCard } from "../../components/ui/AnalysisBits";
import { ReflectionCard } from "../../components/ui/TeachingBits";
import { SHOTS } from "../../shots";

export const C11Observing: React.FC = () => (
  <Chapter
    chapter="observing"
    visuals={[
      <ObserverCard delay={8} />,
      <Screenshot shot={SHOTS.observingCorate} width={990} />,
      <ReflectionCard delay={8} />,
    ]}
  />
);
