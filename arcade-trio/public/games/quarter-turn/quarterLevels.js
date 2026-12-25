/**
 * Boxes are [x, y, z, width, height, depth]. Start, lamps and door name the block
 * stood on. Lifts are [x, z, low, high]. `par` is the fewest turns possible.
 * Tests prove each building can be finished, and only by crossing an illusion.
 */
export const LEVELS = Object.freeze([
  {
    id: "two-arches", name: "Two Arches", par: 1, size: 6,
    note: "Turn the building until the paths look joined. Then they are.",
    boxes: [[2, 5, 0, 4, 1, 1], [2, 0, 0, 1, 5, 1], [5, 0, 0, 1, 5, 1], [0, 4, 1, 1, 1, 4], [0, 0, 1, 1, 4, 1], [0, 0, 4, 1, 4, 1]],
    start: [5, 5, 0], door: [0, 4, 2], lamps: [[0, 4, 4]]
  },
  {
    id: "moon-bridge", name: "Moon Bridge", par: 2, size: 6,
    note: "Light the lamp first. The door opens when every lamp burns.",
    boxes: [[5, 5, 0, 1, 1, 4], [5, 0, 0, 1, 5, 1], [5, 0, 3, 1, 5, 1], [0, 4, 1, 4, 1, 1], [0, 0, 1, 1, 4, 1], [3, 0, 1, 1, 4, 1], [1, 2, 5, 4, 1, 1], [1, 0, 5, 1, 2, 1], [4, 0, 5, 1, 2, 1]],
    start: [5, 5, 0], door: [4, 2, 5], lamps: [[0, 4, 1]]
  },
  {
    id: "three-roofs", name: "Three Roofs", par: 5, size: 6,
    note: "Distance does not count here. Only what you see.",
    boxes: [[1, 2, 4, 3, 1, 1], [1, 0, 4, 1, 2, 1], [3, 0, 4, 1, 2, 1], [2, 1, 1, 4, 1, 1], [2, 0, 1, 1, 1, 1], [5, 0, 1, 1, 1, 1], [0, 4, 1, 1, 1, 4], [0, 0, 1, 1, 4, 1], [0, 0, 4, 1, 4, 1]],
    start: [1, 2, 4], door: [0, 4, 4], lamps: [[2, 1, 1]]
  },
  {
    id: "the-overlook", name: "The Overlook", par: 5, size: 6,
    note: "A roof can hide the one behind it. Look from another side.",
    boxes: [[4, 4, 1, 1, 1, 4], [4, 0, 1, 1, 4, 1], [4, 0, 4, 1, 4, 1], [0, 2, 2, 1, 1, 3], [0, 0, 2, 1, 2, 1], [0, 0, 4, 1, 2, 1], [1, 5, 0, 4, 1, 1], [1, 0, 0, 1, 5, 1], [4, 0, 0, 1, 5, 1]],
    start: [4, 4, 4], door: [4, 5, 0], lamps: [[0, 2, 2]]
  },
  {
    id: "brass-block", name: "Brass Block", par: 5, size: 6,
    note: "Stand on the brass block to ride it.",
    boxes: [[0, 5, 0, 1, 1, 3], [0, 0, 0, 1, 5, 1], [0, 0, 2, 1, 5, 1], [2, 0, 4, 3, 1, 1], [2, 3, 2, 1, 1, 4], [2, 0, 2, 1, 3, 1], [2, 0, 5, 1, 3, 1]],
    start: [0, 5, 2], door: [2, 3, 5], lamps: [[4, 0, 4]], lifts: [[4, 1, 2, 5]]
  },
  {
    id: "back-stairs", name: "Back Stairs", par: 6, size: 6,
    note: "Two lamps now. The order is up to you.",
    boxes: [[4, 2, 1, 1, 1, 4], [4, 0, 1, 1, 2, 1], [4, 0, 4, 1, 2, 1], [2, 3, 2, 2, 1, 1], [2, 0, 2, 1, 3, 1], [5, 5, 4, 1, 1, 2], [5, 0, 5, 1, 5, 1], [0, 5, 1, 1, 1, 3], [0, 0, 1, 1, 5, 1], [0, 0, 3, 1, 5, 1]],
    start: [4, 2, 1], door: [0, 5, 3], lamps: [[2, 3, 2], [5, 5, 5]]
  },
  {
    id: "night-shift", name: "Night Shift", par: 5, size: 6,
    note: "The lift is a path too, high or low.",
    boxes: [[1, 0, 4, 4, 1, 1], [0, 5, 0, 3, 1, 1], [0, 0, 0, 1, 5, 1], [2, 0, 0, 1, 5, 1], [4, 0, 0, 1, 1, 2], [1, 2, 2, 1, 1, 2], [1, 0, 3, 1, 2, 1]],
    start: [4, 0, 4], door: [1, 2, 3], lamps: [[0, 5, 0], [4, 0, 1]], lifts: [[3, 2, 1, 4]]
  },
  {
    id: "last-quarter", name: "Last Quarter", par: 9, size: 6,
    note: "Three lamps, then home. One path runs behind a wall.",
    boxes: [[1, 4, 5, 4, 1, 1], [1, 0, 5, 1, 4, 1], [4, 0, 5, 1, 4, 1], [2, 5, 0, 1, 1, 2], [2, 0, 1, 1, 5, 1], [3, 2, 2, 3, 1, 1], [3, 0, 2, 1, 2, 1], [5, 0, 2, 1, 2, 1], [2, 1, 3, 1, 1, 2], [2, 0, 3, 1, 1, 1], [0, 4, 1, 1, 1, 4], [0, 0, 1, 1, 4, 1], [0, 0, 4, 1, 4, 1]],
    start: [4, 4, 5], door: [0, 4, 1], lamps: [[2, 5, 0], [5, 2, 2], [2, 1, 3]]
  }
]);
