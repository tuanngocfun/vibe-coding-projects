/**
 * Recorded solutions for the puzzle cabinets, so the hub never has to run a
 * solver while other demos animate. Tests replay each one to a win.
 */
export const SIGN_SCRIPTS = Object.freeze({
  "loose-wire": "up right right right down down down right right",
  "open-late": "down down up up right right right right right",
  "stock-swap": "down down up right",
  "self-made": "down right right up up right up left"
});

export const QUARTER_SCRIPTS = Object.freeze({
  "moon-bridge": "down down left left left left right right right right cw up cw left left left",
  "three-roofs": "right right cw cw right up up cw up cw left left right right ccw down",
  "the-overlook": "up up cw cw down ccw left cw down down up up ccw right down",
  "brass-block": "cw cw up cw left left left up cw cw left down down up up right ride left left"
});
