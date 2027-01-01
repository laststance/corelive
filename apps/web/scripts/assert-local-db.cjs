/**
 * Blocks destructive database commands unless the connection is proven local; package database scripts invoke it before resets or migrations.
 *
 * Development may point DATABASE_URL at production, so this file is the
 * fail-closed choke point for both automated and manually invoked DB commands.
 *
 * 方針は allowlist（fail closed）: 「本番っぽければ止める」ではなく「ローカルだと証明できた時だけ通す」。
 * prod のURL書式が変わっても、ローカルと確証できなければ exit(1) する。
 *
 * パーサ差分への注意: ホスト判定は WHATWG `new URL().hostname` で行うが、libpq / node-postgres は接続文字列の
 *   `?host=` / `?hostname=` 接続パラメータを honor してそちら "へ" 接続する（WHATWG はこれを `.hostname` に
 *   反映しない）。素朴な hostname チェックだけだと `postgresql://localhost/db?host=prod.neon.tech` が
 *   「localhost だから許可」で通り、drizzle-kit / pg は prod を全消しする fail-OPEN になる。ゆえに query 上の host も
 *   ローカル許可リストで検証し、パーサが割れるバックスラッシュ入りURLは安全側に倒して停止する。
 */

// drizzle.config.ts と同じく .env を読み込んでから判定する（手動 `pnpm db:reset` 時、URLが .env 内にしか無いケースを揃えるため）
require('dotenv').config()

const {
  LOCAL_POSTGRES_HOST_PORT,
  LOCAL_FALLBACK_DATABASE_URL,
} = require('./local-db-port.cjs')

// ローカルとみなして破壊操作を許可するホスト名のホワイトリスト（Docker compose / localhost のみ）。
// 0.0.0.0 は「全インターフェースにbindする」アドレスでクライアントのダイヤル先として意味を持たないため除外。
const ALLOWED_HOSTS = new Set([
  'localhost',
  '127.0.0.1',
  '::1', // libpq/query 上の IPv6 ループバック表記
  '[::1]', // WHATWG `new URL().hostname` が返すブラケット付き IPv6 ループバック表記
  'postgres', // docker-compose のサービス名
  'corelive-postgres', // コンテナ名
])

// drizzle.config.ts の解決順を完全に再現（DATABASE_URL → localhost フォールバック）。
// env未設定時、drizzle.config.ts は同じ localhost DSN へ接続するため、ここでも同じ既定値に倒して挙動を一致させる
// （未設定で abort すると、drizzle 側はローカルへ繋ぐのにゲートだけが止まる乖離が起きる）。
const rawUrl = process.env.DATABASE_URL || LOCAL_FALLBACK_DATABASE_URL

function abort(reason) {
  console.error('\n🛑 [assert-local-db] 破壊的DB操作を中止しました。')
  console.error(`   理由: ${reason}`)
  console.error(
    `   db:reset / db:truncate / db:migrate / db:seed / db:studio / seed:dev はローカルDocker（localhost:${LOCAL_POSTGRES_HOST_PORT}）にのみ許可されています。`,
  )
  console.error(
    '   接続先が本番(Neon等)に向いていないか DATABASE_URL を確認してください。\n',
  )
  process.exit(1)
}

// ローカル(=このマシン)と確証できるホスト値か。Unixソケットのディレクトリ(先頭 '/')は同一マシン上なのでローカル扱い。
function isLocalHost(value) {
  const h = value.trim()
  if (h.startsWith('/')) return true
  return ALLOWED_HOSTS.has(h)
}

// rawUrl は上の localhost フォールバックにより常に非空（drizzle.config.ts と同一）。空文字ガードは不要。

// バックスラッシュは WHATWG と libpq で authority の切れ目の解釈が割れる（パーサ差分）。正当なローカル接続文字列には
// 出現しないので、曖昧なパースを信用せず安全側に倒して停止する。
if (rawUrl.includes('\\')) {
  abort(
    '接続URLにバックスラッシュが含まれます（パーサ間で解釈が割れるため安全側に停止）。',
  )
}

let parsed
try {
  // postgresql:// も WHATWG URL でホスト名を取得できる。パスワードの特殊文字等で壊れたら catch 側で fail closed。
  parsed = new URL(rawUrl)
} catch (err) {
  abort(
    `接続URLをパースできませんでした（${err.message}）。安全側に倒して停止します。`,
  )
}

// libpq / node-postgres が実際に接続する先は query 上の host が指定されていればそちらが勝つ。authority の hostname だけでなく
// query 上の host(複数・カンマ区切り含む)も全てローカルでなければ停止する（CRITICAL fail-open の封じ込め）。
const queryHosts = [
  ...parsed.searchParams.getAll('host'),
  ...parsed.searchParams.getAll('hostname'),
]
for (const qh of queryHosts) {
  // libpq はカンマ区切りのマルチホストを許す。1つでも非ローカルなら停止。
  for (const entry of qh.split(',')) {
    if (!isLocalHost(entry)) {
      abort(
        `接続URLの ?host=/?hostname= が "${entry.trim()}" を指しています（ローカル許可リスト外）。pg はこちらに接続するため停止します。`,
      )
    }
  }
}

// authority の hostname が空でも、query 上の host(`?host=/var/run/postgresql` や `?host=::1` 等)が
// 上のループで全てローカルと検証済みなら、libpq / node-postgres の実接続先はローカルなので許可する。
// query host が1つも無い空ホストは「ローカルだと確証できない」ため停止（fail closed）。
const host = parsed.hostname
if (!host) {
  if (queryHosts.length === 0) {
    abort('接続先ホストが空です（ローカルだと確証できません）')
  }
  // queryHosts は上で全てローカル検証済み（非ローカルがあれば既に abort 済み）→ 許可
} else if (!ALLOWED_HOSTS.has(host)) {
  abort(`接続先ホスト "${host}" はローカル許可リストに含まれません`)
}

// Many projects call their address DATABASE_URL, and a value from the shell wins over the .env file. So a local host
// is not enough: the port and the name tell whether the database is CoreLive's. `pg` reads `?port=` before the port of
// the URL, and with neither it follows PGPORT. The name `db` is the one of LOCAL_FALLBACK_DATABASE_URL.
const ports = [...parsed.searchParams.getAll('port'), parsed.port].filter(
  Boolean,
)
const isCoreLivePort =
  ports.length > 0 &&
  ports.every((port) => port === String(LOCAL_POSTGRES_HOST_PORT))
const isCoreLiveName = /^\/(db$|corelive)/.test(parsed.pathname)
if (!isCoreLivePort || !isCoreLiveName) {
  abort(
    `接続先が CoreLive のデータベース（ポート ${LOCAL_POSTGRES_HOST_PORT}、名前は corelive で始まる）ではありません。別プロジェクトの DATABASE_URL がシェルに残っていないか確認してください。`,
  )
}

// ここまで来たらローカルと確証できた → 破壊操作を許可
// eslint-disable-next-line no-console -- ゲートが実際に走り host を許可した確認をCI/ローカルログに残すための意図的な情報出力
console.log(
  `✅ [assert-local-db] 接続先ホスト "${host}" はローカル。DB操作を許可します。`,
)
