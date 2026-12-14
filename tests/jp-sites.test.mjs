import test from 'node:test'
import assert from 'node:assert/strict'
import { hostOf, siteKey, isPreview, rejectReason, readHtml, genresOf } from '../scripts/fetch-jp-sites.mjs'

test('4つの置き場所だけを拾い、仮の公開URLは外す', () => {
  assert.equal(hostOf('https://a.vercel.app/x'), 'Vercel'); assert.equal(hostOf('https://a.b.workers.dev'), 'Cloudflare')
  assert.equal(hostOf('https://evil.example/?a.vercel.app'), null); assert.equal(hostOf('https://notvercel.app'), null)
  assert.ok(isPreview('https://app-git-main-me.vercel.app')); assert.ok(isPreview('https://7b0308b4.kaiji.pages.dev')); assert.ok(!isPreview('https://seibishi-quiz-web.vercel.app'))
})
test('同じサイトは1つにまとめる', () => { assert.equal(siteKey('https://A.github.io/b/index.html?x=1#y'), siteKey('https://a.github.io/b/')) })
test('載せないもの', () => {
  const r = (n, d = '') => rejectReason({ n, d, t: [] })
  assert.equal(r('家計簿アプリ'), null); assert.equal(r('ログイン | おくすりノート'), 'ログインしないと見られない'); assert.equal(r('ログインボーナス計算機'), null); assert.equal(r('Budget app'), '日本語でない'); assert.equal(r('Amazon ログイン'), 'ログイン画面の模倣'); assert.equal(r('Netflixクローンを作った'), '練習・模写')
})
test('検索に載せない印を見分け、題名と説明を読む', () => {
  const p = readHtml('<title>犬&amp;猫の図鑑</title><meta content="ペットの説明" name="description"><meta name="robots" content="noindex,nofollow">', 'https://a.vercel.app/')
  assert.deepEqual([p.title, p.desc, p.noindex], ['犬&猫の図鑑', 'ペットの説明', true]); assert.equal(readHtml('<title>a</title>', 'https://a.vercel.app/').noindex, false)
})
test('ジャンルは最大3つ、無ければそのほか', () => { assert.ok(genresOf('資格の過去問クイズ').includes('📚 学習・教育')); assert.deepEqual(genresOf('ふしぎな箱'), ['🧩 そのほか']) })
