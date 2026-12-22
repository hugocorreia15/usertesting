import React from "react";
import { Chapter } from "../../components/Chapter";
import { Screenshot } from "../../components/Screenshot";
import {
  InspectionStats,
  MergeDiagram,
  SynthesisCard,
} from "../../components/ui/InspectionBits";
import { SHOTS } from "../../shots";

export const C9Inspection: React.FC = () => (
  <Chapter
    chapter="inspection"
    visuals={[
      <InspectionStats delay={8} />,
      <MergeDiagram delay={8} />,
      <SynthesisCard delay={8} />,
      <Screenshot shot={SHOTS.inspectionIssue} width={990} />,
    ]}
  />
);
