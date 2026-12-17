/** A 案のナビゲーション（この案で作ったページだけ。作っていないページへはリンクしない） */
export const navA = [
  { href: '/works', no: '01', label: 'スタイル', en: 'Looks' },
  { href: '/staff', no: '02', label: 'スタイリスト', en: 'Stylists' },
  { href: '/menu', no: '03', label: '料金', en: 'Price' },
  { href: '/journal', no: '04', label: 'コラム', en: 'Notes' },
  { href: '/salon', no: '05', label: 'サロン・アクセス', en: 'Salon' },
  { href: '/reserve', no: '06', label: '予約について', en: 'Reserve' },
] as const;

export const COLLECTION = { season: '2027 SS', title: '普段着に似合う髪' } as const;
