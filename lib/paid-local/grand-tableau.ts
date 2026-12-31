import { getDeepSpread } from "../deep-spreads";
import { lenormandCards } from "../lenormand-cards";
import type { PaidReading } from "./types";
import { LocalPaidError } from "./guard";
import { normalizeRelationshipContext } from "./relationship-context";

export function grandContext(reading: PaidReading) {
  const roles = normalizeRelationshipContext("grand_tableau", reading.relationship)!;
  const { positions } = getDeepSpread("grand_tableau");
  const { cards } = reading;
  if (cards.length !== 36 || positions.length !== 36 || cards.some(c => lenormandCards[c.number - 1]?.slug !== c.slug)) {
    throw new LocalPaidError("INVALID_CARDS", "请恢复原来的大桌牌记录。");
  }
  const names = { man: "男", woman: "女", unspecified: "不指定" };
  const role = (who: keyof typeof roles) => {
    const gender = roles[who];
    if (gender === "unspecified" || roles.selfGender === roles.otherGender) return "不绑定人物牌";
    return gender === "woman" ? "女人牌" : "男人牌";
  };
  const cell = (i: number) => `${i+1}号位·${positions[i].label}落${cards[i].nameZh}`;
  const neighbors = (i: number) => positions.flatMap((p,j) => {
    const y = p.row - positions[i].row, x = p.col - positions[i].col;
    if (Math.max(Math.abs(x),Math.abs(y)) !== 1) return [];
    return [cards[j].nameZh];
  });
  const man = cards.findIndex(c => c.number === 28);
  const woman = cards.findIndex(c => c.number === 29);
  const a = positions[man], b = positions[woman];
  const dx = b.col - a.col, dy = b.row - a.row;
  const distance = Math.max(Math.abs(dx), Math.abs(dy));
  const line = !dx || !dy || Math.abs(dx) === Math.abs(dy);
  const between = line ? Array.from({length: distance-1}, (_,k) => {
    const index = positions.findIndex(p => p.col === a.col + (k+1)*Math.sign(dx) && p.row === a.row + (k+1)*Math.sign(dy));
    return cards[index].nameZh;
  }) : [];
  const shared = neighbors(man).filter(card => neighbors(woman).includes(card));
  const link = distance === 1 ? "直接相邻" : line ? "同线，从男人牌到女人牌之间依次是" + between.join("、") : "不相邻且不同线，不存在中间牌";
  return [
    `我方：${names[roles.selfGender]}（${role("selfGender")}）。对方：${names[roles.otherGender]}（${role("otherGender")}）。未绑定的人物牌不能推定为其他具体人物。`,
    "系统核对表。每行先给实际落牌和宫位，再给同名宫中的另一条线索。分号两边各自独立。括号内的邻牌名单只供查证，不得复制到回答中。",
    ...positions.map((p,i) => {
      const card = cards[i];
      const own = cards[card.number - 1];
      const counterpart = card.number === i+1 ? "归本宫" : `${card.nameZh}宫里是${own.nameZh}牌`;
      return `第${p.row+1}行第${p.col+1}列 ${cell(i)}；${counterpart}（${card.nameZh}牌的邻牌：${neighbors(i).join("、")}）`;
    }),
    `人物牌几何关系：男人牌与女人牌${link}。共同邻牌：${shared.join("、") || "无"}。`,
    ...getDeepSpread("grand_tableau").paths.map(p => p.label + "：" + p.indices.map(i => cards[i].nameZh).join("、") + "（" + p.meaning + "）")
  ].join("\n");
}
