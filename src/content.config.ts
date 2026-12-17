/**
 * コンテンツコレクション（公開対象のみ。下書き・同意記録・原本・個人情報はここに置かない）。
 *
 * works:   施術事例とスタイルイメージ。src/content/works/<slug>.md。写真は src/assets/works/。
 *          kind: 'case'   … 実際の施術例（掲載許諾済み）。LINE 投稿から生成される。
 *                'sample' … 素材写真による「スタイルイメージ」。実際の施術例ではない。
 * journal: コラム。src/content/journal/<slug>.md。読者の問いをタイトルにする。
 */
import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';
import { treatmentIds, hairstyleIds, concernIds, journalTopicIds } from './data/works';

/**
 * コンテンツの置き場所。通常は src/content。
 * スタッフ用LINE の「デモ反映」では、公開済みの投稿を加えた隔離コピー（.private/stage）を
 * TRUNK_CONTENT_ROOT で指定してビルドする（リポジトリの src/content には書き込まない）。
 */
const ROOT = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.TRUNK_CONTENT_ROOT ?? './src';

const works = defineCollection({
  loader: glob({ pattern: '**/*.md', base: `${ROOT}/content/works` }),
  schema: ({ image }) =>
    z.object({
      title: z.string(),
      kind: z.enum(['case', 'sample']),
      /** 施術（複数可、先頭が主施術） */
      treatments: z.array(z.enum(treatmentIds)).min(1),
      hairstyle: z.enum(hairstyleIds),
      /** デザインの補助語（前髪、レイヤー など） */
      design: z.array(z.string()).default([]),
      concerns: z.array(z.enum(concernIds)).default([]),
      date: z.coerce.date(),
      staffId: z.string().nullable().default(null),
      /** 1〜2文の要約。一覧と meta description に使う */
      lead: z.string(),
      /** 仕上がり写真（先頭が表紙）。複数可 */
      photos: z
        .array(
          z.object({
            src: image(),
            alt: z.string(),
            angle: z.enum(['front', 'side', 'back', 'detail']).optional(),
            /** 髪が読める焦点（CSS object-position。例 "50% 30%"）。スタッフがプレビューで確認した値 */
            focus: z.string().regex(/^\d{1,3}% \d{1,3}%$/).optional(),
            /** 同じ原本から作った画像の目印（原本の識別子。関連枠で同じ写真を並べないために使う） */
            source: z.string().optional(),
          }),
        )
        .min(1),
      /**
       * 施術前の写真。kind='case' かつ本人が「同一施術・同一人物」と確認したペアのみ。
       * sameAngle が true のときだけ比較スライダーを使う（別角度は並べて表示）。
       */
      before: z
        .object({
          src: image(),
          alt: z.string(),
          sameAngle: z.boolean().default(false),
          pairConfirmed: z.boolean().default(false),
          /** 原本の識別子（photos[].source と同じ形式）。デモの表示確認で、仕上がりと同じ素材かどうかの判定に使う */
          source: z.string().optional(),
          /**
           * 比較の種類（R4-B。任意・後方互換）。line/core/pair-kind.mjs と同じ定義。
           *   demo-same-source      … 表示確認用のデモ。仕上がりと同じ原本（source が一致）。デモ・隔離ビルドだけで表示
           *   confirmed-same-person … 実運用。同じ方・同じ施術の異なる前後写真を担当が確認（source が異なる）。isDemo でないときだけ表示
           * 種類の無い比較は表示しない（テンプレート側の条件）。
           */
          pairKind: z.enum(['demo-same-source', 'confirmed-same-person']).optional(),
        })
        .optional(),
      /** 一番のご希望（case のみ。担当が聞き取った内容） */
      request: z.string().optional(),
      /** 今回いちばん工夫したこと／つくり方の判断 */
      judgment: z.string(),
      /** 仕上がり */
      finish: z.string().optional(),
      /** お手入れ */
      care: z.string().optional(),
      /** 施術メニュー（menu.ts の品名）。料金・時間は担当が承認したもののみ表示 */
      menu: z.array(z.string()).default([]),
      /** 担当が承認した税込金額（不明なら出さない） */
      approvedPrice: z.object({ price: z.number(), from: z.boolean().default(false) }).optional(),
      approvedMinutes: z.number().optional(),
      /** トップでの手動選出の順位（小さいほど上）。未設定は選出しない */
      pick: z.number().optional(),
      /** 公開写真の掲載範囲（同意記録そのものは非公開領域にある） */
      exposure: z.enum(['face', 'face-hidden', 'back-only']).default('face'),
      /** 公開データの由来。line = スタッフ用LINE から生成 */
      origin: z.enum(['manual', 'line']).default('manual'),
      /** LINE 投稿の版（反映確認用） */
      revision: z.number().optional(),
      updated: z.coerce.date().optional(),
      isDemo: z.boolean().default(false),
      draft: z.boolean().default(false),
    }),
});

const journal = defineCollection({
  loader: glob({ pattern: '**/*.md', base: `${ROOT}/content/journal` }),
  schema: ({ image }) =>
    z.object({
      /** 読者の問い */
      title: z.string(),
      /** 冒頭の短い答え（一覧と meta description にも使う） */
      answer: z.string(),
      topics: z.array(z.enum(journalTopicIds)).min(1),
      date: z.coerce.date(),
      updated: z.coerce.date().optional(),
      /** 執筆したスタッフ */
      authorId: z.string(),
      /** 内容を確認したスタッフ（実際に読んだ人のみ） */
      reviewerId: z.string().optional(),
      relatedWorks: z.array(z.string()).default([]),
      relatedMenu: z.array(z.string()).default([]),
      /**
       * 関連の理由（R4-C。任意・後方互換。LINE で生成した記事だけが持つ。表示には使わない）。
       * line/core/content/linking.mjs が書く: works = 事例 slug → 理由、menu = 品名 → 理由（料金表の値）、author = 執筆者の理由
       */
      relationReasons: z
        .object({
          works: z.record(z.string(), z.string()).default({}),
          menu: z.record(z.string(), z.string()).default({}),
          author: z.string().optional(),
        })
        .optional(),
      photo: z.object({ src: image(), alt: z.string() }).optional(),
      /** トップで大きく扱う */
      pick: z.number().optional(),
      origin: z.enum(['manual', 'line']).default('manual'),
      revision: z.number().optional(),
      /** true = 紙面サンプル（仮案）。実測の人気テーマではない */
      isDemo: z.boolean().default(false),
      draft: z.boolean().default(false),
    }),
});

export const collections = { works, journal };
