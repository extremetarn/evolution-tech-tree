// 进化科研台 · 封面
//
// 给工坊上的分支、组件与设计换一张自己的封面。选一张图，居中裁成 16:9，出两张：
// 封面 1600×900（至多 200 KB）与列表里用的缩略图 640×360（至多 64 KB）。
// 存不进上限就一档档降画质（先试 WebP，再试 JPEG）；降到底还超就说明白。
//
//   takeCover(file)   读一张图，出 { cover, thumb } 两张 data URL；不合规矩的抛出带一句话的错误
//
// 与工坊网页的编辑器（public/assets/editor.js 的 takeCover）同一种做法，上限取自 design.mjs 的 COVER_LIMITS，
// 存上去之前再用 checkCover 核一遍——两边认的是同一张图、同一套规矩。

import { COVER_LIMITS, checkCover, readDataUrl } from './design.mjs';

const TYPES = ['image/png', 'image/jpeg', 'image/webp'];
// 出来的两张多大：封面与列表里用的缩略图。
const SIZES = { cover: [1600, 900], thumb: [640, 360] };
const LIMITS = { cover: COVER_LIMITS.bytes, thumb: COVER_LIMITS.thumbBytes };
const QUALITIES = [0.92, 0.86, 0.78, 0.68, 0.56];

export async function takeCover(file) {
    if (!file) return null;
    if (!TYPES.includes(file.type)) throw new Error('只认 PNG、WebP、JPEG 的图片。');
    const bitmap = await createImageBitmap(file).catch(() => null);
    if (!bitmap) throw new Error('这张图打不开：换一张试试。');

    // 缩到刚好盖住整个画面，多出来的两头裁掉；带透明通道的图先垫一层工坊的底色，存成 JPEG 时透明处才不会发黑。
    const shot = (width, height) => {
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext('2d');
        context.fillStyle = '#0b131c';
        context.fillRect(0, 0, width, height);
        const scale = Math.max(width / bitmap.width, height / bitmap.height);
        context.drawImage(bitmap, (width - bitmap.width * scale) / 2, (height - bitmap.height * scale) / 2, bitmap.width * scale, bitmap.height * scale);
        return canvas;
    };
    const pack = (canvas, most) => {
        for (const type of ['image/webp', 'image/jpeg']) {
            for (const quality of QUALITIES) {
                const url = canvas.toDataURL(type, quality);
                if ((readDataUrl(url)?.length ?? Infinity) <= most) return url;
            }
        }
        return '';
    };

    const cover = pack(shot(...SIZES.cover), LIMITS.cover);
    const thumb = pack(shot(...SIZES.thumb), LIMITS.thumb);
    bitmap.close?.();
    if (!cover || !thumb) throw new Error('这张图压不到规定的大小以内：换一张细节少一些的试试。');

    const checked = checkCover({ cover, thumb });
    if (checked.problems.length) throw new Error(checked.problems[0]);
    return { cover, thumb };
}
