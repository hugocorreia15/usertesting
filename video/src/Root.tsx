import "./index.css";
import { Composition, Folder } from "remotion";
import {
  FPS,
  MARKETING,
  MARKETING_DURATION,
  TUTORIAL,
  TUTORIAL_DURATION,
} from "./timeline";
import { Marketing } from "./Marketing";
import { LinkedIn, LINKEDIN_DURATION } from "./LinkedIn";
import { Tutorial } from "./Tutorial";
import { HighlightStills } from "./Checks";
import { checkFrames } from "./checks";

import { ColdOpen } from "./scenes/marketing/ColdOpen";
import { LogoReveal } from "./scenes/marketing/LogoReveal";
import { Protocols } from "./scenes/marketing/Protocols";
import { CockpitScene } from "./scenes/marketing/CockpitScene";
import { Participant } from "./scenes/marketing/Participant";
import { Instruments } from "./scenes/marketing/Instruments";
import { Analysis } from "./scenes/marketing/Analysis";
import { Classrooms } from "./scenes/marketing/Classrooms";
import { Close } from "./scenes/marketing/Close";

import { SCENES } from "./scenes/tutorial";

const HD = { fps: FPS, width: 1920, height: 1080 } as const;
/** 4:5, the tallest shape LinkedIn's feed shows whole. */
const FEED = { fps: FPS, width: 1080, height: 1350 } as const;

export const RemotionRoot: React.FC = () => {
  return (
    <>
      <Composition
        id="Marketing"
        component={Marketing}
        durationInFrames={MARKETING_DURATION}
        {...HD}
      />
      <Composition
        id="Tutorial"
        component={Tutorial}
        durationInFrames={TUTORIAL_DURATION}
        {...HD}
      />

      <Composition
        id="LinkedIn"
        component={LinkedIn}
        durationInFrames={LINKEDIN_DURATION}
        {...FEED}
      />

      <Folder name="Marketing-Scenes">
        <Composition id="M1-ColdOpen" component={ColdOpen} durationInFrames={MARKETING.coldOpen} {...HD} />
        <Composition id="M2-LogoReveal" component={LogoReveal} durationInFrames={MARKETING.logoReveal} {...HD} />
        <Composition id="M3-Protocols" component={Protocols} durationInFrames={MARKETING.protocols} {...HD} />
        <Composition id="M4-Cockpit" component={CockpitScene} durationInFrames={MARKETING.cockpit} {...HD} />
        <Composition id="M5-Participant" component={Participant} durationInFrames={MARKETING.participant} {...HD} />
        <Composition id="M6-Instruments" component={Instruments} durationInFrames={MARKETING.instruments} {...HD} />
        <Composition id="M7-Analysis" component={Analysis} durationInFrames={MARKETING.analysis} {...HD} />
        <Composition id="M8-Classrooms" component={Classrooms} durationInFrames={MARKETING.classrooms} {...HD} />
        <Composition id="M9-Close" component={Close} durationInFrames={MARKETING.close} {...HD} />
      </Folder>

      <Folder name="Tutorial-Chapters">
        {(Object.keys(TUTORIAL) as (keyof typeof TUTORIAL)[]).map((key, i) => (
          <Composition
            key={key}
            id={`T${i}-${key}`}
            component={SCENES[key]}
            durationInFrames={TUTORIAL[key]}
            {...HD}
          />
        ))}
      </Folder>

      <Folder name="Checks">
        <Composition
          id="HighlightStills"
          component={HighlightStills}
          durationInFrames={checkFrames().length}
          {...HD}
        />
      </Folder>
    </>
  );
};
