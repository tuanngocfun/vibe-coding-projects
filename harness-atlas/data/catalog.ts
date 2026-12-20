export type ProductFamily =
  | "Mechanical"
  | "Thermal"
  | "Self-closing"
  | "Impact"
  | "EMI";

export type ProductVisual =
  | "braid"
  | "thermal"
  | "closure"
  | "impact"
  | "emi";

export interface SourceRecord {
  id: string;
  title: string;
  publisher: string;
  url: string;
  accessed: string;
  note: string;
}

export interface Product {
  slug: string;
  name: string;
  family: ProductFamily;
  tagline: string;
  material: string;
  temperature: string;
  minTemp: number;
  maxTemp: number;
  expansion: string;
  protection: string[];
  standards: string[];
  applications: string[];
  summary: string;
  highlights: string[];
  visual: ProductVisual;
  sourceIds: string[];
  featured?: boolean;
}

export const sources: SourceRecord[] = [
  {
    id: "relats-ps",
    title: "Periflex PS product page",
    publisher: "Relats",
    url: "https://relats.com/product/periflex-ps-2/",
    accessed: "2026-06-06",
    note: "Manufacturer product page used for material, temperature, expansion, and standards references.",
  },
  {
    id: "relats-overview",
    title: "Top Tier product overview",
    publisher: "Relats",
    url: "https://toptier.relats.com/overview/",
    accessed: "2026-06-06",
    note: "Manufacturer product-family overview.",
  },
  {
    id: "periflex-nsg-pdf",
    title: "Periflex NSG technical data sheet",
    publisher: "Relats / PZK",
    url: "https://www.pzk.cz/media/upload/Shared/braided-sleevings-tubes-industrial/periflex-nsg.pdf",
    accessed: "2026-06-06",
    note: "Technical data sheet reference for NSG properties.",
  },
  {
    id: "plas8-pdf",
    title: "PLAS8 technical data sheet",
    publisher: "Detakta / Relats",
    url: "https://www.detakta.de/fileadmin/datenblaetter/gewebeschlauch/DE_B_PLAS8.pdf",
    accessed: "2026-06-06",
    note: "Technical data sheet reference for PLAS8 properties.",
  },
  {
    id: "relats-emobility",
    title: "E-mobility and automotive products",
    publisher: "Relats",
    url: "https://relats.com/products/e-mobility-automotive/",
    accessed: "2026-06-06",
    note: "Manufacturer application overview used as a cross-reference.",
  },
  {
    id: "draft",
    title: "Supplied Perplexity research draft",
    publisher: "Project research",
    url: "/sources",
    accessed: "2026-06-06",
    note: "Secondary draft. Values sourced only here are labeled as requiring manufacturer confirmation.",
  },
];

const product = (
  value: Omit<Product, "sourceIds"> & { sourceIds?: string[] },
): Product => ({ ...value, sourceIds: value.sourceIds ?? ["draft"] });

export const products: Product[] = [
  product({
    slug: "periflex-ps",
    name: "Periflex PS",
    family: "Mechanical",
    tagline: "Expandable protection for everyday harness routing.",
    material: "Monofilament polyester",
    temperature: "-70°C to +150°C",
    minTemp: -70,
    maxTemp: 150,
    expansion: "1:2",
    protection: ["Abrasion", "Bundling", "Flame"],
    standards: ["IEC 60684", "FMVSS 302", "ISO 6722-1"],
    applications: ["Automotive", "Construction", "Agriculture"],
    summary:
      "A general-purpose expandable braid for organizing and protecting variable-diameter wire bundles.",
    highlights: [
      "Expands over connectors and contracts around the bundle",
      "Cold flexibility specified to -70°C",
      "Halogen-free polyester construction",
    ],
    visual: "braid",
    sourceIds: ["relats-ps"],
    featured: true,
  }),
  product({
    slug: "periflex-po",
    name: "Periflex PO",
    family: "Mechanical",
    tagline: "Higher expansion for wide connector-to-bundle ratios.",
    material: "Monofilament polyester",
    temperature: "-70°C to +150°C",
    minTemp: -70,
    maxTemp: 150,
    expansion: "1:3",
    protection: ["Abrasion", "Bundling"],
    standards: ["IEC 60684", "FMVSS 302"],
    applications: ["Automotive", "Trucks"],
    summary:
      "A high-expansion braid for routes that must pass over larger connectors before recovering around the cable bundle.",
    highlights: ["High 1:3 expansion", "Flexible routing", "Production-line friendly"],
    visual: "braid",
  }),
  product({
    slug: "periflex-nsg",
    name: "Periflex NSG",
    family: "Mechanical",
    tagline: "High-cycle abrasion protection in polyamide.",
    material: "Monofilament polyamide",
    temperature: "-70°C to +150°C",
    minTemp: -70,
    maxTemp: 150,
    expansion: "1:2",
    protection: ["Heavy abrasion", "Vibration", "Bundling"],
    standards: ["IEC 60684", "FMVSS 302"],
    applications: ["Automotive", "Construction", "Agriculture"],
    summary:
      "A durable polyamide braid for harness zones exposed to repeated contact and vibration.",
    highlights: ["Polyamide monofilament", "Expandable construction", "High-cycle routing zones"],
    visual: "braid",
    sourceIds: ["periflex-nsg-pdf"],
    featured: true,
  }),
  product({
    slug: "periflex-png",
    name: "Periflex PNG",
    family: "Mechanical",
    tagline: "Soft multifilament protection for noise-sensitive zones.",
    material: "Multifilament polyamide",
    temperature: "-70°C to +150°C",
    minTemp: -70,
    maxTemp: 150,
    expansion: "1:2",
    protection: ["Noise", "Vibration", "Bundling"],
    standards: ["IEC 60684"],
    applications: ["Automotive", "Railway"],
    summary:
      "A softer braided construction intended to reduce contact noise while organizing harness branches.",
    highlights: ["Soft contact surface", "Noise-sensitive interiors", "Expandable fit"],
    visual: "braid",
  }),
  product({
    slug: "periflex-dura-ha",
    name: "Periflex DURA HA",
    family: "Mechanical",
    tagline: "Dense textile protection for aggressive abrasion.",
    material: "Textured polyamide",
    temperature: "-70°C to +125°C",
    minTemp: -70,
    maxTemp: 125,
    expansion: "Fixed",
    protection: ["Heavy abrasion", "Cut resistance"],
    standards: ["ISO 6722-1 Class 7"],
    applications: ["Construction", "Agriculture", "Trucks"],
    summary:
      "A fixed textile sleeve for severe mechanical contact where expansion is less important than surface durability.",
    highlights: ["Dense wall", "Class 7 draft reference", "Machine routing"],
    visual: "impact",
  }),
  product({
    slug: "periflex-dura-pa",
    name: "Periflex Dura PA",
    family: "Impact",
    tagline: "Para-aramid reinforcement for impact-prone routes.",
    material: "Para-aramid multifilament",
    temperature: "-40°C to +180°C",
    minTemp: -40,
    maxTemp: 180,
    expansion: "Expandable",
    protection: ["Impact", "Abrasion", "Heat"],
    standards: ["LV 312-3"],
    applications: ["EV", "Construction", "Trucks"],
    summary:
      "An expandable para-aramid sleeve for routes needing mechanical strength without a rigid conduit.",
    highlights: ["Para-aramid fibers", "Up to +180°C", "Expandable protection"],
    visual: "impact",
  }),
  product({
    slug: "periflex-emi",
    name: "Periflex EMI",
    family: "EMI",
    tagline: "Mechanical protection and shielding in one braid.",
    material: "Polyester and tin-copper wire",
    temperature: "-70°C to +150°C",
    minTemp: -70,
    maxTemp: 150,
    expansion: "Approx. 1:2",
    protection: ["EMI", "Abrasion", "Bundling"],
    standards: ["IEC 61196", "FMVSS 302"],
    applications: ["EV", "Automotive"],
    summary:
      "A hybrid textile and conductive braid for sensor and communication harnesses near high-frequency power electronics.",
    highlights: ["Integrated tin-copper braid", "Expandable fit", "Single-layer installation concept"],
    visual: "emi",
    sourceIds: ["relats-emobility", "draft"],
    featured: true,
  }),
  product({
    slug: "plas8",
    name: "PLAS8",
    family: "Self-closing",
    tagline: "Install protection after connector assembly.",
    material: "Monofilament and multifilament polyester",
    temperature: "-70°C to +150°C",
    minTemp: -70,
    maxTemp: 150,
    expansion: "Self-closing",
    protection: ["Abrasion", "Retrofit", "Bundling"],
    standards: ["IEC 60684 sheet 340", "FMVSS 302"],
    applications: ["Automotive", "Railway", "Trucks"],
    summary:
      "A wraparound sleeve that closes around a terminated harness without removing connectors.",
    highlights: ["Tool-free wraparound format", "Post-assembly installation", "Wide size range"],
    visual: "closure",
    sourceIds: ["plas8-pdf"],
    featured: true,
  }),
  product({
    slug: "plad8",
    name: "PLAD8",
    family: "Self-closing",
    tagline: "Wraparound installation with an adhesive closure.",
    material: "Polyester with adhesive strip",
    temperature: "-70°C to +150°C",
    minTemp: -70,
    maxTemp: 150,
    expansion: "Self-closing",
    protection: ["Abrasion", "Retrofit", "Vibration"],
    standards: ["IEC 60684 sheet 340"],
    applications: ["Automotive", "Construction"],
    summary:
      "A self-closing sleeve with an added adhesive strip for routes that need a more permanent closure.",
    highlights: ["Connector-free installation", "Adhesive closure", "Vibration-prone routes"],
    visual: "closure",
    sourceIds: ["plas8-pdf"],
  }),
  product({
    slug: "plas8-na",
    name: "PLAS8 NA",
    family: "Self-closing",
    tagline: "Acoustic and mechanical protection in a retrofit sleeve.",
    material: "Monofilament and multifilament polyester",
    temperature: "-70°C to +150°C",
    minTemp: -70,
    maxTemp: 150,
    expansion: "Self-closing",
    protection: ["Noise", "Abrasion", "Retrofit"],
    standards: ["ISO 6722-1", "EN 45545-2"],
    applications: ["Automotive", "Railway", "EV"],
    summary:
      "A wraparound sleeve combining mechanical coverage with a softer acoustic surface.",
    highlights: ["Noise-damping construction", "Post-assembly fit", "Orange or black draft variants"],
    visual: "closure",
    sourceIds: ["plas8-pdf", "draft"],
    featured: true,
  }),
  product({
    slug: "revitex-vsc25",
    name: "Revitex VSC25",
    family: "Thermal",
    tagline: "Silicone-coated fiberglass for high-temperature insulation.",
    material: "Fiberglass braid with silicone coating",
    temperature: "-70°C to +235°C",
    minTemp: -70,
    maxTemp: 235,
    expansion: "Fixed / expandable variants",
    protection: ["Heat", "Electrical", "Flame"],
    standards: ["IEC 60684", "IEC 60085 Class 200"],
    applications: ["EV", "Automotive", "Railway"],
    summary:
      "A high-temperature sleeve for busbars, power conductors, and exhaust-adjacent electrical routing.",
    highlights: ["Silicone-coated fiberglass", "High-voltage routing use case", "Peak-temperature draft reference: +300°C"],
    visual: "thermal",
    sourceIds: ["relats-emobility", "draft"],
    featured: true,
  }),
  product({
    slug: "revitex-vsc25-ht",
    name: "Revitex VSC25 HT",
    family: "Thermal",
    tagline: "High-temperature variant for thermal barrier zones.",
    material: "Fiberglass with high-temperature silicone",
    temperature: "-70°C to +235°C",
    minTemp: -70,
    maxTemp: 235,
    expansion: "Fixed",
    protection: ["Heat", "Electrical", "Flame"],
    standards: ["IEC 60684"],
    applications: ["EV", "Automotive"],
    summary:
      "A VSC25 variant intended for zones where thermal excursions and electrical insulation must be considered together.",
    highlights: ["High-temperature silicone", "Battery and busbar concept", "Manufacturer confirmation required"],
    visual: "thermal",
  }),
  product({
    slug: "revitex-wsx45",
    name: "Revitex WSX45",
    family: "Thermal",
    tagline: "Thin-wall thermal and electrical busbar protection.",
    material: "Knit-braided fiberglass and silicone",
    temperature: "-70°C to +210°C",
    minTemp: -70,
    maxTemp: 210,
    expansion: "Fixed",
    protection: ["Heat", "Electrical", "Flame"],
    standards: ["IEC 60684"],
    applications: ["EV"],
    summary:
      "A thin-wall silicone-coated fiberglass construction for high-voltage busbar assemblies.",
    highlights: ["Busbar-focused geometry", "Thin-wall concept", "High-voltage insulation use case"],
    visual: "thermal",
  }),
  product({
    slug: "revitex-vsctf",
    name: "Revitex VSCTF",
    family: "Thermal",
    tagline: "Thick-wall fire and heat containment.",
    material: "Fiberglass with silicone coating",
    temperature: "-70°C to +210°C",
    minTemp: -70,
    maxTemp: 210,
    expansion: "Fixed",
    protection: ["Fire", "Heat", "Electrical"],
    standards: ["FMVSS 302", "UL 94 V-1"],
    applications: ["Automotive", "Trucks"],
    summary:
      "A thicker wall construction for applications prioritizing flame behavior and insulation.",
    highlights: ["Thick-wall barrier", "High-temperature routing", "Flame-performance draft references"],
    visual: "thermal",
  }),
  product({
    slug: "revitex-vsctf-rw",
    name: "Revitex VSCTF RW",
    family: "Thermal",
    tagline: "Rail-focused fire, smoke, and toxicity protection.",
    material: "Fiberglass with flame-retardant silicone",
    temperature: "-70°C to +235°C",
    minTemp: -70,
    maxTemp: 235,
    expansion: "Fixed",
    protection: ["Fire", "Smoke", "Heat"],
    standards: ["EN 45545-2 R22/R23"],
    applications: ["Railway"],
    summary:
      "A railway-oriented thermal sleeve referenced for EN 45545-2 fire, smoke, and toxicity requirements.",
    highlights: ["Railway application", "Hazard-level variants", "Certification must be checked per size and construction"],
    visual: "thermal",
    featured: true,
  }),
  product({
    slug: "revitex-vhg10",
    name: "Revitex VHG10",
    family: "Thermal",
    tagline: "Extreme-temperature protection near exhaust systems.",
    material: "Heat-treated fiberglass with silicone varnish",
    temperature: "-70°C to +350°C",
    minTemp: -70,
    maxTemp: 350,
    expansion: "Fixed",
    protection: ["Extreme heat", "Impact", "Electrical"],
    standards: ["IEC 60684"],
    applications: ["Automotive", "Construction", "Trucks"],
    summary:
      "A thick-wall fiberglass sleeve for routes exposed to severe continuous heat and short thermal peaks.",
    highlights: ["Draft continuous rating: +350°C", "Exhaust-adjacent routing", "Thick-wall fiberglass"],
    visual: "thermal",
  }),
  product({
    slug: "shock-shield",
    name: "Shock Shield",
    family: "Impact",
    tagline: "Energy-dispersing coverage for vulnerable harness zones.",
    material: "Multifilament polyester knit",
    temperature: "-40°C to +150°C",
    minTemp: -40,
    maxTemp: 150,
    expansion: "Self-closing",
    protection: ["Impact", "Crush", "Abrasion"],
    standards: ["LV 312-3"],
    applications: ["EV", "Construction", "Trucks"],
    summary:
      "A knitted impact layer for underbody, sill, and machine routes exposed to point loads and debris.",
    highlights: ["Self-closing format", "Impact-oriented wall", "Underbody routing concept"],
    visual: "impact",
    featured: true,
  }),
  product({
    slug: "shock-shield-sc",
    name: "Shock Shield SC",
    family: "Impact",
    tagline: "Retrofit impact protection with enhanced closure.",
    material: "Multifilament polyester knit",
    temperature: "-40°C to +150°C",
    minTemp: -40,
    maxTemp: 150,
    expansion: "Self-closing SC+",
    protection: ["Impact", "Retrofit", "Abrasion"],
    standards: ["LV 312-3"],
    applications: ["EV", "Construction"],
    summary:
      "A self-closing impact sleeve for adding protection after a harness has already been terminated.",
    highlights: ["Retrofit installation", "Impact coverage", "No connector removal"],
    visual: "impact",
  }),
  product({
    slug: "ips40",
    name: "IPS40",
    family: "Impact",
    tagline: "Hybrid para-aramid and fiberglass impact barrier.",
    material: "Para-aramid and fiberglass",
    temperature: "-40°C to +180°C",
    minTemp: -40,
    maxTemp: 180,
    expansion: "Fixed",
    protection: ["High impact", "Heat", "Abrasion"],
    standards: ["ASTM F1342"],
    applications: ["EV", "Construction", "Trucks"],
    summary:
      "A fixed hybrid-fiber sleeve for high-impact routes that also see elevated temperatures.",
    highlights: ["Hybrid reinforcement", "Up to +180°C draft range", "Fixed protective wall"],
    visual: "impact",
  }),
  product({
    slug: "ips55-f",
    name: "IPS55 version F",
    family: "Impact",
    tagline: "Higher-density para-aramid protection.",
    material: "Para-aramid and polyamide blend",
    temperature: "-40°C to +180°C",
    minTemp: -40,
    maxTemp: 180,
    expansion: "Fixed",
    protection: ["Very high impact", "Abrasion", "Heat"],
    standards: ["ASTM F1342"],
    applications: ["EV", "Construction"],
    summary:
      "A dense fixed sleeve concept for the most exposed mechanical routes in the draft product matrix.",
    highlights: ["High reinforcement content", "Dense wall", "Severe impact zones"],
    visual: "impact",
  }),
];

export const families: ProductFamily[] = [
  "Mechanical",
  "Thermal",
  "Self-closing",
  "Impact",
  "EMI",
];

export function getProduct(slug: string) {
  return products.find((item) => item.slug === slug);
}

export function getSource(id: string) {
  return sources.find((item) => item.id === id);
}
