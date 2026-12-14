// 地平线 · 坐标在视图中计算。只用固定的图形词典生成 SVG，外部节点名不写进标记。
const symbols = {
    bio_cell: 'M6 26C-4 17 18 -4 26 6S15 35 6 26ZM13 18a3 3 0 1 0 6 0a3 3 0 1 0-6 0M12 11h.2M21 11h.2M10 22h.2',
    bio_multicell: 'M3 13a7 7 0 1 0 14 0a7 7 0 1 0-14 0M15 8a7 7 0 1 1 8 12M11 20a7 7 0 1 0 7-5M9 13h1M22 12h1M17 23h1',
    bio_bilateral: 'M2 20Q9 9 18 13T30 10Q24 26 11 20Q6 18 2 20ZM11 14l-1 5M16 13l-1 7M21 15l-1 5M25 15l-1 4',
    bio_notochord: 'M2 21Q14 9 30 16M5 18l-1-4m4 2v6m3-8-2-4m5 4v6m3-7-2-5m5 6v5m3-5-1-5m4 6v5',
    bio_tetrapod: 'M2 23Q7 23 12 17Q17 10 24 12L28 10L31 13L26 15Q22 15 18 18Q12 19 2 23ZM12 17l-3-4h4M15 18l2 5h-4M20 14l-1-6h-3M23 15l3 4h3',
    ear:'M7 15C4 1 27 0 25 14Q24 18 19 22C17 30 9 30 9 23M12 13C12 6 22 8 20 14Q20 16 16 17L15 21',
    eye:'M2 16Q16-3 30 16Q16 35 2 16ZM11 16a5 6 0 1 0 10 0a5 6 0 1 0-10 0M16 14v4',
    claw:'M4 16Q6 7 13 5Q8 12 9 17ZM11 19Q14 8 23 6Q17 13 16 21ZM19 22Q22 14 30 11Q25 17 24 25Z',
    horn:'M4 23Q11 17 11 5Q16 14 11 25ZM19 22Q25 14 27 5Q29 18 25 26Z',
    skin:'M4 13C12 1 30 6 27 17Q26 24 20 28M5 20Q12 7 20 12Q26 17 15 26M9 24Q18 13 18 17L14 21',
    tail:'M3 21Q9 22 17 12Q21 5 29 7Q25 9 21 18Q15 28 3 21Z',
    web:'M6 22L3 12L10 15L12 5L17 13L23 5L22 16L29 13L22 25Z',
    seam_fire:'M15 3C16 10 5 12 6 20C7 31 25 32 26 19L23 12L20 16Q21 8 15 3ZM16 19Q8 27 16 29Q23 28 16 19Z',
    seam_stone_tools:'M6 24L9 10L19 3L26 12L23 23L14 29ZM9 10L16 13L26 12M16 13L14 23L23 23',
    seam_language:'M4 6H28V22H18L10 28V22H4ZM10 12H22M10 17H18',
    tech_the_wheel:'M4 16A12 12 0 1 0 28 16A12 12 0 1 0 4 16M16 4V28M6 10L26 22M6 22L26 10',
    tech_mining:'M5 27L22 10M8 6Q25 2 26 24Q19 10 8 6Z',
    tech_astrology:'M13 4L15 12L23 15L15 17L13 27L10 17L3 15L10 12ZM25 3V9M22 6H28M24 22v6M21 25h6',
    tech_pottery:'M9 4H23L20 9Q30 16 21 28H11Q2 16 12 9ZM12 9H20M8 16H24M8 21H24',
    tech_sailing:'M3 20H29L24 27H9ZM15 4V17H5ZM19 6L27 17H19Z',
    tech_animal_husbandry:'M9 11Q3 11 3 5Q6 9 12 8H20Q26 9 29 5Q29 11 23 11L21 25Q16 31 11 25ZM12 15H13M19 15H20M11 22Q16 19 21 22',
    tech_irrigation:'M16 3C13 9 6 15 8 21C10 30 22 30 24 21C26 15 19 9 16 3ZM12 19Q12 23 16 24',
    tech_writing:'M5 27L12 16Q14 5 28 4Q26 19 15 20ZM11 22L22 10M14 28H27',
    tech_masonry:'M3 7H29V25H3ZM3 13H29M3 19H29M16 7V13M10 13V19M22 13V19M16 19V25',
    tech_archery:'M4 6Q22 4 26 26ZM4 28L28 4M21 5L28 4L27 11',
    tech_bronze_working:'M5 11H27L22 17L17 19V23L23 27H8L12 23V19L5 15ZM9 7H19',
    civic_code_of_laws:'M16 8Q10 4 3 6V24Q9 22 16 26Q23 22 29 24V6Q22 4 16 8V26M7 12L12 13M20 13L25 12',
    civic_foreign_trade:'M4 10H28L21 4M28 22H4L11 28',
    bio_warmblood:'M16 27C-9 11 9-1 16 11C23-1 41 11 16 27ZM5 16H11L14 12L17 20L20 16H27',
    bio_brain:'M16 6Q9 0 7 10Q1 11 5 18Q2 27 12 27L16 25L20 27Q30 27 27 18Q31 11 25 10Q23 0 16 6V25M7 10L11 13M25 10L21 13M5 18L10 19M27 18L22 19',
    bio_upright:'M13 6a3 3 0 1 0 6 0a3 3 0 1 0-6 0M4 12H28M16 12V19L9 29M16 19L23 29',
    wing:'M6 27Q3 10 29 4L22 12H26L18 19H22L13 25ZM6 27L17 15',
    voice:'M4 12H9L17 6V26L9 20H4ZM21 11Q26 16 21 21M25 6Q33 16 25 26',
    ME:'M5 25L16 5L27 25ZM11 21H21M4 12L16 28L28 12',
    S:'M10 10a4 4 0 1 0 8 0a4 4 0 1 0-8 0M4 27Q4 18 14 18Q24 18 24 27ZM22 7Q29 10 22 15M23 19Q29 20 29 26',
    BLOOD:'M16 3Q-4 27 16 29Q36 27 16 3ZM11 19l3 5',
    ADAPT:'M5 24Q0 7 28 5Q28 31 5 24ZM3 29L21 12',
    TECH:'M10 20Q0 6 16 4Q32 6 22 20L21 23H11ZM13 28h6M16 22v-7',
    CIVIC:'M3 12L16 4L29 12ZM7 15v9M13 15v9M19 15v9M25 15v9M4 28h24',
    SPECIES:'M6 4C6 18 26 14 26 28M26 4C26 18 6 14 6 28M9 9h14M10 22h12M7 27h18',
    LUCK:'M16 2L20 12L30 16L20 20L16 30L12 20L2 16L12 12Z',
    P:'M4 9C10-1 35 16 28 23S-1 17 4 9ZM28 9C22-1-3 16 4 23S33 17 28 9ZM16 16h.1',
    E:'M4 24L17 11L13 7L20 4L29 13L25 17L21 14L9 28Z',
    G:'M16 3V29M3 16H29M7 16a9 9 0 1 1 18 0a9 9 0 1 1-18 0',
    M:'M4 7L16 3L28 7Q28 23 16 29Q4 23 4 7ZM16 9V21',
    A:'M4 25L16 4L28 25L16 19Z',
    workshop:'M4 10L16 4L28 10V22L16 28L4 22ZM4 10L16 16L28 10M16 16V28',
};
const categories = [
    [/眼|视|侦测|扫描|雷达/, 'eye'], [/羽|翼|飞行/, 'wing'], [/手|攀握/, 'web'], [/感知|心灵|脑|敏思|共感|心语/, 'bio_brain'],
    [/星体|天文|引力|占星/, 'tech_astrology'], [/贸易|市场|运输|物流/, 'civic_foreign_trade'], [/船|舰|航海|港口/, 'tech_sailing'],
    [/能量|电力|物理|原子|量子/, 'P'], [/军|防御|装甲|护盾|城墙/, 'M'], [/火|燃烧|热|熔/, 'seam_fire'],
    [/工程|建筑|矿|工具|工艺|技艺/, 'E'], [/农|林|树|植物|生态/, 'ADAPT'], [/语言|通信|广播/, 'seam_language'],
    [/法|教育|哲学|文献|学术/, 'civic_code_of_laws'], [/水|海洋|液态/, 'tech_irrigation'], [/种族|遗传|基因/, 'SPECIES'],
];
const icons = new Map();
export function glyph(item) {
    const id = item.id.split('_')[1];
    const path = item.workshop ? symbols.workshop : item.kind === 'grown' ? symbols.ADAPT
        : (Object.hasOwn(symbols, item.id) && symbols[item.id]) || (item.id.startsWith('bio_') && Object.hasOwn(symbols, id) && symbols[id])
        || symbols[categories.find(([match]) => match.test(item.name))?.[1]]
        || (Object.hasOwn(symbols, item.lane) && symbols[item.lane]) || symbols.LUCK;
    const ink = item.status === 'learned' ? '#232126' : item.status === 'locked' ? '#99989b' : '#b3fafa';
    const key = path + ink;
    if (!icons.has(key)) icons.set(key, 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(
        '<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 32 32"><path fill="none" stroke="' + ink +
        '" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round" d="' + path + '"/></svg>'));
    return icons.get(key);
}

// 原生质的主干沿中轴，成对的血统线上下排开。新增分支始终有独立位置。
const origin = new Map();
for (const [row, ids] of [
    [0, 'cell multicell bilateral notochord tetrapod'],
    [-2, '... ear_1 ear_2 ear_3 claw_1'], [-1, '... eye_1 eye_2 eye_3 tail_1'],
    [1, '.... horn_1 horn_2 web_1'], [2, '.... skin_1 skin_2'],
]) {
    let col = 0;
    for (const part of ids.split(' ')) {
        if (part.startsWith('.')) col += part.length;
        else origin.set('bio_' + part, { x: 140 * col++, y: row * 98 + Math.sign(row) * 39 });
    }
}

export function mapBoard(board) {
    const first = board.era.id === 'protoplasm';
    let extra = 0;
    const nodes = board.nodes.map(item => {
        const major = item.lane === 'TRUNK' || board.era.milestones?.includes(item.id);
        const point = !first ? { x: item.x, y: item.y * 1.46 }
            : origin.get(item.id) ?? { x: (7 + Math.floor(extra / 5)) * 140, y: (extra++ % 5 - 2) * 109 };
        return { ...item, ...point, major };
    });
    return { nodes, lanes: first ? [] : board.lanes.map(lane => ({ ...lane, y: lane.y * 1.46 })) };
}
