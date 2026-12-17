/**
 * 計測（R3-C）。実計測は所有者の承認後に有効化する。それまでは何も送らない。
 *
 * 計る指標（KPI）:
 *   - 予約先別クリック（reserve: line / hotpepper / instagram / tel / guide）… 実予約完了は取れないため「クリック」として報告
 *   - 事例 → 担当・料金（work_to_staff / work_to_menu）
 *   - コラム → 事例（journal_to_work）、コラム → 相談（journal_to_reserve）
 *   - 地域・施術の検索流入は Search Console 側で見る（サイトからは送らない）
 *
 * 送らないもの: 顧客情報、LINE のユーザーID、氏名・電話、フォーム入力（フォームは無い）、URL のクエリ以外の個人を特定し得る値。
 */
export const analytics = {
  /** 承認後に true。provider と measurementId を設定するまで送信しない */
  enabled: false,
  provider: null as null | 'ga4' | 'plausible',
  measurementId: null as string | null,
} as const;
