import React from "react";
import { Chapter } from "../../components/Chapter";
import { Screenshot } from "../../components/Screenshot";
import { CodeBook } from "../../components/ui/AnalysisBits";
import { CodeMatrix } from "../../components/ui/CodeMatrix";

export const C7Coding: React.FC = () => (
  <Chapter
    chapter="coding"
    visuals={[
      <Screenshot
        file="12-participant-detail.png"
        width={990}
        delay={8}
        from={{ x: 0.14, y: 0.05, w: 0.86 }}
        to={{ x: 0.16, y: 0.12, w: 0.79 }}
        duration={220}
        url="avalux.pt/participants"
      />,
      <CodeBook delay={8} />,
      <CodeMatrix delay={8} cell={84} />,
    ]}
  />
);
