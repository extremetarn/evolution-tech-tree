// 进化科研台 · 设计的条目
//
// 编入这一局的奇观与巨构得让叙事知道它们是什么、给了什么。两处：
//   常驻   「奇观与巨构」一条蓝灯总表，每件一行：名字与加成（resident.mjs）
//   详情   每件一条绿灯，写到它的名字时带进来：加成、整体描述、各处的样子与写下的几栏
// 建筑与节日不另立条目：它们是这一局的风物，列在常驻的「种族与文化」里。
// 都落在这一会话的知识书里：按最新快照重算，变了才写盘。增删条目的那两段与分支的条目共用（workshop-lore.mjs）。

import { designsOf } from './engine.mjs';
import { changeText } from './resident.mjs';

// 条目上认领这些条目的标记：值写着它属于哪一件设计，重算时按它认回旧条目。
export const DESIGN_FLAG = 'jinhuaDesign';
// 只有这两类各立一条详情；次序与扫描深度与树上的详情档案相同（排在科技条目之后，预算不够先舍它）。
const KINDS = { wonder: '奇观', megastructure: '巨构' };
const ORDER = 5;
const SCAN = 2;

export function designEntry(entry, flag = DESIGN_FLAG) {
    return typeof entry?.[flag] === 'string' ? entry[flag] : '';
}

// 一件设计的加成写成一行：文化+10%、生产力+5%（与科技档案的效果同一个写法）。
const bonusOf = (made, index) => Object.entries(made.效 ?? {}).map(([name, value]) => name + changeText(index, name, value)).join('、');

// 一份快照上编入的奇观与巨构该有哪些条目。每一条：标记、备注、触发的词、正文、次序与扫描深度。
export function designEntries(index, tree) {
    return Object.entries(designsOf(tree?.文明?.$设计)).flatMap(([id, made]) => {
        if (!KINDS[made.类]) return [];
        const bonus = bonusOf(made, index);
        return [{
            [DESIGN_FLAG]: `设计·${id}`, comment: `${KINDS[made.类]} · ${made.名}`, keys: [made.名],
            order: ORDER, scan: SCAN,
            content: ['<detail>', `【${KINDS[made.类]}｜${made.名}】`, bonus ? `加成：${bonus}。` : '', made.文 ?? '', '</detail>'].filter(Boolean).join('\n'),
        }];
    });
}
