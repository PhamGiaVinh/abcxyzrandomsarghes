import type { Locale } from "./publicKnowledge.ts";

const prompts = {
  event: {
    vi: "Bạn cho mình biết tên giải và flight muốn hỏi nhé?",
    en: "What is the tournament name and which starting flight do you mean?",
    "zh-CN": "请问赛事名称和起始组别是什么？",
    ko: "대회 이름과 참가하려는 플라이트를 알려 주시겠어요?",
    ja: "大会名と対象のフライトを教えてください。",
    th: "ขอชื่อรายการและไฟลต์ที่ต้องการสอบถามด้วยค่ะ",
  },
  flight: {
    vi: "Bạn đang hỏi về flight của giải đấu hay chuyến bay?",
    en: "Do you mean a tournament flight or an airline flight?",
    "zh-CN": "您指的是比赛的起始组别，还是飞机航班？",
    ko: "대회 플라이트를 말씀하시나요, 아니면 항공편인가요?",
    ja: "大会のフライトですか、それとも飛行機の便ですか？",
    th: "หมายถึงไฟลต์การแข่งขันหรือเที่ยวบินคะ",
  },
};
export type Clarification = keyof typeof prompts;
export function clarificationText(kind: Clarification, locale: Locale) {
  if (!Object.hasOwn(prompts, kind) || !Object.hasOwn(prompts[kind], locale)) {
    throw Error("invalid clarification");
  }
  return prompts[kind][locale];
}
