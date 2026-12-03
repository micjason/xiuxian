// 给后台战斗预览补多套序列帧：人物、Boss、技能。可重复执行，会换掉同名前缀的旧套。
import { mkdir, rm } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import postgres from "postgres";
import { MAX_PREVIEW_CLIPS, parseDocument } from "../modules/battle-preview/document.js";
import { battlePreviewRoot, clipDirectory } from "../modules/battle-preview/store.js";
import { emptyDocument, type ActionId, type BattlePreviewDocument, type PreviewClip, type PreviewFrame } from "../modules/battle-preview/strike.js";

const PREFIXES = ["人物·", "技能·", "Boss·"];
const FRAME_MS = 100;

type Pose = { y: number; lean: number; arm: number; flash: number; squash: number };

const IDLE: Pose[] = [
  { y: 0, lean: 0, arm: -18, flash: 0, squash: 1 },
  { y: -8, lean: -2, arm: -8, flash: 0, squash: 1 },
  { y: -14, lean: 0, arm: 4, flash: 0, squash: 1.03 },
  { y: -6, lean: 2, arm: -12, flash: 0, squash: 1 },
];
const ATTACK: Pose[] = [
  { y: 0, lean: -12, arm: -78, flash: 0, squash: 1.04 },
  { y: -4, lean: 4, arm: -16, flash: 0, squash: 1 },
  { y: 6, lean: 22, arm: 58, flash: 0, squash: 0.94 },
  { y: 0, lean: 8, arm: 16, flash: 0, squash: 1 },
];
const HIT: Pose[] = [
  { y: 2, lean: -18, arm: 20, flash: 0.9, squash: 0.9 },
  { y: 8, lean: -28, arm: 36, flash: 0.35, squash: 0.86 },
  { y: 0, lean: -8, arm: 6, flash: 0, squash: 1 },
];

type HumanStyle = {
  name: string;
  robe: string;
  dark: string;
  hair: string;
  skin: string;
  metal: string;
  kind: "sword" | "staff" | "orb" | "spear" | "blade" | "hammer" | "bow" | "fan";
};

type BossStyle = {
  name: string;
  body: string;
  dark: string;
  accent: string;
  kind: "bear" | "demon" | "wraith" | "wolf" | "golem" | "serpent" | "bird" | "crab" | "treant" | "spider" | "toad" | "dragon" | "skull";
};

type SkillStyle = {
  name: string;
  color: string;
  core: string;
  kind: "slash" | "bolt" | "fire" | "ice" | "poison" | "earth" | "wind" | "gold" | "shadow" | "water" | "blade" | "meteor" | "vine" | "star" | "sand";
};

const HUMANS: HumanStyle[] = [
  { name: "人物·青锋", robe: "#1c8f78", dark: "#0e4f44", hair: "#12312c", skin: "#f0c9a0", metal: "#d9fff6", kind: "sword" },
  { name: "人物·赤焰", robe: "#d24a2e", dark: "#6d1c12", hair: "#3a140e", skin: "#f2c39a", metal: "#ffd36a", kind: "staff" },
  { name: "人物·玄水", robe: "#2d62d6", dark: "#16357a", hair: "#101833", skin: "#f6d3b4", metal: "#b7ecff", kind: "orb" },
  { name: "人物·素问", robe: "#f4f1e8", dark: "#8d8a7e", hair: "#2b2b2b", skin: "#f3d2b3", metal: "#d7d2c4", kind: "spear" },
  { name: "人物·夜行", robe: "#2a2340", dark: "#100c18", hair: "#1a1024", skin: "#e7c2a4", metal: "#c9b6ff", kind: "blade" },
  { name: "人物·金戈", robe: "#c9962e", dark: "#6a4a10", hair: "#3a2a0c", skin: "#f0c9a0", metal: "#ffe7a0", kind: "hammer" },
  { name: "人物·青竹", robe: "#6aa84f", dark: "#2f5d28", hair: "#1d3a16", skin: "#f6d3b4", metal: "#e7ffc4", kind: "bow" },
  { name: "人物·霜华", robe: "#d7e7f7", dark: "#6e8eae", hair: "#f7f7f7", skin: "#f8dcc4", metal: "#ffffff", kind: "fan" },
];

const BOSSES: BossStyle[] = [
  { name: "Boss·熊王", body: "#8d5a34", dark: "#4e2d16", accent: "#f2d2a2", kind: "bear" },
  { name: "Boss·炎魔", body: "#8d2430", dark: "#3d1014", accent: "#ffb03a", kind: "demon" },
  { name: "Boss·幽侍", body: "#3c2d72", dark: "#1a1436", accent: "#d7c6ff", kind: "wraith" },
  { name: "Boss·苍狼", body: "#6e7784", dark: "#2c3138", accent: "#d5dbe3", kind: "wolf" },
  { name: "Boss·石傀", body: "#7d8478", dark: "#3e443c", accent: "#d7ff6a", kind: "golem" },
  { name: "Boss·腾蛇", body: "#3e8f4a", dark: "#16381c", accent: "#d6ff4a", kind: "serpent" },
  { name: "Boss·金翅", body: "#e0b03a", dark: "#6a4a10", accent: "#fff1c2", kind: "bird" },
  { name: "Boss·玄鳌", body: "#2f6d62", dark: "#12312c", accent: "#f2d2a2", kind: "crab" },
  { name: "Boss·枯木", body: "#6b4a2a", dark: "#2e1c10", accent: "#8fbf4a", kind: "treant" },
  { name: "Boss·影蛛", body: "#24182e", dark: "#0c0810", accent: "#ff4d6a", kind: "spider" },
  { name: "Boss·蟾祖", body: "#6a8f32", dark: "#2c4010", accent: "#f2e27a", kind: "toad" },
  { name: "Boss·青龙", body: "#1f8a78", dark: "#0c3c34", accent: "#9dffef", kind: "dragon" },
  { name: "Boss·骨尊", body: "#e7e1d4", dark: "#8a8174", accent: "#6ec8ff", kind: "skull" },
];

const SKILLS: SkillStyle[] = [
  { name: "技能·剑气", color: "#7dfff2", core: "#e8fffb", kind: "slash" },
  { name: "技能·雷击", color: "#ffe14a", core: "#fff8c9", kind: "bolt" },
  { name: "技能·火莲", color: "#ff6a2a", core: "#ffd0a4", kind: "fire" },
  { name: "技能·冰锥", color: "#8fd7ff", core: "#f4fbff", kind: "ice" },
  { name: "技能·毒雾", color: "#7dce45", core: "#e7ffc4", kind: "poison" },
  { name: "技能·裂地", color: "#c47b3a", core: "#ffe0b0", kind: "earth" },
  { name: "技能·狂风", color: "#b7f3c2", core: "#ffffff", kind: "wind" },
  { name: "技能·金光", color: "#ffd45a", core: "#fff8d6", kind: "gold" },
  { name: "技能·暗影", color: "#6a4ad4", core: "#24143f", kind: "shadow" },
  { name: "技能·水弹", color: "#3aa0e8", core: "#e7f6ff", kind: "water" },
  { name: "技能·飞刃", color: "#d7dde6", core: "#ffffff", kind: "blade" },
  { name: "技能·流星", color: "#ff7a3c", core: "#ffe08a", kind: "meteor" },
  { name: "技能·藤鞭", color: "#3f9a45", core: "#d8ffb0", kind: "vine" },
  { name: "技能·星芒", color: "#f2f6ff", core: "#ffe27a", kind: "star" },
  { name: "技能·沙暴", color: "#e2c07a", core: "#fff2d2", kind: "sand" },
];

function svg(width: number, height: number, body: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${body}</svg>`;
}

function weapon(style: HumanStyle, arm: number): string {
  if (style.kind === "sword") {
    return `<g transform="translate(26,-108) rotate(${arm})">
      <rect x="0" y="-5" width="18" height="10" rx="2" fill="${style.dark}"/>
      <rect x="16" y="-3" width="78" height="6" rx="2" fill="${style.metal}"/>
    </g>`;
  }
  if (style.kind === "staff") {
    return `<g transform="translate(22,-102) rotate(${arm})">
      <rect x="0" y="-3" width="86" height="6" rx="3" fill="${style.metal}"/>
      <circle cx="92" cy="0" r="12" fill="${style.robe}"/>
      <circle cx="92" cy="0" r="6" fill="#fff2c4"/>
    </g>`;
  }
  if (style.kind === "spear") {
    return `<g transform="translate(24,-108) rotate(${arm})">
      <rect x="0" y="-2" width="96" height="4" fill="${style.dark}"/>
      <polygon points="90,-8 112,0 90,8" fill="${style.metal}"/>
    </g>`;
  }
  if (style.kind === "blade") {
    return `<g transform="translate(18,-100) rotate(${arm})">
      <rect x="0" y="-14" width="52" height="5" rx="2" fill="${style.metal}"/>
      <rect x="8" y="8" width="48" height="5" rx="2" fill="${style.metal}"/>
    </g>`;
  }
  if (style.kind === "hammer") {
    return `<g transform="translate(20,-104) rotate(${arm})">
      <rect x="0" y="-3" width="58" height="6" fill="${style.dark}"/>
      <rect x="52" y="-16" width="28" height="32" rx="4" fill="${style.metal}"/>
    </g>`;
  }
  if (style.kind === "bow") {
    return `<g transform="translate(28,-112) rotate(${arm * 0.35})">
      <path d="M0 -36 Q28 0 0 36" fill="none" stroke="${style.dark}" stroke-width="4"/>
      <path d="M0 -36 L0 36" stroke="${style.metal}" stroke-width="2"/>
      <polygon points="0,-4 46,0 0,4" fill="${style.metal}"/>
    </g>`;
  }
  if (style.kind === "fan") {
    return `<g transform="translate(24,-108) rotate(${arm})">
      <path d="M0 0 L70 -28 L78 0 L70 28 Z" fill="${style.metal}" stroke="${style.dark}" stroke-width="2"/>
    </g>`;
  }
  return `<g transform="translate(30,-112) rotate(${arm * 0.4})">
    <circle cx="28" cy="0" r="${16 + Math.abs(arm) / 18}" fill="${style.metal}" opacity="0.95"/>
    <circle cx="28" cy="0" r="7" fill="#ffffff"/>
  </g>`;
}

function humanSvg(style: HumanStyle, pose: Pose): string {
  const legs = pose.arm > 20 ? 16 : pose.arm < -40 ? -10 : 6;
  return svg(
    200,
    280,
    `<g transform="translate(100 274) rotate(${pose.lean}) translate(0 ${pose.y}) scale(${(1 / pose.squash).toFixed(3)} ${pose.squash})">
      <ellipse cx="0" cy="2" rx="34" ry="8" fill="rgba(0,0,0,0.28)"/>
      <rect x="-24" y="-72" width="16" height="70" rx="7" fill="${style.dark}" transform="rotate(${-legs} -16 -8)"/>
      <rect x="6" y="-72" width="16" height="70" rx="7" fill="${style.dark}" transform="rotate(${legs} 14 -8)"/>
      <path d="M-30 -78 L30 -78 L22 -150 L-22 -150 Z" fill="${style.robe}"/>
      <path d="M-12 -150 L12 -150 L8 -118 L-8 -118 Z" fill="${style.dark}"/>
      <circle cx="0" cy="-172" r="24" fill="${style.skin}"/>
      <path d="M-26 -176 Q0 -214 26 -176 Q10 -168 -26 -186 Z" fill="${style.hair}"/>
      <circle cx="8" cy="-174" r="2.4" fill="#1b1b1b"/>
      ${weapon(style, pose.arm)}
      <ellipse cx="0" cy="-120" rx="34" ry="48" fill="#ffffff" opacity="${pose.flash}"/>
    </g>`,
  );
}

function bossBody(style: BossStyle, pose: Pose): string {
  const claw = pose.arm;
  if (style.kind === "bear") {
    return `
      <ellipse cx="0" cy="-78" rx="62" ry="74" fill="${style.body}"/>
      <ellipse cx="0" cy="-86" rx="36" ry="42" fill="${style.accent}"/>
      <circle cx="0" cy="-156" r="36" fill="${style.body}"/>
      <circle cx="-22" cy="-188" r="14" fill="${style.dark}"/>
      <circle cx="22" cy="-188" r="14" fill="${style.dark}"/>
      <ellipse cx="18" cy="-150" rx="16" ry="12" fill="${style.accent}"/>
      <circle cx="10" cy="-160" r="3" fill="#1b1b1b"/>
      <g transform="translate(48,-96) rotate(${claw})">
        <rect x="0" y="-10" width="54" height="20" rx="10" fill="${style.dark}"/>
      </g>`;
  }
  if (style.kind === "demon") {
    return `
      <path d="M-34 -20 L34 -20 L24 -150 L-24 -150 Z" fill="${style.body}"/>
      <path d="M-46 -40 Q-70 10 -20 8" fill="${style.dark}"/>
      <circle cx="0" cy="-172" r="28" fill="${style.body}"/>
      <path d="M-24 -186 L-8 -150 L-2 -186 Z" fill="${style.accent}"/>
      <path d="M24 -186 L8 -150 L2 -186 Z" fill="${style.accent}"/>
      <circle cx="10" cy="-174" r="3" fill="#ffe27a"/>
      <g transform="translate(30,-110) rotate(${claw})">
        <path d="M0 0 L58 -16 L48 8 Z" fill="${style.accent}"/>
      </g>`;
  }
  if (style.kind === "wolf") {
    return `
      <ellipse cx="-8" cy="-72" rx="58" ry="34" fill="${style.body}"/>
      <circle cx="48" cy="-104" r="26" fill="${style.body}"/>
      <polygon points="30,-124 40,-156 52,-122" fill="${style.dark}"/>
      <polygon points="58,-120 74,-150 78,-116" fill="${style.dark}"/>
      <polygon points="62,-100 92,-96 64,-88" fill="${style.accent}"/>
      <circle cx="58" cy="-108" r="3" fill="#1b1b1b"/>
      <path d="M-62 -70 Q-96 -20 -40 -24" fill="${style.dark}"/>
      <g transform="translate(20,-48) rotate(${claw * 0.3})">
        <rect x="0" y="-6" width="36" height="10" rx="4" fill="${style.dark}"/>
      </g>`;
  }
  if (style.kind === "golem") {
    return `
      <rect x="-40" y="-130" width="80" height="90" fill="${style.body}"/>
      <rect x="-28" y="-176" width="56" height="48" fill="${style.dark}"/>
      <rect x="-8" y="-158" width="22" height="8" fill="${style.accent}"/>
      <g transform="translate(42,-110) rotate(${claw})">
        <rect x="0" y="-16" width="48" height="32" fill="${style.dark}"/>
      </g>`;
  }
  if (style.kind === "serpent") {
    return `
      <circle cx="-20" cy="-36" r="22" fill="${style.body}"/>
      <circle cx="10" cy="-70" r="22" fill="${style.dark}"/>
      <circle cx="-8" cy="-108" r="22" fill="${style.body}"/>
      <circle cx="24" cy="-146" r="24" fill="${style.body}"/>
      <polygon points="40,-150 78,-140 42,-128" fill="${style.accent}"/>
      <circle cx="30" cy="-152" r="3" fill="#1b1b1b"/>`;
  }
  if (style.kind === "bird") {
    return `
      <ellipse cx="0" cy="-90" rx="28" ry="40" fill="${style.body}"/>
      <polygon points="20,-100 70,-90 22,-82" fill="${style.accent}"/>
      <path d="M-10 -110 Q${-70 - claw} ${-20 - claw * 0.4} -40 -70" fill="${style.dark}"/>
      <path d="M8 -120 Q${80 + claw * 0.2} -150 20 -80" fill="${style.accent}" opacity="0.9"/>
      <circle cx="8" cy="-112" r="3" fill="#1b1b1b"/>`;
  }
  if (style.kind === "crab") {
    return `
      <ellipse cx="0" cy="-70" rx="70" ry="42" fill="${style.body}"/>
      <circle cx="-16" cy="-118" r="8" fill="${style.accent}"/>
      <circle cx="16" cy="-118" r="8" fill="${style.accent}"/>
      <g transform="translate(-52,-90) rotate(${-claw})">
        <ellipse cx="24" cy="0" rx="28" ry="16" fill="${style.accent}"/>
      </g>
      <g transform="translate(52,-90) rotate(${claw})">
        <ellipse cx="24" cy="0" rx="28" ry="16" fill="${style.accent}"/>
      </g>`;
  }
  if (style.kind === "treant") {
    return `
      <rect x="-22" y="-150" width="44" height="130" rx="10" fill="${style.body}"/>
      <circle cx="0" cy="-168" r="28" fill="${style.dark}"/>
      <circle cx="-16" cy="-184" r="14" fill="${style.accent}"/>
      <circle cx="18" cy="-178" r="16" fill="${style.accent}"/>
      <g transform="translate(24,-110) rotate(${claw})">
        <rect x="0" y="-6" width="58" height="12" rx="6" fill="${style.dark}"/>
      </g>`;
  }
  if (style.kind === "spider") {
    return `
      <circle cx="-8" cy="-70" r="36" fill="${style.body}"/>
      <circle cx="28" cy="-108" r="18" fill="${style.dark}"/>
      <circle cx="34" cy="-112" r="4" fill="${style.accent}"/>
      <path d="M-20 -80 L-78 -120 M-16 -64 L-84 -64 M-20 -50 L-76 -10 M10 -96 L54 -140" fill="none" stroke="${style.dark}" stroke-width="6"/>
      <g transform="translate(36,-96) rotate(${claw})">
        <rect x="0" y="-4" width="36" height="8" fill="${style.accent}"/>
      </g>`;
  }
  if (style.kind === "toad") {
    return `
      <ellipse cx="0" cy="-58" rx="72" ry="48" fill="${style.body}"/>
      <circle cx="-24" cy="-108" r="16" fill="${style.accent}"/>
      <circle cx="24" cy="-108" r="16" fill="${style.accent}"/>
      <circle cx="-24" cy="-108" r="6" fill="#1b1b1b"/>
      <circle cx="24" cy="-108" r="6" fill="#1b1b1b"/>
      <path d="M10 -70 Q${40 + claw} -20 ${70 + claw * 0.2} -40" fill="none" stroke="${style.accent}" stroke-width="8"/>`;
  }
  if (style.kind === "dragon") {
    return `
      <path d="M-50 -30 Q-10 -80 20 -120 Q40 -160 10 -188" fill="none" stroke="${style.body}" stroke-width="28" stroke-linecap="round"/>
      <polygon points="8,-196 -8,-168 24,-160" fill="${style.accent}"/>
      <path d="M0 -130 Q${-60 - claw * 0.3} -80 -20 -150" fill="${style.dark}" opacity="0.9"/>
      <circle cx="4" cy="-176" r="3" fill="#1b1b1b"/>`;
  }
  if (style.kind === "skull") {
    return `
      <rect x="-8" y="-90" width="16" height="70" fill="${style.dark}"/>
      <path d="M-28 -70 L-18 -20 M28 -70 L18 -20 M-16 -40 L16 -40" stroke="${style.body}" stroke-width="6"/>
      <circle cx="0" cy="-130" r="36" fill="${style.body}"/>
      <rect x="-16" y="-128" width="12" height="10" fill="${style.accent}"/>
      <rect x="6" y="-128" width="12" height="10" fill="${style.accent}"/>
      <g transform="translate(24,-100) rotate(${claw})">
        <rect x="0" y="-5" width="52" height="10" fill="${style.body}"/>
      </g>`;
  }
  return `
    <path d="M-40 -20 L40 -20 L28 -70 L46 -120 L10 -150 L0 -188 L-10 -150 L-46 -120 L-28 -70 Z" fill="${style.body}"/>
    <ellipse cx="0" cy="-150" rx="22" ry="28" fill="${style.accent}" opacity="0.85"/>
    <circle cx="8" cy="-154" r="3" fill="#ffffff"/>
    <path d="M20 -80 Q${60 + claw / 4} -40 30 -10" fill="none" stroke="${style.accent}" stroke-width="8"/>`;
}

function bossSvg(style: BossStyle, pose: Pose): string {
  return svg(
    260,
    280,
    `<g transform="translate(130 274) scale(-1 1)">
      <g transform="rotate(${pose.lean}) translate(0 ${pose.y}) scale(${(1 / pose.squash).toFixed(3)} ${pose.squash})">
        <ellipse cx="0" cy="2" rx="48" ry="10" fill="rgba(0,0,0,0.28)"/>
        ${bossBody(style, pose)}
        <ellipse cx="0" cy="-110" rx="50" ry="60" fill="#ffffff" opacity="${pose.flash}"/>
      </g>
    </g>`,
  );
}

function skillSvg(style: SkillStyle, index: number, impact: boolean): string {
  const t = index / 3;
  if (impact) {
    const radius = 28 + index * 26;
    const dots = [0, 45, 90, 135, 180, 225, 270, 315]
      .map((deg) => {
        const rad = (deg * Math.PI) / 180;
        const dist = 36 + index * 22;
        const x = 120 + Math.cos(rad) * dist;
        const y = 120 + Math.sin(rad) * dist;
        return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${4 + index}" fill="${style.core}"/>`;
      })
      .join("");
    return svg(
      240,
      240,
      `<circle cx="120" cy="120" r="${radius}" fill="none" stroke="${style.color}" stroke-width="${16 - index * 3}" opacity="${(0.95 - t * 0.45).toFixed(2)}"/>
       <circle cx="120" cy="120" r="${10 + index * 6}" fill="${style.core}"/>
       ${dots}`,
    );
  }
  if (style.kind === "slash") {
    const spin = -30 + index * 28;
    return svg(
      240,
      240,
      `<g transform="translate(120 120) rotate(${spin})">
        <path d="M-70 20 Q0 ${-30 - index * 16} 78 10" fill="none" stroke="${style.color}" stroke-width="${8 + index * 3}" stroke-linecap="round"/>
        <path d="M-50 34 Q0 ${-8 - index * 8} 60 28" fill="none" stroke="${style.core}" stroke-width="3"/>
      </g>`,
    );
  }
  if (style.kind === "bolt") {
    const j = index % 2 === 0 ? 16 : -16;
    return svg(
      240,
      240,
      `<polyline points="120,16 ${120 + j},70 ${100 - j},110 ${130 + j},150 120,224" fill="none" stroke="${style.color}" stroke-width="${6 + index * 2}" stroke-linejoin="round"/>
       <polyline points="120,16 ${120 + j},70 ${100 - j},110 ${130 + j},150 120,224" fill="none" stroke="${style.core}" stroke-width="2"/>`,
    );
  }
  if (style.kind === "fire") {
    const r = 18 + index * 14;
    return svg(
      240,
      240,
      `<ellipse cx="120" cy="${150 - index * 8}" rx="${r + 10}" ry="${r + 22}" fill="${style.color}" opacity="0.9"/>
       <ellipse cx="120" cy="${156 - index * 8}" rx="${r * 0.55}" ry="${r}" fill="${style.core}"/>
       <circle cx="${90 - index * 6}" cy="${120 - index * 10}" r="${6 + index}" fill="${style.color}"/>
       <circle cx="${150 + index * 4}" cy="${108 - index * 8}" r="${5 + index}" fill="${style.core}"/>`,
    );
  }
  if (style.kind === "ice") {
    const spin = index * 18;
    return svg(
      240,
      240,
      `<g transform="translate(120 120) rotate(${spin})">
        <polygon points="0,-${46 + index * 8} 14,-8 0,${40 + index * 6} -14,-8" fill="${style.core}" stroke="${style.color}" stroke-width="4"/>
        <polygon points="${30 + index * 4},-20 48,8 24,18" fill="${style.color}"/>
        <polygon points="${-34 - index * 3},10 -16,28 -46,24" fill="${style.color}"/>
      </g>`,
    );
  }
  if (style.kind === "earth") {
    return svg(
      240,
      240,
      `<polygon points="${70 + index * 8},200 100,${120 - index * 24} 130,200" fill="${style.color}"/>
       <polygon points="${120 + index * 6},200 150,${90 - index * 18} 184,200" fill="${style.core}"/>
       <polygon points="${40 - index * 4},200 62,${140 - index * 10} 86,200" fill="${style.color}"/>`,
    );
  }
  if (style.kind === "wind") {
    const spin = index * 24;
    return svg(
      240,
      240,
      `<g transform="translate(120 120) rotate(${spin})">
        <path d="M-80 10 Q-20 ${-20 - index * 8} 70 -10" fill="none" stroke="${style.color}" stroke-width="${6 + index * 2}"/>
        <path d="M-60 28 Q0 8 80 16" fill="none" stroke="${style.core}" stroke-width="3"/>
        <path d="M-40 -16 Q20 -36 64 -8" fill="none" stroke="${style.color}" stroke-width="3"/>
      </g>`,
    );
  }
  if (style.kind === "gold") {
    const r = 16 + index * 12;
    return svg(
      240,
      240,
      `<circle cx="120" cy="120" r="${r}" fill="${style.color}"/>
       <circle cx="120" cy="120" r="${Math.max(6, r - 10)}" fill="${style.core}"/>
       <path d="M120 ${120 - r - 16} L120 ${120 + r + 16} M${120 - r - 16} 120 L${120 + r + 16} 120" stroke="${style.color}" stroke-width="4"/>`,
    );
  }
  if (style.kind === "shadow") {
    return svg(
      240,
      240,
      `<ellipse cx="${110 + index * 8}" cy="130" rx="${36 + index * 12}" ry="${22 + index * 6}" fill="${style.kind === "shadow" ? style.color : style.color}" opacity="${0.75 - index * 0.08}"/>
       <ellipse cx="${140 - index * 6}" cy="${100 - index * 8}" rx="${18 + index * 6}" ry="${28 + index * 4}" fill="${style.core}"/>
       <circle cx="${96 + index * 10}" cy="${88 - index * 6}" r="${8 + index}" fill="${style.color}"/>`,
    );
  }
  if (style.kind === "water") {
    return svg(
      240,
      240,
      `<ellipse cx="120" cy="${150 - index * 12}" rx="${22 + index * 6}" ry="${30 + index * 8}" fill="${style.color}"/>
       <ellipse cx="${108 + index * 2}" cy="${142 - index * 12}" rx="${8 + index}" ry="${12 + index * 2}" fill="${style.core}" opacity="0.9"/>`,
    );
  }
  if (style.kind === "blade") {
    return svg(
      240,
      240,
      `<g transform="translate(120 120) rotate(${index * 40})">
        <polygon points="0,-52 10,-8 0,52 -10,-8" fill="${style.core}" stroke="${style.color}" stroke-width="3"/>
        <polygon points="-46,8 -8,0 8,14" fill="${style.color}"/>
      </g>`,
    );
  }
  if (style.kind === "meteor") {
    return svg(
      240,
      240,
      `<polygon points="${40 + index * 8},${40 + index * 6} ${150 + index * 8},${150 + index * 4} ${120 + index * 6},${170 - index * 2} ${28 + index * 4},${70 + index * 4}" fill="${style.color}" opacity="0.85"/>
       <circle cx="${150 + index * 8}" cy="${150 + index * 4}" r="${16 + index * 4}" fill="${style.core}"/>`,
    );
  }
  if (style.kind === "vine") {
    return svg(
      240,
      240,
      `<path d="M40 190 Q${80 + index * 10} ${140 - index * 16} ${120} ${70 - index * 12}" fill="none" stroke="${style.color}" stroke-width="${8 + index}"/>
       <circle cx="${120}" cy="${64 - index * 12}" r="${8 + index * 2}" fill="${style.core}"/>
       <circle cx="${96 + index * 4}" cy="${100 - index * 8}" r="6" fill="${style.core}"/>`,
    );
  }
  if (style.kind === "star") {
    const scale = 1 + index * 0.28;
    return svg(
      240,
      240,
      `<g transform="translate(120 120) scale(${scale}) rotate(${index * 12})">
        <polygon points="0,-48 12,-14 48,-14 18,8 28,44 0,22 -28,44 -18,8 -48,-14 -12,-14" fill="${style.core}" stroke="${style.color}" stroke-width="3"/>
      </g>`,
    );
  }
  if (style.kind === "sand") {
    const grains = [0, 1, 2, 3, 4, 5, 6, 7]
      .map((n) => {
        const x = 48 + ((n * 37 + index * 18) % 150);
        const y = 36 + ((n * 53 + index * 22) % 160);
        return `<ellipse cx="${x}" cy="${y}" rx="${8 + (n % 3) * 3}" ry="${4 + (n % 2) * 2}" fill="${n % 2 === 0 ? style.color : style.core}"/>`;
      })
      .join("");
    return svg(240, 240, grains);
  }
  return svg(
    240,
    240,
    `<ellipse cx="${100 + index * 6}" cy="${130 - index * 4}" rx="${28 + index * 10}" ry="${18 + index * 6}" fill="${style.color}" opacity="${0.45 + t * 0.2}"/>
     <ellipse cx="${140 - index * 4}" cy="${110 - index * 6}" rx="${22 + index * 8}" ry="${16 + index * 5}" fill="${style.core}" opacity="0.8"/>
     <ellipse cx="120" cy="${146 - index * 2}" rx="${16 + index * 6}" ry="12" fill="${style.color}"/>`,
  );
}

function framesFor(actions: { action: ActionId; count: number }[]): PreviewFrame[] {
  let index = 0;
  const frames: PreviewFrame[] = [];
  for (const slot of actions) {
    for (let i = 0; i < slot.count; i += 1) {
      frames.push({
        id: randomUUID(),
        name: `${String(index).padStart(2, "0")}.png`,
        hidden: false,
        durationMs: FRAME_MS,
        action: slot.action,
      });
      index += 1;
    }
  }
  return frames;
}

async function writeFrames(dir: string, frames: PreviewFrame[], draw: (index: number, action: ActionId) => string): Promise<void> {
  await mkdir(dir, { recursive: true });
  await Promise.all(
    frames.map(async (frame, index) => {
      const image = await sharp(Buffer.from(draw(index, frame.action ?? "idle"))).png().toBuffer();
      await sharp(image).toFile(path.join(dir, frame.name));
    }),
  );
}

async function makeClip(name: string, frames: PreviewFrame[], draw: (index: number, action: ActionId) => string): Promise<PreviewClip> {
  const id = randomUUID();
  await writeFrames(clipDirectory(id), frames, draw);
  return { id, name, frames };
}

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("缺少 DATABASE_URL");
  process.exit(1);
}

const sql = postgres(url, { max: 1 });
try {
  const rows = await sql<{ document: BattlePreviewDocument }[]>`select document from battle_preview_drafts where id = 'current'`;
  const current = rows[0]?.document ?? emptyDocument();
  for (const clip of current.clips) {
    if (PREFIXES.some((prefix) => clip.name.startsWith(prefix))) {
      await rm(clipDirectory(clip.id), { recursive: true, force: true });
    }
  }
  const kept = current.clips.filter((clip) => !PREFIXES.some((prefix) => clip.name.startsWith(prefix)));

  const body = async (label: string, draw: (pose: Pose) => string): Promise<PreviewClip> => {
    const frames = framesFor([
      { action: "idle", count: IDLE.length },
      { action: "attack", count: ATTACK.length },
      { action: "hit", count: HIT.length },
    ]);
    const poses = [...IDLE, ...ATTACK, ...HIT];
    return makeClip(label, frames, (index) => draw(poses[index] ?? IDLE[0]!));
  };

  const humans = [];
  for (const style of HUMANS) humans.push(await body(style.name, (pose) => humanSvg(style, pose)));
  const bosses = [];
  for (const style of BOSSES) bosses.push(await body(style.name, (pose) => bossSvg(style, pose)));
  const skills = [];
  for (const style of SKILLS) {
    const frames = framesFor([
      { action: "projectile", count: 4 },
      { action: "impact", count: 4 },
    ]);
    skills.push(
      await makeClip(style.name, frames, (index, action) => skillSvg(style, action === "impact" ? index - 4 : index, action === "impact")),
    );
  }

  const clips = [...kept, ...humans, ...bosses, ...skills];
  if (clips.length > MAX_PREVIEW_CLIPS) {
    throw new Error(`素材会超过 ${MAX_PREVIEW_CLIPS} 套（现在 ${clips.length} 套）。先在后台删掉用不到的旧套再生成。`);
  }
  const next: BattlePreviewDocument = {
    ...emptyDocument(),
    ...current,
    schemaVersion: 1,
    characterClipId: humans[0]?.id ?? current.characterClipId,
    opponentClipId: bosses[0]?.id ?? current.opponentClipId,
    skillClipId: skills[0]?.id ?? null,
    characterSide: "left",
    attackerSide: "left",
    hitMode: "projectileArrive",
    projectileFrame: 2,
    clips,
  };
  const document = parseDocument(next);
  const updatedAt = new Date();
  await sql`
    insert into battle_preview_drafts (id, document, updated_at)
    values ('current', ${sql.json(document)}, ${updatedAt})
    on conflict (id) do update set document = excluded.document, updated_at = excluded.updated_at
  `;
  console.log(
    JSON.stringify(
      {
        clips: document.clips.map((clip) => ({ name: clip.name, frames: clip.frames.length })),
        character: humans[0]?.name,
        boss: bosses[0]?.name,
        skill: skills[0]?.name,
        dir: battlePreviewRoot(),
      },
      null,
      2,
    ),
  );
} finally {
  await sql.end({ timeout: 2 });
}
