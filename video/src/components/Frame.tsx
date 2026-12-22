import React, { createContext, useContext } from "react";
import { AbsoluteFill } from "remotion";
import type { Part } from "../chapters";
import { theme } from "../theme";
import { Motif } from "./Motif";

/** The part of the app the scene around a component is about. */
export const PartContext = createContext<Part>("neutral");

/** The colours of the page being drawn. */
export const usePart = () => theme.part[useContext(PartContext)];

/** The ground every scene sits on: brand background, drifting motif, soft vignette. */
export const Frame: React.FC<{
  children: React.ReactNode;
  name?: string;
  seed?: string;
  motif?: boolean;
  background?: string;
  part?: Part;
}> = ({ children, name = "Frame", seed, motif = true, background, part = "neutral" }) => {
  return (
    <AbsoluteFill
      name={name}
      style={{
        backgroundColor: background ?? theme.color.ground,
        fontFamily: theme.font.sans,
        color: theme.color.ink,
      }}
    >
      {motif ? <Motif seed={seed} part={part} /> : null}
      <AbsoluteFill
        style={{
          background:
            "radial-gradient(120% 80% at 50% 40%, rgba(255,255,255,0) 40%, rgba(27,26,58,0.055) 100%)",
        }}
      />
      <PartContext.Provider value={part}>{children}</PartContext.Provider>
    </AbsoluteFill>
  );
};
