/**
 * 出現と、スクロールに結んだ小さな動き。
 *  - 字がマスクから上がる [data-split=rise] ／ 罫が引かれ行が浮く [data-rules] ／ 写真が紙の下から現れる [data-unveil]
 *  - 薄墨から濃墨へ [data-ink]（スクラブ。字の濃さが読む速さで進む。間の写真の小片もそこで開く）
 *  - 視差 [data-parallax]（内側の写真だけ）
 *  - 横幅に合わせる大きな字 [data-fit]
 */
import { ScrollTrigger, naturalTop, onceVisible, entered, clamp } from './core';

export function initReveals() {
  entered.then(() => {
    onceVisible(document.querySelectorAll('[data-split="rise"], [data-rules]'), (el) => el.classList.add('is-in'));
    // 隠れている（clip-path で面積 0 の）写真は交差が取れないので、親で見る
    const unveils = Array.from(document.querySelectorAll<HTMLElement>('[data-unveil]'));
    onceVisible(unveils.map((u) => u.parentElement!), (p) => unveils.filter((u) => u.parentElement === p).forEach((u) => u.classList.add('is-in')));
  });

  document.querySelectorAll<HTMLElement>('[data-ink]').forEach((box) => {
    const parts = Array.from(box.querySelectorAll<HTMLElement>('[data-split="ink"]'));
    const chips = Array.from(box.querySelectorAll<HTMLElement>('[data-chip]'));
    const ns = parts.map((p) => Number(getComputedStyle(p).getPropertyValue('--n')) || 1);
    const total = ns.reduce((a, b) => a + b, 0);
    const apply = (P: number) => {
      let acc = 0;
      parts.forEach((p, i) => {
        const local = clamp((P * total - acc) / ns[i]!);
        p.style.setProperty('--p', local.toFixed(3));
        acc += ns[i]!;
      });
      chips.forEach((c) => c.classList.toggle('is-in', P >= Number(c.dataset.chip)));
    };
    ScrollTrigger.create({
      start: () => naturalTop(box) - innerHeight * 0.92,
      end: () => naturalTop(box) + box.offsetHeight - innerHeight * 0.62,
      onRefresh: (self) => apply(self.progress),
      onUpdate: (self) => apply(self.progress),
    });
  });

  document.querySelectorAll<HTMLElement>('[data-parallax]').forEach((el) => {
    const amt = Number(el.dataset.parallax || 0.12);
    const set = (p: number) => el.style.setProperty('--py', `${((p - 0.5) * -amt * innerHeight).toFixed(1)}px`);
    ScrollTrigger.create({
      start: () => naturalTop(el) - innerHeight,
      end: () => naturalTop(el) + el.offsetHeight,
      onRefresh: (self) => set(self.progress),
      onUpdate: (self) => set(self.progress),
    });
  });
}

/** 大きな字を、置き場所の幅いっぱいに（字幅の軸を変えても、幅は保つ） */
export function fitText() {
  document.querySelectorAll<HTMLElement>('[data-fit]').forEach((el) => {
    const box = el.parentElement!;
    const pad = parseFloat(getComputedStyle(box).paddingLeft) + parseFloat(getComputedStyle(box).paddingRight);
    const target = box.clientWidth - pad;
    // 字幅の軸は動くので、いちばん広い字幅（125）で測る
    const prev = el.style.getPropertyValue('--wdth');
    el.style.setProperty('--wdth', '125');
    el.style.fontSize = '100px';
    const w = el.getBoundingClientRect().width;
    if (w > 0) el.style.fontSize = `${((100 * target) / w).toFixed(2)}px`;
    if (prev) el.style.setProperty('--wdth', prev); else el.style.removeProperty('--wdth');
  });
}
