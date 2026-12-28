import type { Case } from "../world.ts";
import { memoryCases } from "./memory.ts";
import { agentCases } from "./agents.ts";
import { safetyCases } from "./safety.ts";
import { recoveryCases } from "./recovery.ts";
import { foundCases } from "./found.ts";
import { suggest } from "./suggest.ts";
import { gmailCases } from "./gmail.ts";
import { removeCases } from "./remove.ts";
import { modelCases } from "./model.ts";
import { attackCases } from "./attack.ts";
export const cases: Case[] = [
  ...memoryCases,
  ...agentCases,
  ...safetyCases,
  ...recoveryCases,
  ...foundCases,
  ...suggest,
  ...gmailCases,
  ...removeCases,
  ...modelCases,
  ...attackCases,
];
