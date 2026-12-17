/**
 * 逢识。三块是同一套事：
 * 路上的人问一句，选项记下，错过了人还在；
 * 闻舟每天四次，赠礼、切磋、索取各一次，闲谈可以重复，四件事共用这四次；
 * 交情到相熟他才交代去哪，办完再回来领。
 * 奖励只有灵石和按境界结算的修为分钟，不进战力。
 */

export const PERSON = { name: "闻舟", title: "路上的故人" } as const;

export const RULES = {
  actions: 4,
  gift: { stones: 25, affinity: 8 },
  spar: { stones: 36, minutes: 4, affinity: 4 },
  demand: { need: 16, stones: 50, failAffinity: 6 },
  talk: { affinity: 3 },
  visit: { need: 12, stones: 22 },
  errandNeed: 20,
  stay: 40,
  companyPause: 28,
  companyMinutes: 6,
} as const;

export type RewardBits = { stones?: number; minutes?: number; affinity?: number };

export type VisitorOption = {
  id: string;
  label: string;
  line: string;
  reward: RewardBits;
};

export type VisitorDef = {
  id: string;
  name: string;
  place: string;
  prompt: string;
  options: VisitorOption[];
};

export type ErrandBonus = { visitorId: string; optionId: string; stones: number };

export type ErrandDef = {
  id: string;
  title: string;
  detail: string;
  stageSlug: string | null;
  reward: RewardBits;
  bonus?: ErrandBonus;
};

export const VISITORS: VisitorDef[] = [
  {
    id: "lusheng",
    name: "芦生",
    place: "渡口",
    prompt: "雾还压在水面上。你打算怎么过去？",
    options: [
      { id: "pole", label: "自己撑过去", line: "他把竹竿递过来，岸边留下四十块灵石。", reward: { stones: 40 } },
      { id: "wait", label: "等雾散了再走", line: "雾散的这一阵，修为自己往前走了一截。", reward: { minutes: 6 } },
      { id: "ask", label: "问他水下有没有浅滩", line: "他把浅滩的位置说了一遍。这份水路，闻舟会算在你头上。", reward: {} },
    ],
  },
  {
    id: "tao",
    name: "陶姑姑",
    place: "井边",
    prompt: "井绳是新的。你要不要打一桶？",
    options: [
      { id: "draw", label: "打一桶带走", line: "水是凉的。井栏上多了二十八块灵石。", reward: { stones: 28 } },
      { id: "leave", label: "把绳子放回去", line: "绳子回到原处。闻舟在旁边多看了你一眼。", reward: { affinity: 6 } },
      { id: "mark", label: "在井栏刻个记号", line: "刻痕留在井栏上。回来的时候认得出。", reward: {} },
    ],
  },
];

export const ERRANDS: ErrandDef[] = [
  {
    id: "wolf_post",
    title: "黑风岭的狐",
    detail: "闻舟说黑风岭·二还有赤眼狐妖挡路。打过去，再回来领。",
    stageSlug: "lianqi_2",
    reward: { stones: 70 },
    bonus: { visitorId: "lusheng", optionId: "ask", stones: 20 },
  },
  {
    id: "ridge_post",
    title: "岭上的蟒",
    detail: "再往前，黑风岭·三的毒牙蟒。办完回到闻舟这里。",
    stageSlug: "lianqi_3",
    reward: { stones: 40, minutes: 5 },
  },
  {
    id: "bring_back",
    title: "回渡口",
    detail: "两处都办完了。回到芦生那里，把路上的事说一声。",
    stageSlug: null,
    reward: { stones: 80, affinity: 10 },
    bonus: { visitorId: "tao", optionId: "mark", stones: 15 },
  },
];

export function bandName(affinity: number): string {
  if (affinity >= RULES.stay) return "留驻";
  if (affinity >= RULES.errandNeed) return "相熟";
  return "相识";
}

export function acquaintanceDay(now: Date): string {
  const shifted = new Date(now.getTime() + 8 * 3_600_000);
  const month = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  const day = String(shifted.getUTCDate()).padStart(2, "0");
  return `${shifted.getUTCFullYear()}-${month}-${day}`;
}
