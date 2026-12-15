#!/usr/bin/env node
/* 日本のサイト集め（data/jp-sites.json）と、世界のサイト集め（--world、data/world-sites.json）。
 *
 * ねらい: 「求人ならインディード、サイトなら OSS TIMES」。個人が作って
 * Vercel / Netlify / GitHub Pages / Cloudflare に置いた日本語のサイトを、ジャンルを問わず1か所に集める。
 *
 * 拾うのは、作者が自分で公開を知らせているものだけ:
 *   - GitHub の公開リポジトリで、作者が Website 欄に書いたURL
 *   - Qiita / Zenn の「個人開発」記事に書かれたURL
 * サブドメインの総当たりや証明書ログの探索はしない（うっかり公開されただけのサイトまで拾ってしまう）。
 * noindex のサイト（検索に載せてほしくない意思表示）と、開けないサイトは載せない。
 *
 * 使い方: node scripts/fetch-jp-sites.mjs [--world] [--force] [--pages N]
 * 前回から10時間たっていなければ何もしない（4時間ごとの巡回に相乗りして、1日2回だけ動く）。
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "data");
const WORLD = process.argv.includes("--world");
const JP_OUT = join(DIR, "jp-sites.json"), OUT = WORLD ? join(DIR, "world-sites.json") : JP_OUT, BLOCK = join(DIR, "jp-block.json");
const TOKEN = process.env.GITHUB_TOKEN || "";
const SB_KEY = process.env.SAFE_BROWSING_API_KEY || "";
const MAX = 5000, RECHECK_DAYS = 14, RECHECK_MAX = 400;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const KANA = /[぀-ヿ]/;

/* ===== 置き場所 ===== */
const HOSTS = [["Vercel", /\.vercel\.app$/], ["Netlify", /\.netlify\.app$/], ["GitHub Pages", /\.github\.io$/], ["Cloudflare", /\.(pages|workers)\.dev$/]];
export function hostOf(u) { try { const h = new URL(u).hostname.toLowerCase(); return (HOSTS.find(([, re]) => re.test(h)) || [])[0] || null; } catch { return null; } }
/* 同じサイトを1つにまとめる鍵。?や#は捨てる。vercel の仮URL（-git- / 長いハッシュ）は載せない */
export function siteKey(u) { try { const x = new URL(u); return (x.hostname + x.pathname.replace(/\/(index\.html?)?$/, "")).toLowerCase(); } catch { return null; } }
export function isPreview(u) { try { const h = new URL(u).hostname; return /-git-|-[a-z0-9]{9}-[a-z0-9-]+\.vercel\.app$|^[0-9a-f]{8}\.[a-z0-9-]+\.pages\.dev$|--[a-z0-9-]+\.netlify\.app$/.test(h); } catch { return true; } }

/* ===== 探す言葉（ジャンルを問わず広く） ===== */
export const WORDS = ["ツール", "アプリ", "ゲーム", "クイズ", "シミュレーター", "サイト", "計算", "管理", "学習", "診断", "地図", "カレンダー", "メーカー", "ジェネレーター", "ビューア", "エディタ",
  "タイマー", "家計簿", "レシピ", "旅行", "天気", "電車", "防災", "健康", "子ども", "英語", "漢字", "プログラミング", "音楽", "楽器", "写真", "画像", "動画", "ポートフォリオ", "ブログ", "まとめ",
  "検索", "比較", "予約", "予定", "タスク", "メモ", "日記", "読書", "映画", "アニメ", "ポケモン", "麻雀", "将棋", "パズル", "占い", "おみくじ", "ルーレット", "抽選", "変換", "文字数", "翻訳",
  "データ", "可視化", "統計", "株価", "税金", "年金", "給料", "不動産", "介護", "病院", "薬", "筋トレ", "ダイエット", "スポーツ", "野球", "サッカー", "競馬", "釣り", "キャンプ", "車", "バイク", "自転車",
  "農業", "園芸", "ペット", "猫", "犬", "買い物", "フリマ", "求人", "就活", "資格", "試験", "過去問", "数学", "理科", "歴史", "地理", "授業", "学校", "大学", "地域", "観光", "温泉", "神社", "図書館", "法律", "選挙", "オープンデータ",
  "AI", "チャット", "掲示板", "イベント", "結婚式", "お店", "カフェ", "ラーメン", "お酒", "ファッション", "デザイン", "配色", "アート", "ドット絵", "3D", "宇宙", "星座", "電子工作"];

/* 世界版の言葉。[言語, 最低スター数, 言葉]。英語は課題の提出物がとても多いので、他人が1人でも星を付けたものより少し厳しめにする */
export const WORLD_WORDS = [
  ["en", 3, "game,puzzle,quiz,simulator,calculator,generator,converter,tool,editor,viewer,visualizer,map,weather,travel,recipe,fitness,health,budget,finance,calendar,timer,habit,notes,todo,music,piano,drum,photo,image editor,video,wallpaper,color palette,icons,font,pixel art,ascii,3D,shader,physics,chemistry,math,astronomy,space,history,language learning,typing,flashcards,education,kids,chess,card game,tarot,random,dashboard,tracker,open data,climate,earthquake,train,bus,flight,bike,book,movie,anime,pokemon,minecraft,sports,football,garden,pets,birds,museum,art,story,writing,resume,portfolio,blog,privacy,accessibility,AI,chat,translator,playground,interactive,explorer,directory,community"],
  ["es", 1, "juego,herramienta,calculadora,mapa,recetas,aprender,música,generador,educación,viajes"],
  ["pt", 1, "jogo,ferramenta,calculadora,mapa,receitas,aprender,música,gerador,estudos,finanças"],
  ["fr", 1, "jeu,outil,calculatrice,carte interactive,recettes,apprendre,musique,générateur,école,voyage"],
  ["de", 1, "Spiel,Werkzeug,Rechner,Karte,Rezepte,lernen,Musik,Generator,Schule,Reise"],
  ["it", 1, "gioco,strumento,calcolatore,mappa,ricette,imparare,musica,generatore,scuola,viaggio"],
  ["nl", 1, "spel,hulpmiddel,rekenmachine,kaart,leren,muziek"],
  ["pl", 1, "gra,narzędzie,kalkulator,mapa,nauka,muzyka"],
  ["tr", 1, "oyun,araç,hesaplama,harita,tarif,öğrenme,müzik"],
  ["ru", 1, "игра,инструмент,калькулятор,карта,рецепты,обучение,музыка,генератор"],
  ["uk", 1, "гра,інструмент,калькулятор,мапа,навчання"],
  ["ko", 1, "게임,도구,계산기,지도,퀴즈,학습,음악,생성기,여행,시뮬레이터"],
  ["zh", 2, "工具,游戏,计算器,地图,学习,音乐,生成器,编辑器,導航,遊戲,旅行,模拟器"],
  ["vi", 1, "trò chơi,công cụ,học tập,bản đồ,âm nhạc"],
  ["id", 1, "permainan,alat,kalkulator,peta,belajar,resep"],
  ["th", 0, "เกม,เครื่องมือ,คำนวณ,เรียน"], ["ar", 0, "لعبة,أداة,حاسبة,تعلم,خريطة"], ["hi", 0, "खेल,हिंदी,कैलकुलेटर"],
].flatMap(([lg, stars, ws]) => ws.split(",").map((w) => ({ w, lg, stars })));
const JOB_WORDS = WORLD ? WORLD_WORDS : WORDS.map((w) => ({ w, lg: "ja", stars: 0 }));

/* サイトの言語。ひな形の lang="en" のまま外国語で書く人が多いので、文字 → lang属性 → 探した言葉 の順に決める */
export function langOf(text, htmlLang, wordLang) {
  for (const [lg, re] of [["ja", /[぀-ヿ]/], ["ko", /[가-힣]/], ["uk", /[іїєґ]/i], ["ru", /[а-я]{3}/i], ["ar", /[؀-ۿ]{3}/], ["th", /[฀-๿]{3}/], ["hi", /[ऀ-ॿ]{3}/], ["zh", /[一-鿿]{2}/]]) if (re.test(text)) return lg;
  const h = String(htmlLang || "").toLowerCase().split(/[-_]/)[0];
  if (/^[a-z]{2}$/.test(h) && h !== "en" && h !== "ja") return h;
  return wordLang && !/^(ja|ko|ru|uk|ar|th|hi|zh)$/.test(wordLang) ? wordLang : "en";
}

/* ===== ジャンル分け ===== */
/* 日本語（訳文を含む）と英語の両方で見る。英語は語の頭で合わせ、game が gamepad 等に当たりすぎないようにする */
const GENRES = [
  ["🎮 ゲーム・趣味", /ゲーム|パズル|麻雀|将棋|囲碁|ポケモン|アニメ|漫画|マンガ|推し|占い|おみくじ|競馬|釣り|キャンプ|ドット絵|クイズ|\b(games?|gaming|puzzles?|chess|sudoku|wordle|tetris|rpg|arcade|platformer|roguelike|minecraft|pok[eé]mon|anime|manga|tarot|trivia|quiz(zes)?|board ?game|card game|idle game|speedrun|fan ?site)\b/i],
  ["📚 学習・教育", /学習|勉強|英語|英単語|漢字|試験|資格|過去問|授業|学校|教育|数学|算数|理科|歴史|暗記|教材|問題集|入門|\b(learn(ing)?|educat\w*|students?|teachers?|school|course|lessons?|study|flash ?cards?|vocabulary|language learning|math(s|ematics)?|physics|chemistry|biology|astronomy|history|tutor\w*|exam|homework help|typing|kids)\b/i],
  ["💰 家計・会計・お金", /家計|税|年金|給料|給与|年収|株|投資|資産|ローン|確定申告|請求書|見積|会計|仮想通貨|NISA|節約|\b(budget\w*|financ\w*|money|expenses?|invoic\w*|tax(es)?|stocks?|invest\w*|portfolio tracker|loan|mortgage|salary|accounting|savings?|crypto(currency)?|trading)\b/i],
  ["✈️ 旅行・地図・移動", /旅行|観光|地図|電車|駅|路線|バス|ドライブ|温泉|神社|散歩|\b(travel\w*|trips?|tour\w*|maps?|geo\w*|gis|transit|trains?|bus(es)?|flights?|airports?|cycling|bikes?|hiking|routes? planner|navigation)\b/i],
  ["🚨 防災・天気", /防災|地震|津波|避難|天気|気象|台風|ハザード|\b(weather|earthquakes?|disasters?|climate|forecast|storms?|floods?|wildfires?|air quality)\b/i],
  ["🏥 介護・医療・健康", /介護|医療|病院|健康|薬|筋トレ|ダイエット|血圧|看護|睡眠|運動|体重|妊娠|育児|\b(health\w*|medical|medicine|clinic\w*|fitness|workouts?|gym|nutrition|diet|sleep|mental|meditation|therapy|patients?|doctors?|pregnan\w*|baby)\b/i],
  ["🍳 料理・お店", /レシピ|料理|献立|ラーメン|カフェ|お酒|日本酒|コーヒー|レストラン|飲食|グルメ|\b(recipes?|cooking|food|meals?|restaurants?|cafe|coffee|wine|beer|kitchen|bakery|groceries)\b/i],
  ["📅 予定・予約・時間管理", /カレンダー|予定|予約|タイマー|スケジュール|シフト|勤怠|タスク|TODO|ポモドーロ|\b(calendars?|schedul\w*|bookings?|reservations?|timers?|todo|to-do|tasks?|habits?|pomodoro|productivity|planner|time ?track\w*|reminders?)\b/i],
  ["📷 写真・動画・デザイン", /写真|画像|動画|デザイン|配色|イラスト|アイコン|サムネ|アート|ファッション|\b(photos?|images?|pictures?|videos?|design|colou?rs?|palettes?|icons?|fonts?|illustrat\w*|drawing|paint\w*|pixel art|svg|3d|shaders?|wallpapers?|art|gallery|fashion)\b/i],
  ["🎵 音楽・音声", /音楽|楽器|作曲|コード進行|ピアノ|ギター|音声|ボカロ|カラオケ|メトロノーム|\b(music\w*|songs?|audio|sound|synth\w*|piano|guitar|drums?|chords?|midi|podcasts?|radio|metronome|beats?|lyrics)\b/i],
  ["📝 メモ・文書・文字", /メモ|日記|文章|文字数|議事録|Markdown|読書|小説|俳句|短歌|PDF|\b(notes?|note-taking|journal|diary|writing|writers?|markdown|pdf|documents?|books?|reading|novels?|poems?|poetry|text editor|wiki)\b/i],
  ["📊 データ・調べもの", /データ|可視化|統計|グラフ|ダッシュボード|選挙|ランキング|比較|一覧|検索|まとめ|\b(data|datasets?|visuali[sz]\w*|statistics|charts?|graphs?|dashboards?|analytics|elections?|rankings?|compar\w*|search|directory|explorer|open data|tracker)\b/i],
  ["🏢 仕事・お店の道具", /業務|在庫|顧客|見積|経費|求人|就活|転職|会社|不動産|営業|農業|\b(business|crm|inventory|customers?|jobs?|careers?|resume|cv|hiring|real estate|small business|freelanc\w*|farm\w*|shop|store|e-?commerce)\b/i],
  ["🤖 AI活用", /\bAI\b|生成AI|GPT|Claude|Gemini|LLM|機械学習|\b(llms?|chatbots?|agents?|machine learning|neural|openai|ollama|rag|prompts?|mcp)\b/i],
  ["🛠 開発・技術", /開発者|プログラミング|エンジニア|API|JSON|正規表現|SQL|Docker|コード|ライブラリ|\b(developers?|programming|code|coding|cli|sdk|library|framework|plugin|extension|github|git|regex|json|yaml|sql|database|docker|kubernetes|devops|terminal|compiler|python|javascript|typescript|rust|golang|documentation|docs)\b/i],
  ["👤 自己紹介・ブログ", /ポートフォリオ|portfolio|ブログ|blog|自己紹介|\b(personal (site|website|page)|about me|homepage|resume site)\b/i],
  ["🧮 計算・変換・便利ツール", /計算|変換|ジェネレーター|生成ツール|メーカー|シミュレー|診断|抽選|ルーレット|ツール|\b(calculators?|convert\w*|generators?|simulat\w*|tools?|utilit\w*|random|picker|qr|password generator|unit|editor|viewer|playground)\b/i],
];
export function genresOf(text) { const g = GENRES.filter(([, re]) => re.test(text)).map(([l]) => l).slice(0, 3); return g.length ? g : ["🧩 そのほか"]; }

/* ===== 載せないもの ===== */
const ADULT = /\bnsfw\b|porn|hentai|xxx|18禁|R-?18|アダルト|エロ|出会い系|オンラインカジノ|裏垢/i;
const JUNK = /クローン|\bclone\b|模写|課題提出|練習用|テスト用|動作確認用/i;
/* 世界版で足すもの: 賭けごと・海賊版・不正行為の道具・他サービスの偽サイト */
const WORLD_BAD = /casino|betting|\bslots?\b|gambl|博彩|赌|카지노|토토|\bwarez\b|\bcracked?\b|keygen|\bpirat|mod ?apk|\bcheats?\b|aimbot|\bhacks?\b|刷分|刷课|破解|翻墙|free (robux|v-?bucks|nitro)|airdrop|seed phrase|wallet connect|proxy (list|subscription)|free (proxies|proxy|vpns?)|v2ray|vmess|vless|shadowsocks|\bnfts?\b|\bminting\b|(video|youtube|tiktok|instagram|media) ?download|torrent|\biptv\b|emulator|save editor|launcher for minecraft|porno|\bescort|\bsexy?\b|成人|色情|18\+/i;
const WORLD_JUNK = /\bclones?\b|homework|assignment|coursework|bootcamp|\bcapstone\b|for (learning|practice) purposes|practice project|my first|\btemplate\b|boilerplate|starter|awesome[- ]|curated list|tutorial project|\btest (repo|site|web)\b/i;
/* 有名企業のログイン画面をまねたものは、練習作品でも載せない（だましサイトとの区別がつかない） */
const FAKE = /(amazon|楽天|yahoo|paypay|メルカリ|三井住友|三菱UFJ|みずほ|ゆうちょ|ヤマト運輸|佐川|国税庁|apple ?id|google|microsoft|line).{0,12}(ログイン|サインイン|log ?in|sign ?in)/i;
const DEFAULT_TITLE = /^(vite( \+ .*)?( app)?|react app|create next app|next\.js|document|home|index|untitled|my app|app|title|ホーム|トップ|v0 app|lovable app|expo|flutter.*)$/i;
const LOGIN_ONLY = /^(ログイン|サインイン|log ?in|sign ?in)(\s|[|｜\-–—:]|$)/i, DUMP = /アセットを配置|音源.{0,20}リポジトリ/;
export function rejectReason(s, world = WORLD) {
  const t = [s.n, s.d, ...(s.t || [])].join(" ");
  if (ADULT.test(t)) return "成人向け"; if (FAKE.test(t)) return "ログイン画面の模倣"; if (JUNK.test(t)) return "練習・模写";
  if (LOGIN_ONLY.test(s.n)) return "ログインしないと見られない"; if (DUMP.test(t)) return "素材置き場";
  if (world) {
    if (WORLD_BAD.test(t)) return "賭けごと・海賊版など"; if (WORLD_JUNK.test(t)) return "課題・ひな形";
    if (s.lg === "ja") return "日本のサイト側で扱う"; if (!s.d || s.d.length < 12) return "説明がない"; if (/^redirecting/i.test(s.n)) return "転送だけのページ"; return null;
  }
  if (!KANA.test(s.n + s.d)) return "日本語でない"; return null;
}

/* ===== サイト本体を1回だけ見る ===== */
const unesc = (s) => String(s || "").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
export function readHtml(html, base) {
  const metas = {};
  for (const m of html.matchAll(/<meta\b[^>]*>/gi)) {
    const at = {}; for (const a of m[0].matchAll(/([a-z:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) at[a[1].toLowerCase()] = a[2] ?? a[3];
    const k = (at.name || at.property || "").toLowerCase(); if (k && at.content && !metas[k]) metas[k] = unesc(at.content);
  }
  const title = unesc((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1]);
  let img = metas["og:image"] || null; try { img = img ? new URL(img, base).href : null; } catch { img = null; }
  return { title, desc: metas.description || metas["og:description"] || "", img: img && img.startsWith("https://") && img.length < 300 ? img : null,
    lang: (html.match(/<html[^>]*\blang\s*=\s*["']?([a-zA-Z-]+)/i) || [])[1] || "",
    noindex: /noindex/i.test((metas.robots || "") + " " + (metas.googlebot || "")) };
}
async function look(url) {
  try {
    const r = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(12000), headers: { "User-Agent": "oss-times-portal/1.0 (+https://metamonno.github.io/oss-times/)", "Accept-Language": "ja" } });
    if ([404, 410, 451].includes(r.status)) return { gone: true };
    if (!r.ok) return { skip: true };                       // 鍵つき(401/403)や一時不調。公開サイトとしては載せない
    if (!/html/.test(r.headers.get("content-type") || "")) return { skip: true };
    if (/noindex/i.test(r.headers.get("x-robots-tag") || "")) return { noindex: true };
    if (!hostOf(r.url)) return { skip: true };              // ログイン画面など別の所へ飛ばされた
    return readHtml((await r.text()).slice(0, 400000), r.url);
  } catch { return { skip: true }; }
}
async function pool(list, n, fn) { let i = 0; await Promise.all(Array.from({ length: n }, async () => { while (i < list.length) { const k = i++; await fn(list[k], k); } })); }

/* ===== 集める ===== */
const iso = (d) => new Date(Date.now() - d * 864e5).toISOString().slice(0, 10);
async function fromGitHub(found, cursor, pages) {
  const headers = { Accept: "application/vnd.github+json", "User-Agent": "oss-times-portal" }; if (TOKEN) headers.Authorization = `Bearer ${TOKEN}`;
  /* 毎回「新しく動いたもの」の1ページ目を全部の言葉で見て、残りは続きのページを順に掘る */
  const W = JOB_WORDS, jobs = W.map((w) => [w, 1]);
  for (let k = 0; k < pages; k++) { const i = (cursor + k) % (W.length * 9); jobs.push([W[i % W.length], 2 + Math.floor(i / W.length)]); }
  let calls = 0, hits = 0;
  for (const [{ w, lg, stars }, page] of jobs) {
    await sleep(TOKEN ? 2100 : 6500);
    let items = [];
    const q = `${/ /.test(w) ? `"${w}"` : w} in:name,description pushed:>=${iso(540)}${stars ? ` stars:>=${stars}` : ""}`;
    for (let t = 0; t < 2; t++) {
      const r = await fetch(`https://api.github.com/search/repositories?q=${encodeURIComponent(q)}&sort=updated&order=desc&per_page=100&page=${page}`, { headers }).catch(() => null);
      if (r && (r.status === 403 || r.status === 429)) { await sleep(60000); continue; }
      items = r && r.ok ? (await r.json()).items || [] : []; break;
    }
    calls++;
    for (const r of items) {
      const h = (r.homepage || "").trim(); if (r.fork || r.archived || r.private || !hostOf(h) || isPreview(h)) continue;
      const key = siteKey(h); hits++;
      if (!found.has(key)) found.set(key, { url: h.replace(/^http:/, "https:"), n: "", d: r.description || "", o: r.owner?.login || "", r: r.html_url, s: r.stargazers_count || 0, t: (r.topics || []).slice(0, 5), c: r.created_at, p: r.pushed_at, via: "GitHub", repo: r.name, lg });
    }
  }
  console.error(`[github] ${calls}回検索 → ${hits}件（重複込み）`);
  return (cursor + pages) % (W.length * 9);
}
const URLS = /https?:\/\/[a-z0-9][a-z0-9.-]*\.(?:vercel\.app|netlify\.app|github\.io|pages\.dev|workers\.dev)[^\s"'<>()（）「」、。\\]*/gi;
function fromArticle(found, html, a) {
  for (const m of String(html || "").match(URLS) || []) {
    const u = m.replace(/&amp;/g, "&").replace(/[.,;:]+$/, ""), key = siteKey(u);
    if (!key || isPreview(u) || /example|sample|your-|xxx|hogehoge|my-app\./i.test(key) || found.has(key)) continue;
    found.set(key, { url: u, n: "", d: "", o: a.o, r: a.u, s: a.s, t: a.t, c: a.c, p: a.c, via: a.via });
  }
}
async function fromQiitaZenn(found) {
  const get = async (u) => { try { const r = await fetch(u, { headers: { "User-Agent": "oss-times-portal/1.0" } }); return r.ok ? await r.json() : null; } catch { return null; } };
  for (const q of ["tag:個人開発", "tag:ポートフォリオ", "tag:Vercel", "tag:Netlify", "tag:GitHubPages", "tag:バイブコーディング"]) for (const page of [1, 2]) {
    for (const a of (await get(`https://qiita.com/api/v2/items?per_page=100&page=${page}&query=${encodeURIComponent(q)}`)) || [])
      fromArticle(found, a.rendered_body, { o: a.user?.id || "", u: a.url, s: a.likes_count || 0, t: (a.tags || []).map((t) => t.name).slice(0, 5), c: a.created_at, via: "Qiita" });
    await sleep(600);
  }
  const slugs = new Map();
  for (const topic of ["個人開発", "vercel", "cloudflarepages", "githubpages", "バイブコーディング"])
    for (const a of (await get(`https://zenn.dev/api/articles?topicname=${encodeURIComponent(topic)}&order=latest&count=60`))?.articles || []) slugs.set(a.slug, a);
  for (const a of [...slugs.values()].slice(0, 160)) {
    const b = (await get(`https://zenn.dev/api/articles/${a.slug}`))?.article;
    if (b) fromArticle(found, b.body_html, { o: a.user?.username || "", u: "https://zenn.dev" + a.path, s: a.liked_count || 0, t: (b.topics || []).map((t) => t.display_name).slice(0, 5), c: a.published_at, via: "Zenn" });
    await sleep(250);
  }
}

function shape(x, page) {
  let n = page.title || ""; if (!n || DEFAULT_TITLE.test(n)) n = x.repo || new URL(x.url).hostname.split(".")[0];
  const d = (WORLD ? (page.desc.length >= 25 ? page.desc : x.d || page.desc || "") : KANA.test(page.desc) ? page.desc : x.d || page.desc || "").slice(0, 160);
  const it = { n: n.slice(0, 80), d, u: x.url, host: hostOf(x.url), o: x.o, r: x.r, s: x.s, t: x.t || [], c: x.c, p: x.p, via: x.via, img: page.img || undefined, seen: new Date().toISOString().slice(0, 10) };
  if (WORLD) it.lg = langOf([n, d].join(" "), page.lang, x.lg);
  it.g = genresOf([it.n, it.d, ...it.t].join(" "));
  return it;
}
async function unsafe(urls) {
  const bad = new Set(); if (!SB_KEY) return bad;
  for (let i = 0; i < urls.length; i += 500) try {
    const r = await fetch("https://safebrowsing.googleapis.com/v4/threatMatches:find?key=" + SB_KEY, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ client: { clientId: "oss-times", clientVersion: "1.0" }, threatInfo: { threatTypes: ["MALWARE", "SOCIAL_ENGINEERING", "UNWANTED_SOFTWARE"], platformTypes: ["ANY_PLATFORM"], threatEntryTypes: ["URL"], threatEntries: urls.slice(i, i + 500).map((url) => ({ url })) } }) });
    for (const m of (await r.json()).matches || []) bad.add(m.threat.url);
  } catch (e) { console.error("SafeBrowsing失敗: " + e.message); }
  return bad;
}

/* 世界版の説明を日本語にする。訳せなかったものは次の回に回す（原文のまま載る） */
async function translate(items, max) {
  let done = 0, fail = 0;
  for (const it of items.filter((i) => !i.dj && i.d)) {
    if (done >= max || fail >= 25) break;
    try {
      const r = await fetch("https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=ja&dt=t&q=" + encodeURIComponent(it.d), { signal: AbortSignal.timeout(10000) });
      const t = r.ok ? ((await r.json())[0] || []).map((s) => s[0]).join("") : ""; if (!KANA.test(t)) throw 0;
      it.dj = t.slice(0, 200); done++;
    } catch { fail++; await sleep(1500); }
    await sleep(140);
  }
  for (const it of items) it.g = genresOf([it.n, it.d, it.dj || "", ...it.t].join(" "));
  console.error(`翻訳: ${done}件・失敗${fail}件・残り${items.filter((i) => !i.dj && i.d).length}件`);
}

async function main() {
  const arg = (k, d) => { const i = process.argv.indexOf(k); return i > -1 ? Number(process.argv[i + 1]) : d; };
  const prev = existsSync(OUT) ? JSON.parse(readFileSync(OUT, "utf8")) : { meta: {}, items: [] };
  if (!process.argv.includes("--force") && Date.now() - new Date(prev.meta.generatedAt || 0) < 10 * 36e5) { console.error("前回から10時間たっていないので飛ばします"); return; }
  const block = existsSync(BLOCK) ? JSON.parse(readFileSync(BLOCK, "utf8")).block || [] : [];
  const blocked = (key, o) => block.some((b) => key === b || key.startsWith(b + "/") || "@" + o === b);

  const have = new Map(prev.items.map((i) => [siteKey(i.u), i]));
  const found = new Map();
  const cursor = await fromGitHub(found, prev.meta.cursor || 0, arg("--pages", 60));
  if (WORLD) for (const i of existsSync(JP_OUT) ? JSON.parse(readFileSync(JP_OUT, "utf8")).items : []) found.delete(siteKey(i.u)); // 日本側に載っているものは除く
  else await fromQiitaZenn(found);

  const fresh = [...found].filter(([k, x]) => !have.has(k) && !blocked(k, x.o));
  const today = Date.now(), old = [...have].filter(([, i]) => today - new Date(i.seen) > RECHECK_DAYS * 864e5).sort((a, b) => a[1].seen.localeCompare(b[1].seen)).slice(0, RECHECK_MAX);
  const why = {}; const no = (r) => { why[r] = (why[r] || 0) + 1; };
  let added = 0, closed = 0;
  await pool(fresh, 12, async ([k, x]) => {
    const p = await look(x.url);
    if (p.gone) return no("開けない"); if (p.noindex) return no("検索に載せない印"); if (p.skip) return no("鍵つき・不調");
    const it = shape(x, p), r = rejectReason(it); if (r) return no(r);
    have.set(k, it); added++;
  });
  await pool(old, 12, async ([k, i]) => {
    const p = await look(i.u);
    if (p.noindex) { have.delete(k); closed++; return; }
    if (p.gone || p.skip) { i.miss = (i.miss || 0) + 1; i.seen = new Date().toISOString().slice(0, 10); if (i.miss >= 2) { have.delete(k); closed++; } return; }
    have.set(k, { ...shape({ url: i.u, d: i.d, o: i.o, r: i.r, s: found.get(k)?.s ?? i.s, t: i.t, c: i.c, p: found.get(k)?.p ?? i.p, via: i.via, repo: i.n, lg: i.lg }, p) });
    const now = have.get(k); if (now.d === i.d && i.dj) now.dj = i.dj;
  });
  const bad = await unsafe([...have.values()].map((i) => i.u));
  for (const [k, i] of have) if (blocked(k, i.o) || bad.has(i.u) || rejectReason(i)) have.delete(k);

  const items = [...have.values()].sort((a, b) => String(b.p).localeCompare(String(a.p))).slice(0, MAX);
  if (WORLD) await translate(items, arg("--translate", 1500));
  else for (const it of items) it.g = genresOf([it.n, it.d, ...(it.t || [])].join(" ")); // 分け方を直したら、前からある分も毎回分け直す
  if (prev.items.length > 100 && items.length < prev.items.length * 0.7) throw new Error(`件数が急に減りました（${prev.items.length} → ${items.length}）。上書きしません`);
  writeFileSync(OUT, JSON.stringify({ meta: { generatedAt: new Date().toISOString(), count: items.length, added, cursor }, items }).replace(/\},\{"n"/g, '},\n{"n"'));
  console.error(`候補${fresh.length}件 → 追加${added}件・終了${closed}件・合計${items.length}件　載せなかった理由:`, why);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().catch((e) => { console.error(e); process.exit(1); });
