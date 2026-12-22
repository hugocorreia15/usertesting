import React from "react";
import type { Part } from "../../chapters";
import type { ShotSpec } from "../../shots";
import { theme } from "../../theme";
import { Chip } from "../Card";
import { Screenshot } from "../Screenshot";

type ColouredPart = Exclude<Part, "neutral">;

/** As the sidebar names them. */
const NAMES: Record<ColouredPart, string> = {
  templates: "Templates",
  sessions: "Sessions",
  participants: "Participants",
  analytics: "Analytics",
};

/** Pages of the app side by side, each under the name and in the colour of its part. */
export const PageColours: React.FC<{ pages: { part: ColouredPart; shot: ShotSpec }[] }> = ({ pages }) => (
  <div style={{ display: "grid", gridTemplateColumns: "440px 440px", columnGap: 56, rowGap: 28 }}>
    {pages.map(({ part, shot }) => (
      <div key={part} style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 10 }}>
        <Chip delay={shot.delay} size={24} color={theme.color.white} background={theme.part[part].strong}>
          {NAMES[part]}
        </Chip>
        <Screenshot shot={shot} width={440} name={NAMES[part]} />
      </div>
    ))}
  </div>
);
