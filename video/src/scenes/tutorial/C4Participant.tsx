import React from "react";
import { Chapter } from "../../components/Chapter";
import { PhoneFrame } from "../../components/PhoneFrame";
import { Card, Chip } from "../../components/Card";
import { theme } from "../../theme";

const WithLangToggle: React.FC<{ file: string }> = ({ file }) => (
  <div style={{ display: "flex", alignItems: "center", gap: 60 }}>
    <PhoneFrame file={file} height={700} delay={8} />
    <Card delay={34} name="Language" style={{ padding: 32, width: 250 }}>
      <div
        style={{
          fontSize: 22,
          fontWeight: 700,
          letterSpacing: 2,
          textTransform: "uppercase",
          color: theme.color.inkMuted,
          marginBottom: 20,
        }}
      >
        Language
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <Chip delay={46} size={26}>
          English
        </Chip>
        <Chip
          delay={58}
          size={26}
          background={theme.part.participants.soft}
          color={theme.part.participants.strong}
        >
          Português
        </Chip>
      </div>
    </Card>
  </div>
);

export const C4Participant: React.FC = () => (
  <Chapter
    chapter="participant"
    visuals={[
      <WithLangToggle file="14-join-mobile.png" />,
      <PhoneFrame file="15-participant-questions-mobile.png" height={720} delay={8} />,
      <PhoneFrame file="16-participant-sus-mobile.png" height={720} delay={8} />,
    ]}
  />
);
