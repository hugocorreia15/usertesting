import React from "react";
import { Chapter } from "../../components/Chapter";
import { Screenshot } from "../../components/Screenshot";
import { ExportCards } from "../../components/ui/ExportCards";
import { ChartExportCard } from "../../components/ui/AnalysisBits";

export const C6Exports: React.FC = () => (
  <Chapter
    chapter="exports"
    visuals={[
      <Screenshot
        file="13-export.png"
        width={990}
        delay={8}
        from={{ x: 0.14, y: 0.06, w: 0.86 }}
        to={{ x: 0.16, y: 0.13, w: 0.79 }}
        duration={220}
        url="avalux.pt/templates/detail"
      />,
      <ExportCards delay={8} cardWidth={300} />,
      <ChartExportCard delay={8} />,
    ]}
  />
);
