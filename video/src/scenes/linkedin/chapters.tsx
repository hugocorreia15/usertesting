import React from "react";
import { useCurrentFrame } from "remotion";
import { EventTimeline } from "../../components/ui/EventTimeline";
import { EXPORTS, FileGlyph } from "../../components/ui/ExportCards";
import { SusGauge } from "../../components/ui/SusGauge";
import { copy } from "../../copy/en";
import { DEMO } from "../../demo";
import { theme } from "../../theme";
import { CloseUp, INNER, PhoneTake, Pill, popIn, Swing } from "./parts";

const c = copy.linkedin;

/** One headline and what is seen under it. The box it is drawn in starts under the headline. */
export type Beat = { title: string; frames: number; view: React.ReactNode };
export type Chapter = { color: string; shape: "circle" | "hexagon"; from: [number, number]; beats: Beat[] };

/** Height of the box under the headline. */
export const VIEW = 860;

const Middle: React.FC<{ children: React.ReactNode; left: number; top?: number }> = ({ children, left, top = 0 }) => (
  <div style={{ position: "absolute", left, top }}>{children}</div>
);

const Join: React.FC = () => (
  <>
    <Swing style={{ position: "absolute", left: 40, top: 0 }}>
      <PhoneTake take="05-join" height={850} from={10} rate={1.1} />
    </Swing>
    {c.joinPills.map((pill, i) => (
      <Middle key={pill} left={[520, 490, 530, 510][i]} top={110 + i * 168}>
        <Pill at={[16, 34, 58, 100][i]} color={theme.part.participants.ink} size={58} tilt={[-3, 2, -2, 3][i]}>
          {pill}
        </Pill>
      </Middle>
    ))}
  </>
);

/** When the number typed on the phone shows up on the page of the take behind it. */
const ARRIVES = 98;

const Answers: React.FC = () => (
  <>
    <Swing>
      <CloseUp
        take="06-live"
        from={284}
        height={800}
        looks={[
          { at: 0, x: 380, y: 0, zoom: 1.24 },
        ]}
      />
    </Swing>
    <Swing delay={8} turn={14} style={{ position: "absolute", left: 50, top: 262 }}>
      <PhoneTake take="07-phone-task" height={640} />
    </Swing>
    <Middle left={420} top={560}>
      <Pill at={ARRIVES} color={theme.color.white} ground={theme.color.ink} size={68} tilt={-4}>
        {c.answer}
      </Pill>
    </Middle>
  </>
);

const Questionnaires: React.FC = () => (
  <>
    <Swing turn={12} style={{ position: "absolute", right: 40, top: 0 }}>
      <PhoneTake take="08-phone-sus" height={850} from={12} rate={1.25} />
    </Swing>
    {c.questionnairePills.map((pill, i) => (
      <Middle key={pill} left={[90, 0, 70, 10][i]} top={90 + i * 170}>
        <Pill at={24 + i * 13} color={theme.part.sessions.ink} size={62} tilt={[-4, 2, -2, 3][i]}>
          {pill}
        </Pill>
      </Middle>
    ))}
  </>
);

const PANEL: React.CSSProperties = {
  backgroundColor: theme.color.white,
  color: theme.color.ink,
  borderRadius: 34,
  boxShadow: "0 50px 110px rgba(10, 8, 40, 0.42)",
};
const STRIP = { zoom: 1.42, padding: 46 };

const Results: React.FC = () => (
  <div style={{ display: "flex", flexDirection: "column", gap: 26 }}>
    <Swing style={{ ...PANEL, padding: STRIP.padding, height: 440 }}>
      <div style={{ scale: `${STRIP.zoom}`, transformOrigin: "top left" }}>
        <EventTimeline delay={16} width={(INNER - 2 * STRIP.padding) / STRIP.zoom} />
      </div>
    </Swing>
    <Swing delay={10} turn={12} style={{ ...PANEL, height: 394, paddingTop: 22, display: "flex", justifyContent: "center" }}>
      <SusGauge score={DEMO.sus.score} ci={DEMO.sus.margin} size={530} delay={26} />
    </Swing>
  </div>
);

const Exports: React.FC = () => {
  const frame = useCurrentFrame();
  return (
    <>
      {EXPORTS.map((item, i) => {
        const come = popIn(frame - 6 - i * 7, 12);
        return (
          <div
            key={item.label}
            style={{
              ...PANEL,
              position: "absolute",
              left: [-25, 305, 635][i],
              top: [90, 260, 120][i],
              width: 330,
              padding: "60px 0 54px",
              textAlign: "center",
              fontSize: 50,
              fontWeight: 800,
              zIndex: i === 1 ? 1 : 0,
              rotate: `${[-7, 2, 8][i] * come + Math.sin(frame / 25 + i) * 1.5}deg`,
              translate: `0px ${(1 - come) * 900}px`,
            }}
          >
            <FileGlyph label={item.label} color={item.color} size={215} />
            <div style={{ marginTop: 26 }}>{item.title}</div>
          </div>
        );
      })}
    </>
  );
};

const film = (props: React.ComponentProps<typeof CloseUp>, turn = -12) => (
  <Swing turn={turn}>
    <CloseUp {...props} />
  </Swing>
);

/** The music has 120 beats a minute, so lengths are in half bars of 30 frames for the cuts to fall on it. */
export const CHAPTERS: Chapter[] = [
  {
    color: theme.part.templates.strong,
    shape: "hexagon",
    from: [540, 700],
    beats: [
      {
        title: c.tasks,
        frames: 90,
        view: film({
          take: "02-tasks",
          from: 52,
          height: 800,
          looks: [
            { at: 0, x: 380, y: 330, zoom: 1.24 },
            { at: 26, x: 380, y: 330, zoom: 1.24 },
            { at: 58, x: 372, y: 300, zoom: 1.55 },
          ],
        }),
      },
      {
        title: c.errors,
        frames: 120,
        view: film(
          {
            take: "03-errors",
            from: 14,
            rate: 1.3,
            height: 660,
            looks: [
              { at: 0, x: 380, y: 545, zoom: 1.24 },
              { at: 22, x: 380, y: 545, zoom: 1.24 },
              { at: 52, x: 300, y: 515, zoom: 1.62 },
            ],
          },
          12,
        ),
      },
    ],
  },
  {
    color: theme.part.participants.strong,
    shape: "circle",
    from: [300, 1000],
    beats: [{ title: c.join, frames: 150, view: <Join /> }],
  },
  {
    color: theme.part.sessions.strong,
    shape: "circle",
    from: [800, 900],
    beats: [
      {
        title: c.live,
        frames: 180,
        view: film({
          take: "06-live",
          from: 22,
          rate: 1.38,
          height: 830,
          looks: [
            { at: 0, x: 380, y: 260, zoom: 1.24 },
            { at: 74, x: 380, y: 260, zoom: 1.24 },
            { at: 100, x: 380, y: 545, zoom: 1.34 },
          ],
        }),
      },
      { title: c.answers, frames: 150, view: <Answers /> },
      { title: c.questionnaire, frames: 120, view: <Questionnaires /> },
    ],
  },
  {
    color: theme.part.analytics.strong,
    shape: "hexagon",
    from: [540, 1000],
    beats: [
      { title: c.results, frames: 150, view: <Results /> },
      {
        title: c.analytics,
        frames: 90,
        view: film({ take: "10-analytics", from: 40, rate: 1.2, height: 830, looks: [{ at: 0, x: 380, y: 420, zoom: 1.24 }] }),
      },
      {
        title: c.compare,
        frames: 120,
        view: film(
              {
                take: "11-compare",
                from: 62,
                rate: 0.86,
                height: 830,
                looks: [
                  { at: 0, x: 380, y: 420, zoom: 1.24 },
                  { at: 52, x: 380, y: 420, zoom: 1.24 },
                  { at: 74, x: 392, y: 560, zoom: 1.3 },
                ],
              },
              12,
        ),
      },
      {
        title: c.coding,
        frames: 90,
        view: film({
          take: "12-coding",
          from: 24,
          height: 780,
          looks: [
            { at: 0, x: 380, y: 430, zoom: 1.24 },
            { at: 30, x: 380, y: 430, zoom: 1.24 },
            { at: 56, x: 372, y: 540, zoom: 1.36 },
          ],
        }),
      },
      { title: c.exports, frames: 90, view: <Exports /> },
    ],
  },
  {
    color: theme.color.ink,
    shape: "circle",
    from: [540, 900],
    beats: [
      {
        title: c.inspection,
        frames: 90,
        view: film({
          take: "13-inspection",
          from: 26,
          rate: 1.15,
          height: 830,
          looks: [
            { at: 0, x: 380, y: 400, zoom: 1.24 },
            { at: 44, x: 380, y: 400, zoom: 1.24 },
            { at: 72, x: 372, y: 520, zoom: 1.32 },
          ],
        }),
      },
      {
        title: c.classes,
        frames: 120,
        view: film(
          {
            take: "14-class",
            from: 14,
            height: 830,
            looks: [
              { at: 0, x: 380, y: 340, zoom: 1.24 },
              { at: 30, x: 380, y: 340, zoom: 1.24 },
              { at: 60, x: 370, y: 450, zoom: 1.36 },
            ],
          },
          12,
        ),
      },
    ],
  },
];

export const framesOf = (chapter: Chapter) => chapter.beats.reduce((sum, beat) => sum + beat.frames, 0);
