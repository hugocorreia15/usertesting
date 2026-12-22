import type React from "react";
import type { TUTORIAL } from "../../timeline";
import { Intro } from "./Intro";
import { C0FindingYourWay } from "./C0FindingYourWay";
import { C1Templates } from "./C1Templates";
import { C2Sessions } from "./C2Sessions";
import { C3Live } from "./C3Live";
import { C4Participant } from "./C4Participant";
import { C5Results } from "./C5Results";
import { C6Exports } from "./C6Exports";
import { C7Coding } from "./C7Coding";
import { C8Orgs } from "./C8Orgs";
import { C9Inspection } from "./C9Inspection";
import { C10Review } from "./C10Review";
import { C11Observing } from "./C11Observing";
import { C12ClassAndModel } from "./C12ClassAndModel";
import { Outro } from "./Outro";

/** The scene that plays in each slot of the timeline. */
export const SCENES: Record<keyof typeof TUTORIAL, React.FC> = {
  intro: Intro,
  around: C0FindingYourWay,
  templates: C1Templates,
  sessions: C2Sessions,
  live: C3Live,
  participant: C4Participant,
  results: C5Results,
  exports: C6Exports,
  coding: C7Coding,
  orgs: C8Orgs,
  inspection: C9Inspection,
  review: C10Review,
  observing: C11Observing,
  classAndModel: C12ClassAndModel,
  outro: Outro,
};
