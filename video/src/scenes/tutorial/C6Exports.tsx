import React from "react";
import { Chapter } from "../../components/Chapter";
import { Screenshot } from "../../components/Screenshot";
import { EXPORTS, ExportCards } from "../../components/ui/ExportCards";
import { ChartExportCard } from "../../components/ui/AnalysisBits";
import { SHOTS } from "../../shots";

export const C6Exports: React.FC = () => (
  <Chapter
    chapter="exports"
    visuals={[
      <Screenshot shot={SHOTS.exportsReport} width={990} />,
      <ExportCards delay={8} cardWidth={360} items={EXPORTS.filter((e) => e.label !== "PDF")} />,
      <ChartExportCard delay={8} />,
    ]}
  />
);
