import React from "react";
import { Chapter } from "../../components/Chapter";
import { ClassTable, SuggestionCard } from "../../components/ui/TeachingBits";
import { MergeDiagram } from "../../components/ui/InspectionBits";

export const C12ClassAndModel: React.FC = () => (
  <Chapter
    chapter="classAndModel"
    visuals={[
      <ClassTable delay={8} />,
      <MergeDiagram delay={8} width={900} />,
      <SuggestionCard delay={8} />,
    ]}
  />
);
