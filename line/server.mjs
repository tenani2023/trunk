#!/usr/bin/env node
/**
 * pnpm line:dev — スタッフ用LINE のローカルサーバー（模擬LINE画面つき）。
 * 127.0.0.1 だけで待ち受ける。外部（実LINE・AI・解析）には一切接続しない。
 */
import { startServers } from './app.mjs';

const { app, stop } = await startServers();
const { config } = app;
console.log(`
TRUNK スタッフ投稿（R3-B・ローカル模擬）
  模擬LINE画面   ${config.publicBase}/
  Webhook        ${config.publicBase}/webhook   （署名検証あり・テスト用シークレット）
  デモ反映の確認 ${config.demoBase}/
  非公開領域     ${config.dataDir}
実LINE・外部AI・公開処理はすべて無効です。終了は Ctrl+C。
`);

const shutdown = async () => {
  await stop().catch(() => {});
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
