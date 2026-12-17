/** 午时论道题库。题目写的是这款游戏自己的规则，正确答案和解析只留在服务器。 */

export type QuizQuestion = {
  id: string;
  prompt: string;
  options: [string, string, string, string];
  answer: 0 | 1 | 2 | 3;
  explain: string;
};

export const QUESTION_SECONDS = 20;
export const PAPER_SIZE = 10;

const RAW: QuizQuestion[] = [
  {
    id: "stone",
    prompt: "这款游戏里，用来买东西、上交的货币叫什么？",
    options: ["灵石", "金币", "元宝", "仙玉"],
    answer: 0,
    explain: "账上的货币是灵石。",
  },
  {
    id: "qi-break",
    prompt: "炼气各层突破，会失败吗？",
    options: ["不会，必定成功", "会，并且扣一半修为", "会，并且掉回凡人", "不会失败，但要花灵石"],
    answer: 0,
    explain: "炼气一层到三层突破必定成功，不扣修为。",
  },
  {
    id: "later-break",
    prompt: "筑基之后如果突破失败，修为会怎样？",
    options: ["扣掉一部分已有修为", "一点不扣", "直接清零", "只扣灵石，修为不动"],
    answer: 0,
    explain: "筑基及以后失败会扣掉已有修为的两成。",
  },
  {
    id: "offline",
    prompt: "人下线之后，挂机修为还会增加吗？",
    options: ["会", "不会", "只有打开洞府才会计", "只有正在打首领才会计"],
    answer: 0,
    explain: "下线期间修为继续涨，回来在修炼页领。",
  },
  {
    id: "skill-slot",
    prompt: "已经学会的功法，不放进槽位，战斗里会释放吗？",
    options: ["不会", "会，学会就自动放", "只在首领战会放", "只在离线时会放"],
    answer: 0,
    explain: "只有放进槽位的功法才会在战斗里释放。",
  },
  {
    id: "fog-entry",
    prompt: "迷雾秘境从哪个页面进去？",
    options: ["洞府", "背包", "突破", "设置"],
    answer: 0,
    explain: "迷雾秘境的入口在洞府。",
  },
  {
    id: "alchemy",
    prompt: "洞府里可以炼丹吗？",
    options: ["可以", "不可以", "只有突破页可以", "只有邮件里可以"],
    answer: 0,
    explain: "炼丹在洞府里做。",
  },
  {
    id: "bag-full",
    prompt: "行囊满了，新掉落还能继续塞进去吗？",
    options: ["不能，要先腾出空位", "可以，行囊没有上限", "会自动把境界卖掉", "会自动把功法删掉"],
    answer: 0,
    explain: "行囊满了就不再收新掉落，要先分解或整理。",
  },
  {
    id: "break-button",
    prompt: "突破的大按钮在界面的哪里？",
    options: ["底栏正中", "背包最底下", "设置里", "邮件里"],
    answer: 0,
    explain: "突破是底栏正中的大按钮。",
  },
  {
    id: "mail",
    prompt: "传书从哪里打开？",
    options: ["顶栏", "药园地块上", "炼丹炉上", "迷雾格子里"],
    answer: 0,
    explain: "传书在顶栏打开。",
  },
  {
    id: "idle-target",
    prompt: "挂机时，人物是在做什么？",
    options: ["刷当前境界能打的关卡", "只加修为，不打怪", "只在挖矿", "只在看邮件"],
    answer: 0,
    explain: "挂机打的是当前选中的、这个境界能打的关。",
  },
  {
    id: "enhance",
    prompt: "穿上的装备可以强化吗？",
    options: ["可以", "不可以", "只有橙色可以", "只有戒指可以"],
    answer: 0,
    explain: "装备部位可以强化。",
  },
  {
    id: "scripture",
    prompt: "藏经阁是用来做什么的？",
    options: ["用重复的技能书研修已经会的功法", "把装备卖掉", "改登录密码", "抽新角色"],
    answer: 0,
    explain: "藏经阁只研修已经学会的功法，材料是重复的技能书。",
  },
  {
    id: "array",
    prompt: "每天的阵法接引做完以后，会永久增加攻击吗？",
    options: ["不会，做完领取这次的奖励", "会，永久加攻击", "会，直接提升一个大境界", "会，把行囊扩到无限"],
    answer: 0,
    explain: "阵法接引领的是这一次的奖励，不加永久攻击。",
  },
  {
    id: "server-combat",
    prompt: "战斗的输赢和伤害是谁算的？",
    options: ["服务器算好，手机负责播放", "只在手机上现算，服务器不管", "看这封邮件写什么", "看广告播了多久"],
    answer: 0,
    explain: "战斗结果由服务器结算，手机播放过程。",
  },
  {
    id: "break-gate",
    prompt: "修为攒够，就一定能突破吗？",
    options: ["还要看这一层的要求和成功率", "一定能", "只看灵石够不够", "只看行囊空不空"],
    answer: 0,
    explain: "修为只是突破的门槛之一，有的层还要先通关，筑基之后还有成功率。",
  },
  {
    id: "garden",
    prompt: "灵草种在哪里？",
    options: ["洞府药园", "历练地图的空地上", "背包格子里", "突破弹窗里"],
    answer: 0,
    explain: "灵草种在洞府药园。",
  },
  {
    id: "forge",
    prompt: "炼器主要是在造什么？",
    options: ["装备", "灵石", "境界", "传书"],
    answer: 0,
    explain: "炼器用图纸造装备。",
  },
  {
    id: "tabs",
    prompt: "底栏能去的几个主地方是？",
    options: ["修炼、历练、突破、洞府、背包", "只有修炼", "商城、抽卡、排行", "聊天、好友、宗门战"],
    answer: 0,
    explain: "底栏是修炼、历练、突破、洞府、背包。",
  },
  {
    id: "garden-puppet",
    prompt: "药园里已经种下的菜，会因为没派傀儡就停止生长吗？",
    options: ["不会，菜照常长", "会，不派傀儡立刻枯死", "会，必须有傀儡才开始计时", "会，菜会变成灵石"],
    answer: 0,
    explain: "药园生长不看傀儡派工，种下就会长。",
  },
  {
    id: "realm-speed",
    prompt: "境界越高，同样一段时间里挂到的修为通常怎样？",
    options: ["更多", "更少", "完全不变", "只加攻击，不加修为"],
    answer: 0,
    explain: "境界越高，每跳修为越多。",
  },
  {
    id: "boss",
    prompt: "历练里的首领，是拿来做什么的？",
    options: ["打过才能推进这一路的关卡", "只负责发邮件", "只负责改密码", "打完会删掉行囊"],
    answer: 0,
    explain: "首领用来推进关卡，有的境界突破前也要先打过指定关。",
  },
  {
    id: "power",
    prompt: "界面上的战力，和装备有关系吗？",
    options: ["有，穿上的装备会算进去", "没有，只看境界名字", "没有，只看邮件数量", "没有，只看在线时长"],
    answer: 0,
    explain: "战力把境界和穿上的装备算在一起。",
  },
  {
    id: "puppet-home",
    prompt: "傀儡是在哪个页面里派工的？",
    options: ["洞府", "突破", "设置", "传书"],
    answer: 0,
    explain: "傀儡派工在洞府。",
  },
  {
    id: "mastery",
    prompt: "已经学会的功法，研修从低到高是哪三档？",
    options: ["入门、小成、大成", "白、绿、蓝", "炼气、筑基、金丹", "一星、二星、三星"],
    answer: 0,
    explain: "藏经阁把功法从入门研修到小成，再大成。",
  },
  {
    id: "enhance-cost",
    prompt: "给装备部位强化，消耗的是什么？",
    options: ["炼器精粹", "突破丹", "传书", "境界"],
    answer: 0,
    explain: "强化加在部位上，花炼器精粹，不再花突破材料。",
  },
  {
    id: "equip-weapon",
    prompt: "装备部位里有武器吗？",
    options: ["有", "没有，只有衣服", "没有，只有称号", "没有，只有传书"],
    answer: 0,
    explain: "部位有武器、头盔、衣服、手套、鞋子和饰品。",
  },
  {
    id: "skill-page",
    prompt: "功法页面从哪里进？",
    options: ["修炼页", "底栏单独一格", "设置里", "登录页"],
    answer: 0,
    explain: "底栏没有功法格，入口在修炼页。",
  },
  {
    id: "boss-entry",
    prompt: "首领战从哪里进？",
    options: ["历练", "突破弹窗", "药园", "传书"],
    answer: 0,
    explain: "在历练页挑战，进入首领战。",
  },
  {
    id: "next-major",
    prompt: "炼气再往上，下一个大境界是？",
    options: ["筑基", "金丹", "元婴", "大乘"],
    answer: 0,
    explain: "大境界从炼气到筑基，再到金丹。",
  },
  {
    id: "three-layers",
    prompt: "一个大境界分成几层？",
    options: ["三层", "一层", "十层", "一百层"],
    answer: 0,
    explain: "每个大境界是一层、二层、三层。",
  },
  {
    id: "after-core",
    prompt: "金丹之后还有更高的大境界吗？",
    options: ["有，例如元婴", "没有，金丹是最后", "没有，筑基是最后", "没有，炼气是最后"],
    answer: 0,
    explain: "金丹之后还有元婴、化神、炼虚、合体、大乘。",
  },
  {
    id: "fail-share",
    prompt: "筑基突破失败，扣掉的是已有修为的多少？",
    options: ["两成", "全部", "一点不扣", "一半还多"],
    answer: 0,
    explain: "失败扣两成已有修为，炼气三层不会走到这一步。",
  },
  {
    id: "qualities",
    prompt: "装备品质里，比紫色更高的一档是？",
    options: ["橙色", "没有更高的", "红色", "彩色"],
    answer: 0,
    explain: "品质有白、绿、蓝、紫、橙。",
  },
  {
    id: "auto-decompose",
    prompt: "挂机时，能按品质自动分解装备吗？",
    options: ["能，自己勾选哪些品质", "不能", "只能自动删功法", "只能自动删灵石"],
    answer: 0,
    explain: "自动分解按你勾的品质处理掉落。",
  },
  {
    id: "shared-queue",
    prompt: "炼丹和藏经阁的队列是怎样算的？",
    options: ["两边共用一个队列", "各有一条无限队列", "藏经阁不用排队", "炼丹不用排队"],
    answer: 0,
    explain: "炼丹和藏经阁共用队列，满了要等空位。",
  },
  {
    id: "puppet-wood",
    prompt: "洞府傀儡的产线里有灵木吗？",
    options: ["有", "没有，只产灵石", "没有，只产传书", "没有，只产境界"],
    answer: 0,
    explain: "傀儡产线有肉、灵木、灵草和石料。",
  },
  {
    id: "puppet-hire",
    prompt: "再招募傀儡，消耗的是什么？",
    options: ["肉", "传书", "境界", "账号"],
    answer: 0,
    explain: "招募傀儡花的是肉。",
  },
  {
    id: "forge-place",
    prompt: "炼器在哪个页面？",
    options: ["洞府", "突破", "设置", "登录页"],
    answer: 0,
    explain: "炼器和药园、炼丹一样，都在洞府。",
  },
  {
    id: "fog-contents",
    prompt: "迷雾秘境里面有什么？",
    options: ["怪物和宝箱", "只有设置按钮", "只有登录框", "只有传书列表"],
    answer: 0,
    explain: "迷雾秘境里要打怪物，也能开宝箱。",
  },
  {
    id: "quiz-open",
    prompt: "午时论道每天什么时候开启？",
    options: ["中午 12:00", "凌晨 0:00", "傍晚 18:00", "随时都能开"],
    answer: 0,
    explain: "每天上海时间 12:00 开启。",
  },
  {
    id: "quiz-length",
    prompt: "午时论道一场开多久？",
    options: ["30 分钟", "一整天", "5 分钟", "直到你自己退出游戏"],
    answer: 0,
    explain: "12:00 开，12:30 散场。",
  },
  {
    id: "quiz-count",
    prompt: "一场午时论道要答几题？",
    options: ["10 题", "1 题", "100 题", "由你自己决定"],
    answer: 0,
    explain: "每天从题库里抽 10 题，所有人同一份。",
  },
  {
    id: "quiz-seconds",
    prompt: "午时论道每题限时多少秒？",
    options: ["20 秒", "没有限制", "1 秒", "300 秒"],
    answer: 0,
    explain: "每题 20 秒，超时算这题没答对。",
  },
  {
    id: "quiz-wrong",
    prompt: "答错的题，会发灵石吗？",
    options: ["不发", "和答对发一样多", "发双倍", "只发攻击"],
    answer: 0,
    explain: "只有答对才计灵石和修为。",
  },
  {
    id: "quiz-same",
    prompt: "同一天，不同修士答的题目一样吗？",
    options: ["一样", "每人完全不同", "只有同境界一样", "只有好友一样"],
    answer: 0,
    explain: "同一天所有人是同一份卷子。",
  },
  {
    id: "quiz-rank",
    prompt: "午时论道的名次，先看什么？",
    options: ["答对题数，一样再比用时", "谁先点开按钮", "谁的境界高", "谁的灵石多"],
    answer: 0,
    explain: "先比答对题数，再比谁用时更短。答对 0 题不进榜。",
  },
  {
    id: "quiz-streak",
    prompt: "连续第 3 天和第 7 天答完，有额外灵石吗？",
    options: ["有", "没有", "只有第一名有", "要先花灵石买"],
    answer: 0,
    explain: "连续答完的第 3 天和第 7 天各有一笔额外灵石。",
  },
  {
    id: "offline-chest",
    prompt: "下线再回来，这段离线收益从哪里领？",
    options: ["修炼页的宝箱", "只能放弃", "在设置里", "在登录页"],
    answer: 0,
    explain: "有未领的离线收益时，修炼页左下会出现宝箱。",
  },
  {
    id: "quiz-power",
    prompt: "午时论道答对多少题，会提高战斗攻击吗？",
    options: ["不会", "会永久加攻击", "会永久加暴击", "会直接提升境界"],
    answer: 0,
    explain: "论道只发灵石和一段修为，不改攻击和战力。",
  },
  {
    id: "scripture-new",
    prompt: "还没学会的功法，能拿到藏经阁研修吗？",
    options: ["不能，只能研修已经会的", "能，没学会也能研修", "能，研修完学会全部功法", "能，研修完换成装备"],
    answer: 0,
    explain: "要先学会，重复的技能书才能拿去研修。",
  },
  {
    id: "array-daily",
    prompt: "阵法接引可以每天做吗？",
    options: ["可以", "一辈子只能做一次", "只有突破时才出现", "只有打首领时才出现"],
    answer: 0,
    explain: "阵法接引是洞府里每天能做的小游戏。",
  },
  {
    id: "salvage",
    prompt: "行囊里的装备可以分解吗？",
    options: ["可以", "不可以", "只有传书可以", "分解会降低境界"],
    answer: 0,
    explain: "装备可以分解，行囊满了也可以从这里腾空位。",
  },
  {
    id: "realm-gate",
    prompt: "突破之前，有的境界要先打过指定关卡吗？",
    options: ["有的要", "全部都不用", "全部只看灵石", "全部只看传书"],
    answer: 0,
    explain: "炼气到金丹里，有的层突破前要先通关同名关。",
  },
  {
    id: "server-clock",
    prompt: "一道题有没有超时，以谁的时间为准？",
    options: ["服务器", "只看手机自己的钟", "看传书里的时间", "看你点了几次屏幕"],
    answer: 0,
    explain: "倒计时以服务器为准，手机上的数字只是显示。",
  },
  {
    id: "leave-mid",
    prompt: "答到一半离开，已经答过的题还在吗？",
    options: ["还在，回来接着答", "全部作废，要重头答", "直接算全对", "账号会被删掉"],
    answer: 0,
    explain: "离开只影响当时那一题的计时，答过的选择还在。",
  },
  {
    id: "close-rest",
    prompt: "12:30 还没答完，剩下的题怎么算？",
    options: ["算未答，不算答对", "全部算答对", "留到明天再补", "自动花灵石买成答对"],
    answer: 0,
    explain: "散场时没答的题记为未答，按已经答对的题发奖。",
  },
  {
    id: "cultivate-page",
    prompt: "挂机修炼的主画面是底栏哪一格？",
    options: ["修炼", "背包", "设置", "传书"],
    answer: 0,
    explain: "挂机在底栏第一格「修炼」。",
  },
  {
    id: "rank-mail",
    prompt: "午时论道的名次灵石，散场后送到哪里？",
    options: ["传书", "直接加攻击", "加进行囊格子", "加到境界名字上"],
    answer: 0,
    explain: "答对本身的灵石当场入账。名次灵石在散场后写信送到传书。",
  },
  {
    id: "zero-rank",
    prompt: "一题都没答对，会进当天的名次榜吗？",
    options: ["不会", "会排第一", "会和全对并列", "会按境界排进去"],
    answer: 0,
    explain: "答对 0 题不进榜，也没有名次灵石。",
  },
  {
    id: "speed-tie",
    prompt: "两个人答对的题数一样，谁排前面？",
    options: ["用时更短的", "境界更高的", "灵石更多的", "账号更长的"],
    answer: 0,
    explain: "答对题数相同，就比整场用时，短的在前。",
  },
  {
    id: "review-after",
    prompt: "十题都答完以后，还能看到自己每题选了什么吗？",
    options: ["能，在这一场的结果里", "不能，选完就删", "只能问客服", "要再花灵石"],
    answer: 0,
    explain: "答完可以回看每一题的选择、正确答案和解析。",
  },
];

function spread(question: QuizQuestion): QuizQuestion {
  const slot = (mix(question.id) % 4) as 0 | 1 | 2 | 3;
  const correct = question.options[question.answer] ?? question.options[0];
  const rest = question.options.filter((_, index) => index !== question.answer);
  rest.splice(slot, 0, correct);
  return { ...question, options: rest as QuizQuestion["options"], answer: slot };
}

export const BANK = RAW.map(spread);

function mix(text: string): number {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
  }
  return hash >>> 0;
}

/** 同一天所有人同一份卷子，按日期从题库里稳定抽十题。 */
export function paperFor(dayKey: string): QuizQuestion[] {
  return [...BANK].sort((a, b) => mix(`${dayKey}:${a.id}`) - mix(`${dayKey}:${b.id}`) || a.id.localeCompare(b.id)).slice(0, PAPER_SIZE);
}
