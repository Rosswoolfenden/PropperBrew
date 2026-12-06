import type { Grinder } from "./grinders";

/**
 * Popular grinders, each with reference points on Honest Coffee Guide's grind size scale (from its
 * page for that grinder: the finest and coarsest settings of its chart and the sizes they give).
 * One scale for every grinder is what makes translating between them work; each one's V60 range on
 * the same page lands inside the scale's V60 range (400–700 µm), which checks the points.
 *
 * Left out until there are figures to trust: grinders whose steps aren't even (Baratza Encore ESP,
 * Niche Zero against this scale), stepless ones without a chart (Eureka Mignon, Mahlkönig EK43), and
 * those with charts that don't add up (Timemore Sculptor, 1Zpresso K-Ultra, Hario Skerton).
 */
const hcg = (page: string) => ({ name: "Honest Coffee Guide", url: `https://honestcoffeeguide.com/${page}` });

export const GRINDER_DATA: Grinder[] = [
  {
    id: "comandante-c40",
    name: "Comandante C40",
    aliases: ["comandante", "comandante c40 mk4", "comandante c40 mk3", "c40"],
    scale: { kind: "clicks" },
    min: 0,
    max: 40,
    points: [
      [0, 0],
      [40, 1090],
    ],
    source: hcg("comandante-c40-mk4-grind-settings"),
  },
  {
    id: "1zpresso-jx-pro",
    name: "1Zpresso JX-Pro",
    aliases: ["jx-pro", "jx pro", "1zpresso jx-pro s"],
    scale: { kind: "rotation", numbersPerRotation: 10, clicksPerNumber: 4 },
    min: 0,
    max: 200,
    points: [
      [0, 0],
      [200, 915],
    ],
    source: hcg("1zpresso-jx-pro-grind-settings"),
  },
  {
    id: "1zpresso-j-ultra",
    name: "1Zpresso J-Ultra",
    aliases: ["j-ultra", "j ultra"],
    scale: { kind: "rotation", numbersPerRotation: 10, clicksPerNumber: 10 },
    min: 0,
    max: 500,
    points: [
      [0, 0],
      [500, 1230],
    ],
    source: hcg("1zpresso-j-ultra-grind-settings"),
  },
  {
    id: "1zpresso-zp6-special",
    name: "1Zpresso ZP6 Special",
    aliases: ["zp6", "zp6 special"],
    // number.click, ten clicks to a number: "3.2" is two clicks past 3.
    scale: { kind: "dial", step: 0.1 },
    min: 0,
    max: 9,
    points: [
      [0, 240],
      [9, 1050],
    ],
    source: hcg("1zpresso-zp6-special-grind-settings"),
  },
  {
    id: "timemore-c2",
    name: "Timemore Chestnut C2",
    aliases: ["timemore c2", "chestnut c2", "c2"],
    scale: { kind: "clicks" },
    // Timemore's manual: don't grind finer than 6 clicks.
    min: 6,
    max: 30,
    points: [
      [0, 0],
      [30, 950],
    ],
    source: hcg("timemore-c2-grind-settings"),
  },
  {
    id: "timemore-c3",
    name: "Timemore Chestnut C3",
    aliases: ["timemore c3", "chestnut c3", "c3"],
    scale: { kind: "clicks" },
    min: 6,
    max: 25,
    points: [
      [0, 0],
      [24, 950],
    ],
    source: hcg("timemore-c3-grind-settings/"),
  },
  {
    id: "kingrinder-k6",
    name: "Kingrinder K6",
    aliases: ["k6"],
    // rotation.clicks, sixty clicks a turn: "1.22" is 82 clicks.
    scale: { kind: "turns", clicksPerRotation: 60 },
    min: 0,
    max: 160,
    points: [
      [0, 0],
      [160, 1350],
    ],
    source: hcg("kingrinder-k6-grind-settings/"),
  },
  {
    id: "baratza-encore",
    name: "Baratza Encore",
    aliases: ["encore"],
    scale: { kind: "dial", step: 1 },
    min: 1,
    max: 40,
    points: [
      [0, 250],
      [40, 1200],
    ],
    source: hcg("baratza-encore-grind-settings"),
  },
  {
    id: "baratza-virtuoso-plus",
    name: "Baratza Virtuoso+",
    aliases: ["virtuoso plus", "baratza virtuoso plus", "virtuoso"],
    scale: { kind: "dial", step: 1 },
    min: 1,
    max: 40,
    points: [
      [0, 200],
      [40, 1200],
    ],
    source: hcg("baratza-virtuoso-plus-grind-settings"),
  },
  {
    id: "fellow-ode-gen-2",
    name: "Fellow Ode Gen 2",
    aliases: ["ode gen 2", "ode 2", "fellow ode 2"],
    // 1 to 11, two marks after each number: "2.2" is the second mark after 2. Stored as marks from 0.
    scale: { kind: "marks", subSteps: 3 },
    min: 3,
    max: 33,
    points: [
      [3, 275],
      [33, 1160],
    ],
    source: hcg("fellow-ode-brew-grinder-gen-2-grind-settings/"),
  },
  {
    id: "fellow-opus",
    name: "Fellow Opus",
    aliases: ["opus"],
    scale: { kind: "dial", step: 0.25 },
    min: 1,
    max: 11,
    points: [
      [1, 230],
      [11, 1160],
    ],
    source: hcg("fellow-opus-grind-settings"),
  },
  {
    id: "df64-gen-2",
    name: "DF64 Gen 2",
    aliases: ["df64", "turin df64", "turin df64 gen 2"],
    scale: { kind: "dial", step: 1 },
    min: 0,
    max: 90,
    points: [
      [0, 180],
      [90, 1050],
    ],
    source: hcg("turin-df64-gen-2-grind-settings/"),
  },
  {
    id: "mahlkonig-x54",
    name: "Mahlkönig X54",
    aliases: ["x54", "mahlkonig x54"],
    scale: { kind: "dial", step: 0.5 },
    min: 1,
    max: 35,
    points: [
      [1, 243],
      [35, 905],
    ],
    source: hcg("mahlkonig-x54-grind-settings"),
  },
  {
    id: "sage-smart-grinder-pro",
    name: "Sage Smart Grinder Pro",
    aliases: ["breville smart grinder pro", "smart grinder pro", "sgp"],
    scale: { kind: "dial", step: 1 },
    min: 1,
    max: 60,
    points: [
      [1, 200],
      [60, 820],
    ],
    source: hcg("breville-sage-the-smart-grinder-pro-grind-settings/"),
  },
  {
    id: "wilfa-svart",
    name: "Wilfa Svart",
    aliases: ["svart", "wilfa svart aroma"],
    scale: { kind: "dial", step: 1 },
    min: 1,
    max: 18,
    points: [
      [1, 310],
      [18, 1100],
    ],
    source: hcg("wilfa-svart-grind-settings"),
  },
];
