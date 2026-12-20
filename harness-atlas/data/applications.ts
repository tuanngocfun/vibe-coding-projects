export interface Application {
  slug: string;
  name: string;
  eyebrow: string;
  summary: string;
  challenge: string;
  standards: string[];
  zones: { name: string; need: string; family: string }[];
  accent: string;
}

export const applications: Application[] = [
  {
    slug: "electric-vehicles",
    name: "Electric vehicles",
    eyebrow: "400–1,000 V architectures",
    summary:
      "Coordinate thermal, electrical, EMI, and impact protection across battery, inverter, motor, and charging routes.",
    challenge:
      "High-voltage conductors coexist with sensitive communication wiring and underbody exposure. Protection must be assigned by zone rather than applied as one material everywhere.",
    standards: ["IEC 60684", "LV 214", "IEC 61196"],
    zones: [
      { name: "Battery perimeter", need: "Thermal and flame barrier", family: "Thermal" },
      { name: "Inverter signals", need: "EMI attenuation", family: "EMI" },
      { name: "Underbody HV", need: "Point-impact resistance", family: "Impact" },
    ],
    accent: "#ff6428",
  },
  {
    slug: "construction-machines",
    name: "Construction machines",
    eyebrow: "Vibration, articulation, fluids",
    summary:
      "Protect long-life machine harnesses against repeated flexion, hydraulic contamination, UV exposure, and debris.",
    challenge:
      "Routes around booms, pivots, and engine compartments experience multiple stresses at once and are difficult to service in the field.",
    standards: ["ISO 6722-1", "IEC 60684"],
    zones: [
      { name: "Boom articulation", need: "Flex and abrasion", family: "Mechanical" },
      { name: "Engine bay", need: "Heat resistance", family: "Thermal" },
      { name: "Undercarriage", need: "Impact protection", family: "Impact" },
    ],
    accent: "#e87722",
  },
  {
    slug: "railway",
    name: "Railway",
    eyebrow: "Fire, smoke, and toxicity",
    summary:
      "Specify harness protection with the correct EN 45545-2 requirement, installation location, and hazard level.",
    challenge:
      "Long carriage routes and passenger environments make flame propagation, smoke density, and toxic emissions primary design constraints.",
    standards: ["EN 45545-2 R22/R23", "IEC 60684"],
    zones: [
      { name: "Passenger body", need: "Low smoke and flame behavior", family: "Thermal" },
      { name: "Bogie routes", need: "Abrasion and impact", family: "Impact" },
      { name: "Retrofit branches", need: "Post-assembly closure", family: "Self-closing" },
    ],
    accent: "#47617b",
  },
  {
    slug: "buses-and-trucks",
    name: "Buses and trucks",
    eyebrow: "Long routes, thermal gradients",
    summary:
      "Combine production-friendly bundling with heat and fire protection across passenger and commercial vehicle platforms.",
    challenge:
      "Large vehicles create long harness trunks that cross engine, chassis, passenger, and exterior zones with different requirements.",
    standards: ["ECE R118", "FMVSS 302", "ISO 6722-1"],
    zones: [
      { name: "Engine compartment", need: "Thermal barrier", family: "Thermal" },
      { name: "Chassis trunk", need: "Abrasion and bundling", family: "Mechanical" },
      { name: "Service additions", need: "Retrofit access", family: "Self-closing" },
    ],
    accent: "#be4f2f",
  },
  {
    slug: "agriculture",
    name: "Agriculture",
    eyebrow: "UV, chemicals, seasonal duty",
    summary:
      "Design for limited service access and prolonged exposure to mud, fertilizer, pesticides, vibration, and sunlight.",
    challenge:
      "Agricultural equipment often operates through a full season before detailed service, increasing the value of durable, inspectable protection.",
    standards: ["ISO 11783", "ISO 4892-2", "IEC 60684"],
    zones: [
      { name: "Implement connection", need: "Flexible bundling", family: "Mechanical" },
      { name: "Engine and exhaust", need: "Heat resistance", family: "Thermal" },
      { name: "Exterior branches", need: "Impact and retrofit", family: "Self-closing" },
    ],
    accent: "#677447",
  },
];

export function getApplication(slug: string) {
  return applications.find((item) => item.slug === slug);
}
