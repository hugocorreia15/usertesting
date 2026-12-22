import React from "react";
import { Chapter } from "../../components/Chapter";
import {
  InspectionStats,
  MergeDiagram,
  SynthesisCard,
} from "../../components/ui/InspectionBits";

export const C9Inspection: React.FC = () => (
  <Chapter
    chapter="inspection"
    visuals={[
      <InspectionStats delay={8} />,
      <MergeDiagram delay={8} />,
      <SynthesisCard delay={8} />,
    ]}
  />
);
