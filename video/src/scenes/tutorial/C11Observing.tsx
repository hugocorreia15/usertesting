import React from "react";
import { Chapter } from "../../components/Chapter";
import { ObserverCard } from "../../components/ui/AnalysisBits";
import { AgreementCard } from "../../components/ui/AgreementCard";
import { ReflectionCard } from "../../components/ui/TeachingBits";

export const C11Observing: React.FC = () => (
  <Chapter
    chapter="observing"
    visuals={[
      <ObserverCard delay={8} />,
      <AgreementCard delay={8} />,
      <ReflectionCard delay={8} />,
    ]}
  />
);
