// 进化科研台 · 常驻注入
//
// 有些东西每一轮都得在叙事眼前，不然写着写着就走了样：现在在研什么、能立项什么，这个种族长什么样、信什么、
// 有哪些自己的东西。插件把它们写成本会话知识书里的蓝灯条目，内容按最新快照重算，变了才写盘。
// 这里是算内容与增删条目的部分，不碰文件；知识书的读写接在现成的聊天知识书存取上。
// 这一局装着的分支按名字触发的那些条目（档案与详解）不在常驻之列，见 workshop-lore.mjs；它的节点在「当前科研」里
// 与树上原有的节点同一个写法，不另列。

import { EVOLUTION, REVIVE_STABLE, STAGNATION_YEARS, ZEROING_PRESSURE, buildMeter, countText, designsOf, predictedForm, queuedOf, resolve } from './engine.mjs';

// 每一项至多列这么多件；多出的只列名字。
const LIMIT = 12;
const str = value => (typeof value === 'string' ? value : '');
const num = value => (Number.isFinite(Number(value)) ? Number(value) : 0);
// 从开局算起的年数：上了万与亿的照进位写（生命萌芽一段岁月动辄上亿年），不到一位小数点后留一位。
const years = value => (num(value) >= 1e4 ? countText(num(value)) : String(Math.round(num(value) * 10) / 10));

// 这个时代此刻的处境：往前走、停住了，还是在废土里。叙事每一回都得看见这一行，不然写着写着就忘了门槛冻着。
// 末尾带上叙事时间：他在哪一年，从开局算起过了多少年。科研与建造都照这个时间走。
function seasonText(era, civ, research) {
    const gate = num(era.pressure);
    const pressure = num(civ.推进力);
    const when = `纪年 ${str(civ.纪年) || '未定'}（从开局算起 ${years(research?.$岁)} 年）`;
    if (civ.状态 === '废土') {
        return `${era.name}｜废土：研究慢一半，推进力连着 ${STAGNATION_YEARS} 年压在 ${ZEROING_PRESSURE} 以下就坠到归零；出路是复兴——稳定回到 ${REVIVE_STABLE}、人口回到坠落时、手里有旧世界的钥匙，三者齐了由玩家确认。${when}`;
    }
    if (civ.状态 === '停滞') {
        return `${era.name}｜停滞：推进力 ${pressure}，门槛 ${gate}——研究慢一半，出路冻着；推进力回到门槛以上，再来一件由头（外来冲击、改革功业、机遇）才破得开。${when}`;
    }
    return `${era.name}｜推进力 ${pressure}／门槛 ${gate}｜前进｜${when}`;
}

// 气质：五条轴里最打眼的两条，加上照这样下去会成什么形态。判过形态之后改写形态本身。
// 倾向由脚本重算，叙事不写它；这里只是把它摆到叙事眼前，免得写到星海才发现文明变成了另一种东西。
function bearingText(tree, index) {
    const table = index.tendency;
    if (!table?.axes?.length) return '';
    const civ = tree.文明;
    const form = civ.形态 ?? {};
    if (str(form.类型)) {
        const color = str(form.底色) ? `｜${form.底色}` : '';
        return `形态：${form.类型}${color}（${str(form.定于) || '进星海'}时定的，此后不改）`;
    }
    const score = civ.倾向 ?? {};
    const rows = table.axes.map(axis => {
        const value = Number(score[axis.id]) || 0;
        return { name: value >= 0 ? axis.id : str(axis.far), value: Math.abs(value) };
    }).filter(row => row.value >= 20).sort((first, second) => second.value - first.value).slice(0, 2);
    if (!rows.length) return '';
    const form0 = predictedForm(index, tree);
    return `气质：偏${rows.map(row => `${row.name} ${row.value}`).join('、')}（照这样下去，${form0 && form0 !== '定居' ? `进星海会是${form0}` : '进星海还是定居'}）`;
}

// 常驻项：名称就是条目的备注。
export const RESIDENT = [
    { name: '当前科研', order: 930 },
    { name: '种族与文化', order: 931 },
    { name: '奇观与巨构', order: 932 },
];
// 条目上认领常驻项的标记。
export const RESIDENT_FLAG = 'jinhuaResident';

// 一项增减怎么写：带正负号；按百分比加的带百分号，按点加的不带。是哪一样，看词条表。
export function changeText(index, name, value) {
    return `${Number(value) >= 0 ? '+' : ''}${value}${index.terms.get(name)?.kind === '百分比' ? '%' : ''}`;
}

// 效果写成一行：稳定 +3、科研 +5%。
export function effectText(effects, index) {
    return Object.entries(effects ?? {}).map(([name, value]) => `${name} ${changeText(index, name, value)}`).join('、');
}

// 现在在研什么、能立项什么、上回做成了什么。叙事申报时要点名节点，所以写成「名称〔ID〕」。
export function researchText(tree, index, details, era) {
    const research = tree.科研;
    const lines = ['【当前科研】（这一局的科研现状，随叙事时间更新）'];
    if (era) lines.push(seasonText(era, tree.文明, research));
    const active = Object.entries(research.在研);
    lines.push(active.length ? '在研：' : '在研：无');
    for (const [id, project] of active.slice(0, LIMIT)) {
        const node = index.byId.get(id);
        // 释义：树上的节点看全树里的档案，这一局装的分支里的节点看分支里写的，长出来的新枝看它自己的说明。
        const summary = details?.get(id)?.summary ?? (node?.workshop ? node.summary : research.$新枝[id]?.说明) ?? '';
        const boost = node?.boost ? `｜提升条件：${node.boost}` : '';
        // 巨构吃的是合金，与走研究的那几样同一把尺，单位另写一个。
        const unit = project.类别 === '巨构' ? ' 合金' : '';
        lines.push(`- ${project.名称}〔${id}〕（${project.类别}）｜${Math.round(project.进度)} / ${project.花费}${unit}${boost}${summary ? `｜${summary}` : ''}`);
    }
    const ready = research.可立项.slice(0, LIMIT);
    lines.push(research.可立项.length ? '可立项：' : '可立项：无');
    for (const item of ready) {
        const summary = details?.get(item.ID)?.summary ?? index.byId.get(item.ID)?.summary;
        lines.push(`- ${item.名称}〔${item.ID}〕（${item.类别}）${summary ? `：${summary}` : ''}`);
    }
    if (research.可立项.length > LIMIT) lines.push(`- 其余只列名字：${research.可立项.slice(LIMIT).map(item => item.名称).join('、')}。`);
    // 排着队的：别的一样不缺，只差这条泳道空出来。不列进可立项，叙事不必替它申报；说一声是哪条线、线上是谁。
    // 同一条线上排着的写在一起，线上是谁只说一遍。
    const queued = era ? queuedOf(index, tree) : [];
    if (queued.length) {
        const groups = new Map();
        for (const item of queued.slice(0, LIMIT)) {
            const who = `${item.lane}线上是${item.rivals.join('、')}`;
            groups.set(who, [...(groups.get(who) ?? []), `${item.name}〔${item.id}〕`]);
        }
        const rest = queued.slice(LIMIT);
        lines.push(`排着队，等泳道空出来就能立项：${[...groups].map(([who, names]) => `${who}——${names.join('、')}`).join('；')}。`
            + (rest.length ? `其余只列名字：${rest.map(item => item.name).join('、')}。` : ''));
    }
    // 进化点与买得了的部件：演化的时候（生命萌芽、部落）与废土里日子往前走就攒；定种之后不攒，只剩手上这一池。
    const points = num(research.进化点);
    const sells = Array.isArray(research.可购买) ? research.可购买.filter(item => item && item.ID) : [];
    if (points || sells.length) {
        const rate = num(EVOLUTION.base[era?.act]);
        const sources = Object.entries(EVOLUTION.sources).map(([name, value]) => `${name} +${value}`).join('、');
        lines.push(rate
            ? `进化点：手上有 ${points} 点。日子往前走就攒，一段岁月 ${rate} 点；这一回的剧情里占了来由的（${sources}），报进「科研.申报.进化」，每样再加。同一场戏里日子不动就不攒。`
            : `进化点：手上有 ${points} 点。物种定了型，不再攒，花一点少一点。`);
        if (sells.length) {
            lines.push('可购买（花进化点，买下即时生效）：');
            for (const item of sells.slice(0, LIMIT)) {
                const summary = details?.get(item.ID)?.summary ?? index.byId.get(item.ID)?.summary;
                lines.push(`- ${item.名称}〔${item.ID}〕（${item.类别}）${num(item.花费)} 点进化点${summary ? `：${summary}` : ''}`);
            }
            if (sells.length > LIMIT) lines.push(`- 其余只列名字：${sells.slice(LIMIT).map(item => `${item.名称} ${num(item.花费)} 点`).join('、')}。`);
        }
    }
    // 坠落之后：遗存还能用、造不出来；失传的要等走回那个时代再找回来。叙事照着写废墟与传说。
    const named = ids => ids.slice(0, LIMIT).map(id => `${index.byId.get(id)?.name ?? id}〔${id}〕`).join('、')
        + (ids.length > LIMIT ? `，其余 ${ids.length - LIMIT} 件只列名字` : '');
    if (research.$遗存.length) lines.push(`遗存（还能用，造不出来；重造是逆向工程）：${named(research.$遗存)}`);
    if (research.$失传.length) {
        const where = era?.kind === 'wasteland' ? '废土里造不出来，等复兴之后走回那个时代再' : '';
        lines.push(`失传（${where}按四成花费找回）：${named(research.$失传)}`);
    }
    const last = [...research.上回.完成.map(name => `完成「${name}」`), ...research.上回.事件];
    lines.push(`上回：${last.length ? last.join('；') : '没有值得记的事'}`);
    lines.push(`至此 ${str(tree.文明.纪年) || '纪年未定'}，从开局算起 ${years(research.$岁)} 年。`);
    return lines.join('\n');
}

// 这个种族长什么样、信什么、有哪些自己的东西。长成的新枝按类归：部件归身体，科技是独门技艺，思想里小类是节庆的归节日。
export function identityText(tree, index) {    const race = tree.种族;
    const civ = tree.文明;
    const lines = ['【种族与文化】（这一局长出来的样子，随叙事时间更新）'];
    lines.push([race.名称, race.起源环境, race.食性].filter(Boolean).join('｜') + (race.描述 ? `：${race.描述}` : ''));
    const looks = Object.entries(race.样貌 ?? {}).filter(([, value]) => value).map(([slot, value]) => `${slot}＝${value}`);
    if (looks.length) lines.push(`样貌：${looks.join('，')}`);
    const traits = Object.entries(race.特性 ?? {}).filter(([, value]) => value !== '' && value !== 0).map(([name, value]) => (typeof value === 'number' ? `${name} ${value}` : value));
    if (traits.length) lines.push(`特性：${traits.join('，')}`);
    if (civ.哲学) lines.push(`哲学：${civ.哲学}`);
    if (civ.社会形态) lines.push(`社会形态：${civ.社会形态}`);
    const bearing = bearingText(tree, index);
    if (bearing) lines.push(bearing);
    const grown = Object.values(tree.科研.$新枝).filter(item => item.阶段 === '长成');
    const groups = [
        ['身体', grown.filter(item => item.类型 === '部件')],
        ['独门技艺', grown.filter(item => item.类型 === '科技')],
        ['节日', grown.filter(item => item.类型 === '思想' && item.小类 === '节庆')],
        ['思想与制度', grown.filter(item => item.类型 === '思想' && item.小类 !== '节庆')],
    ];
    for (const [label, items] of groups) {
        if (!items.length) continue;
        lines.push(`${label}：`);
        for (const item of items.slice(0, LIMIT)) {
            const effects = effectText(item.效果, index);
            lines.push(`- ${item.名称}${label === '思想与制度' ? `（${item.小类}）` : ''}：${item.说明}${effects ? `（${effects}）` : ''}`);
        }
        if (items.length > LIMIT) lines.push(`- 其余只列名字：${items.slice(LIMIT).map(item => item.名称).join('、')}。`);
    }
    // 编入这一局的建筑风格与节日：是这一局的风物，各列一行，写着它们的样子与规矩。
    const made = Object.values(designsOf(civ.$设计));
    for (const [cls, label] of [['building', '建筑'], ['festival', '节日']]) {
        const items = made.filter(item => item.类 === cls);
        if (!items.length) continue;
        lines.push(`${label}：`);
        for (const item of items.slice(0, LIMIT)) lines.push(`- ${item.名}${item.文 ? `：${item.文.replace(/\n/g, ' ')}` : ''}`);
    }
    return lines.join('\n');
}

// 这一局立起来的奇观与巨构：每件一行，建成的写着加成，在建的写着进度。它们各是什么样子，另有按名字触发的条目（design-lore.mjs）。
export function monumentText(tree, index, era) {
    const made = Object.values(designsOf(tree.文明.$设计)).filter(item => item.类 === 'wonder' || item.类 === 'megastructure');
    if (!made.length) return '';
    const meter = era ? buildMeter(era) : '';
    const lines = ['【奇观与巨构】（这一局立起来的，随叙事时间更新）'];
    for (const item of made) {
        const bonus = Object.entries(item.效 ?? {}).map(([name, value]) => `${name} ${changeText(index, name, value)}`).join('、');
        const works = tree.文明.造物[item.名];
        if (works?.状态 === '在建') {
            lines.push(`- ${item.名}（${item.类 === 'wonder' ? '奇观' : '巨构'}）在建：${Math.round(num(works.进度))} / ${num(works.花费)}${meter ? ` ${meter}` : ''}`);
            continue;
        }
        const when = works?.建成纪年 ? `，${works.建成纪年}建成` : '';
        lines.push(`- ${item.名}（${item.类 === 'wonder' ? '奇观' : '巨构'}）${works?.状态 === '建成' ? `建成${when}` : works ? '在建' : '未动工'}${bonus ? `：${bonus}` : ''}`);
    }
    return lines.join('\n');
}

// 按一份快照算出各常驻项的内容。不是本卡的变量树时返回空对象；没有内容的项不列。
export function residentTexts(index, details, statData) {
    if (!statData?.文明 || !statData?.科研) return {};
    const { tree, era } = resolve(index, statData);
    // 还没开局的会话（认不出时代）不写任何东西。
    if (!era) return {};
    const text = { 当前科研: researchText, 种族与文化: identityText, 奇观与巨构: monumentText };
    return Object.fromEntries(RESIDENT.map(item => [item.name, text[item.name](tree, index, details, era)]).filter(([, content]) => content));
}

function nextUid(entries) {
    let uid = 0;
    while (Object.hasOwn(entries, uid)) uid++;
    return uid;
}

export function residentEntry(entry) {
    return RESIDENT.some(item => item.name === entry?.[RESIDENT_FLAG]) ? entry[RESIDENT_FLAG] : '';
}

// 把这本书里的常驻条目全部摘掉，返回有没有摘下东西。
export function clearResident(book) {
    let removed = false;
    for (const uid of Object.keys(book.entries)) {
        if (!residentEntry(book.entries[uid])) continue;
        delete book.entries[uid];
        removed = true;
    }
    return removed;
}

// 把算好的内容落进知识书：每项一条蓝灯，常驻、不占世界书的预算、不参与递归。内容没变就不动。
// texts 里没有的项，条目删掉。返回知识书是否有改动。
export function putResident(book, template, texts) {
    let changed = false;
    for (const item of RESIDENT) {
        const content = texts[item.name];
        const existing = Object.values(book.entries).find(entry => entry[RESIDENT_FLAG] === item.name);
        if (typeof content !== 'string') {
            if (existing) {
                delete book.entries[existing.uid];
                changed = true;
            }
            continue;
        }
        if (!existing) {
            const uid = nextUid(book.entries);
            book.entries[uid] = {
                ...structuredClone(template), uid, comment: item.name, content,
                constant: true, addMemo: true, order: item.order, preventRecursion: true, excludeRecursion: true,
                ignoreBudget: true, [RESIDENT_FLAG]: item.name,
            };
            changed = true;
        } else if (existing.content !== content) {
            existing.content = content;
            changed = true;
        }
    }
    return changed;
}
