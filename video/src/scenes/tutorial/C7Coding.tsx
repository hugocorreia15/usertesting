import React from "react";
import { Chapter } from "../../components/Chapter";
import { Screenshot } from "../../components/Screenshot";
import { CodeBook } from "../../components/ui/AnalysisBits";
import { CodeMatrix } from "../../components/ui/CodeMatrix";
import { SHOTS } from "../../shots";

export const C7Coding: React.FC = () => (
  <Chapter
    chapter="coding"
    visuals={[
      <Screenshot shot={SHOTS.codingRecord} width={990} />,
      <CodeBook delay={8} />,
      <CodeMatrix delay={8} cell={84} />,
    ]}
  />
);
