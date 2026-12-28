import React from "react";
import { AbsoluteFill, useCurrentFrame } from "remotion";
import { LogoMark } from "../../components/Logo";
import { copy } from "../../copy/en";
import { theme } from "../../theme";
import { popIn, Title } from "./parts";

export const END = 120;

export const End: React.FC = () => {
  const frame = useCurrentFrame();
  return (
    <AbsoluteFill
      style={{
        backgroundColor: theme.color.lamp,
        fontFamily: theme.font.sans,
        alignItems: "center",
        justifyContent: "center",
        textAlign: "center",
      }}
    >
      <div
        style={{
          width: 300,
          height: 300,
          borderRadius: 76,
          backgroundColor: theme.color.white,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          scale: `${popIn(frame - 10)}`,
          boxShadow: "0 30px 70px rgba(120, 70, 0, 0.28)",
        }}
      >
        <LogoMark size={210} assembleAt={14} />
      </div>
      <div style={{ marginTop: 50 }}>
        <Title text={copy.brand.domain} size={190} color={theme.color.ink} delay={20} />
      </div>
      <div style={{ marginTop: 24 }}>
        <Title text={copy.linkedin.close} size={72} color={theme.color.ink} delay={32} />
      </div>
      <div style={{ marginTop: 26 }}>
        <Title text={copy.linkedin.license} size={44} color={theme.color.ink} delay={42} />
      </div>
    </AbsoluteFill>
  );
};
