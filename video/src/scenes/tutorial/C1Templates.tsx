import React from "react";
import { Chapter } from "../../components/Chapter";
import { Screenshot } from "../../components/Screenshot";
import { TemplateCard } from "../../components/ui/TemplateCard";
import { QuestionTypes } from "../../components/ui/SessionBits";
import { DEMO } from "../../demo";
import { SHOTS } from "../../shots";

export const C1Templates: React.FC = () => (
  <Chapter
    chapter="templates"
    visuals={[
      <Screenshot shot={SHOTS.templatesTask} width={990} />,
      <TemplateCard
        width={940}
        delay={8}
        tasks={DEMO.templateCard.tasks.map((t, i) => ({ ...t, n: i + 1 }))}
      />,
      <Screenshot shot={SHOTS.templatesErrors} width={990} />,
      <QuestionTypes delay={8} />,
      <Screenshot shot={SHOTS.templatesFields} width={990} />,
    ]}
  />
);
