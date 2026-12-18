// Single source of truth for the AuxDuel identity block.
// Every UI string for name, tagline, track and pitch is read from auxduel.config.json,
// so the README, the CKBoost form and the app can never drift apart.
import config from "../../auxduel.config.json";

export const identity = {
  name: config.name,
  tagline: config.tagline,
  track: config.track,
  pitch: config.pitch,
  fiberVersion: config.fiber_version,
  network: config.network,
  defaultMode: config.default_mode,
} as const;

export type Identity = typeof identity;
