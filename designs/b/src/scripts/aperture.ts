/**
 * シグネチャー：額の写真がひらく（スクロールで前後に動かせる＝スクラブ）。
 * 小さな額の大きさ（winW×winH）から全画面へ。中の写真の倍率は、額の高さ・幅を常に覆うように縮尺 s0→1。
 * 両隣の額は、ひらく額に押されて外へ退き、消える。ひらききると章の題が字ごとに現れる。
 */
import { ScrollTrigger, sheetTops, clamp, lerp, easeInOut, isSP } from './core';

export function initApertures() {
  document.querySelectorAll<HTMLElement>('[data-aperture]').forEach((ap) => {
    const win = ap.querySelector<HTMLElement>('[data-ap-win]')!;
    const img = ap.querySelector<HTMLElement>('[data-ap-img]')!;
    const sides = Array.from(ap.querySelectorAll<HTMLElement>('[data-ap-side]'));
    const fades = Array.from(ap.querySelectorAll<HTMLElement>('[data-ap-fade]'));
    const doors = Array.from(ap.querySelectorAll<HTMLElement>('[data-ap-door]'));
    const shoji = ap.dataset.aperture === 'shoji';
    let vw = innerWidth, vh = innerHeight, winW = 0, winH = 0, s0 = 1, sw = 0;
    const size = () => {
      vw = innerWidth; vh = Math.max(560, innerHeight);
      winH = vh * (isSP() ? 0.4 : 0.46);
      winW = winH * 0.8;
      s0 = Math.max(winW / vw, winH / vh);
      sw = winW * 0.62;
      sides.forEach((s) => s.style.setProperty('--sw', `${sw}px`));
    };
    let open = false;
    const apply = (p: number) => {
      if (shoji) return applyShoji(p);
      const e = easeInOut(clamp(p / 0.74));
      const w = lerp(winW, vw, e), h = lerp(winH, vh, e);
      const ix = (vw - w) / 2, iy = (vh - h) / 2;
      const r = lerp(4, 0, e);
      win.style.clipPath = `inset(${iy.toFixed(1)}px ${ix.toFixed(1)}px ${iy.toFixed(1)}px ${ix.toFixed(1)}px round ${r.toFixed(1)}px)`;
      // 開くにつれて中の写真はわずかに沈み込む（1.06→1）。額が小さいときは全体が見える倍率
      img.style.transform = `scale(${(lerp(s0, 1, e) * lerp(1.0, 1.06, 1 - Math.abs(1 - 2 * clamp(p / 0.74)) * 0.6)).toFixed(4)})`;
      sides.forEach((s) => {
        const dir = Number(s.dataset.apSide);
        const x = dir * (w / 2 + vw * 0.035 + sw / 2 + e * vw * 0.18);
        s.style.transform = `translate3d(${x.toFixed(1)}px, ${(e * -vh * 0.06 * dir).toFixed(1)}px, 0)`;
        s.style.opacity = String(clamp(1 - e * 1.6));
      });
      fades.forEach((f) => (f.style.opacity = String(clamp(1 - e * 2.2))));
      ap.style.setProperty('--veil', String(clamp((p - 0.55) / 0.3)));
      const shouldOpen = p > 0.82;
      if (shouldOpen !== open) { open = shouldOpen; ap.classList.toggle('is-open', open); }
    };
    // 障子：二枚の戸が左右へ引かれ、奥の写真が近づく
    const applyShoji = (p: number) => {
      const e = easeInOut(clamp(p / 0.7));
      doors.forEach((d) => { d.style.transform = `translate3d(${(Number(d.dataset.apDoor) * e * 101).toFixed(2)}%, 0, 0)`; });
      img.style.transform = `scale(${lerp(1.18, 1, e).toFixed(4)})`;
      fades.forEach((f) => (f.style.opacity = String(clamp(1 - e * 2.2))));
      ap.style.setProperty('--veil', String(clamp((p - 0.55) / 0.3)));
      const shouldOpen = p > 0.8;
      if (shouldOpen !== open) { open = shouldOpen; ap.classList.toggle('is-open', open); }
    };
    size();
    ScrollTrigger.create({
      start: () => sheetTops.get(ap) ?? 0,
      end: () => (sheetTops.get(ap) ?? 0) + ap.offsetHeight - innerHeight,
      onRefresh: (self) => { size(); apply(self.progress); },
      onUpdate: (self) => apply(self.progress),
      onToggle: (self) => { win.style.willChange = img.style.willChange = self.isActive ? 'clip-path, transform' : ''; document.documentElement.classList.toggle('is-ap', self.isActive); },
    });
  });
}
