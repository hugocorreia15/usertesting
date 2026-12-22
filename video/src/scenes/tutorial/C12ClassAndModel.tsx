import React from "react";
import { Chapter } from "../../components/Chapter";
import { ClassTable, SuggestionCard } from "../../components/ui/TeachingBits";
import { Screenshot } from "../../components/Screenshot";
import { SHOTS } from "../../shots";

export const C12ClassAndModel: React.FC = () => (
  <Chapter
    chapter="classAndModel"
    visuals={[
      <ClassTable delay={8} />,
      <Screenshot shot={SHOTS.classModel} width={990} />,
      <SuggestionCard delay={8} />,
    ]}
  />
);
